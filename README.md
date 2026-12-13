<div align="center">

<img src="app/src/app/icon.svg" alt="" width="72" />

# Tranchflow

**Token launches buyers can trust.**

Lock the team's tokens the moment you launch on Cardano. Early backers can still sell their position, and anyone can check every unlock date.

[Open the app](https://tranchflow.vercel.app) · [How it works](docs/how-it-works.md) · [Contract rules](docs/tranches.md) · [Development](docs/development.md)

</div>

![The Tranchflow home page](docs/images/home.png)

## The problem

Token launches force a bad choice.

**Leave allocations unlocked**, and the team can sell into its own buyers. No exploit is needed. "Vested" is often a line in a spreadsheet that nobody can check.

**Lock everything**, and early backers are stuck for months or years with no way out. So they ask for bigger discounts, or make private side deals that buyers never see.

## The solution

Tranchflow separates the lock from the position.

The tokens go into a contract the moment they are minted, and stay there until their date. For each locked token, the backer receives a **tranche token** such as `ALDER.20270601`. It is an ordinary Cardano token that can be held, sent or sold. On its date, whoever holds it swaps it one for one for the real token.

```text
  MINT                    HOLD OR SELL              UNLOCK DAY

  1,000 ALDER       -->   real tokens stay    -->   1,000 ALDER
  locked to 1 June        locked                    released
       |                                                 ^
       v                                                 |
  1,000 ALDER.20270601   backer --> buyer    -->   burned 1:1
  sent to the backer
```

Buyers know the supply cannot arrive early. Backers have a way out. The team has neither shortcut: the contract refuses to make a share marked as the team's sellable.

| | Promise to vest | Ordinary lock | Tranchflow |
| --- | :---: | :---: | :---: |
| Supply cannot arrive early | No | Yes | **Yes** |
| Locked from the first second | No | Depends | **Yes** |
| Backers can sell before the unlock | Yes | No | **Yes** |
| Team share cannot be sold early | No | Depends | **Yes** |
| Anyone can verify it on chain | No | Depends | **Yes** |

## The product

### Launch with the lock built in

One transaction mints the whole supply, locks each allocation and delivers the tranche tokens. If any lock is missing or altered, the mint itself fails. Each backer's share can be made sellable with one tick.

<img src="docs/images/tradable.png" alt="An advisor allocation with tradable tranche tokens switched on" width="720" />

### Prove it to every buyer

Every token gets a public page showing what is locked, for whom and until when. A token's ID is computed from its lock terms, so the terms on the page cannot be changed after launch without the check failing.

![The public page of a launched token](docs/images/token.png)

### Swap on the day

From the unlock date, any holder swaps tranche tokens for the real ones. Every real token that leaves burns one tranche token of that exact day, so a claim can never outnumber the tokens behind it.

<img src="docs/images/swap.png" alt="Tranche tokens being swapped for the real tokens on the unlock day" width="560" />

### Run the rest of distribution

The same app works for tokens that already exist: **lock** a treasury or liquidity until a date, **vest** a team or investors over time, or **airdrop** to a list of wallets. Recipients claim from one place.

![The Tranchflow dashboard](docs/images/dashboard.png)

## Who it is for

- **Founders** who want buyers to trust a launch without asking for trust.
- **Early backers** who accept a lock but need a way out.
- **Buyers** who want to check supply themselves, or buy a future unlock directly.
- **Communities** that need to pay contributors and run airdrops on a schedule.

## Business model

Each launch pays a fee, currently 100 ADA on the test network, enforced by the minting contract. Locks, vesting and airdrops carry no Tranchflow fee and bring projects and their holders into the product.

## Security

- **No custody.** A contract holds the tokens. Tranchflow has no key that can move them.
- **Proven base.** Locks use the linear vesting contract from Input Output's [ContractsLibrary](https://github.com/input-output-hk/contracts-library), unmodified.
- **Tested against attack.** 69 contract tests and 46 application tests cover early withdrawals, forged terms, missing fees, reused outputs and swaps with the wrong day's token.
- **Not yet audited.** Tranchflow and the ContractsLibrary release it uses are pre-audit, and run on the test network only.

## Status

Tranchflow is live on Cardano preprod, with the contracts, app and public token pages all working from chain data. [Open the app](https://tranchflow.vercel.app) with any major Cardano wallet set to preprod.

**Next:** an independent audit, names and artwork for tranche tokens inside wallets, then mainnet.

### Contracts

<!-- DEPLOYMENTS:START -->
| What | Id | Address |
| --- | --- | --- |
| Settings (contracts-library, typed) | policy `4817e358738348976c2820c070827d6de535f580023368b745d55acb` | [`addr_test1wpyp0c6cwwp539mv9qsvquyz04k72d04sqprx69hgh244jcrny6g0`](https://preprod.cexplorer.io/address/addr_test1wpyp0c6cwwp539mv9qsvquyz04k72d04sqprx69hgh244jcrny6g0) |
| Linear vesting (contracts-library) | script hash `22de5b9b3db7c2e9f7cef943d5c8a6e667193114328c9676276a8bb1` | [`addr_test1wq3dukum8kmu960hemu584wg5mnxwxf3zsege9nkya4ghvg0mmkaq`](https://preprod.cexplorer.io/address/addr_test1wq3dukum8kmu960hemu584wg5mnxwxf3zsege9nkya4ghvg0mmkaq) |
| `launch_token`: $ALDER, team vesting, backers can sell early | policy [`ef5631b1b4375d44866416f69f60c10dfca8dd825d134a762546a3ba`](https://preprod.cexplorer.io/policy/ef5631b1b4375d44866416f69f60c10dfca8dd825d134a762546a3ba) | launch tx [`ced566603a9efe90…`](https://preprod.cexplorer.io/tx/ced566603a9efe901f36b9f7b0c68286625f9e7ebab9c539df21e7f323059800) |
| `launch_token`: $KESTREL, team and treasury vesting | policy [`ed1fc84b18d09c40f5dec996feca919ee51c4dc3d90c001b4f305fe8`](https://preprod.cexplorer.io/policy/ed1fc84b18d09c40f5dec996feca919ee51c4dc3d90c001b4f305fe8) | launch tx [`bca7aca3a1b66d69…`](https://preprod.cexplorer.io/tx/bca7aca3a1b66d693567e7fb0ac644aeb28dd2246771dfa6b6b2b35abcbca56f) |

Deployed 2026-12-13T17:48:11.131Z on preprod.
<!-- DEPLOYMENTS:END -->

The tranche swap contract `ae67a79c70fa880056a4fc73aae9c2e6e70450d50421674a688cc818` is [registered and ready](https://preprod.cexplorer.io/tx/51174c8eb3a7c005dd799faf7546c0713bf42c4352fb9874edfe5b4f9d1d56f5).

## Built with

Aiken and Plutus V3 for the contracts, MeshJS for transactions, Next.js for the app, and Input Output's ContractsLibrary for vesting and settings.

```bash
just build      # contracts and libraries
just test       # full test suite
just frontend   # the app, at http://localhost:3000
```

Requirements, configuration and deployment are in the [development guide](docs/development.md).

## License

Apache-2.0

## Team

**Last Call**
