"use client";

import { useState } from "react";

import { Icon } from "@/components/Icon";
import { short } from "@/lib/format";
import { useWallet } from "@/lib/wallet";

export function WalletButton() {
  const { connected, disconnect, openPicker } = useWallet();
  const [open, setOpen] = useState(false);

  if (connected) {
    return (
      <div className="wallet-menu">
        <button className="btn ghost" onClick={() => setOpen(!open)} aria-expanded={open} aria-label={`${connected.name} wallet`}>
          <Icon name="wallet" size={18} />
          <span className="wallet-label mono">{short(connected.keyHash ?? connected.changeAddress, 4)}</span>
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
    <button className="btn" onClick={() => openPicker()} aria-label="Connect wallet">
      <Icon name="wallet" size={18} />
      <span className="wallet-label">Connect wallet</span>
    </button>
  );
}
