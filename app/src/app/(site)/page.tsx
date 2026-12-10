import Link from "next/link";

import { AuroraHero } from "@/components/AuroraHero";
import { Mark } from "@/components/Mark";
import { NotchNavbar } from "@/components/NotchNavbar";
import { RevealObserver } from "@/components/Reveal";
import { amount, date, short } from "@/lib/format";
import { catalog } from "@/lib/server";
import type { LaunchView } from "@/lib/types";

export const dynamic = "force-dynamic";

const bps = (part: string, whole: string) => (BigInt(whole) === 0n ? 0 : Number((BigInt(part) * 10000n) / BigInt(whole)));
const pct = (b: number) => `${(b / 100).toFixed(b % 100 ? 1 : 0)}%`;

function trustHref(l: LaunchView) {
  return `/token/${l.policyId}${process.env.INDEXER_URL ? `?tx=${l.launchTx}` : ""}`;
}

function HeroSheet({ launch }: { launch: LaunchView | undefined }) {
  if (!launch) {
    return (
      <div className="lp-sheet">
        <div className="lp-sheet-head">
          <span className="lp-sheet-pair">Latest launch</span>
          <span className="lp-pill">waiting</span>
        </div>
        <p className="lp-sub" style={{ margin: "18px 0 6px", fontSize: 14 }}>
          No launch on this network yet. The first one appears here, read straight from the chain.
        </p>
      </div>
    );
  }
  const free = BigInt(launch.supply) - BigInt(launch.totals.committed);
  return (
    <div className="lp-sheet">
      <div className="lp-sheet-head">
        <span className="lp-sheet-pair">
          <Link href={trustHref(launch)}>${launch.ticker}</Link> · {amount(launch.supply)} supply
        </span>
        <span className="lp-pill lp-pill--good">Locked at mint</span>
      </div>
      {launch.allocations.map((a) => (
        <div className="lp-source" key={a.index}>
          <div>
            <div className="lp-source-name">
              <span className="lp-dot lp-dot--lock" />
              {a.label}
            </div>
            <div className="lp-source-meta">
              {launch.now < a.startTime ? `cliff until ${date(a.startTime).split(",")[0]}` : "vesting"} · fully vested{" "}
              {date(a.endTime).split(",")[0]}
            </div>
          </div>
          <div className="lp-source-figure">
            {pct(bps(a.amount, launch.supply))}
            <small>{amount(a.locked)} locked</small>
          </div>
        </div>
      ))}
      <div className="lp-source">
        <div>
          <div className="lp-source-name">
            <span className="lp-dot lp-dot--free" />
            Never locked
          </div>
          <div className="lp-source-meta">free float + liquidity</div>
        </div>
        <div className="lp-source-figure">
          {pct(bps(free.toString(), launch.supply))}
          <small>{amount(free)}</small>
        </div>
      </div>
      <div className="lp-sheet-foot">
        <span>policy {short(launch.policyId, 6)}</span>
        <span className="lp-good">✓ terms hash to the policy id</span>
      </div>
    </div>
  );
}

function LaunchTicker({ launches }: { launches: LaunchView[] }) {
  if (launches.length === 0) return <div className="lp-ticker" aria-hidden />;
  const items = (copy: number) =>
    launches.map((l) => (
      <Link key={`${copy}-${l.policyId}`} href={trustHref(l)} className="lp-tick">
        <span className="lp-ava">{l.ticker.slice(0, 2)}</span>
        <b>${l.ticker}</b>
        <span>{pct(bps(l.totals.locked, l.supply))} locked</span>
      </Link>
    ));
  // Repeat short lists so the marquee always fills the strip.
  const copies = Math.max(2, Math.ceil(12 / launches.length) * 2);
  return (
    <div className="lp-ticker" role="region" aria-label="Launches, read from the chain">
      <span className="lp-ticker-tag">
        <span className="lp-ticker-dot" aria-hidden />
        Live
      </span>
      <div className="lp-ticker-track">
        <div className="lp-ticker-run">{Array.from({ length: copies }, (_, i) => items(i))}</div>
      </div>
    </div>
  );
}

export default async function LandingPage() {
  const launches = await catalog().catch(() => [] as LaunchView[]);

  return (
    <>
      <RevealObserver />
      <NotchNavbar />

      <AuroraHero className="lp-hero" id="top">
        <div className="lp-hero-inner">
          <div className="lp-hero-copy">
            <p className="lp-eyebrow lp-rise">Token operations on Cardano · preprod</p>
            <h1 className="lp-rise d1">
              Release tokens
              <br />
              on schedule.
            </h1>
            <p className="lp-sub lp-rise d2">
              Sluice locks, vests and airdrops Cardano native tokens through IOG&apos;s ContractsLibrary vesting
              contract. Mint a token with the team allocation locked from its first block, and give every holder a page
              that proves it.
            </p>
            <div className="lp-actions lp-rise d3">
              <Link className="lp-btn lp-btn--ink" href="/dashboard">
                Open app
              </Link>
              <Link className="lp-btn lp-btn--outline" href="/launches">
                Browse tokens
              </Link>
            </div>
          </div>

          <HeroSheet launch={launches[0]} />
        </div>
      </AuroraHero>

      <LaunchTicker launches={launches} />

      <section className="lp-wash" id="products">
        <div className="lp-inner lp-reveal">
          <h2>Everything a token needs after mint</h2>
          <p className="lp-lead">
            One contract holds the tokens, the schedule lives in its datum, and only the named wallet can claim what
            has vested. Each product is a different schedule on the same guarantees.
          </p>

          <div className="lp-bento">
            <div className="lp-cell lp-cell--flow">
              <div className="lp-flow">
                <svg viewBox="0 0 400 300" preserveAspectRatio="none" aria-hidden="true">
                  <path className="lp-flow-line" d="M200 150 C 150 150 120 100 55 74" />
                  <path className="lp-flow-line" d="M200 150 C 250 150 280 100 345 74" />
                  <path className="lp-flow-line" d="M200 150 C 150 150 120 200 55 226" />
                  <path className="lp-flow-line" d="M200 150 C 250 150 280 200 345 226" />
                  <path className="lp-flow-hot" d="M200 150 C 150 150 120 100 55 74" />
                  <path className="lp-flow-hot" d="M200 150 C 250 150 280 200 345 226" />
                </svg>
                <div className="lp-hub">
                  <span className="orb">
                    <Mark size={30} />
                  </span>
                  <em>Vesting contract</em>
                </div>
                <div className="lp-node" style={{ left: "4%", top: "12%" }}>
                  <span className="orb">TEAM</span>
                  <em>cliff + linear</em>
                </div>
                <div className="lp-node" style={{ right: "4%", top: "12%" }}>
                  <span className="orb">LP</span>
                  <em>date lock</em>
                </div>
                <div className="lp-node" style={{ left: "4%", bottom: "12%" }}>
                  <span className="orb">SEED</span>
                  <em>investor tranche</em>
                </div>
                <div className="lp-node" style={{ right: "4%", bottom: "12%" }}>
                  <span className="orb">DROP</span>
                  <em>airdrop claims</em>
                </div>
              </div>
            </div>

            <Link href="/launch" className="lp-cell" style={{ textDecoration: "none" }}>
              <div className="big">Token mint</div>
              <p className="small">Mint a token with team and advisor allocations locked in the same transaction.</p>
            </Link>
            <Link href="/lock" className="lp-cell" style={{ textDecoration: "none" }}>
              <div className="big">Token locks</div>
              <p className="small">Lock a dev wallet, treasury or LP tokens until a date. Nothing moves before it.</p>
            </Link>
            <Link href="/vesting" className="lp-cell" style={{ textDecoration: "none" }}>
              <div className="big">Vesting</div>
              <p className="small">Cliff then linear release for a team or investors, up to 30 recipients per transaction.</p>
            </Link>
            <Link href="/airdrop" className="lp-cell" style={{ textDecoration: "none" }}>
              <div className="big">Airdrops</div>
              <p className="small">Paste a list of wallets. Instant or vested claims, sent in batches.</p>
            </Link>
            <Link href="/launches" className="lp-cell" style={{ textDecoration: "none" }}>
              <div className="big">Token dashboard</div>
              <p className="small">Every lock on a token, from anyone, with a proof link for each one.</p>
            </Link>
            <Link href="/claim" className="lp-cell" style={{ textDecoration: "none" }}>
              <div className="big">Claim portal</div>
              <p className="small">Recipients see everything locked for them and claim what has vested.</p>
            </Link>
            <div className="lp-cell">
              <div className="big">No early exits</div>
              <p className="small">The contract rejects any claim beyond the vested amount, from anyone.</p>
            </div>
            <div className="lp-cell">
              <div className="big">Your keys</div>
              <p className="small">Every transaction is built for your wallet to sign. Sluice never holds a key.</p>
            </div>
          </div>
        </div>
      </section>

      <section className="lp-inner lp-reveal" id="how">
        <h2>How a lock works</h2>
        <p className="lp-lead">Three steps, enforced on Cardano rather than by anyone&apos;s word.</p>
        <div className="lp-feats">
          <div className="lp-feat">
            <span className="step">01</span>
            <h3>Pick a token and a schedule</h3>
            <p>
              Any native token in your wallet. Choose an unlock date, or a cliff and a vesting period, and who can
              claim.
            </p>
          </div>
          <div className="lp-feat">
            <span className="step">02</span>
            <h3>Sign one transaction</h3>
            <p>
              The tokens move into IOG&apos;s ContractsLibrary vesting contract with the schedule in its datum. From then
              on the contract alone decides what moves.
            </p>
          </div>
          <div className="lp-feat">
            <span className="step">03</span>
            <h3>Share the proof</h3>
            <p>
              The token&apos;s dashboard lists every lock with its recipient, schedule and what is claimable, each with
              its own link and transaction.
            </p>
          </div>
        </div>
      </section>

      <section className="lp-inner lp-faq lp-reveal" id="faq">
        <h2>FAQs</h2>
        <div className="lp-faq-item">
          <strong>What is Sluice?</strong>
          <span>
            Token operations for Cardano: minting with locked allocations, token locks, vesting and airdrops, all held
            by IOG&apos;s ContractsLibrary vesting contract, with a public dashboard for every token.
          </span>
        </div>
        <div className="lp-faq-item">
          <strong>Who can cancel a lock?</strong>
          <span>
            Nobody, before the schedule allows. Only the named recipient can claim, and only what has vested. A year
            after a schedule ends, the wallet that created the lock can recover what was never claimed. Each lock shows
            that date.
          </span>
        </div>
        <div className="lp-faq-item">
          <strong>What does it cost?</strong>
          <span>
            Locks, vesting and airdrops cost only the network fee, plus 2 ADA held in each lock and returned on its
            final claim. Minting a token pays a launch fee set on chain in a ContractsLibrary Settings datum.
          </span>
        </div>
        <div className="lp-faq-item">
          <strong>How do buyers check a lock?</strong>
          <span>
            Open the token&apos;s dashboard by policy id. Every figure is read from the chain, and every lock links to
            the transaction that created it.
          </span>
        </div>
        <div className="lp-faq-item">
          <strong>Is it on mainnet?</strong>
          <span>Not yet. Sluice runs on the Cardano preprod test network.</span>
        </div>
      </section>

      <section className="lp-inner lp-reveal" style={{ paddingTop: 0 }}>
        <div className="lp-band">
          <div>
            <h2>Put your tokens behind a sluice.</h2>
            <p>Lock, vest or airdrop in one signature, and give holders a page they can check.</p>
          </div>
          <div className="lp-actions">
            <Link className="lp-btn lp-btn--ink" href="/dashboard">
              Open app
            </Link>
            <Link className="lp-btn lp-btn--outline" href="/launches">
              Browse tokens
            </Link>
          </div>
        </div>
      </section>

      <footer className="lp-foot">
        <span>Sluice · token locks, vesting and airdrops for Cardano · preprod</span>
        <span>
          <Link href="/launches">Tokens</Link> · <Link href="/claim">Claim</Link> ·{" "}
          <a href="https://github.com/fozagtx/Unrugged-launch" target="_blank" rel="noreferrer">
            GitHub
          </a>
        </span>
      </footer>
    </>
  );
}
