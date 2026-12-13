# How Tranchflow works

## Locks, vesting and airdrops on any token

`buildLocks` (`off-chain/src/locks.ts`) builds one transaction with up to 30 vesting UTxOs at the ContractsLibrary linear vesting script. Each one carries its own inline datum: beneficiary key, locker key (the connected wallet), the token and amount, start, end and recovery time. A date lock is a schedule one millisecond long that ends on the unlock date; vesting is a cliff then linear release. The transaction also publishes a lock record in metadata label 7415 (`{v, kind, name, unit, count}`), which the token dashboard uses for names. Longer recipient lists are sent as several transactions, each signed and confirmed before the next.

## Minting with locked allocations

One transaction:

- **spends** a seed UTxO and the creator's ADA, with the Settings UTxO as a reference input;
- **mints** the whole supply under policy `P = hash(launch_token(terms))`;
- **pays** each allocation to the vesting script with its schedule as inline datum, the launch fee to the Settings fee key, and the unlocked remainder to the creator;
- **publishes** the terms in metadata label 7414.

`launch_token` (`on-chain/validators/launch.ak`) checks, on mint:

1. the seed UTxO is spent (one-shot: no more can ever be minted);
2. exactly `supply` of the token is minted, plus the matching tranche tokens for any tradable allocation, and nothing else;
3. the Settings datum is read from a reference input and the fee is paid to its fee key;
4. the transaction's validity ends before every allocation's start, so nothing is already vesting;
5. every allocation is well formed (start < end < recovery, positive amount, sum ≤ supply);
6. each allocation has its **own** output at the vesting script with the exact inline datum and exactly `amount` of the token and nothing else. Each matched output is removed before the next is checked, so one output cannot satisfy two allocations.

Because the policy is parameterised by the full terms, a token's policy id is a hash of its own vesting terms. The token page recomputes the policy id from the published terms; if they don't match, it says so. Burning is always allowed. Claims and recovery are enforced by the ContractsLibrary vesting validator itself, unchanged.

## Tradable tranche tokens

A launch allocation can be marked **tradable** (never a team one). It is locked as monthly date locks behind a small redeem script, and the beneficiary gets one fungible native token per locked token per unlock day, named like `ALDER.20270601`. Those tokens trade like any other. From the unlock day, whoever holds them burns them 1:1 for the real tokens; the redeem script (`on-chain/validators/redeem.ak`) makes every real token that leaves a tradable lock burn one tranche token of its own day. No NFTs, and the ContractsLibrary vesting validator is used unchanged. Full rules: [`spec/tranches.md`](../spec/tranches.md). The redeem script needs a one-time stake registration per network: `npx tsx src/cli.ts register-redeem`.

## Reading the chain

Every figure in the app is read from the chain on the server. `off-chain/src/koios.ts` extends MeshJS's `KoiosProvider` and answers the few indexer lookups the app makes (latest block, transaction info and metadata, asset info) from Koios endpoints, so the same code runs on Koios, Blockfrost or a local Yaci devnet.

Koios's free tier limits bursts of requests, so pages share their reads for a few seconds, send at most five record lookups at a time per server instance, and retry when the indexer is busy. Transactions are always built from fresh data.
