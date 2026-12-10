// Koios: a free, public Cardano API (https://koios.rest) that needs no account
// or key. MeshJS's KoiosProvider covers UTxOs, protocol parameters, script
// evaluation and submission. The rest of this project also reads a few
// indexer records through Blockfrost-style `get(path)` calls; this subclass
// answers those paths from the equivalent Koios endpoints, so the same code
// runs on Koios, Blockfrost or a local Yaci devnet.

import { KoiosProvider } from "@meshsdk/core";

const BASE = {
  preprod: "https://preprod.koios.rest/api/v1",
  preview: "https://preview.koios.rest/api/v1",
  mainnet: "https://api.koios.rest/api/v1",
} as const;

export type KoiosNetwork = keyof typeof BASE;

/** Thrown for a record Koios does not have, like a Blockfrost 404. */
class NotFound extends Error {}

export class KoiosChainProvider extends KoiosProvider {
  readonly baseUrl: string;
  private readonly token?: string;

  /**
   * `token` is an optional Koios API key (koios.rest profile) for higher rate
   * limits. Without one the public tier is used, which needs no header at all
   * (the URL form of the parent constructor always sends "Bearer undefined",
   * which Koios rejects, so the network-name form is used).
   */
  constructor(network: KoiosNetwork, token?: string) {
    const name = network === "mainnet" ? "api" : network;
    if (token) super(name, token);
    else super(name);
    this.baseUrl = BASE[network];
    this.token = token || undefined;
  }

  private async call(path: string, body?: unknown): Promise<any> {
    const res = await fetch(`${this.baseUrl}/${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        accept: "application/json",
        ...(body === undefined ? {} : { "content-type": "application/json" }),
        ...(this.token ? { authorization: `Bearer ${this.token}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`Koios ${path}: HTTP ${res.status}`);
    return res.json();
  }

  /** Blockfrost-style paths used by this project, answered from Koios. */
  override async get(path: string): Promise<any> {
    const p = path.replace(/^\/+/, "");
    let m: RegExpMatchArray | null;

    if (p === "blocks/latest") {
      const [tip] = await this.call("tip");
      return { hash: tip.hash, height: tip.block_no, slot: tip.abs_slot, epoch: tip.epoch_no, time: tip.block_time };
    }
    if (p === "genesis") {
      const [g] = await this.call("genesis");
      return {
        network_magic: Number(g.networkmagic),
        system_start: Number(g.systemstart),
        slot_length: Number(g.slotlength),
        epoch_length: Number(g.epochlength),
      };
    }
    if ((m = p.match(/^txs\/([0-9a-f]{64})\/metadata$/))) {
      const [row] = await this.call("tx_metadata", { _tx_hashes: [m[1]] });
      if (!row) throw new NotFound(p);
      return Object.entries(row.metadata ?? {}).map(([label, json]) => ({ label, json_metadata: json }));
    }
    if ((m = p.match(/^txs\/([0-9a-f]{64})$/))) {
      const [row] = await this.call("tx_info", {
        _tx_hashes: [m[1]],
        _inputs: false,
        _metadata: false,
        _assets: false,
        _withdrawals: false,
        _certs: false,
        _scripts: false,
        _bytecode: false,
      });
      if (!row) throw new NotFound(p);
      return { hash: row.tx_hash, block_height: row.block_height, block_time: row.tx_timestamp ?? row.block_time };
    }
    if ((m = p.match(/^assets\/policy\/([0-9a-f]{56})$/))) {
      const rows: { asset_name: string; total_supply: string }[] = await this.call(
        `policy_asset_list?_asset_policy=${m[1]}`,
      );
      return rows.map((r) => ({ asset: m![1] + (r.asset_name ?? ""), quantity: r.total_supply }));
    }
    if ((m = p.match(/^assets\/([0-9a-f]{56})([0-9a-f]*)$/))) {
      const [row] = await this.call("asset_info", { _asset_list: [[m[1], m[2]]] });
      if (!row) throw new NotFound(p);
      return {
        asset: m[1] + m[2],
        policy_id: m[1],
        asset_name: m[2],
        quantity: row.total_supply,
        initial_mint_tx_hash: row.minting_tx_hash,
      };
    }
    // Koios cannot list transactions by metadata label; callers fall back to
    // scanning the vesting script's UTxOs, as on a local devnet.
    throw new NotFound(`Koios has no equivalent for ${p}`);
  }
}
