import { type AllocationSpec, buildLaunch, MAX_ALLOCATIONS, validateSpecs } from "unrugged-launch-off-chain";

import { builder, chain, chainNow, settings } from "@/lib/server";
import {
  BadRequest,
  beneficiary,
  failure,
  nonNegativeMs,
  payer,
  positiveBigInt,
  ticker,
} from "@/lib/validate";

/**
 * Build the launch transaction for the connected wallet. Returns it UNSIGNED;
 * the browser has the wallet sign it and posts the witness to /api/submit.
 */
export async function POST(request: Request) {
  try {
    const body = await request.json();
    const c = await chain();
    const supply = positiveBigInt(body?.supply, "Supply");
    if (!Array.isArray(body?.allocations) || body.allocations.length > MAX_ALLOCATIONS) {
      throw new BadRequest(`Give 1 to ${MAX_ALLOCATIONS} allocations`);
    }
    const specs: AllocationSpec[] = body.allocations.map((a: any, i: number) => ({
      label: typeof a?.label === "string" ? a.label.slice(0, 32) : `Allocation ${i + 1}`,
      beneficiary: beneficiary(a?.beneficiary, c.networkId),
      bps: Number(a?.bps),
      cliffMs: nonNegativeMs(a?.cliffMs, "Cliff"),
      durationMs: nonNegativeMs(a?.durationMs, "Duration"),
      team: a?.team === true,
      tradable: a?.tradable === true,
    }));
    const problems = validateSpecs(specs, supply);
    if (problems.length > 0) throw new BadRequest(problems.join(" "));
    const s = await settings();
    const { built, policyId, unit, terms } = await buildLaunch({
      builder: await builder(),
      payer: payer(body),
      ticker: ticker(body?.ticker),
      supply,
      specs,
      settings: { utxo: s.utxo!, ref: s.ref, fee: s.fee },
      now: await chainNow(),
      networkId: c.networkId,
      // A devnet forecasts only a few minutes of slots: keep the window short.
      ttlMs: c.name === "devnet" ? 60_000 : undefined,
    });
    return Response.json({
      tx: built.tx,
      txHash: built.txHash,
      fee: built.fee.toString(),
      launchFee: s.fee.launchFee.toString(),
      policyId,
      unit,
      allocations: terms.allocations.map((a) => ({
        ...a,
        amount: a.amount.toString(),
      })),
    });
  } catch (e) {
    return failure(e);
  }
}
