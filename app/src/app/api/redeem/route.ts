import { buildRedeem } from "unrugged-launch-off-chain";

import { builder, chainNow, trancheRedemption } from "@/lib/server";
import { BadRequest, failure, hex, payer, positiveBigInt } from "@/lib/validate";

/**
 * Redeem tranche tokens: burn `amount` of them and take the same number of
 * real tokens out of that day's locks, UNSIGNED. Anyone holding the tranche
 * token can redeem, from its unlock day on; the redeem script checks the burn
 * matches what leaves the locks.
 */
export async function POST(request: Request) {
  try {
    const body = await request.json();
    const unit = hex(body?.unit, "unit");
    if (unit.length <= 56 || unit.length > 56 + 64) throw new BadRequest("unit must be a policy id and asset name");
    const amount = positiveBigInt(body?.amount, "amount");
    const { terms, locks, networkId } = await trancheRedemption(unit);
    const built = await buildRedeem({
      builder: await builder(),
      payer: payer(body),
      terms,
      locks,
      amount,
      now: await chainNow(),
      networkId,
    });
    return Response.json({ tx: built.tx, txHash: built.txHash });
  } catch (e) {
    return failure(e);
  }
}
