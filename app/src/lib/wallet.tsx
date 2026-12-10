"use client";

// A CIP-30 wallet connection with no Cardano library in the browser: the
// server builds every transaction, the wallet only reports its UTxOs and signs.

import { createContext, type ReactNode, useCallback, useContext, useEffect, useRef, useState } from "react";

import { GuideModal } from "@/components/GuideModal";
import { WalletModal } from "@/components/WalletModal";

type Cip30Api = {
  getNetworkId(): Promise<number>;
  getChangeAddress(): Promise<string>;
  getUtxos(): Promise<string[] | undefined>;
  signTx(tx: string, partialSign?: boolean): Promise<string>;
};

type Cip30Wallet = { name: string; icon: string; enable(): Promise<Cip30Api> };

/** The CIP-30 wallets the browser extensions inject. */
const injected = (): Record<string, Cip30Wallet> =>
  (window as unknown as { cardano?: Record<string, Cip30Wallet> }).cardano ?? {};

export type WalletInfo = { key: string; name: string; icon: string };

type Connected = {
  key: string;
  name: string;
  api: Cip30Api;
  changeAddress: string;
  /** Payment key hash of the change address, or null for a script address. */
  keyHash: string | null;
};

type WalletState = {
  wallets: WalletInfo[];
  connected: Connected | null;
  error: string | null;
  connect(key: string): Promise<void>;
  disconnect(): void;
  /** Open the wallet picker; `then` runs once a wallet connects. */
  openPicker(then?: () => void): void;
  /** Open the how-it-works guide. */
  openGuide(): void;
  /** The wallet as the API routes take it. */
  payer(): Promise<{ changeAddress: string; utxos: string[] }>;
  /** Sign a server-built transaction and submit it; returns the tx hash. */
  signAndSubmit(tx: string): Promise<string>;
};

const WalletContext = createContext<WalletState | null>(null);

/**
 * The payment key hash inside a hex Shelley address: bytes 1 to 28, when the
 * header says the payment part is a key (address types 0, 2, 4, 6).
 */
export function keyHashOf(addressHex: string): string | null {
  const type = parseInt(addressHex.slice(0, 1), 16);
  if (![0, 2, 4, 6].includes(type) || addressHex.length < 58) return null;
  return addressHex.slice(2, 58).toLowerCase();
}

const STORAGE_KEY = "tranchflow.wallet";
const GUIDE_KEY = "tranchflow.guided";

export function WalletProvider({ children }: { children: ReactNode }) {
  const [wallets, setWallets] = useState<WalletInfo[]>([]);
  const [connected, setConnected] = useState<Connected | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [picker, setPicker] = useState(false);
  const [guide, setGuide] = useState(false);
  const afterConnect = useRef<(() => void) | null>(null);

  useEffect(() => {
    const scan = () => {
      const found = Object.entries(injected())
        .filter(([, w]) => w && typeof w.enable === "function" && typeof w.name === "string")
        .map(([key, w]) => ({ key, name: w.name, icon: w.icon }))
        .filter((w, i, all) => all.findIndex((x) => x.name.toLowerCase() === w.name.toLowerCase()) === i);
      setWallets(found);
    };
    scan();
    // Extensions inject window.cardano a moment after load.
    const t = setTimeout(scan, 600);
    return () => clearTimeout(t);
  }, []);

  const connect = useCallback(async (key: string) => {
    setError(null);
    try {
      const wallet = injected()[key];
      if (!wallet) throw new Error("Wallet not found");
      const api = await wallet.enable();
      if ((await api.getNetworkId()) !== 0) {
        throw new Error("Switch your wallet to the preprod test network");
      }
      const changeAddress = await api.getChangeAddress();
      setConnected({ key, name: wallet.name, api, changeAddress, keyHash: keyHashOf(changeAddress) });
      localStorage.setItem(STORAGE_KEY, key);
      setPicker(false);
      const then = afterConnect.current;
      afterConnect.current = null;
      if (then) {
        then();
        // First connection from "Open app": walk the user through the flow once.
        if (!localStorage.getItem(GUIDE_KEY)) {
          localStorage.setItem(GUIDE_KEY, "1");
          setGuide(true);
        }
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String((e as { info?: string })?.info ?? e));
    }
  }, []);

  useEffect(() => {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved && wallets.some((w) => w.key === saved) && !connected) void connect(saved);
  }, [wallets, connected, connect]);

  const disconnect = useCallback(() => {
    setConnected(null);
    localStorage.removeItem(STORAGE_KEY);
  }, []);

  const payer = useCallback(async () => {
    if (!connected) throw new Error("Connect a wallet first");
    const utxos = (await connected.api.getUtxos()) ?? [];
    if (utxos.length === 0) throw new Error("This wallet has no funds on preprod. Use the preprod faucet first.");
    return { changeAddress: await connected.api.getChangeAddress(), utxos };
  }, [connected]);

  const signAndSubmit = useCallback(
    async (tx: string) => {
      if (!connected) throw new Error("Connect a wallet first");
      const witness = await connected.api.signTx(tx, true);
      const res = await fetch("/api/submit", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ tx, witness }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? "Submit failed");
      return body.txHash as string;
    },
    [connected],
  );

  return (
    <WalletContext.Provider
      value={{
        wallets,
        connected,
        error,
        connect,
        disconnect,
        openPicker: (then) => {
          afterConnect.current = then ?? null;
          setPicker(true);
        },
        openGuide: () => setGuide(true),
        payer,
        signAndSubmit,
      }}
    >
      {children}
      <WalletModal
        open={picker}
        onClose={() => {
          afterConnect.current = null;
          setPicker(false);
        }}
        wallets={wallets}
        connect={connect}
        error={error}
      />
      <GuideModal open={guide} onClose={() => setGuide(false)} />
    </WalletContext.Provider>
  );
}

export function useWallet(): WalletState {
  const ctx = useContext(WalletContext);
  if (!ctx) throw new Error("useWallet outside WalletProvider");
  return ctx;
}

/** POST JSON to an API route; throws the route's error message. */
export async function api<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = await res.json();
  if (!res.ok) throw new Error(json.error ?? `Request failed (${res.status})`);
  return json as T;
}
