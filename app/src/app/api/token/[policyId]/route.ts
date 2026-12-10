import { readLaunch } from "@/lib/server";
import { failure } from "@/lib/validate";

/** The trust page's data as JSON, for anyone who wants to check a lock. */
export async function GET(_request: Request, ctx: { params: Promise<{ policyId: string }> }) {
  try {
    const { policyId } = await ctx.params;
    return Response.json(await readLaunch(policyId.toLowerCase()));
  } catch (e) {
    return failure(e);
  }
}
