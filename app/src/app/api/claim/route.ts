import { attemptEarlyWithdrawal, buildClaim } from "unrugged-launch-off-chain";

import { builder, chainNow, lockAt } from "@/lib/server";
import { BadRequest, failure, hex, payer } from "@/lib/validate";

/**
 * mode "claim": build a claim of what has vested in one lock, UNSIGNED.
 * mode "early": try to take the whole lock now. The vesting validator rejects
 * it while building; the response carries its reason (nothing to sign).
 */
export async function POST(request: Request) {
  try {
    const body = await request.json();
    const txHash = hex(body?.lock?.txHash, "lock.txHash", 32);
    const outputIndex = Number(body?.lock?.outputIndex);
    if (!Number.isSafeInteger(outputIndex) || outputIndex < 0) throw new BadRequest("Bad lock index");
    const lock = await lockAt(txHash, outputIndex);
    const args = { builder: await builder(), payer: payer(body), lock, now: await chainNow() };
    if (body?.mode === "early") {
      const outcome = await attemptEarlyWithdrawal(args);
      return outcome.rejected
        ? Response.json({ rejected: true, reason: outcome.reason })
        : Response.json({ rejected: false, tx: outcome.built.tx });
    }
    if (args.now <= lock.datum.startTime) throw new BadRequest("Nothing has vested yet: the cliff has not passed");
    const built = await buildClaim(args);
    return Response.json({ tx: built.tx, txHash: built.txHash });
  } catch (e) {
    return failure(e);
  }
}
