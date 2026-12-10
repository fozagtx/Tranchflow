import { positionsOf } from "@/lib/server";
import { failure, hex } from "@/lib/validate";

/** The vesting positions whose beneficiary is the given payment key hash. */
export async function GET(request: Request) {
  try {
    const key = hex(new URL(request.url).searchParams.get("key"), "key", 28);
    return Response.json(await positionsOf(key));
  } catch (e) {
    return failure(e);
  }
}
