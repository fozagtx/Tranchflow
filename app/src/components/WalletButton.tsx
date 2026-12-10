"use client";

import { useState } from "react";

import { short } from "@/lib/format";
import { useWallet } from "@/lib/wallet";

export function WalletButton() {
  const { connected, disconnect, openPicker } = useWallet();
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
    <button className="btn sm" onClick={() => openPicker()}>
      Connect wallet
    </button>
  );
}
