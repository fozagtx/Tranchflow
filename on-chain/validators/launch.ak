use aiken/collection/dict
use aiken/collection/list
use aiken/crypto.{ScriptHash}
use aiken/interval.{Finite}
use cardano/address.{Credential, Script, VerificationKey}
use cardano/assets.{AssetName, Assets, PolicyId, add, from_asset, from_lovelace}
use cardano/transaction.{
  InlineDatum, NoDatum, Output, OutputReference, Transaction, placeholder,
}
use contracts_library/vesting/types.{VestedAsset, VestingDatum}
use helpers.{
  key_address, mock_input, mock_output_reference, pay, script_address,
  test_advisor_key, test_creator_key, test_fee_key, test_launch_fee,
  test_policy_id, test_redeem_hash, test_settings_policy,
  test_settings_token_name, test_team_key, test_vesting_hash, with_settings,
}
use protocol_settings.{LaunchParams}
use tranches.{is_tranche_schedule, tranche_name}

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
// Tradable allocations (tranche tokens, see lib/tranches.ak and
// validators/redeem.ak). An allocation marked `tradable` is locked as a date
// lock opening at 00:00 UTC, with the tranche redeem script as its beneficiary
// AND its locker, so neither the creator nor anyone else can take it out
// except by burning tranche tokens. In the same transaction the policy mints
// exactly `amount` tranche tokens (asset name "<token>.YYYYMMDD") and they go
// to the allocation's beneficiary, in an output of its own. An allocation
// marked `team` can never be tradable: team tokens stay locked to their key.
//
// On `Burn` it only allows burning (which is also how tranche tokens are
// redeemed).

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
  /// A team allocation. Team allocations can never be tradable.
  team: Bool,
  /// Tradable: locked behind the tranche redeem script, with tranche tokens
  /// minted to `beneficiary`. Must be a date lock opening at 00:00 UTC.
  tradable: Bool,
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
  /// Hash of the tranche redeem script (validators/redeem.ak), the beneficiary
  /// and locker of every tradable allocation.
  redeem_hash: ScriptHash,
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

  // Exactly the supply of the token and, for tradable allocations, exactly
  // their tranche tokens; nothing else. The supply is positive.
  expect config.supply > 0
  expect
    assets.tokens(mint, policy_id) == assets.tokens(
      expected_mint(config, policy_id),
      policy_id,
    )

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
  expect
    allocations_valid(
      config.allocations,
      latest,
      config.supply,
      config.token_name,
    )

  // Every allocation is locked, each in an output of its own, and the tranche
  // tokens of every tradable one reach its beneficiary, in outputs of their own.
  expect Some(rest) = locks_present(
    config,
    policy_id,
    config.allocations,
    outputs,
  )
  deliveries_present(config, policy_id, config.allocations, rest)
}

/// What a launch mints: the supply, plus each tradable allocation's amount of
/// its tranche token (allocations of the same day share one tranche token).
pub fn expected_mint(config: LaunchConfig, policy_id: PolicyId) -> Assets {
  list.foldl(
    config.allocations,
    from_asset(policy_id, config.token_name, config.supply),
    fn(a, total) {
      if a.tradable {
        add(
          total,
          policy_id,
          tranche_name(config.token_name, a.end_time),
          a.amount,
        )
      } else {
        total
      }
    },
  )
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
/// locks a bad schedule forever); together they fit in the supply. A team
/// allocation is never tradable; a tradable one is a date lock opening at
/// 00:00 UTC and its tranche token's name fits the ledger's limit.
pub fn allocations_valid(
  allocations: List<Allocation>,
  latest: Int,
  supply: Int,
  token_name: AssetName,
) -> Bool {
  !list.is_empty(allocations) && list.all(
    allocations,
    fn(a) {
      let tradable_ok = if a.tradable {
        !a.team && is_tranche_schedule(a.start_time, a.end_time) && tranches.fits(
          token_name,
        )
      } else {
        True
      }
      a.amount > 0 && latest <= a.start_time && a.start_time < a.end_time && a.end_time < a.recovery_time && tradable_ok
    },
  ) && list.foldl(allocations, 0, fn(a, total) { total + a.amount }) <= supply
}

/// The vesting datum an allocation commits to.
pub fn expected_datum(
  config: LaunchConfig,
  policy_id: PolicyId,
  allocation: Allocation,
) -> VestingDatum {
  let (beneficiary, locker) = if allocation.tradable {
    (Script(config.redeem_hash), Script(config.redeem_hash))
  } else {
    (allocation.beneficiary, config.locker)
  }
  VestingDatum {
    beneficiary,
    locker,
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
/// Returns the outputs left over.
fn locks_present(
  config: LaunchConfig,
  policy_id: PolicyId,
  allocations: List<Allocation>,
  outputs: List<Output>,
) -> Option<List<Output>> {
  when allocations is {
    [] -> Some(outputs)
    [allocation, ..rest] ->
      when
        remove_first(
          outputs,
          fn(output) { is_lock(config, policy_id, allocation, output) },
        )
      is {
        Some(remaining) -> locks_present(config, policy_id, rest, remaining)
        None -> None
      }
  }
}

/// Is `output` the delivery of a tradable `allocation`'s tranche tokens: paid
/// to its beneficiary's payment credential, holding exactly its amount of the
/// tranche token?
fn is_delivery(
  config: LaunchConfig,
  policy_id: PolicyId,
  allocation: Allocation,
  output: Output,
) -> Bool {
  output.address.payment_credential == allocation.beneficiary && assets.quantity_of(
    output.value,
    policy_id,
    tranche_name(config.token_name, allocation.end_time),
  ) == allocation.amount
}

/// Every tradable allocation's tranche tokens delivered in a distinct output.
fn deliveries_present(
  config: LaunchConfig,
  policy_id: PolicyId,
  allocations: List<Allocation>,
  outputs: List<Output>,
) -> Bool {
  when allocations is {
    [] -> True
    [allocation, ..rest] ->
      if allocation.tradable {
        when
          remove_first(
            outputs,
            fn(output) { is_delivery(config, policy_id, allocation, output) },
          )
        is {
          Some(remaining) ->
            deliveries_present(config, policy_id, rest, remaining)
          None -> False
        }
      } else {
        deliveries_present(config, policy_id, rest, outputs)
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
    team: True,
    tradable: False,
  }
}

fn advisors() -> Allocation {
  Allocation {
    beneficiary: VerificationKey(test_advisor_key),
    amount: 50_000,
    start_time: launch_at + 2_000,
    end_time: launch_at + 12_000,
    recovery_time: launch_at + 22_000,
    team: False,
    tradable: False,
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
    redeem_hash: test_redeem_hash,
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
      |> add(test_policy_id, config.token_name, allocation.amount),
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

// ------------------------------------------------------ Tradable allocations

/// 2027-06-01T00:00:00Z, the unlock day of the tradable allocations below.
const june = 1_811_808_000_000

const investor_key = #"88888888888888888888888888888888888888888888888888888888"

const community_key =
  #"99999999999999999999999999999999999999999999999999999999"

/// Investors: 100_000 unlocking on 1 June 2027, as tranche tokens.
fn investors() -> Allocation {
  Allocation {
    beneficiary: VerificationKey(investor_key),
    amount: 100_000,
    start_time: june - 1,
    end_time: june,
    recovery_time: june + 365 * 86_400_000,
    team: False,
    tradable: True,
  }
}

fn community() -> Allocation {
  Allocation {
    ..investors(),
    beneficiary: VerificationKey(community_key),
    amount: 30_000,
  }
}

fn june_tranche() -> ByteArray {
  tranche_name(token, june)
}

/// The tranche tokens of a tradable allocation, paid to its beneficiary.
fn delivery_of(allocation: Allocation) -> Output {
  delivery_named(token, allocation)
}

fn delivery_named(name: ByteArray, allocation: Allocation) -> Output {
  expect VerificationKey(key) = allocation.beneficiary
  pay(
    key_address(key),
    from_lovelace(2_000_000)
      |> add(
          test_policy_id,
          tranche_name(name, allocation.end_time),
          allocation.amount,
        ),
  )
}

fn tradable_config() -> LaunchConfig {
  config_with([team(), investors()])
}

/// Team locked to its key, investors locked behind the redeem script with
/// their tranche tokens delivered.
fn tradable_tx() -> Transaction {
  let c = tradable_config()
  Transaction {
    ..honest_tx(),
    outputs: [
      fee_output(test_launch_fee),
      lock_of(c, team()),
      lock_of(c, investors()),
      delivery_of(investors()),
      remainder_output(supply - 300_000),
    ],
    mint: from_asset(test_policy_id, token, supply)
      |> add(test_policy_id, june_tranche(), 100_000),
  }
}

test tradable_launch_succeeds() {
  run(tradable_config(), tradable_tx())
}

test tradable_lock_is_behind_the_redeem_script() {
  let d = expected_datum(tradable_config(), test_policy_id, investors())
  and {
    d.beneficiary == Script(test_redeem_hash),
    d.locker == Script(test_redeem_hash),
    expected_datum(tradable_config(), test_policy_id, team()).beneficiary == VerificationKey(
      test_team_key,
    ),
  }
}

test fail_team_allocation_tradable() fail {
  let bad = Allocation { ..investors(), team: True }
  let c = config_with([team(), bad])
  run(
    c,
    Transaction {
      ..tradable_tx(),
      outputs: [
        fee_output(test_launch_fee),
        lock_of(c, team()),
        lock_of(c, bad),
        delivery_of(bad),
      ],
    },
  )
}

test fail_tradable_linear_schedule() fail {
  let bad = Allocation { ..investors(), start_time: june - 86_400_000 }
  let c = config_with([team(), bad])
  run(
    c,
    Transaction {
      ..tradable_tx(),
      outputs: [
        fee_output(test_launch_fee),
        lock_of(c, team()),
        lock_of(c, bad),
        delivery_of(bad),
      ],
    },
  )
}

test fail_tradable_not_at_midnight() fail {
  let bad = Allocation { ..investors(), start_time: june, end_time: june + 1 }
  let c = config_with([team(), bad])
  run(
    c,
    Transaction {
      ..tradable_tx(),
      outputs: [
        fee_output(test_launch_fee),
        lock_of(c, team()),
        lock_of(c, bad),
        delivery_of(bad),
      ],
      mint: from_asset(test_policy_id, token, supply)
        |> add(test_policy_id, tranche_name(token, june + 1), 100_000),
    },
  )
}

test fail_tradable_lock_with_creator_as_locker() fail {
  // The lock names the redeem script as beneficiary but the creator as
  // locker: the creator could recover it later without burning anything.
  let c = tradable_config()
  let datum: Data = VestingDatum {
    ..expected_datum(c, test_policy_id, investors()),
    locker: VerificationKey(test_creator_key),
  }
  let tx = tradable_tx()
  run(
    c,
    Transaction {
      ..tx,
      outputs: [
        fee_output(test_launch_fee),
        lock_of(c, team()),
        Output { ..lock_of(c, investors()), datum: InlineDatum(datum) },
        delivery_of(investors()),
      ],
    },
  )
}

test fail_tradable_locked_to_investor_key() fail {
  // Tranche tokens minted AND the real tokens locked to the investor's key:
  // the same allocation would be claimable twice.
  let c = tradable_config()
  let keyed = Allocation { ..investors(), tradable: False }
  run(
    c,
    Transaction {
      ..tradable_tx(),
      outputs: [
        fee_output(test_launch_fee),
        lock_of(c, team()),
        lock_of(c, keyed),
        delivery_of(investors()),
      ],
    },
  )
}

test fail_extra_tranche_tokens() fail {
  run(
    tradable_config(),
    Transaction {
      ..tradable_tx(),
      mint: from_asset(test_policy_id, token, supply)
        |> add(test_policy_id, june_tranche(), 100_001),
    },
  )
}

test fail_tranche_tokens_for_locked_allocation() fail {
  // Tranche tokens for an allocation that is not tradable.
  let tx = honest_tx()
  run(
    config(),
    Transaction {
      ..tx,
      mint: from_asset(test_policy_id, token, supply)
        |> add(test_policy_id, tranche_name(token, team().end_time), 1),
    },
  )
}

test fail_tranche_tokens_to_creator() fail {
  let c = tradable_config()
  let to_creator = pay(
    key_address(test_creator_key),
    from_lovelace(2_000_000) |> add(test_policy_id, june_tranche(), 100_000),
  )
  run(
    c,
    Transaction {
      ..tradable_tx(),
      outputs: [
        fee_output(test_launch_fee),
        lock_of(c, team()),
        lock_of(c, investors()),
        to_creator,
      ],
    },
  )
}

test fail_tranche_tokens_missing() fail {
  let c = tradable_config()
  run(
    c,
    Transaction {
      ..tradable_tx(),
      outputs: [
        fee_output(test_launch_fee),
        lock_of(c, team()),
        lock_of(c, investors()),
      ],
    },
  )
}

test same_day_allocations_share_one_tranche_token() {
  let c = config_with([team(), investors(), community()])
  run(
    c,
    Transaction {
      ..tradable_tx(),
      outputs: [
        fee_output(test_launch_fee),
        lock_of(c, team()),
        lock_of(c, investors()),
        lock_of(c, community()),
        delivery_of(investors()),
        delivery_of(community()),
      ],
      mint: from_asset(test_policy_id, token, supply)
        |> add(test_policy_id, june_tranche(), 130_000),
    },
  )
}

test fail_one_delivery_for_two_allocations() fail {
  // Two tradable allocations to the same investor on the same day need two
  // deliveries; one output cannot count twice.
  let c = config_with([investors(), investors()])
  run(
    c,
    Transaction {
      ..tradable_tx(),
      outputs: [
        fee_output(test_launch_fee),
        lock_of(c, investors()),
        lock_of(c, investors()),
        delivery_of(investors()),
      ],
      mint: from_asset(test_policy_id, token, supply)
        |> add(test_policy_id, june_tranche(), 200_000),
    },
  )
}

fn named_launch(name: ByteArray) -> Bool {
  let c = LaunchConfig { ..tradable_config(), token_name: name }
  run(
    c,
    Transaction {
      ..tradable_tx(),
      outputs: [
        fee_output(test_launch_fee),
        lock_of(c, team()),
        lock_of(c, investors()),
        delivery_named(name, investors()),
      ],
      mint: from_asset(test_policy_id, name, supply)
        |> add(test_policy_id, tranche_name(name, june), 100_000),
    },
  )
}

test longest_name_with_tranches_succeeds() {
  // 23 bytes + ".YYYYMMDD" is exactly 32 bytes.
  named_launch("ABCDEFGHIJKLMNOPQRSTUVW")
}

test fail_tranche_name_too_long() fail {
  named_launch("ABCDEFGHIJKLMNOPQRSTUVWX")
}

/// `count` monthly-ish tranches (30 days apart) of `amount` for `allocation`.
fn tranche_series(allocation: Allocation, count: Int) -> List<Allocation> {
  if count == 0 {
    []
  } else {
    let end = allocation.end_time + ( count - 1 ) * 30 * 86_400_000
    [
      Allocation { ..allocation, start_time: end - 1, end_time: end },
      ..tranche_series(allocation, count - 1)
    ]
  }
}

test twelve_tranches_and_a_team_lock_succeed() {
  // Cost check: a team lock plus 12 tranches of 10_000 for the investors.
  let tranches = tranche_series(
    Allocation { ..investors(), amount: 10_000 },
    12,
  )
  let c = config_with([team(), ..tranches])
  let mint = list.foldl(
    tranches,
    from_asset(test_policy_id, token, supply),
    fn(a, m) {
      add(m, test_policy_id, tranche_name(token, a.end_time), a.amount)
    },
  )
  run(
    c,
    Transaction {
      ..tradable_tx(),
      outputs: list.concat(
        [fee_output(test_launch_fee), lock_of(c, team())],
        list.concat(
          list.map(tranches, fn(a) { lock_of(c, a) }),
          list.map(tranches, delivery_of),
        ),
      ),
      mint,
    },
  )
}
