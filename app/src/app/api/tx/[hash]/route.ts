import { txConfirmed } from "@/lib/server";
import { failure, hex } from "@/lib/validate";

/** Whether a submitted transaction is on chain: batched airdrops wait on it. */
export async function GET(_request: Request, { params }: { params: Promise<{ hash: string }> }) {
  try {
    const { hash } = await params;
    return Response.json({ confirmed: await txConfirmed(hex(hash, "Transaction hash", 32)) });
  } catch (e) {
    return failure(e);
  }
}
