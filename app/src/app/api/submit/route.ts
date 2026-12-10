import { addWitnesses } from "unrugged-launch-off-chain";

import { chain } from "@/lib/server";
import { failure, hex } from "@/lib/validate";

/**
 * Add the wallet's witness set to a transaction this server built, and submit
 * it. addWitnesses checks every witness against the body.
 */
export async function POST(request: Request) {
  try {
    const body = await request.json();
    const signed = await addWitnesses(hex(body?.tx, "tx"), hex(body?.witness, "witness"));
    const txHash = await (await chain()).provider.submitTx(signed);
    return Response.json({ txHash });
  } catch (e) {
    return failure(e);
  }
}
