import { holdingsOf } from "@/lib/server";
import { failure, payer } from "@/lib/validate";

/** The native tokens in the connected wallet, for the lock forms' token picker. */
export async function POST(request: Request) {
  try {
    return Response.json(await holdingsOf(payer(await request.json())));
  } catch (e) {
    return failure(e);
  }
}
