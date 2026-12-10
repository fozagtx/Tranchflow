use aiken/collection/dict
use aiken/collection/list
use aiken/crypto.{ScriptHash}
use aiken/interval.{Finite}
use cardano/address.{Credential, Script, VerificationKey}
use cardano/assets.{AssetName, PolicyId, add, from_asset, from_lovelace}
use cardano/transaction.{
  InlineDatum, NoDatum, Output, OutputReference, Transaction, placeholder,
}
use contracts_library/vesting/types.{VestedAsset, VestingDatum}
use helpers.{
  key_address, mock_input, mock_output_reference, pay, script_address,
  test_advisor_key, test_creator_key, test_fee_key, test_launch_fee,
  test_policy_id, test_settings_policy, test_settings_token_name, test_team_key,
  test_vesting_hash, with_settings,
}
use protocol_settings.{LaunchParams}

// The Unrugged Launch token policy.
//
// A launch mints the whole supply once and, in the same transaction, locks
// every committed allocation in the contracts-library linear vesting contract.
// The policy refuses the mint unless each lock is there with the exact datum it
// committed to, so a token minted under this policy can never have existed with
// its locked allocations unlocked.
//
// Every term of the launch is a parameter. The policy id is the hash of the
// script with those parameters applied, so it commits to them: anyone holding
// the parameters can recompute the policy id and check the terms (the trust
// page does).
//
// What the policy enforces on `Launch`:
//   - the seed UTxO is spent (one-shot: no second mint is possible),
//   - exactly `supply` units of `token_name` are minted, and nothing else,
//   - at least `launch_fee` lovelace goes to `fee_key_hash`, both read from the
//     Settings UTxO given as a reference input,
//   - every allocation is well formed, starts no earlier than the end of the
//     transaction's validity range, and the allocations fit in the supply,
//   - every allocation has its own vesting output: at the vesting script, with
//     the inline datum it committed to, holding exactly its amount of the token
//     and nothing but ada besides, with no reference script.
//
// On `Burn` it only allows burning.

/// One locked allocation, as the launch commits to it.
pub type Allocation {
  /// Who may claim the vested tokens (the library's pluggable credential).
  beneficiary: Credential,
  /// Units of the token locked for this allocation.
  amount: Int,
  /// POSIX ms when vesting starts: the launch time plus the cliff.
  start_time: Int,
  /// POSIX ms when everything has vested.
  end_time: Int,
  /// POSIX ms after which the locker may recover what is left.
  recovery_time: Int,
}

/// All the terms of one launch: the policy's single parameter.
pub type LaunchConfig {
  /// Asset name of the token (hex bytes).
  token_name: AssetName,
  /// Total units minted. Fixed forever: there is no second mint.
  supply: Int,
  /// The UTxO the launch spends, which makes the policy one-shot.
  seed: OutputReference,
  /// Who may recover a lock's remainder after its `recovery_time`.
  locker: Credential,
  /// The locked allocations, in order.
  allocations: List<Allocation>,
  /// Hash of the contracts-library linear vesting validator.
  vesting_hash: ScriptHash,
  /// The Settings instance that holds the launch fee.
  settings_policy: PolicyId,
  settings_token_name: AssetName,
}

pub type Action {
  Launch
  Burn
}

validator launch_token(config: LaunchConfig) {
  mint(redeemer: Action, policy_id: PolicyId, tx: Transaction) {
    when redeemer is {
      Launch -> validate_launch(config, policy_id, tx)
      Burn -> validate_burn(policy_id, tx)
    }
  }

  else(_) {
    fail
  }
}

/// Full validation of a launch. Fails (or returns False) on any violation.
pub fn validate_launch(
  config: LaunchConfig,
  policy_id: PolicyId,
  tx: Transaction,
) -> Bool {
  let Transaction { inputs, outputs, mint, validity_range, .. } = tx

  // One-shot: the seed UTxO is spent, and it can only be spent once.
  expect list.any(inputs, fn(input) { input.output_reference == config.seed })

  // Exactly the supply of exactly one asset name, and the supply is positive.
  expect [Pair(name, quantity)] = mint
    |> assets.tokens(policy_id)
    |> dict.to_pairs()
  expect name == config.token_name
  expect config.supply > 0
  expect quantity == config.supply

  // The launch fee, as the Settings instance currently sets it.
  let LaunchParams { launch_fee, fee_key_hash } = protocol_settings.read(
    tx,
    config.settings_policy,
    config.settings_token_name,
  ).params
  expect paid_to_key(outputs, fee_key_hash) >= launch_fee

  // Schedules can only start after the mint lands: the transaction cannot be
  // included after its validity range's upper bound.
  expect Finite(latest) = validity_range.upper_bound.bound_type
  expect allocations_valid(config.allocations, latest, config.supply)

  // Every allocation is locked, each in an output of its own.
  locks_present(config, policy_id, config.allocations, outputs)
}

/// Burning is always allowed; minting more never is.
pub fn validate_burn(policy_id: PolicyId, tx: Transaction) -> Bool {
  let burned = assets.tokens(tx.mint, policy_id)
  !dict.is_empty(burned) && dict.foldl(
    burned,
    True,
    fn(_name, quantity, ok) { ok && quantity < 0 },
  )
}

/// Lovelace paid to outputs whose payment credential is `key`.
fn paid_to_key(outputs: List<Output>, key: ByteArray) -> Int {
  list.foldl(
    outputs,
    0,
    fn(output, total) {
      if output.address.payment_credential == VerificationKey(key) {
        total + assets.lovelace_of(output.value)
      } else {
        total
      }
    },
  )
}

/// At least one allocation; each has a positive amount and a schedule with
/// `latest <= start_time < end_time < recovery_time` (the library's vesting
/// locks a bad schedule forever); together they fit in the supply.
pub fn allocations_valid(
  allocations: List<Allocation>,
  latest: Int,
  supply: Int,
) -> Bool {
  !list.is_empty(allocations) && list.all(
    allocations,
    fn(a) {
      a.amount > 0 && latest <= a.start_time && a.start_time < a.end_time && a.end_time < a.recovery_time
    },
  ) && list.foldl(allocations, 0, fn(a, total) { total + a.amount }) <= supply
}

/// The vesting datum an allocation commits to.
pub fn expected_datum(
  config: LaunchConfig,
  policy_id: PolicyId,
  allocation: Allocation,
) -> VestingDatum {
  VestingDatum {
    beneficiary: allocation.beneficiary,
    locker: config.locker,
    vesting: [
      VestedAsset {
        policy: policy_id,
        name: config.token_name,
        total: allocation.amount,
      },
    ],
    start_time: allocation.start_time,
    end_time: allocation.end_time,
    recovery_time: allocation.recovery_time,
  }
}

/// Is `output` the lock of `allocation`? At the vesting script (any stake
/// credential), with exactly the committed inline datum, no reference script,
/// and holding exactly `amount` of the token and nothing else but ada. Any
/// extra token would be unprotected: the library lets the beneficiary sweep
/// unlisted value on the first claim.
fn is_lock(
  config: LaunchConfig,
  policy_id: PolicyId,
  allocation: Allocation,
  output: Output,
) -> Bool {
  let datum: Data = expected_datum(config, policy_id, allocation)
  output.address.payment_credential == Script(config.vesting_hash) && output.datum == InlineDatum(
    datum,
  ) && output.reference_script == None && assets.without_lovelace(output.value) == assets.from_asset(
    policy_id,
    config.token_name,
    allocation.amount,
  )
}

/// Every allocation matched to a distinct output. Matching removes the output,
/// so two identical allocations need two outputs (no double satisfaction).
fn locks_present(
  config: LaunchConfig,
  policy_id: PolicyId,
  allocations: List<Allocation>,
  outputs: List<Output>,
) -> Bool {
  when allocations is {
    [] -> True
    [allocation, ..rest] ->
      when
        remove_first(
          outputs,
          fn(output) { is_lock(config, policy_id, allocation, output) },
        )
      is {
        Some(remaining) -> locks_present(config, policy_id, rest, remaining)
        None -> False
      }
  }
}

/// The list without its first element matching `predicate`, or None.
fn remove_first(items: List<a>, predicate: fn(a) -> Bool) -> Option<List<a>> {
  when items is {
    [] -> None
    [item, ..rest] ->
      if predicate(item) {
        Some(rest)
      } else {
        when remove_first(rest, predicate) is {
          Some(remaining) -> Some([item, ..remaining])
          None -> None
        }
      }
  }
}

// --------------------------------- TESTS --------------------------------------
// ------------------------------------------------------------------------------

const token = "UNRUG"

const supply = 1_000_000

const launch_at = 1_000_000

fn team() -> Allocation {
  Allocation {
    beneficiary: VerificationKey(test_team_key),
    amount: 200_000,
    start_time: launch_at + 1_000,
    end_time: launch_at + 10_000,
    recovery_time: launch_at + 20_000,
  }
}

fn advisors() -> Allocation {
  Allocation {
    beneficiary: VerificationKey(test_advisor_key),
    amount: 50_000,
    start_time: launch_at + 2_000,
    end_time: launch_at + 12_000,
    recovery_time: launch_at + 22_000,
  }
}

fn config_with(allocations: List<Allocation>) -> LaunchConfig {
  LaunchConfig {
    token_name: token,
    supply,
    seed: mock_output_reference(0),
    locker: VerificationKey(test_creator_key),
    allocations,
    vesting_hash: test_vesting_hash,
    settings_policy: test_settings_policy,
    settings_token_name: test_settings_token_name,
  }
}

fn config() -> LaunchConfig {
  config_with([team(), advisors()])
}

/// The lock output an allocation commits to.
fn lock_of(config: LaunchConfig, allocation: Allocation) -> Output {
  let datum: Data = expected_datum(config, test_policy_id, allocation)
  Output {
    address: script_address(test_vesting_hash),
    value: from_lovelace(2_000_000)
      |> add(test_policy_id, token, allocation.amount),
    datum: InlineDatum(datum),
    reference_script: None,
  }
}

fn fee_output(lovelace: Int) -> Output {
  pay(key_address(test_fee_key), from_lovelace(lovelace))
}

fn remainder_output(amount: Int) -> Output {
  pay(
    key_address(test_creator_key),
    from_lovelace(2_000_000) |> add(test_policy_id, token, amount),
  )
}

/// An honest launch of `config()`: seed spent, supply minted, fee paid, both
/// allocations locked, the remainder to the creator.
fn honest_tx() -> Transaction {
  let c = config()
  Transaction {
    ..placeholder,
    inputs: [mock_input(mock_output_reference(0))],
    outputs: [
      fee_output(test_launch_fee),
      lock_of(c, team()),
      lock_of(c, advisors()),
      remainder_output(supply - 250_000),
    ],
    mint: from_asset(test_policy_id, token, supply),
    validity_range: interval.between(launch_at - 60_000, launch_at),
  }
    |> with_settings
}

fn run(c: LaunchConfig, tx: Transaction) -> Bool {
  launch_token.mint(c, Launch, test_policy_id, tx)
}

test launch_succeeds() {
  run(config(), honest_tx())
}

test launch_with_one_allocation_succeeds() {
  let c = config_with([team()])
  let tx = Transaction {
    ..honest_tx(),
    outputs: [fee_output(test_launch_fee), lock_of(c, team())],
  }
  run(c, tx)
}

test fail_wrong_supply() fail {
  run(
    config(),
    Transaction {
      ..honest_tx(),
      mint: from_asset(test_policy_id, token, supply + 1),
    },
  )
}

test fail_missing_seed() fail {
  run(
    config(),
    Transaction {
      ..honest_tx(),
      inputs: [mock_input(mock_output_reference(1))],
    },
  )
}

test fail_extra_asset_name() fail {
  run(
    config(),
    Transaction {
      ..honest_tx(),
      mint: from_asset(test_policy_id, token, supply)
        |> add(test_policy_id, "EXTRA", 1),
    },
  )
}

test fail_zero_supply() fail {
  let c = LaunchConfig { ..config_with([]), supply: 0 }
  run(
    c,
    Transaction { ..honest_tx(), mint: from_asset(test_policy_id, token, 0) },
  )
}

test fail_missing_fee() fail {
  let tx = honest_tx()
  run(config(), Transaction { ..tx, outputs: list.drop(tx.outputs, 1) })
}

test fail_short_fee() fail {
  let tx = honest_tx()
  run(
    config(),
    Transaction {
      ..tx,
      outputs: [fee_output(test_launch_fee - 1), ..list.drop(tx.outputs, 1)],
    },
  )
}

test fail_fee_to_wrong_key() fail {
  let tx = honest_tx()
  run(
    config(),
    Transaction {
      ..tx,
      outputs: [
        pay(key_address(test_creator_key), from_lovelace(test_launch_fee)),
        ..list.drop(tx.outputs, 1)
      ],
    },
  )
}

test fail_missing_settings() fail {
  run(config(), Transaction { ..honest_tx(), reference_inputs: [] })
}

test fail_missing_lock() fail {
  let c = config()
  run(
    c,
    Transaction {
      ..honest_tx(),
      outputs: [
        fee_output(test_launch_fee),
        lock_of(c, team()),
        remainder_output(supply - 200_000),
      ],
    },
  )
}

test fail_lock_to_other_beneficiary() fail {
  let c = config()
  let stolen = Allocation {
    ..team(),
    beneficiary: VerificationKey(test_creator_key),
  }
  run(
    c,
    Transaction {
      ..honest_tx(),
      outputs: [
        fee_output(test_launch_fee),
        lock_of(c, stolen),
        lock_of(c, advisors()),
      ],
    },
  )
}

test fail_lock_with_shorter_schedule() fail {
  let c = config()
  let early = Allocation { ..team(), end_time: team().start_time + 1 }
  run(
    c,
    Transaction {
      ..honest_tx(),
      outputs: [
        fee_output(test_launch_fee),
        lock_of(c, early),
        lock_of(c, advisors()),
      ],
    },
  )
}

test fail_lock_short_of_amount() fail {
  let c = config()
  let short = Output {
    ..lock_of(c, team()),
    value: from_lovelace(2_000_000)
      |> add(test_policy_id, token, 199_999),
  }
  run(
    c,
    Transaction {
      ..honest_tx(),
      outputs: [fee_output(test_launch_fee), short, lock_of(c, advisors())],
    },
  )
}

test fail_lock_with_extra_token() fail {
  let c = config()
  let padded = Output {
    ..lock_of(c, team()),
    value: lock_of(c, team()).value |> add(test_policy_id, "EXTRA", 1),
  }
  run(
    c,
    Transaction {
      ..honest_tx(),
      outputs: [fee_output(test_launch_fee), padded, lock_of(c, advisors())],
    },
  )
}

test fail_lock_at_wrong_script() fail {
  let c = config()
  let elsewhere = Output {
    ..lock_of(c, team()),
    address: script_address(test_fee_key),
  }
  run(
    c,
    Transaction {
      ..honest_tx(),
      outputs: [fee_output(test_launch_fee), elsewhere, lock_of(c, advisors())],
    },
  )
}

test fail_lock_with_datum_hash() fail {
  let c = config()
  let hashed = Output { ..lock_of(c, team()), datum: NoDatum }
  run(
    c,
    Transaction {
      ..honest_tx(),
      outputs: [fee_output(test_launch_fee), hashed, lock_of(c, advisors())],
    },
  )
}

test fail_duplicate_allocations_share_one_lock() fail {
  let c = config_with([team(), team()])
  run(
    c,
    Transaction {
      ..honest_tx(),
      outputs: [fee_output(test_launch_fee), lock_of(c, team())],
    },
  )
}

test duplicate_allocations_with_two_locks_succeed() {
  let c = config_with([team(), team()])
  run(
    c,
    Transaction {
      ..honest_tx(),
      outputs: [
        fee_output(test_launch_fee),
        lock_of(c, team()),
        lock_of(c, team()),
      ],
    },
  )
}

test fail_schedule_starts_before_mint() fail {
  let c = config_with([Allocation { ..team(), start_time: launch_at - 1 }])
  run(
    c,
    Transaction {
      ..honest_tx(),
      outputs: [
        fee_output(test_launch_fee),
        lock_of(c, c.allocations |> list.head |> option_get),
      ],
    },
  )
}

test fail_unbounded_validity() fail {
  run(
    config(),
    Transaction {
      ..honest_tx(),
      validity_range: interval.after(launch_at - 60_000),
    },
  )
}

test fail_recovery_before_end() fail {
  let bad = Allocation { ..team(), recovery_time: team().end_time }
  let c = config_with([bad])
  run(
    c,
    Transaction {
      ..honest_tx(),
      outputs: [fee_output(test_launch_fee), lock_of(c, bad)],
    },
  )
}

test fail_allocations_exceed_supply() fail {
  let big = Allocation { ..team(), amount: supply + 1 }
  let c = config_with([big])
  run(
    c,
    Transaction {
      ..honest_tx(),
      outputs: [fee_output(test_launch_fee), lock_of(c, big)],
    },
  )
}

test fail_no_allocations() fail {
  run(
    config_with([]),
    Transaction { ..honest_tx(), outputs: [fee_output(test_launch_fee)] },
  )
}

test burn_succeeds() {
  launch_token.mint(
    config(),
    Burn,
    test_policy_id,
    Transaction { ..placeholder, mint: from_asset(test_policy_id, token, -10) },
  )
}

test fail_burn_redeemer_cannot_mint() fail {
  launch_token.mint(
    config(),
    Burn,
    test_policy_id,
    Transaction { ..placeholder, mint: from_asset(test_policy_id, token, 10) },
  )
}

fn option_get(o: Option<a>) -> a {
  expect Some(x) = o
  x
}
