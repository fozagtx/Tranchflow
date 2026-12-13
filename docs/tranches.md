# Tradable tranche tokens

A launch allocation can be made **tradable**. Its tokens stay locked in the
ContractsLibrary vesting contract exactly as before, but the beneficiary
receives, at mint, one fungible **tranche token** per locked token for each
unlock day. A tranche token is an ordinary Cardano native asset: it can be held,
sent, listed on a DEX or used as collateral, with no NFT and no voting. From its
unlock day, whoever holds it can burn it 1:1 for the real tokens locked behind
it.

Team allocations can never be tradable.

## Actors

- **Creator**: mints the token with `launch_token` and signs the launch.
- **Beneficiary**: a payment key named on a tradable allocation. Receives the
  tranche tokens at mint.
- **Holder**: anyone holding tranche tokens later (the beneficiary or a buyer).

## Assets

- **Token**: `policy . token_name`, the launch's own token. Unchanged.
- **Tranche token**: `policy . token_name ++ "." ++ YYYYMMDD`, minted under the
  same one-shot launch policy, where `YYYYMMDD` is the UTC date the tranche
  unlocks. Example: `STEADY.20270601`. Tranches of different allocations that
  unlock on the same day share one tranche token, so it is fungible across
  them. Because the date takes 9 bytes and asset names are at most 32,
  `token_name` is at most 23 bytes when a launch has tradable allocations.

## Schedule

A tradable allocation is split into monthly tranches (at most 12 per launch).
Each tranche is a **date lock opening at 00:00 UTC**: `end_time` is a multiple
of 86 400 000 ms and `start_time = end_time - 1`. The first tranche opens at
the first midnight after the cliff; then one per calendar month. The amount is
split evenly, the last tranche taking the remainder.

The date lock is what makes tranche tokens fungible and simple: a tranche
releases nothing before its day and everything on it, so a holder never has to
know how much of a linear schedule has vested.

## Validators

### `launch_token(config)` (changed)

`LaunchConfig` gains `redeem_hash` (after `vesting_hash`); each `Allocation`
gains `team: Bool` and `tradable: Bool`. On `Launch`, in addition to the
existing rules:

1. An allocation with `team && tradable` fails.
2. A tradable allocation must have a tranche schedule (above), and the token
   name must leave room for the date (`len(token_name) + 9 <= 32`).
3. A tradable allocation's lock datum names `Script(redeem_hash)` as both
   **beneficiary** and **locker**. Nobody's key can claim or recover it.
4. The mint must equal exactly `supply` of the token **plus**, for each tradable
   allocation, `amount` of its tranche token. Nothing else under the policy.
5. Each tradable allocation's tranche tokens are paid to its beneficiary's key
   in their **own** output (exactly `amount` of that tranche token). Matched
   outputs are removed before the next is checked, so one output cannot serve
   two allocations.

`Burn` is unchanged: anything may be burned, nothing minted.

Launches made before this change (no `redeem_hash`, no flags) were minted under
the previous compiled policy. The off-chain code keeps that compiled code
(`off-chain/src/legacy-launch-v1.ts`) so their policy ids still verify.

### `tranche_redeem(vesting_hash)` (new)

A withdraw-0 script. The ContractsLibrary vesting validator accepts a script
credential as beneficiary or locker when a withdrawal from that credential is
in the transaction, so this script runs whenever a tradable lock is touched.

**Withdraw**: collect the transaction's inputs at `Script(vesting_hash)` whose
inline datum decodes as a `VestingDatum` with this script as beneficiary or
locker. Each must vest one asset and have a tranche schedule. For each:

- `taken[tranche token] += amount of the real token in the input`;
- `returned[tranche token] += amount of the real token in outputs at
  Script(vesting_hash) with exactly the same datum as a spent tradable input`.

Then for every tranche token, `mint(tranche token) == -(taken - returned)`.

So every real token that leaves a tradable lock burns one tranche token of
**its own day**, whether it leaves by claim or by recovery. The vesting
validator separately refuses any claim before the unlock day.

**Publish**: only `RegisterCredential` (one-time stake registration so zero
withdrawals are valid). Unregistering and delegating fail.

## Transactions

- **Register** (once per network): register the redeem script's stake
  credential; pays the ledger deposit, which stays locked.
- **Launch**: as before, plus the tranche tokens minted and delivered.
- **Redeem**: spend one or more tranche locks of one day with the vesting
  `Claim` redeemer; put any remainder back under the same datum; burn the
  tranche tokens with the launch policy's `Burn`; withdraw 0 from the redeem
  script; validity from the unlock day.

## Invariants

1. Tranche tokens outstanding for a day equal the real tokens still locked in
   that day's tradable locks.
2. No real token leaves a tradable lock without burning one tranche token of
   that lock's day.
3. Nothing leaves a tradable lock before its day (vesting validator).
4. A team allocation is always a key lock; it can never have tranche tokens.
   (The team flag is declared by the creator and committed in the policy id.)
5. The creator cannot recover tradable locks: their locker is the redeem
   script, which demands the burn.

## Known limits

- Unredeemed tranche tokens keep their locks forever; there is no recovery.
- Real tokens anyone else locks at the vesting address under a tradable datum
  are redeemable with tranche tokens too. That only adds backing.
- Tranche tokens have no CIP-25 or CIP-68 metadata yet; wallets show the raw
  asset name.
- The badge still counts tradable allocations as locked supply: the real
  tokens cannot reach the market before their day, but the claim on them can.
