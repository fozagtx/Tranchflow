import { badgeThresholds, chain, settings } from "@/lib/server";
import { failure } from "@/lib/validate";

/** The current launch fee, as the Settings UTxO holds it. */
export async function GET() {
  try {
    const [s, c] = await Promise.all([settings(), chain()]);
    return Response.json({
      network: c.name,
      launchFee: s.fee.launchFee.toString(),
      feeKeyHash: s.fee.feeKeyHash,
      settingsPolicy: s.ref.policyId,
      badge: badgeThresholds(),
    });
  } catch (e) {
    return failure(e);
  }
}
