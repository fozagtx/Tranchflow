// Input checks for the API routes. The browser is untrusted: every field is
// re-checked here before anything is built.

import { paymentKeyHash } from "unrugged-launch-off-chain";

export class BadRequest extends Error {}

export function hex(value: unknown, name: string, bytes?: number): string {
  if (typeof value !== "string" || !/^[0-9a-fA-F]*$/.test(value) || value.length % 2 !== 0) {
    throw new BadRequest(`${name} must be hex`);
  }
  if (bytes !== undefined && value.length !== bytes * 2) throw new BadRequest(`${name} has the wrong length`);
  return value.toLowerCase();
}

/** The wallet as CIP-30 hands it over: change address and UTxOs, all hex CBOR. */
export function payer(body: any): { changeAddress: string; utxos: string[] } {
  const changeAddress = hex(body?.changeAddress, "changeAddress");
  const utxos = body?.utxos;
  if (!Array.isArray(utxos) || utxos.length === 0) throw new BadRequest("The wallet has no UTxOs");
  if (utxos.length > 500) throw new BadRequest("Too many UTxOs");
  return { changeAddress, utxos: utxos.map((u: unknown) => hex(u, "utxo")) };
}

/** A beneficiary given as a payment key hash or a bech32 address. */
export function beneficiary(value: unknown, networkId: number): string {
  if (typeof value !== "string") throw new BadRequest("Beneficiary missing");
  const v = value.trim();
  if (/^[0-9a-fA-F]{56}$/.test(v)) return v.toLowerCase();
  const prefix = networkId === 1 ? "addr1" : "addr_test1";
  if (!v.startsWith(prefix)) throw new BadRequest(`Beneficiary must be a ${prefix}… address or a key hash`);
  try {
    return paymentKeyHash(v);
  } catch {
    throw new BadRequest("Beneficiary address has no payment key (script addresses are not supported)");
  }
}

export function positiveBigInt(value: unknown, name: string): bigint {
  if (typeof value !== "string" || !/^[1-9][0-9]{0,18}$/.test(value)) {
    throw new BadRequest(`${name} must be a positive whole number`);
  }
  const n = BigInt(value);
  if (n > 9_223_372_036_854_775_807n) throw new BadRequest(`${name} is too large`);
  return n;
}

export function nonNegativeMs(value: unknown, name: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw new BadRequest(`${name} must be a non-negative number of milliseconds`);
  }
  return value;
}

export function ticker(value: unknown): string {
  if (typeof value !== "string") throw new BadRequest("Ticker missing");
  const t = value.trim();
  if (!/^[A-Za-z0-9]{1,32}$/.test(t)) throw new BadRequest("Ticker: 1 to 32 letters or digits");
  return t;
}

/** Turn any thrown error into a JSON response; BadRequest is the client's fault. */
export function failure(e: unknown): Response {
  const message = e instanceof Error ? e.message : String(e);
  return Response.json({ error: message }, { status: e instanceof BadRequest ? 400 : 500 });
}
