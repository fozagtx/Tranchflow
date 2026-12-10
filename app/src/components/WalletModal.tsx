"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

import { Mark } from "@/components/Mark";
import type { WalletInfo } from "@/lib/wallet";

/** Cardano CIP-30 wallets, by the key each injects into window.cardano. */
export const KNOWN_WALLETS = [
  { key: "lace", name: "Lace", logo: "lace", url: "https://www.lace.io" },
  { key: "eternl", name: "Eternl", logo: "eternl", url: "https://eternl.io" },
  { key: "vespr", name: "VESPR", logo: "vespr", url: "https://vespr.xyz" },
  { key: "yoroi", name: "Yoroi", logo: "yoroi", url: "https://yoroi-wallet.com" },
  { key: "typhoncip30", name: "Typhon", logo: "typhon", url: "https://typhonwallet.io" },
  { key: "begin", name: "Begin", logo: "begin", url: "https://begin.is" },
  { key: "nufi", name: "NuFi", logo: "nufi", url: "https://nu.fi" },
  { key: "gerowallet", name: "GeroWallet", logo: "gero", url: "https://gerowallet.io" },
];

type Row = { key: string; name: string; icon: string; installed: boolean; url?: string };

export function WalletModal({
  open,
  onClose,
  wallets,
  connect,
  error,
}: {
  open: boolean;
  onClose(): void;
  wallets: WalletInfo[];
  connect(key: string): Promise<void>;
  error: string | null;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [open, onClose]);
  if (!open || !mounted) return null;

  const installed = new Map(wallets.map((w) => [w.key, w]));
  const rows: Row[] = [
    // Installed wallets first, known ones with our logo as a fallback.
    ...wallets.map((w) => {
      const k = KNOWN_WALLETS.find((x) => x.key === w.key);
      return { key: w.key, name: k?.name ?? w.name, icon: w.icon || `/logos/w-${k?.logo}.png`, installed: true };
    }),
    ...KNOWN_WALLETS.filter((k) => !installed.has(k.key)).map((k) => ({
      key: k.key,
      name: k.name,
      icon: `/logos/w-${k.logo}.png`,
      installed: false,
      url: k.url,
    })),
  ];

  return createPortal(
    <div className="wm-back" onClick={onClose}>
      <div className="wm" role="dialog" aria-modal="true" aria-label="Connect a wallet" onClick={(e) => e.stopPropagation()}>
        <div className="wm-list">
          <div className="wm-head">
            <h2>Connect a wallet</h2>
            <button className="wm-x" onClick={onClose} aria-label="Close">
              ×
            </button>
          </div>
          <p className="wm-sub">
            {wallets.length === 0
              ? "No Cardano wallet found in this browser. Install one below, switch it to preprod, then reload."
              : `${wallets.length} installed in this browser. Switch the wallet to preprod before connecting.`}
          </p>
          <div className="wm-rows">
            {rows.map((r) =>
              r.installed ? (
                <button
                  key={r.key}
                  className="wm-row"
                  disabled={busy !== null}
                  onClick={async () => {
                    setBusy(r.key);
                    await connect(r.key);
                    setBusy(null);
                  }}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={r.icon} alt="" />
                  <b>{r.name}</b>
                  <span className="wm-chip wm-chip--on">{busy === r.key ? "Approve in wallet…" : "Installed"}</span>
                </button>
              ) : (
                <a key={r.key} className="wm-row" href={r.url} target="_blank" rel="noreferrer">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={r.icon} alt="" />
                  <b>{r.name}</b>
                  <span className="wm-chip">Get ↗</span>
                </a>
              ),
            )}
          </div>
          {error && <p className="wm-err">{error}</p>}
        </div>
        <div className="wm-side">
          <span className="wm-mark">
            <Mark size={44} />
          </span>
          <h3>What is a wallet?</h3>
          <p>
            A Cardano wallet holds your keys and signs transactions. Tranchflow builds each transaction and your wallet
            shows it to you before you sign. Tranchflow never sees or holds a key.
          </p>
          <h3>Which network?</h3>
          <p>
            Tranchflow runs on preprod. In your wallet&apos;s settings, switch the network to preprod and get test ADA from
            the Cardano faucet.
          </p>
          <a className="wm-link" href="https://docs.cardano.org/cardano-testnets/tools/faucet" target="_blank" rel="noreferrer">
            Preprod faucet ↗
          </a>
        </div>
      </div>
    </div>,
    document.body,
  );
}
