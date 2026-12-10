import { afterEach, describe, expect, it, vi } from "vitest";

import { KoiosChainProvider } from "./koios.js";

const TX = "aa".repeat(32);
const POLICY = "bb".repeat(28);

/** Answer Koios endpoints from a table and record what was asked. */
function stubKoios(table: Record<string, unknown>) {
  const calls: { path: string; body: unknown }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const path = url.replace("https://preprod.koios.rest/api/v1/", "");
      calls.push({ path, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      const key = Object.keys(table).find((k) => path.startsWith(k));
      return new Response(JSON.stringify(key ? table[key] : []), { status: 200 });
    }),
  );
  return calls;
}

afterEach(() => vi.unstubAllGlobals());

describe("KoiosChainProvider.get", () => {
  const k = new KoiosChainProvider("preprod");

  it("maps the chain tip to a Blockfrost-style latest block", async () => {
    stubKoios({ tip: [{ hash: "h", block_no: 9, abs_slot: 100, epoch_no: 3, block_time: 1700 }] });
    expect(await k.get("blocks/latest")).toEqual({ hash: "h", height: 9, slot: 100, epoch: 3, time: 1700 });
  });

  it("maps transaction metadata to label rows", async () => {
    const calls = stubKoios({ tx_metadata: [{ tx_hash: TX, metadata: { "7415": { v: 1 } } }] });
    expect(await k.get(`txs/${TX}/metadata`)).toEqual([{ label: "7415", json_metadata: { v: 1 } }]);
    expect(calls[0]!.body).toEqual({ _tx_hashes: [TX] });
  });

  it("throws for a transaction Koios does not know, like a 404", async () => {
    stubKoios({ tx_info: [] });
    await expect(k.get(`txs/${TX}`)).rejects.toThrow();
  });

  it("maps asset info and the assets of a policy", async () => {
    stubKoios({
      asset_info: [{ total_supply: "1000", minting_tx_hash: TX }],
      policy_asset_list: [{ asset_name: "4142", total_supply: "1000" }],
    });
    expect(await k.get(`assets/${POLICY}4142`)).toMatchObject({ quantity: "1000", initial_mint_tx_hash: TX });
    expect(await k.get(`assets/policy/${POLICY}`)).toEqual([{ asset: `${POLICY}4142`, quantity: "1000" }]);
  });

  it("refuses the metadata-label listing, so callers use their vesting-script fallback", async () => {
    stubKoios({});
    await expect(k.get("metadata/txs/labels/7414")).rejects.toThrow(/no equivalent/);
  });
});
