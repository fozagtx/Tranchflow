import Link from "next/link";

import { AuroraHero } from "@/components/AuroraHero";
import { Mark } from "@/components/Mark";
import { NotchNavbar } from "@/components/NotchNavbar";
import { RevealObserver } from "@/components/Reveal";
import { amount, date, short } from "@/lib/format";
import { catalog, lockedTokens } from "@/lib/server";
import type { LaunchView } from "@/lib/types";

export const dynamic = "force-dynamic";

type Locked = Awaited<ReturnType<typeof lockedTokens>>[number];

const BUILT_ON: { name: string; logo: string; dark?: boolean }[] = [
  { name: "Cardano", logo: "cardano" },
  { name: "Plutus V3", logo: "intersect" },
  { name: "Aiken", logo: "aiken" },
  { name: "IOG ContractsLibrary", logo: "iog" },
  { name: "MeshJS", logo: "meshjs", dark: true },
  { name: "Blockfrost", logo: "blockfrost" },
  { name: "CIP-30 wallets", logo: "cardano" },
  { name: "Yaci DevKit", logo: "yaci" },
];

function Check({ children }: { children: React.ReactNode }) {
  return (
    <li>
      <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
        <path d="M3 8.5l3 3 7-7" stroke="currentColor" strokeWidth="1.6" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      {children}
    </li>
  );
}

/** Two-tone headline: the tail fades to grey, as on Roster. */
function Split({ lead, tail }: { lead: string; tail: string }) {
  return (
    <>
      {lead} <span className="lp-fade">{tail}</span>
    </>
  );
}

function RosterTable({ tokens, launches }: { tokens: Locked[]; launches: LaunchView[] }) {
  return (
    <div className="lp-board">
      <div className="lp-board-head">
        <span>
          <span className="lp-ticker-dot" aria-hidden /> Live from the vesting contract
        </span>
        <Link href="/launches">All tokens →</Link>
      </div>
      <table className="lp-table">
        <thead>
          <tr>
            <th>Token</th>
            <th>Still locked</th>
            <th>Locks</th>
            <th>Recipients</th>
            <th>Next unlock</th>
            <th>Source</th>
          </tr>
        </thead>
        <tbody>
          {tokens.length === 0 && (
            <tr>
              <td colSpan={6} className="lp-empty">
                Nothing is locked on this network yet. The first lock shows up here, read from the chain.
              </td>
            </tr>
          )}
          {tokens.slice(0, 6).map((t) => {
            const launch = launches.find((l) => l.policyId === t.policyId);
            const href = `/token/${t.policyId}${launch && process.env.INDEXER_URL ? `?tx=${launch.launchTx}` : ""}`;
            return (
              <tr key={t.policyId}>
                <td>
                  <Link href={href} className="lp-tok">
                    <span className="lp-ava">{t.ticker.slice(0, 2)}</span>
                    <span>
                      <b>${t.ticker}</b>
                      <small>{short(t.policyId, 5)}</small>
                    </span>
                  </Link>
                </td>
                <td className="lp-num">{amount(t.remaining)}</td>
                <td className="lp-num">{t.locks}</td>
                <td className="lp-num">{t.recipients}</td>
                <td className="lp-num lp-dim">{t.nextUnlock ? date(t.nextUnlock).split(",")[0] : "all unlocked"}</td>
                <td>
                  <span className={launch ? "lp-chip lp-chip--good" : "lp-chip"}>{launch ? "Minted here" : "Locked here"}</span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function VestingMock() {
  // Cliff for 3 months, then linear over 9: the curve the contract enforces.
  return (
    <div className="lp-mock">
      <div className="lp-mock-head">
        <span>Team · 200,000,000 $DEMO</span>
        <span className="lp-chip">cliff 3 mo · vest 9 mo</span>
      </div>
      <svg viewBox="0 0 420 220" className="lp-chart" aria-hidden>
        {[40, 90, 140, 190].map((y) => (
          <line key={y} x1="30" x2="410" y1={y} y2={y} className="lp-grid" />
        ))}
        <path d="M30 190 H125 L410 40 V190 Z" className="lp-area" />
        <path d="M30 190 H125 L410 40" className="lp-curve" />
        <line x1="125" x2="125" y1="30" y2="190" className="lp-mark" />
        <line x1="268" x2="268" y1="30" y2="190" className="lp-now" />
        <circle cx="268" cy="115" r="4.5" className="lp-dotc" />
        <g transform="translate(278 70)">
          <rect width="116" height="40" rx="8" className="lp-tip" />
          <text x="10" y="17" className="lp-tip-a">100,000,000</text>
          <text x="10" y="31" className="lp-tip-b">claimable, month 7</text>
        </g>
        {["Jan", "Mar", "May", "Jul", "Sep", "Nov", "Jan"].map((m, i) => (
          <text key={i} x={30 + i * 63} y="210" className="lp-axis">
            {m}
          </text>
        ))}
        <text x="129" y="26" className="lp-axis">cliff</text>
      </svg>
    </div>
  );
}

function ClaimMock() {
  return (
    <div className="lp-mock">
      <div className="lp-mock-head">
        <span>Airdrop · Season 1</span>
        <span className="lp-chip">example</span>
      </div>
      <div className="lp-claim">
        <span className="lp-claim-mark">
          <Mark size={34} />
        </span>
        <b>Ready to claim</b>
        <p>addr_test1qz…8f3k has 2,500 $DROP waiting at the vesting contract.</p>
        <div className="lp-claim-row">
          <span>Claimable now</span>
          <span className="lp-num">2,500</span>
        </div>
        <div className="lp-claim-row">
          <span>Still vesting</span>
          <span className="lp-num">0</span>
        </div>
        <span className="lp-btn lp-btn--ink lp-btn--sm" style={{ alignSelf: "stretch", justifyContent: "center" }}>
          Claim 2,500 $DROP
        </span>
      </div>
    </div>
  );
}

function LockMock() {
  const rows: [string, string][] = [
    ["Token", "$HODL · LP"],
    ["Amount", "25,000,000"],
    ["Unlocks", "10 Dec 2027, 12:00 UTC"],
    ["Can claim early", "No one"],
    ["Recovery by locker", "after 10 Dec 2028"],
  ];
  return (
    <div className="lp-mock">
      <div className="lp-mock-head">
        <span>Token lock · Liquidity</span>
        <span className="lp-chip lp-chip--good">on chain</span>
      </div>
      <div className="lp-receipt">
        {rows.map(([k, v]) => (
          <div key={k}>
            <span>{k}</span>
            <span className="lp-num">{v}</span>
          </div>
        ))}
      </div>
      <p className="lp-receipt-note">
        Every lock gets a row like this on the token&apos;s public page, with a link to the transaction that made it.
      </p>
    </div>
  );
}

const TIMELINE: { when: string; bad: [string, string, string]; good: [string, string, string] }[] = [
  {
    when: "Day 0 · launch",
    bad: ["Team says 20% is vested", "A tweet and a spreadsheet. The tokens sit in a team wallet.", "wallet: 200,000,000 free"],
    good: ["Team mints with Tranchflow", "The 20% goes straight into the vesting contract in the mint transaction.", "contract: 200,000,000 locked"],
  },
  {
    when: "Day 2 · listing",
    bad: ["The price runs", "Nothing stops the team wallet from moving. Buyers have to trust it.", "transfer possible"],
    good: ["Nothing can move", "The contract rejects any claim before the cliff, from anyone.", "claimable: 0"],
  },
  {
    when: "Month 3",
    bad: ["The wallet sells", "The 'vested' tokens hit the market in one block.", "price −80%"],
    good: ["The cliff passes", "Tokens start releasing pro rata, second by second.", "claimable: 22,222,222"],
  },
  {
    when: "Month 12",
    bad: ["Nobody can check", "There was never anything on chain to check.", "proof: none"],
    good: ["Fully vested, publicly", "Every claim is a transaction, linked from the token page.", "proof: 1 link per lock"],
  },
];

export default async function LandingPage() {
  const [launches, tokens] = await Promise.all([
    catalog().catch(() => [] as LaunchView[]),
    lockedTokens().catch(() => [] as Locked[]),
  ]);
  const totalLocks = tokens.reduce((s, t) => s + t.locks, 0);
  const recipients = tokens.reduce((s, t) => s + t.recipients, 0);

  return (
    <>
      <RevealObserver />
      <NotchNavbar />

      <AuroraHero className="lp-hero" id="top">
        <div className="lp-hero-center">
          <Link href="/launches" className="lp-badge lp-rise">
            <span className="lp-badge-tag">Live</span>
            {tokens.length} token{tokens.length === 1 ? "" : "s"} locked on Cardano preprod
            <span aria-hidden>→</span>
          </Link>
          <h1 className="lp-rise d1">
            <Split lead="Release tokens" tail="on schedule, not on trust." />
          </h1>
          <p className="lp-sub lp-rise d2">
            Tranchflow locks, vests and airdrops Cardano native tokens through IOG&apos;s ContractsLibrary vesting
            contract. Mint with the team allocation locked from block one, and give every holder a page that proves
            it.
          </p>
          <div className="lp-actions lp-rise d3">
            <Link className="lp-btn lp-btn--ink" href="/dashboard">
              Open app
            </Link>
            <Link className="lp-btn lp-btn--outline" href="#how">
              How it works
            </Link>
          </div>
        </div>
        <div className="lp-hero-board lp-rise d3">
          <RosterTable tokens={tokens} launches={launches} />
        </div>
      </AuroraHero>

      <div className="lp-rails">
        <section className="lp-built" aria-label="Built on">
          <p>Built on and verified with</p>
          <div className="lp-built-track">
            <div className="lp-built-run">
              {[...BUILT_ON, ...BUILT_ON].map((b, i) => (
                <span key={i}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={`/logos/${b.logo}.png`} alt="" width={24} height={24} className={b.dark ? "lp-logo lp-logo--dark" : "lp-logo"} />
                  {b.name}
                </span>
              ))}
            </div>
          </div>
        </section>

        <section className="lp-stats" aria-label="On chain now">
          <div>
            <b>{tokens.length}</b>
            <span>tokens with Tranchflow locks</span>
          </div>
          <div>
            <b>{totalLocks}</b>
            <span>locks held by the contract</span>
          </div>
          <div>
            <b>{recipients}</b>
            <span>recipients with a claim</span>
          </div>
          <div>
            <b>{launches.length}</b>
            <span>tokens minted with locks</span>
          </div>
        </section>

        <section className="lp-sect lp-reveal" id="how">
          <p className="lp-kicker">The problem, told plainly</p>
          <h2 className="lp-h2 lp-center">
            <Split lead="“Vested” is usually" tail="a promise in a spreadsheet." />
          </h2>
          <p className="lp-lead lp-center">
            Most rugs need no exploit. The team holds a large unlocked allocation and sells it. Here is the same launch,
            twice.
          </p>
          <div className="lp-versus">
            <div className="lp-versus-head">
              <span>A promise</span>
              <span />
              <span>A Tranchflow lock</span>
            </div>
            {TIMELINE.map((t, i) => (
              <div className="lp-versus-row" key={t.when}>
                <div className="lp-bad">
                  <h3>– {t.bad[0]}</h3>
                  <p>{t.bad[1]}</p>
                  <code>{t.bad[2]}</code>
                </div>
                <div className="lp-when">
                  <small>0{i + 1}</small>
                  {t.when}
                </div>
                <div className="lp-good-col">
                  <h3>✓ {t.good[0]}</h3>
                  <p>{t.good[1]}</p>
                  <code>{t.good[2]}</code>
                </div>
              </div>
            ))}
            <div className="lp-versus-row lp-versus-sum">
              <div className="lp-bad">
                <b className="lp-big lp-big--bad">−80%</b>
                <p>holders find out when the price does</p>
              </div>
              <div className="lp-when">→</div>
              <div className="lp-good-col">
                <b className="lp-big lp-big--good">0 early</b>
                <p>tokens can leave before the schedule, checked by the chain, not by us</p>
              </div>
            </div>
          </div>
          <p className="lp-footnote">Illustrative scenario. The Tranchflow column is exactly what the contract enforces.</p>
        </section>

        <section className="lp-sect lp-split lp-reveal" id="products">
          <div>
            <p className="lp-kicker">Vesting</p>
            <h2 className="lp-h2">
              <Split lead="Pay a team" tail="the way it was promised." />
            </h2>
            <p className="lp-lead">
              A cliff, then a linear release, per recipient. Up to 30 recipients per transaction, each claiming only what
              has vested.
            </p>
            <ul className="lp-checks">
              <Check>Cliff and vesting period per schedule</Check>
              <Check>CSV upload for investors and contributors</Check>
              <Check>Recipients claim from their own wallet</Check>
            </ul>
            <Link href="/vesting" className="lp-try">
              Create a vesting schedule →
            </Link>
          </div>
          <VestingMock />
        </section>

        <section className="lp-sect lp-split lp-split--flip lp-reveal">
          <div>
            <p className="lp-kicker">Airdrops</p>
            <h2 className="lp-h2">
              <Split lead="Thousands of wallets," tail="one claim page." />
            </h2>
            <p className="lp-lead">
              Paste addresses and amounts. Tranchflow sends them in batches of 30, and every recipient claims at the vesting
              contract, instantly or over time.
            </p>
            <ul className="lp-checks">
              <Check>Instant or vested airdrops</Check>
              <Check>Batches signed one after another, each confirmed</Check>
              <Check>Unclaimed tokens return to you after the recovery date</Check>
            </ul>
            <Link href="/airdrop" className="lp-try">
              Send an airdrop →
            </Link>
          </div>
          <ClaimMock />
        </section>

        <section className="lp-sect lp-split lp-reveal">
          <div>
            <p className="lp-kicker">Token locks</p>
            <h2 className="lp-h2">
              <Split lead="Lock liquidity" tail="where buyers can see it." />
            </h2>
            <p className="lp-lead">
              Lock a dev wallet, the treasury or LP tokens until a date. Nobody can move them before it, not even you.
            </p>
            <ul className="lp-checks">
              <Check>Any Cardano native token, including LP tokens</Check>
              <Check>Quick picks from 1 month to 2 years</Check>
              <Check>A public proof link for every lock</Check>
            </ul>
            <Link href="/lock" className="lp-try">
              Lock tokens →
            </Link>
          </div>
          <LockMock />
        </section>

        <section className="lp-tiers lp-reveal">
          <Link href="/launch">
            <span className="lp-tier-tag">MINT</span>
            <b>Token mint with locks</b>
            <p>The minting policy refuses the mint unless the team and advisor allocations land in vesting.</p>
          </Link>
          <Link href="/launches">
            <span className="lp-tier-tag">DASHBOARD</span>
            <b>Every lock on a token</b>
            <p>Any policy id: who can claim, when, how much is left, and the transaction behind each lock.</p>
          </Link>
          <Link href="/claim">
            <span className="lp-tier-tag">CLAIM</span>
            <b>One claim portal</b>
            <p>Recipients connect a wallet and see everything locked for them across every token.</p>
          </Link>
        </section>
      </div>

      <section className="lp-ink">
        <div className="lp-ink-inner lp-reveal">
          <h2 className="lp-h2 lp-center">
            <Split lead="A lock nobody" tail="can open early." />
          </h2>
          <div className="lp-ink-grid">
            <div>
              <b>0</b>
              <span>tokens claimable before the schedule allows, by anyone</span>
            </div>
            <div>
              <b>1</b>
              <span>signature for up to 30 locks, vesting schedules or airdrop claims</span>
            </div>
            <div>
              <b>2 ADA</b>
              <span>held in each lock and returned on its final claim</span>
            </div>
            <div>
              <b>365</b>
              <span>days after the end before the locker can recover unclaimed tokens</span>
            </div>
          </div>
        </div>
      </section>

      <div className="lp-rails">
        <section className="lp-sect lp-faq lp-reveal" id="faq">
          <h2 className="lp-h2">FAQs</h2>
          <div className="lp-faq-item">
            <strong>What is Tranchflow?</strong>
            <span>
              Token operations for Cardano: minting with locked allocations, token locks, vesting and airdrops, all held
              by IOG&apos;s ContractsLibrary vesting contract, with a public dashboard for every token.
            </span>
          </div>
          <div className="lp-faq-item">
            <strong>Who can cancel a lock?</strong>
            <span>
              Nobody, before the schedule allows. Only the named recipient can claim, and only what has vested. A year
              after a schedule ends, the wallet that created the lock can recover what was never claimed.
            </span>
          </div>
          <div className="lp-faq-item">
            <strong>What does it cost?</strong>
            <span>
              Locks, vesting and airdrops cost the network fee plus 2 ADA held in each lock and returned on its final
              claim. Minting a token pays a launch fee set on chain in a ContractsLibrary Settings datum.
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
            <span>Not yet. Tranchflow runs on the Cardano preprod test network.</span>
          </div>
        </section>

        <section className="lp-sect lp-reveal" style={{ paddingTop: 0 }}>
          <div className="lp-band">
            <div>
              <h2>Release your tokens in tranches.</h2>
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
      </div>

      <footer className="lp-foot">
        <span>Tranchflow · token locks, vesting and airdrops for Cardano · preprod</span>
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
