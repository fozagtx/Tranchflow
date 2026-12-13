# Tranchflow

**Launch a Cardano token with the team and backers locked, and let backers sell their share before it unlocks.**

Backers get one date token (like `STEADY.20270601`) per locked token, and whoever holds it on the unlock day swaps it 1:1 for the real one. A share marked as the team's can never be sold early. Tranchflow also does plain token locks, vesting and airdrops for any native token. Everything is held by IOG's ContractsLibrary vesting contract, and every lock has a public proof page.

Tranchflow brings Streamflow-style token distribution to Cardano. A team can lock liquidity until a date, vest a team or investors with a cliff and a linear release, airdrop to a list of wallets, or mint a new token whose team allocation is locked in the same transaction. Holders open any token by its policy id and see every lock on it, read straight from the chain.

Live on preprod: **https://tranchflow.vercel.app**

## Why

Most rugs need no exploit: the team holds a large unlocked allocation and sells it. "Vested" is usually a promise in a spreadsheet, or a lock created after launch that buyers have to trust was made. Tranchflow puts the tokens in a contract that releases them only on schedule, and makes every lock checkable by anyone.

## Products

| Page | What it does |
| --- | --- |
| `/dashboard` | Your wallet: what is locked for you, what you locked for others, what you can claim now. Shows live locks before you connect. |
| `/lock` | **Token lock.** Lock any native token (a dev wallet, the treasury, LP tokens) until a date. |
| `/vesting` | **Vesting.** Cliff then linear release, up to 30 recipients per transaction, each with a label. |
| `/airdrop` | **Airdrop.** Paste `address, amount` lines. Instant or vested claims, sent in batches of 30. |
| `/launch` | **Mint with locks.** Mint a new token with team and advisor allocations locked in the same transaction. Non-team allocations can be made tradable. |
| `/launches` | **Tokens.** Every token minted here and every token with tokens in a Tranchflow lock. |
| `/token/[policyId]` | **Token dashboard.** Every lock on a token from any locker: recipient, schedule, remaining, claimable, and a proof link and transaction per lock. Launches also get a verified-terms check, a badge, and redemption of any tradable tranche tokens. |
| `/claim` | **Claim portal.** Recipients claim what has vested; a "withdraw everything now" button shows the contract refusing an early withdrawal. |

The rules every lock follows, enforced by the ContractsLibrary vesting validator:

- Nothing can be claimed before its schedule allows, by anyone, including the locker and Tranchflow.
- Only the named recipient can claim, and only what has vested.
- A year after a schedule ends (configurable per lock), the wallet that created it can recover what was never claimed. Each lock shows that date. Tradable allocations are the exception: nobody can recover them.
- Each lock holds 2 ADA alongside the tokens, returned on its final claim.

## Deployed on preprod

<!-- DEPLOYMENTS:START -->
| What | Id | Address |
| --- | --- | --- |
| Settings (contracts-library, typed) | policy `4817e358738348976c2820c070827d6de535f580023368b745d55acb` | [`addr_test1wpyp0c6cwwp539mv9qsvquyz04k72d04sqprx69hgh244jcrny6g0`](https://preprod.cexplorer.io/address/addr_test1wpyp0c6cwwp539mv9qsvquyz04k72d04sqprx69hgh244jcrny6g0) |
| Linear vesting (contracts-library) | script hash `22de5b9b3db7c2e9f7cef943d5c8a6e667193114328c9676276a8bb1` | [`addr_test1wq3dukum8kmu960hemu584wg5mnxwxf3zsege9nkya4ghvg0mmkaq`](https://preprod.cexplorer.io/address/addr_test1wq3dukum8kmu960hemu584wg5mnxwxf3zsege9nkya4ghvg0mmkaq) |
| `launch_token`: $STEADY, long schedule (badge) | policy [`de859d63e3253b3d48f385085379441f9b5cc502a1d4d7d0cea8785a`](https://preprod.cexplorer.io/policy/de859d63e3253b3d48f385085379441f9b5cc502a1d4d7d0cea8785a) | launch tx [`c51717e1ed88e15b…`](https://preprod.cexplorer.io/tx/c51717e1ed88e15bf9db279f4858f9a68d9561bb188fa700df25660d63682622) |
| `launch_token`: $QUICK, short schedule (claim demo) | policy [`4d786263e66b47c98099aa77145403b1b4c3753b207f2f99ec0d9886`](https://preprod.cexplorer.io/policy/4d786263e66b47c98099aa77145403b1b4c3753b207f2f99ec0d9886) | launch tx [`260872767cceccf5…`](https://preprod.cexplorer.io/tx/260872767cceccf5f4b36b1f22326e4f8520bc3ea5611f27107963dd499aa0e5) |

Deployed 2026-12-13T17:12:09.390Z on preprod.
<!-- DEPLOYMENTS:END -->

The tranche redeem script `ae67a79c70fa880056a4fc73aae9c2e6e70450d50421674a688cc818` is [registered on preprod](https://preprod.cexplorer.io/tx/51174c8eb3a7c005dd799faf7546c0713bf42c4352fb9874edfe5b4f9d1d56f5), so tradable allocations can be redeemed. Tokens launched before 13 December 2026 used the previous version of `launch_token` and still verify.

## Run it

Requirements: [just](https://github.com/casey/just), Node 22+, [Aiken](https://aiken-lang.org) v1.1.x, and for the end-to-end tests [Yaci DevKit](https://github.com/bloxbean/yaci-devkit) (`npm i -g @bloxbean/yaci-devkit`) with Docker.

```bash
just build       # Aiken validators and blueprint, then the off-chain library
just test        # Aiken tests, off-chain unit tests, and the devnet end-to-end suite
```

### Frontend against preprod

```bash
cp app/.env.example app/.env.local
just frontend                         # http://localhost:3000
```

With nothing set, the app reads preprod through [Koios](https://koios.rest)'s free public tier, which needs no key. To use your own provider key, set `KOIOS_API_KEY` (a Koios key) or `BLOCKFROST_PROJECT_ID` (a Blockfrost preprod project id) in `app/.env.local`. Keys stay on the server; the browser only asks the connected wallet to sign.

Connect a CIP-30 wallet (Lace, Eternl, VESPR, Yoroi, Typhon, Begin, NuFi or GeroWallet) set to preprod, with test ADA from the [preprod faucet](https://docs.cardano.org/cardano-testnets/tools/faucet).

### Deploy to preprod yourself

Put a throwaway, funded preprod wallet in `off-chain/.env.local` (gitignored):

```
MNEMONIC="word1 word2 ... word24"
```

then `just deploy`. It launches the Settings instance (100 ADA launch fee) and two demo tokens, and writes the table above, `deployments/preprod.json` and `app/src/config/deployments.json`. It reads the chain through Koios unless `KOIOS_API_KEY`, `BLOCKFROST_PROJECT_ID` or `DEMETER_API_KEY` is set. On a network where the redeem script is not registered yet, also run `npx tsx src/cli.ts register-redeem` once from `off-chain/`.

## How it works

### Locks, vesting and airdrops on any token

`buildLocks` (`off-chain/src/locks.ts`) builds one transaction with up to 30 vesting UTxOs at the ContractsLibrary linear vesting script. Each one carries its own inline datum: beneficiary key, locker key (the connected wallet), the token and amount, start, end and recovery time. A date lock is a schedule one millisecond long that ends on the unlock date; vesting is a cliff then linear release. The transaction also publishes a lock record in metadata label 7415 (`{v, kind, name, unit, count}`), which the token dashboard uses for names. Longer recipient lists are sent as several transactions, each signed and confirmed before the next.

### Minting with locked allocations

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

### Tradable tranche tokens

A launch allocation can be marked **tradable** (never a team one). It is locked as monthly date locks behind a small redeem script, and the beneficiary gets one fungible native token per locked token per unlock day, named like `STEADY.20270601`. Those tokens trade like any other. From the unlock day, whoever holds them burns them 1:1 for the real tokens; the redeem script (`on-chain/validators/redeem.ak`) makes every real token that leaves a tradable lock burn one tranche token of its own day. No NFTs, and the ContractsLibrary vesting validator is used unchanged. Full rules: [`spec/tranches.md`](spec/tranches.md). The redeem script needs a one-time stake registration per network: `npx tsx src/cli.ts register-redeem`.

### Reading the chain

Every figure in the app is read from the chain on the server. `off-chain/src/koios.ts` extends MeshJS's `KoiosProvider` and answers the few indexer lookups the app makes (latest block, transaction info and metadata, asset info) from Koios endpoints, so the same code runs on Koios, Blockfrost or a local Yaci devnet.

Koios's free tier limits bursts of requests, so pages share their reads for a few seconds, send at most five record lookups at a time per server instance, and retry when the indexer is busy. Transactions are always built from fresh data.

## Repository

```
on-chain/      Aiken: launch_token policy (validators/launch.ak), tranche_redeem script
               (validators/redeem.ak), Settings datum type, tests
off-chain/     TypeScript (MeshJS 2): lock, vesting, airdrop, launch, claim and cancel builders,
               schedule maths, Koios provider, CLI, deploy script, unit and devnet tests
app/           Next.js 16: landing, dashboard, lock/vesting/airdrop/mint forms, token
               dashboard, claim portal; server-side transaction building
devnet/        Yaci DevKit setup used by the end-to-end tests
blueprint/     CIP-57 blueprint (plutus.json)
deployments/   Where the preprod deployment lives
spec/          Protocol notes
```

### What we reused and what we wrote

- **Reused, unmodified:** the ContractsLibrary linear vesting and Settings validators ([contracts-library](https://github.com/input-output-hk/contracts-library) v0.2.0, and its MeshJS bindings `@contracts-library/meshjs` 0.2.0); the cardano-init scaffold (Justfiles, devnet wiring).
- **Ours:** the `launch_token` minting policy and the `tranche_redeem` script with their tests, the Settings datum for the launch fee, all transaction builders (locks, vesting, airdrops, launches, claims), the terms-in-metadata scheme and policy id verification, the lock records, the Koios provider, the tests, and the web app.
- **Design:** the web app follows the author's own [Punnet](https://github.com/fozagtx/punnet). Its hero panels and product cards are modelled on [VengeanceUI](https://github.com/Ashutoshx7/VengeanceUI) (MIT).

### Tests

- **Aiken (69):** an honest launch passes; each rule above fails on its own (missing seed, wrong supply, extra asset, fee missing, short or to the wrong key, no or late validity bound, missing lock, wrong datum, wrong amount, extra token in a lock, one output reused for two allocations, bad schedules, over-allocation, minting during burn, …). For tranche tokens: redeeming without the exact burn, with another day's token or into the wrong place fails, and one burn cannot cover two locks.
- **Off-chain unit (46):** schedule maths, badge rule, policy id stability, metadata round trip, datum decoding, Settings fee encoding; lock schedules (a date lock releases nothing before its date and everything at it; cliff then linear), lock validation, datums, batching, lock records and recipient CSV parsing; the Koios translation of each indexer lookup.
- **Devnet end to end:** Settings launch; a launch without the fee is rejected; honest launch; early, mid-schedule, wrong-beneficiary and tampered-datum withdrawals rejected by the node; partial and full claims; recovery rejected before its time and for anyone but the locker, then accepted; and locks on an existing token: one transaction locks a date lock and a vesting schedule for a recipient, each with its exact datum and the 7415 record (policy and asset name stored separately, so every metadata string fits in 64 bytes), an early withdrawal is rejected, and after the unlock date the recipient claims it in full.

## Team

- fozagtx

## Licence

Apache-2.0, same as the libraries it builds on.
