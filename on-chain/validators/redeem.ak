use aiken/collection/list
use aiken/crypto.{ScriptHash}
use cardano/address.{Credential, Script, VerificationKey}
use cardano/assets.{Assets, add, from_asset, from_lovelace, zero}
use cardano/certificate.{
  Certificate, DelegateCredential, RegisterCredential, UnregisterCredential,
}
use cardano/transaction.{InlineDatum, Input, Output, Transaction, placeholder}
use contracts_library/vesting/types.{VestedAsset, VestingDatum}
use helpers.{
  key_address, mock_output_reference, pay, test_creator_key, test_policy_id,
  test_team_key, test_vesting_hash,
}
use tranches.{day_ms, is_tranche_schedule, tranche_name}

// The tranche redeem script.
//
// A tradable allocation is locked in the contracts-library linear vesting
// contract, unchanged, with this script as both its beneficiary and its
// locker. The library authorizes a script credential by a withdrawal from it
// (the withdraw-zero pattern), so every claim (and every recovery) of a
// tranche lock runs this script's `withdraw` handler, which checks the whole
// transaction:
//
//   for every tranche token, the amount burned equals the real tokens that
//   left tranche locks of its day in this transaction.
//
// Real tokens leave a tranche lock only when the library allows a claim, that
// is after its unlock date, so before the date nothing is released and nothing
// can be burned for it. Burning N tranche tokens releases exactly N real
// tokens, to whoever builds the transaction. A partial redemption returns the
// rest to the vesting script under the very same datum; only those outputs
// count as returned, so the rest stays behind this script.
//
// The script is parameterised only by the vesting validator's hash, so its
// hash does not depend on any launch, and a launch can name it in its terms.
// It holds no funds itself: its stake credential must be registered once (the
// `publish` handler allows registration and nothing else) so that withdrawals
// of zero from it are valid.

validator tranche_redeem(vesting_hash: ScriptHash) {
  withdraw(_redeemer: Data, account: Credential, tx: Transaction) {
    validate_redeem(vesting_hash, account, tx)
  }

  publish(_redeemer: Data, certificate: Certificate, _tx: Transaction) {
    // Registering the stake credential is all this script ever needs. Never
    // allow unregistering (that would stop every redemption) or delegation.
    when certificate is {
      RegisterCredential { .. } -> True
      _ -> False
    }
  }

  else(_) {
    fail
  }
}

/// A tranche lock's datum, if `output` is at the vesting script with an inline
/// datum naming `own` as beneficiary or locker. Malformed datums are skipped
/// (they are someone else's business), never fatal.
fn own_lock(
  vesting_hash: ScriptHash,
  own: Credential,
  output: Output,
) -> Option<(Data, VestingDatum)> {
  if output.address.payment_credential == Script(vesting_hash) {
    when output.datum is {
      InlineDatum(raw) ->
        if raw is datum: VestingDatum {
          if datum.beneficiary == own || datum.locker == own {
            Some((raw, datum))
          } else {
            None
          }
        } else {
          None
        }
      _ -> None
    }
  } else {
    None
  }
}

/// The real tokens a tranche lock holds, keyed by its tranche token: a value
/// of `quantity` under (policy, tranche name). Fails on a lock that is not a
/// tranche lock (one asset, date lock at 00:00 UTC, not itself a tranche).
fn backing(datum: VestingDatum, value: Assets) -> Assets {
  expect [VestedAsset { policy, name, .. }] = datum.vesting
  expect is_tranche_schedule(datum.start_time, datum.end_time)
  let tranche = tranche_name(name, datum.end_time)
  from_asset(policy, tranche, assets.quantity_of(value, policy, name))
}

/// Full check of a redemption. See the module comment.
pub fn validate_redeem(
  vesting_hash: ScriptHash,
  own: Credential,
  tx: Transaction,
) -> Bool {
  expect Script(_) = own
  let Transaction { inputs, outputs, mint, .. } = tx

  // Real tokens taken out of tranche locks, keyed by tranche token, and the
  // datums of the locks spent.
  let (taken, spent_datums) = list.foldl(
    inputs,
    (zero, []),
    fn(input, acc) {
      let (total, datums) = acc
      when own_lock(vesting_hash, own, input.output) is {
        Some((raw, datum)) ->
          (
            assets.merge(total, backing(datum, input.output.value)),
            [raw, ..datums],
          )
        None -> acc
      }
    },
  )

  // Real tokens put back: outputs at the vesting script under exactly the
  // datum of a lock spent here. Anything else is not returned.
  let returned = list.foldl(
    outputs,
    zero,
    fn(output, total) {
      when own_lock(vesting_hash, own, output) is {
        Some((raw, datum)) ->
          if list.has(spent_datums, raw) {
            assets.merge(total, backing(datum, output.value))
          } else {
            total
          }
        None -> total
      }
    },
  )

  // Each tranche token: burned exactly what left its locks. A negative net
  // (more put back than taken) would need a mint, which the launch policy
  // never allows again, so it fails too.
  let net = assets.merge(taken, assets.negate(returned))
  list.all(
    assets.flatten(net),
    fn(entry) {
      let (policy, tranche, released) = entry
      assets.quantity_of(mint, policy, tranche) == -released
    },
  )
}

// --------------------------------- TESTS --------------------------------------
// ------------------------------------------------------------------------------

const redeem_hash = #"77777777777777777777777777777777777777777777777777777777"

const own = Script(redeem_hash)

const token = "UNRUG"

/// 2027-06-01T00:00:00Z
const june = 1_811_808_000_000

/// 2027-07-01T00:00:00Z
const july = 1_814_400_000_000

fn june_tranche() -> ByteArray {
  tranche_name(token, june)
}

fn july_tranche() -> ByteArray {
  tranche_name(token, july)
}

fn tranche_datum(end: Int, total: Int) -> VestingDatum {
  VestingDatum {
    beneficiary: own,
    locker: own,
    vesting: [VestedAsset { policy: test_policy_id, name: token, total }],
    start_time: end - 1,
    end_time: end,
    recovery_time: end + 365 * day_ms,
  }
}

fn vesting_address() {
  helpers.script_address(test_vesting_hash)
}

fn lock(datum: VestingDatum, amount: Int) -> Output {
  let raw: Data = datum
  Output {
    address: vesting_address(),
    value: from_lovelace(2_000_000) |> add(test_policy_id, token, amount),
    datum: InlineDatum(raw),
    reference_script: None,
  }
}

fn lock_input(index: Int, datum: VestingDatum, amount: Int) -> Input {
  Input {
    output_reference: mock_output_reference(index),
    output: lock(datum, amount),
  }
}

fn to_redeemer(amount: Int) -> Output {
  pay(
    key_address(test_creator_key),
    from_lovelace(2_000_000) |> add(test_policy_id, token, amount),
  )
}

fn burn(name: ByteArray, amount: Int) -> Assets {
  from_asset(test_policy_id, name, -amount)
}

fn redeem(tx: Transaction) -> Bool {
  tranche_redeem.withdraw(test_vesting_hash, Void, own, tx)
}

/// Burn 100 June tranche tokens for the whole June lock of 100.
fn full_redeem() -> Transaction {
  let d = tranche_datum(june, 100)
  Transaction {
    ..placeholder,
    inputs: [lock_input(0, d, 100)],
    outputs: [to_redeemer(100)],
    mint: burn(june_tranche(), 100),
  }
}

test redeem_whole_lock() {
  redeem(full_redeem())
}

test redeem_part_returns_rest_under_same_datum() {
  let d = tranche_datum(june, 100)
  redeem(
    Transaction {
      ..full_redeem(),
      outputs: [to_redeemer(30), lock(d, 70)],
      mint: burn(june_tranche(), 30),
    },
  )
}

test fail_redeem_without_burning() fail {
  redeem(Transaction { ..full_redeem(), mint: zero })
}

test fail_burn_less_than_taken() fail {
  redeem(Transaction { ..full_redeem(), mint: burn(june_tranche(), 99) })
}

test fail_burn_more_than_taken() fail {
  redeem(Transaction { ..full_redeem(), mint: burn(june_tranche(), 101) })
}

test fail_burn_other_days_tranche() fail {
  redeem(Transaction { ..full_redeem(), mint: burn(july_tranche(), 100) })
}

test fail_burn_real_token_instead() fail {
  redeem(Transaction { ..full_redeem(), mint: burn(token, 100) })
}

test fail_rest_returned_under_other_datum() fail {
  // Burn 30 and "return" 70 under a datum whose locker is the redeemer: they
  // could recover those 70 later without burning anything.
  let d = tranche_datum(june, 100)
  let stolen = VestingDatum { ..d, locker: VerificationKey(test_creator_key) }
  redeem(
    Transaction {
      ..full_redeem(),
      outputs: [to_redeemer(30), lock(stolen, 70)],
      mint: burn(june_tranche(), 30),
    },
  )
}

test fail_rest_returned_to_wallet() fail {
  let d = tranche_datum(june, 100)
  redeem(
    Transaction {
      ..full_redeem(),
      outputs: [
        to_redeemer(30),
        Output { ..lock(d, 70), address: key_address(test_creator_key) },
      ],
      mint: burn(june_tranche(), 30),
    },
  )
}

test one_burn_cannot_cover_two_locks() fail {
  // Two June locks of 100 taken, only 100 burned.
  let d = tranche_datum(june, 100)
  redeem(
    Transaction {
      ..full_redeem(),
      inputs: [lock_input(0, d, 100), lock_input(1, d, 100)],
      outputs: [to_redeemer(200)],
    },
  )
}

test two_locks_two_burns() {
  let d = tranche_datum(june, 100)
  redeem(
    Transaction {
      ..full_redeem(),
      inputs: [lock_input(0, d, 100), lock_input(1, d, 100)],
      outputs: [to_redeemer(200)],
      mint: burn(june_tranche(), 200),
    },
  )
}

test two_days_each_burns_its_own() {
  let dj = tranche_datum(june, 100)
  let dl = tranche_datum(july, 50)
  redeem(
    Transaction {
      ..full_redeem(),
      inputs: [lock_input(0, dj, 100), lock_input(1, dl, 50)],
      outputs: [to_redeemer(150)],
      mint: burn(june_tranche(), 100) |> assets.merge(burn(july_tranche(), 50)),
    },
  )
}

test fail_two_days_burn_swapped() fail {
  let dj = tranche_datum(june, 100)
  let dl = tranche_datum(july, 50)
  redeem(
    Transaction {
      ..full_redeem(),
      inputs: [lock_input(0, dj, 100), lock_input(1, dl, 50)],
      outputs: [to_redeemer(150)],
      mint: burn(june_tranche(), 50) |> assets.merge(burn(july_tranche(), 100)),
    },
  )
}

test claim_before_date_needs_no_burn() {
  // Before the date the library makes the claimer put everything back under
  // the same datum, so nothing is released and nothing must be burned.
  let d = tranche_datum(june, 100)
  redeem(Transaction { ..full_redeem(), outputs: [lock(d, 100)], mint: zero })
}

test other_locks_are_ignored() {
  // A key-beneficiary lock spent alongside needs nothing from this script.
  let other = VestingDatum {
    ..tranche_datum(june, 100),
    beneficiary: VerificationKey(test_team_key),
    locker: VerificationKey(test_creator_key),
    start_time: 0,
  }
  redeem(
    Transaction {
      ..full_redeem(),
      inputs: [
        lock_input(0, tranche_datum(june, 100), 100),
        lock_input(1, other, 5),
      ],
      outputs: [to_redeemer(105)],
    },
  )
}

test fail_lock_not_a_tranche_schedule() fail {
  // A lock naming this script with a linear schedule is not a tranche lock.
  let d = VestingDatum { ..tranche_datum(june, 100), start_time: june - day_ms }
  redeem(Transaction { ..full_redeem(), inputs: [lock_input(0, d, 100)] })
}

test fail_cancel_without_burn() fail {
  // Recovery after the recovery time also runs this script (it is the locker),
  // so the creator cannot take tranche-backed tokens back without burning.
  let d = VestingDatum {
    ..tranche_datum(june, 100),
    beneficiary: VerificationKey(test_team_key),
  }
  redeem(
    Transaction { ..full_redeem(), inputs: [lock_input(0, d, 100)], mint: zero },
  )
}

test fail_key_account() fail {
  tranche_redeem.withdraw(
    test_vesting_hash,
    Void,
    VerificationKey(test_creator_key),
    full_redeem(),
  )
}

test publish_allows_registration() {
  tranche_redeem.publish(
    test_vesting_hash,
    Void,
    RegisterCredential { credential: own, deposit: Never },
    placeholder,
  )
}

test fail_publish_unregister() fail {
  tranche_redeem.publish(
    test_vesting_hash,
    Void,
    UnregisterCredential { credential: own, refund: Never },
    placeholder,
  )
}

test fail_publish_delegate() fail {
  tranche_redeem.publish(
    test_vesting_hash,
    Void,
    DelegateCredential {
      credential: own,
      delegate: certificate.DelegateBlockProduction {
        stake_pool: #"00000000000000000000000000000000000000000000000000000000",
      },
    },
    placeholder,
  )
}
