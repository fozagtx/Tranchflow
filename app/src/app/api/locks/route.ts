import { buildLocks, dateLock, type LockKind, type LockSpec, LOCKS_PER_TX, vestingSchedule } from "unrugged-launch-off-chain";

import { builder, chain, chainNow } from "@/lib/server";
import { BadRequest, beneficiary, failure, hex, nonNegativeMs, payer, positiveBigInt } from "@/lib/validate";

const KINDS: LockKind[] = ["lock", "vesting", "airdrop", "payment"];
const MAX_MS = 50 * 365 * 86_400_000;

/**
 * Build one lock transaction (up to LOCKS_PER_TX recipients) for the connected
 * wallet, UNSIGNED. Every recipient shares one schedule:
 *   { type: "date", unlockAt }                  everything unlocks at unlockAt
 *   { type: "linear", startAt?, cliffMs, durationMs }  cliff, then linear
 * Times are computed against the chain's clock, not the browser's.
 */
export async function POST(request: Request) {
  try {
    const body = await request.json();
    const c = await chain();
    const now = await chainNow();
    const unit = hex(body?.unit, "Token");
    if (unit.length < 56 || unit.length > 120) throw new BadRequest("Pick a native token");
    const kind = body?.kind as LockKind;
    if (!KINDS.includes(kind)) throw new BadRequest("Unknown lock type");
    const name = typeof body?.name === "string" ? body.name.trim().slice(0, 60) : "";
    if (!Array.isArray(body?.rows) || body.rows.length === 0 || body.rows.length > LOCKS_PER_TX) {
      throw new BadRequest(`Give 1 to ${LOCKS_PER_TX} recipients per transaction`);
    }
    const schedule = body?.schedule ?? {};
    const specs: LockSpec[] = body.rows.map((r: any, i: number) => {
      const who = beneficiary(r?.recipient, c.networkId);
      const amount = positiveBigInt(r?.amount, `Row ${i + 1} amount`);
      const label = typeof r?.label === "string" ? r.label.slice(0, 40) : undefined;
      if (schedule.type === "date") {
        const unlockAt = Number(schedule.unlockAt);
        if (!Number.isSafeInteger(unlockAt) || unlockAt <= now || unlockAt > now + MAX_MS) {
          throw new BadRequest("The unlock date must be in the future");
        }
        return dateLock(who, amount, unlockAt, label);
      }
      if (schedule.type === "linear") {
        const startAt = schedule.startAt == null ? now : Number(schedule.startAt);
        if (!Number.isSafeInteger(startAt) || startAt < now - 86_400_000 || startAt > now + MAX_MS) {
          throw new BadRequest("The start date is out of range");
        }
        const cliffMs = nonNegativeMs(schedule.cliffMs, "Cliff");
        const durationMs = nonNegativeMs(schedule.durationMs, "Duration");
        if (durationMs < 60_000) throw new BadRequest("Vesting must last at least a minute");
        return vestingSchedule(who, amount, startAt, cliffMs, durationMs, label);
      }
      throw new BadRequest("Unknown schedule");
    });
    const { built, total } = await buildLocks({
      builder: await builder(),
      payer: payer(body),
      unit,
      kind,
      name,
      specs,
      networkId: c.networkId,
      now,
    });
    return Response.json({ tx: built.tx, txHash: built.txHash, fee: built.fee.toString(), total: total.toString() });
  } catch (e) {
    return failure(e);
  }
}
