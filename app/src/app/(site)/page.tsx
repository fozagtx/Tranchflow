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
            <p className="lp-eyebrow lp-rise">Token launches on Cardano · ContractsLibrary vesting</p>
            <h1 className="lp-rise d1">
              The team&apos;s tokens,
              <br />
              locked at mint.
            </h1>
            <p className="lp-sub lp-rise d2">
              Mint your token and lock the team and advisor allocations in vesting in one transaction. The minting
              policy refuses the mint if a lock is missing, and every launch gets a public page that proves it.
            </p>
            <div className="lp-actions lp-rise d3">
              <Link className="lp-btn lp-btn--ink" href="/launch">
                Launch a token
              </Link>
              <Link className="lp-btn lp-btn--outline" href="/launches">
                Browse launches
              </Link>
            </div>
          </div>

          <HeroSheet launch={launches[0]} />
        </div>
      </AuroraHero>

      <LaunchTicker launches={launches} />

      <section className="lp-wash" id="how">
        <div className="lp-inner lp-reveal">
          <h2>What one launch transaction does</h2>
          <p className="lp-lead">
            The mint, the locks and the fee happen together or not at all. After that, the vesting contract decides
            who can take what, and when.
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
                  <path className="lp-flow-hot" d="M200 150 C 250 150 280 100 345 74" />
                </svg>

                <div className="lp-hub">
                  <span className="orb">
                    <Mark size={30} />
                  </span>
                  <em>launch_token</em>
                </div>

                <div className="lp-node" style={{ left: "4%", top: "12%" }}>
                  <span className="orb">TEAM</span>
                  <em>vesting lock</em>
                </div>
                <div className="lp-node" style={{ right: "4%", top: "12%" }}>
                  <span className="orb">ADV</span>
                  <em>vesting lock</em>
                </div>
                <div className="lp-node" style={{ left: "4%", bottom: "12%" }}>
                  <span className="orb">FEE</span>
                  <em>from Settings</em>
                </div>
                <div className="lp-node" style={{ right: "4%", bottom: "12%" }}>
                  <span className="orb">FREE</span>
                  <em>to creator</em>
                </div>
              </div>
            </div>

            <div className="lp-cell">
              <div className="big">Locked at mint</div>
              <p className="small">Every allocation goes to the vesting contract in the minting transaction itself.</p>
            </div>
            <div className="lp-cell">
              <div className="big">One-shot</div>
              <p className="small">The policy spends one seed UTxO. No one can ever mint more.</p>
            </div>
            <div className="lp-cell">
              <div className="big">Terms in the id</div>
              <p className="small">The policy id is a hash of the vesting terms, so they cannot be swapped later.</p>
            </div>
            <div className="lp-cell">
              <div className="big">Early exits fail</div>
              <p className="small">Withdrawing before the schedule allows is rejected by the vesting contract.</p>
            </div>
            <div className="lp-cell">
              <div className="big">Fee on chain</div>
              <p className="small">The launch fee is read from a ContractsLibrary Settings datum, not hardcoded.</p>
            </div>
            <div className="lp-cell">
              <div className="big">Fakes show red</div>
              <p className="small">Tokens not launched here are flagged as such on their trust page.</p>
            </div>
            <div className="lp-cell">
              <div className="big">Verified badge</div>
              <p className="small">Earned at 50% or more of supply locked for at least 180 days.</p>
            </div>
            <div className="lp-cell">
              <div className="big">Your keys</div>
              <p className="small">Every launch and claim is signed in your own wallet. The server never holds a key.</p>
            </div>
          </div>
        </div>
      </section>

      <section className="lp-inner lp-reveal" id="flow">
        <h2>From launch to claim</h2>
        <p className="lp-lead">
          Three steps, each one enforced by a contract on Cardano rather than by anyone&apos;s word.
        </p>
        <div className="lp-feats">
          <div className="lp-feat">
            <span className="step">01</span>
            <h3>Set the split</h3>
            <p>
              Pick the supply and up to four allocations, each with a beneficiary, a cliff and a vesting period. The
              wizard shows what stays locked and what is free.
            </p>
          </div>
          <div className="lp-feat">
            <span className="step">02</span>
            <h3>Mint and lock in one signature</h3>
            <p>
              One transaction mints the supply, locks every allocation and pays the launch fee. If any lock is missing,
              the chain rejects the whole thing.
            </p>
          </div>
          <div className="lp-feat">
            <span className="step">03</span>
            <h3>Claim as it vests</h3>
            <p>
              Beneficiaries claim only what has vested. The trust page shows buyers what is locked, what was claimed
              and what unlocks next.
            </p>
          </div>
        </div>
      </section>

      <section className="lp-inner lp-faq lp-reveal" id="faq">
        <h2>FAQs</h2>
        <div className="lp-faq-item">
          <strong>What stops the team from selling early?</strong>
          <span>
            Their tokens never reach their wallet. The minting policy only mints if each allocation goes to the
            ContractsLibrary vesting contract, which releases tokens on the schedule in its datum and rejects anything
            earlier.
          </span>
        </div>
        <div className="lp-faq-item">
          <strong>How do I know a token was launched here?</strong>
          <span>
            Its trust page takes the terms published in the launch transaction, rebuilds the minting policy from them
            and checks that it hashes to the token&apos;s policy id. If it does not, the page says so in red.
          </span>
        </div>
        <div className="lp-faq-item">
          <strong>Can anything get the locked tokens back?</strong>
          <span>
            Yes, one thing, and the trust page states it: after a recovery date (by default a year after vesting ends)
            the launch creator can reclaim what a beneficiary never claimed.
          </span>
        </div>
        <div className="lp-faq-item">
          <strong>Is this live on mainnet?</strong>
          <span>No. It runs on the Cardano preprod test network with test ADA.</span>
        </div>
      </section>

      <section className="lp-inner lp-reveal" style={{ paddingTop: 0 }}>
        <div className="lp-band">
          <div>
            <h2>Launch with the lock already on.</h2>
            <p>One signature mints your token, locks the team allocation and gives holders a page they can check.</p>
          </div>
          <div className="lp-actions">
            <Link className="lp-btn lp-btn--ink" href="/launch">
              Launch a token
            </Link>
            <Link className="lp-btn lp-btn--outline" href="/launches">
              Browse launches
            </Link>
          </div>
        </div>
      </section>

      <footer className="lp-foot">
        <span>Unrugged Launch · token launches with vesting enforced at mint · Cardano preprod</span>
        <span>
          <Link href="/launches">Launches</Link> · <Link href="/claim">Claim</Link> ·{" "}
          <a href="https://github.com/fozagtx/Unrugged-launch" target="_blank" rel="noreferrer">
            GitHub
          </a>
        </span>
      </footer>
    </>
  );
}
