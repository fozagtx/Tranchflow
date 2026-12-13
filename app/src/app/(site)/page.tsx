import Link from "next/link";
import { Suspense } from "react";

import { HeroPanels } from "@/components/HeroPanels";
import { Icon, type IconName } from "@/components/Icon";
import { LockedTokensTable } from "@/components/LockedTokensTable";
import { Wordmark } from "@/components/Mark";
import { OpenAppButton } from "@/components/OpenAppButton";
import { catalog, lockedTokens } from "@/lib/server";

export const dynamic = "force-dynamic";

const BUILT_WITH: { name: string; logo: string; dark?: boolean }[] = [
  { name: "Cardano", logo: "cardano" },
  { name: "IOG ContractsLibrary", logo: "iog" },
  { name: "Aiken", logo: "aiken" },
  { name: "MeshJS", logo: "meshjs", dark: true },
];

/** Wallets people can sign with, two columns of three on each side of the hero panels. */
const TILES = [
  ["w-lace", "cardano", "w-eternl"],
  ["w-vespr", "w-typhon", "w-nufi"],
  ["w-yoroi", "w-begin", "w-gero"],
  ["w-eternl", "w-lace", "cardano"],
];

const STEPS: { icon: IconName; title: string; body: string }[] = [
  { icon: "mint", title: "Mint and lock", body: "Create your token and mark a backer's share as tradable. It is locked in monthly parts, in the same transaction." },
  { icon: "trade", title: "Hold or sell", body: "Backers get a date token for every locked token, named after its unlock day. They can keep it, send it or sell it." },
  { icon: "swap", title: "Swap on the day", body: "From the unlock day, whoever holds a date token swaps it for the real token, one for one." },
];

const CARDS: { name: string; big: string; icon: IconName; body: string; points: string[]; href: string; cta: string }[] = [
  {
    name: "Mint",
    big: "Already locked",
    icon: "mint",
    body: "Make a new token with the team's share locked from its first second.",
    points: ["The token can't be created unless the locks are", "Let backers sell their share before it unlocks", "Nobody can ever mint more"],
    href: "/launch",
    cta: "Mint a token",
  },
  {
    name: "Lock",
    big: "Until a date",
    icon: "lock",
    body: "Put away team, treasury or liquidity tokens where buyers can see them.",
    points: ["Any Cardano token, including LP tokens", "Pick any date, or 1 month to 2 years in one tap", "A public link that proves it"],
    href: "/lock",
    cta: "Lock tokens",
  },
  {
    name: "Vest",
    big: "Bit by bit",
    icon: "vest",
    body: "Pay a team or investors over time instead of all on day one.",
    points: ["Nothing comes out before the cliff", "Then a little more every second", "Each person claims from their own wallet"],
    href: "/vesting",
    cta: "Create vesting",
  },
  {
    name: "Airdrop",
    big: "To a list",
    icon: "drop",
    body: "Paste wallets and amounts. Everyone on the list claims their own share.",
    points: ["Claim right away, or over time", "Up to 30 people per signature", "Take back what nobody claimed, a year later"],
    href: "/airdrop",
    cta: "Send an airdrop",
  },
];

const VERSUS: { title: string; lock?: boolean; rows: [string, string][] }[] = [
  {
    title: "“Trust us, it's vested”",
    rows: [
      ["Launch day", "The team's tokens sit in the team's wallet"],
      ["Day 2", "They can be sold at any moment"],
      ["Month 3", "Buyers find out when the price drops"],
      ["Proof", "A post and a spreadsheet"],
    ],
  },
  {
    title: "A Tranchflow lock",
    lock: true,
    rows: [
      ["Launch day", "They go straight into the lock as the token is minted"],
      ["Day 2", "Taking them out is rejected"],
      ["Month 3", "The cliff passes and release begins"],
      ["Proof", "A public page, read from the chain"],
    ],
  },
];

const FAQ: [string, string][] = [
  ["Who can cancel a lock?", "Nobody. Only the person it was made for can claim, and only what has been released. A year after the schedule ends, whoever made the lock can take back anything left unclaimed. Sellable shares can never be taken back."],
  ["What is a date token?", "We also call it a tranche token. It is a normal Cardano token that stands for one locked token on one unlock day, like STEADY.20270601. Anyone can hold it or sell it, and from that day it swaps one for one for the real token. If you lose it, nobody can get the tokens behind it."],
  ["Can I sell tokens I locked another way?", "Not yet. Date tokens are made when you mint a new token and tick “Tradable” on a share. Locks, vesting and airdrops on existing tokens stay with the person they were made for."],
  ["What does it cost?", "Locks, vesting and airdrops cost the normal network fee, plus about 2 ADA that sits in each lock and comes back with the final claim. Minting a token also pays a launch fee, shown before you sign."],
  ["How does a buyer check a lock?", "They open the token's page. Every number is read from the chain, and every lock links to the transaction that made it."],
  ["Is this real money?", "Not yet. Tranchflow runs on preprod, Cardano's test network, where ADA is free and worth nothing."],
];

function Tiles({ logos, far }: { logos: string[]; far?: boolean }) {
  return (
    <div className={far ? "lp-tiles lp-tiles--far" : "lp-tiles"} aria-hidden="true">
      {logos.map((l) => (
        <div key={l}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`/logos/${l}.png`} alt="" />
        </div>
      ))}
    </div>
  );
}

async function LivePanels() {
  return <HeroPanels tokens={await lockedTokens().catch(() => null)} />;
}

async function LiveTable() {
  const [launches, locked] = await Promise.all([catalog().catch(() => []), lockedTokens().catch(() => null)]);
  if (!locked) return <p className="card dash-empty">The chain can&apos;t be read right now. Try again in a minute.</p>;
  const tokens = locked.slice(0, 6).map((t) => {
    const launch = launches.find((l) => l.policyId === t.policyId);
    return { ...t, mintedHere: !!launch, hint: process.env.INDEXER_URL ? launch?.launchTx : undefined };
  });
  return <LockedTokensTable tokens={tokens} />;
}

export default function LandingPage() {
  const [far1, near1, near2, far2] = TILES as [string[], string[], string[], string[]];

  return (
    <>
      <header className="lp-nav">
        <Wordmark />
        <div>
          <nav aria-label="Sections">
            <a href="#trade">Sell before unlock</a>
            <a href="#how">What you can do</a>
            <a href="#why">Why lock</a>
            <Link href="/launches">All tokens</Link>
          </nav>
          <OpenAppButton className="btn" />
        </div>
      </header>

      <main>
        <section className="lp-wrap lp-hero">
          <h1>
            <span>Locked tokens</span> <span>you can sell</span>
          </h1>
          <p>
            Launch a Cardano token with the team and backers locked. The team waits for its dates. Backers get tokens they
            can sell today, and whoever holds them on the unlock day swaps them for the real thing.
          </p>
          <OpenAppButton className="btn lg">Try it free</OpenAppButton>
          <div className="lp-stage">
            <Tiles logos={far1} far />
            <Tiles logos={near1} />
            <Suspense fallback={<HeroPanels tokens={null} />}>
              <LivePanels />
            </Suspense>
            <Tiles logos={near2} />
            <Tiles logos={far2} far />
          </div>
        </section>

        <section id="trade" className="lp-wrap lp-sect">
          <h2>Sell your share without breaking the lock</h2>
          <ol className="lp-grid">
            {STEPS.map((s, i) => (
              <li key={s.title} className={i === 1 ? "lp-cell lp-cell--yellow" : "lp-cell"}>
                <span className={i === 1 ? "lp-icon lp-icon--white" : "lp-icon"}>
                  <Icon name={s.icon} size={24} />
                </span>
                <div>
                  <h3>
                    {i + 1}. {s.title}
                  </h3>
                  <p>{s.body}</p>
                </div>
              </li>
            ))}
            <li className="lp-cell lp-cell--wide lp-cell--row">
              <div>
                <h3>Not for the team</h3>
                <p>When a share is marked as the team&apos;s, the contract refuses to make it sellable. Buyers see that mark on the token&apos;s page.</p>
              </div>
              <Link href="/launch" className="btn lg">
                Mint a token
              </Link>
            </li>
          </ol>
        </section>

        <section id="how" className="lp-wrap lp-sect">
          <h2>Four ways to use it</h2>
          <ul className="lp-grid lp-grid--four">
            {CARDS.map((c, i) => (
              <li key={c.name} className={`lp-card ${i === 0 ? "lp-card--first" : "lp-card--glow"}`}>
                <span className="lp-icon">
                  <Icon name={c.icon} size={22} />
                </span>
                <h3>{c.name}</h3>
                <p className="big">{c.big}</p>
                <p>{c.body}</p>
                <ul>
                  {c.points.map((p) => (
                    <li key={p}>
                      <Icon name="claim" size={16} />
                      {p}
                    </li>
                  ))}
                </ul>
                <Link href={c.href} className={i === 0 ? "btn" : "btn ghost"}>
                  {c.cta}
                </Link>
              </li>
            ))}
          </ul>
        </section>

        <section id="why" className="lp-wrap lp-sect">
          <h2>A promise, or a lock</h2>
          <div className="lp-versus">
            {VERSUS.map((v) => (
              <div key={v.title} className={v.lock ? "is-lock" : undefined}>
                <h3>{v.title}</h3>
                <dl>
                  {v.rows.map(([k, text]) => (
                    <div key={k}>
                      <dt>{k}</dt>
                      <dd>{text}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            ))}
          </div>
          <p className="lp-note">An example launch: the team&apos;s share has a 3 month cliff.</p>
        </section>

        <section className="lp-wrap lp-sect">
          <h2>Locked on Tranchflow</h2>
          <Suspense fallback={<p className="card dash-empty">Reading the chain…</p>}>
            <LiveTable />
          </Suspense>
        </section>

        <section className="lp-wrap lp-sect">
          <h2>Your tokens stay safe</h2>
          <div className="lp-grid">
            <article className="lp-cell">
              <div>
                <h3>We can&apos;t touch them</h3>
                <p>A contract written by Input Output, the team behind Cardano, holds the tokens. We never do.</p>
              </div>
              <Link href="/claim">See a claim rejected for yourself</Link>
            </article>
            <article className="lp-cell lp-cell--yellow">
              <div>
                <h3>Can be taken early</h3>
                <p>By the team, by a buyer, or by us.</p>
              </div>
              <p className="lp-huge">0</p>
            </article>
            <article className="lp-cell">
              <div>
                <h3>The one catch</h3>
                <p>A lock can&apos;t be undone. Check the dates and the wallet before you sign, because we can&apos;t fix them after.</p>
              </div>
            </article>
            <article className="lp-cell lp-cell--wide">
              <h3>Built with</h3>
              <ul className="lp-tools">
                {BUILT_WITH.map((b) => (
                  <li key={b.name}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={`/logos/${b.logo}.png`} alt="" className={b.dark ? "dark" : undefined} />
                    {b.name}
                  </li>
                ))}
              </ul>
            </article>
          </div>
        </section>

        <section id="faq" className="lp-wrap lp-sect">
          <h2>Questions</h2>
          <div className="lp-faq">
            {FAQ.map(([q, a]) => (
              <details key={q}>
                <summary>{q}</summary>
                <p>{a}</p>
              </details>
            ))}
          </div>
        </section>

        <div className="lp-wrap">
          <section className="lp-close">
            <h2>Try it with play money</h2>
            <p>Tranchflow is on a test network. Get free test ADA, lock a token and see its public page.</p>
            <OpenAppButton className="btn lg">Try it free</OpenAppButton>
          </section>
        </div>
      </main>

      <footer className="lp-wrap lp-foot">
        <Wordmark />
        <div>
          <Link href="/launches">All tokens</Link>
          <Link href="/claim">Claim</Link>
          <a href="https://github.com/fozagtx/Tranchflow" target="_blank" rel="noreferrer">
            GitHub
          </a>
          <span>Runs on Cardano preprod</span>
        </div>
      </footer>
    </>
  );
}
