import { locksOfKey } from "@/lib/server";
import { failure, hex } from "@/lib/validate";

/** Locks for and by a wallet's payment key. */
export async function GET(request: Request) {
  try {
    const key = hex(new URL(request.url).searchParams.get("key"), "Key", 28);
    return Response.json(await locksOfKey(key));
  } catch (e) {
    return failure(e);
  }
}
