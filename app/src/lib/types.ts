// Shapes shared by the server routes and the pages. Everything is JSON-safe:
// token amounts are decimal strings, times are POSIX milliseconds.

export type AllocationView = {
  index: number;
  label: string;
  beneficiary: string;
  amount: string;
  startTime: number;
  endTime: number;
  recoveryTime: number;
  locked: string;
  vested: string;
  released: string;
  claimable: string;
  locks: { txHash: string; outputIndex: number; remaining: string }[];
};

export type LaunchView = {
  status: "verified";
  policyId: string;
  unit: string;
  ticker: string;
  tokenName: string;
  supply: string;
  /** Units outstanding now (the supply less any burns). */
  outstanding: string;
  launchTx: string;
  launchedAt: number | null;
  locker: string;
  vestingAddress: string;
  settingsPolicy: string;
  allocations: AllocationView[];
  totals: { locked: string; released: string; unlocked: string; committed: string };
  badge: boolean;
  now: number;
};

export type TrustResult =
  | LaunchView
  | { status: "not-found"; policyId: string }
  | { status: "not-ours"; policyId: string; reason: string };

export type LaunchListItem = {
  policyId: string;
  ticker: string;
  supply: string;
  lockedBps: number;
  launchTx: string;
};

export type Position = {
  policyId: string;
  ticker: string;
  unit: string;
  verified: boolean;
  txHash: string;
  outputIndex: number;
  remaining: string;
  total: string;
  startTime: number;
  endTime: number;
  recoveryTime: number;
  vested: string;
  claimable: string;
};

export type Holding = { unit: string; policyId: string; name: string; quantity: string };

export type LockKindView = "launch" | "lock" | "vesting" | "airdrop" | "payment";

/** One vesting UTxO holding a token, with what it releases and when. */
export type LockRow = {
  txHash: string;
  outputIndex: number;
  unit: string;
  ticker: string;
  kind: LockKindView;
  name: string;
  beneficiary: string;
  locker: string;
  total: string;
  remaining: string;
  startTime: number;
  endTime: number;
  recoveryTime: number;
  vested: string;
  claimable: string;
};
