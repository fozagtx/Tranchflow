import { mConStr0, serializeData } from "@meshsdk/core";
import { settingsDatumToData } from "@contracts-library/meshjs";
import { describe, expect, it } from "vitest";

import {
  decodeSettings,
  protocolSettingsData,
  type SettingsDeployment,
  settingsRefFor,
} from "./settings.js";

// Offline: Settings script derivation and datum encoding are pure.
const DEPLOYMENT: SettingsDeployment = {
  seedUtxo: {
    txHash: "0000000000000000000000000000000000000000000000000000000000000000",
    outputIndex: 0,
  },
  authKeyHash: "00000000000000000000000000000000000000000000000000000000",
  applyDelay: 0,
};

describe("ProtocolSettings off-chain", () => {
  it("derives the settings NFT and address from a deployment", () => {
    const ref = settingsRefFor(DEPLOYMENT, 0);
    expect(ref.policyId).toMatch(/^[0-9a-f]{56}$/);
    expect(ref.tokenName).toBe("73657474696e6773"); // "settings"
    expect(ref.address.startsWith("addr_test")).toBe(true);
  });

  it("binds the instance to its seed UTxO", () => {
    const other = { ...DEPLOYMENT, seedUtxo: { ...DEPLOYMENT.seedUtxo, outputIndex: 1 } };
    expect(settingsRefFor(other, 0).policyId).not.toBe(
      settingsRefFor(DEPLOYMENT, 0).policyId,
    );
  });

  const FEE = { launchFee: 100_000_000n, feeKeyHash: "ab".repeat(28) };
  const NEXT = { launchFee: 50_000_000n, feeKeyHash: "cd".repeat(28) };

  it("round-trips the launch fee and a pending change through the datum", () => {
    const cbor = serializeData(
      settingsDatumToData({
        current: protocolSettingsData(FEE),
        next: protocolSettingsData(NEXT),
        nextApply: 1_700_000_000_000,
      }),
      "Mesh",
    );
    expect(decodeSettings(cbor).state).toEqual({
      fee: FEE,
      pending: { fee: NEXT, applyAfter: 1_700_000_000_000 },
    });
  });

  it("decodes a datum with no pending proposal", () => {
    const cbor = serializeData(
      settingsDatumToData({ current: protocolSettingsData(FEE), next: null, nextApply: null }),
      "Mesh",
    );
    expect(decodeSettings(cbor).state).toEqual({ fee: FEE, pending: null });
  });

  it("refuses a negative fee or a malformed key hash", () => {
    expect(() => protocolSettingsData({ ...FEE, launchFee: -1n })).toThrow(/negative/);
    expect(() => protocolSettingsData({ ...FEE, feeKeyHash: "zz" })).toThrow(/key hash/);
  });

  it("rejects a value that is not a ProtocolSettings record", () => {
    const cbor = serializeData(
      settingsDatumToData({ current: mConStr0([5]), next: null, nextApply: null }),
      "Mesh",
    );
    expect(() => decodeSettings(cbor)).toThrow(/not a ProtocolSettings record/);
  });
});
