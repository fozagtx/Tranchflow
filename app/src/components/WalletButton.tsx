"use client";

import { useState } from "react";

import { short } from "@/lib/format";
import { useWallet } from "@/lib/wallet";

export function WalletButton() {
  const { wallets, connected, connect, disconnect, error } = useWallet();
  const [open, setOpen] = useState(false);

  if (connected) {
    return (
      <div className="wallet-menu">
        <button className="btn ghost sm" onClick={() => setOpen(!open)}>
          {connected.name} · <span className="mono">{short(connected.keyHash ?? connected.changeAddress, 4)}</span>
        </button>
        {open && (
          <div className="wallet-pop">
            <button
              onClick={() => {
                disconnect();
                setOpen(false);
              }}
            >
              Disconnect
            </button>
          </div>
        )}
      </div>
    );
  }
  return (
    <div className="wallet-menu">
      <button className="btn sm" onClick={() => setOpen(!open)}>
        Connect wallet
      </button>
      {open && (
        <div className="wallet-pop">
          {wallets.length === 0 && (
            <p className="small muted" style={{ margin: 8 }}>
              No Cardano wallet found. Install Eternl, Lace or Nami and switch it to preprod.
            </p>
          )}
          {wallets.map((w) => (
            <button
              key={w.key}
              onClick={async () => {
                await connect(w.key);
                setOpen(false);
              }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={w.icon} alt="" /> {w.name}
            </button>
          ))}
          {error && <p className="error" style={{ margin: 8 }}>{error}</p>}
          <p className="foot">Unrugged never holds a key. Every transaction is signed in your wallet.</p>
        </div>
      )}
    </div>
  );
}
