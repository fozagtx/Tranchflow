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
  /** Marked as a team allocation at launch (never tradable). */
  team: boolean;
  /** Backed by tranche tokens: the lock pays whoever burns them. */
  tradable: boolean;
  /** Unit of its tranche token, when tradable. */
  trancheUnit?: string;
};

/** One tranche token of a launch: a claim on real tokens unlocking on one day. */
export type TrancheView = {
  unit: string;
  /** Readable asset name, like STEADY.20270601. */
  name: string;
  /** When the backing locks open (00:00 UTC). */
  unlocksAt: number;
  /** Real tokens still locked behind it: what all its holders can redeem. */
  locked: string;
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
  /** Tranche tokens this launch minted, one per unlock day. */
  tranches: TrancheView[];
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
