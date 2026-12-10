# Unrugged Launch

Launch a Cardano token whose team and advisor allocations are locked in vesting **at mint**, and give every holder a page that proves it.

Most rugs need no exploit: the team holds a large unlocked allocation and sells it. "Vesting" is usually a promise, or a lock created after launch that buyers have to trust was made. Unrugged Launch closes that gap:

- **The lock is part of the mint.** Our `launch_token` minting policy refuses to mint unless every allocation goes, in the same transaction, to IOG's ContractsLibrary linear vesting contract with exactly the agreed beneficiary, amount and schedule. There is never a moment when those tokens sit unlocked.
- **The policy id commits to the terms.** The policy is parameterised by the full launch config (supply, allocations, schedules, seed UTxO), so a token's policy id is a hash of its own vesting terms. The terms are published in the launch transaction's metadata and the trust page recomputes the policy id from them. If they don't match, the page says "Not launched with Unrugged".
- **One-shot.** The policy needs a specific seed UTxO spent, so no more of the token can ever be minted.
- **On-chain launch fee.** The fee is read from a ContractsLibrary Settings instance, so its admin can change it (with a delay) without redeploying anything.

### The three pages

| Page | What it does |
| --- | --- |
| `/launch` | Wizard: ticker, supply, up to 4 allocations with cliff and vesting period. Builds one transaction that mints, pays the fee and locks everything. |
| `/token/[policyId]` | Read-only trust page: % of supply locked, each allocation's schedule and what is claimable, who can move what and when, and a **Verified lock** badge when at least 50% is locked for at least 180 days (thresholds configurable). |
| `/claim` | Beneficiaries claim what has vested. A "try to withdraw everything now" button builds the early withdrawal and shows the vesting contract rejecting it. |

## Deployed on preprod

<!-- DEPLOYMENTS:START -->
| What | Id | Address |
| --- | --- | --- |
| Settings (contracts-library, typed) | policy `4817e358738348976c2820c070827d6de535f580023368b745d55acb` | [`addr_test1wpyp0c6cwwp539mv9qsvquyz04k72d04sqprx69hgh244jcrny6g0`](https://preprod.cexplorer.io/address/addr_test1wpyp0c6cwwp539mv9qsvquyz04k72d04sqprx69hgh244jcrny6g0) |
| Linear vesting (contracts-library) | script hash `22de5b9b3db7c2e9f7cef943d5c8a6e667193114328c9676276a8bb1` | [`addr_test1wq3dukum8kmu960hemu584wg5mnxwxf3zsege9nkya4ghvg0mmkaq`](https://preprod.cexplorer.io/address/addr_test1wq3dukum8kmu960hemu584wg5mnxwxf3zsege9nkya4ghvg0mmkaq) |
| `launch_token`: $STEADY, long schedule (badge) | policy [`8dec00869bb309abe64c62726977a47f9a8d61216134d405ce545ef8`](https://preprod.cexplorer.io/policy/8dec00869bb309abe64c62726977a47f9a8d61216134d405ce545ef8) | launch tx [`070e6f76ef741ecd…`](https://preprod.cexplorer.io/tx/070e6f76ef741ecd30cf7c35b1b2cf8ff2fb85906422ead584a6cb0e3ab22492) |
| `launch_token`: $QUICK, short schedule (claim demo) | policy [`4daed914ac8c5f4d7dc37b8aa7416dde2e01d70d1dfe1c5eef1b4c08`](https://preprod.cexplorer.io/policy/4daed914ac8c5f4d7dc37b8aa7416dde2e01d70d1dfe1c5eef1b4c08) | launch tx [`78acaa0620e6fefc…`](https://preprod.cexplorer.io/tx/78acaa0620e6fefc1ad9c072a83549fc7b9470917fd30bd24fbcd6c2750977f2) |

Deployed 2026-12-10T15:32:01.679Z on preprod.
<!-- DEPLOYMENTS:END -->

## Run it

Requirements: [just](https://github.com/casey/just), Node 20+, [Aiken](https://aiken-lang.org) v1.1.x, and for the devnet tests [Yaci DevKit](https://github.com/bloxbean/yaci-devkit) (`npm i -g @bloxbean/yaci-devkit`) with Docker.

```bash
just build       # Aiken validators and blueprint, then the off-chain library
just test        # Aiken tests, off-chain unit tests, and the devnet end-to-end suite
```

### Frontend against preprod

```bash
cp app/.env.example app/.env.local   # then set BLOCKFROST_PROJECT_ID (a preprod project id)
just frontend                         # http://localhost:3000
```

Connect a CIP-30 wallet (Lace, Eternl, …) set to preprod. The Blockfrost key is used only on the server; the browser only asks its wallet to sign.

### Deploy to preprod yourself

Put a throwaway, funded preprod wallet and a Blockfrost id in `off-chain/.env.local` (gitignored):

```
BLOCKFROST_PROJECT_ID=preprod...
MNEMONIC="word1 word2 ... word24"
```

then `just deploy`. It launches the Settings instance (100 ADA fee) and two demo tokens, and writes the table above and `app/src/config/deployments.json`.

## How it works

One transaction:

- **spends** the seed UTxO and the creator's ADA, with the Settings UTxO as a reference input;
- **mints** the whole supply under policy `P = hash(launch_token(terms))`;
- **pays** each allocation to the vesting script with its schedule as inline datum, the launch fee to the Settings fee key, and the unlocked remainder to the creator;
- **publishes** the terms in metadata label 7414.

`launch_token` (`on-chain/validators/launch.ak`) checks, on mint:

1. the seed UTxO is spent (one-shot);
2. exactly `supply` of exactly one asset name is minted;
3. the Settings datum is read from a reference input and the fee is paid to its fee key;
4. the transaction's validity ends before every allocation's start, so nothing is already vesting;
5. every allocation is well formed (start < end < recovery, positive amount, sum ≤ supply);
6. each allocation has its **own** output at the vesting script with the exact inline datum and exactly `amount` of the token and nothing else. Each matched output is removed before the next is checked, so one output cannot satisfy two allocations.

Burning is always allowed (negative quantities only). Claims and recovery after launch are enforced by the ContractsLibrary vesting validator itself, unchanged.

A recovery time (default one year after the schedule ends) lets the launch creator reclaim whatever a beneficiary never claimed. That is the library's design, and the trust page states it plainly.

## Repository

```
on-chain/      Aiken: launch_token policy (validators/launch.ak), Settings datum type, 26 tests
off-chain/     TypeScript (MeshJS 2): launch/claim/cancel builders, schedule maths, CLI,
               deploy script, unit tests and the devnet end-to-end suite
app/           Next.js 16: launch wizard, trust page, claim page; server-side tx building
devnet/        Yaci DevKit setup used by the end-to-end tests
blueprint/     CIP-57 blueprint (plutus.json)
spec/          Protocol notes
```

### What we reused and what we wrote

- **Reused, unmodified:** the ContractsLibrary linear vesting and Settings validators ([contracts-library](https://github.com/input-output-hk/contracts-library) v0.2.0, and its MeshJS bindings `@contracts-library/meshjs` 0.2.0); the cardano-init scaffold (Justfiles, devnet wiring).
- **Ours:** the `launch_token` minting policy and its tests, the Settings datum for the launch fee, all transaction builders, the terms-in-metadata scheme and policy id verification, the devnet tests, and the web app.

### Tests

- **Aiken (26):** an honest launch passes; each rule above fails on its own (missing seed, wrong supply, extra asset, fee missing, short or to the wrong key, no or late validity bound, missing lock, wrong datum, wrong amount, extra token in a lock, one output reused for two allocations, bad schedules, over-allocation, minting during burn, …).
- **Off-chain unit:** schedule maths, badge rule, policy id stability, metadata round trip, datum decoding, only committed locks counted, Settings fee encoding.
- **Devnet end to end:** Settings launch; a launch without the fee is rejected; honest launch; early, mid-schedule, wrong-beneficiary and tampered-datum withdrawals rejected by the node; partial and full claims; recovery rejected before its time and for anyone but the locker, then accepted.

## Team

- fozagtx

## Licence

Apache-2.0, same as the libraries it builds on.
