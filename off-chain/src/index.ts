// Library entry point. Re-exports the framework-agnostic core so the package
// can be imported from a backend or a frontend (the Next.js app imports it):
//
//   import { buildLaunch, verifyTerms } from "unrugged-launch-off-chain";
//
// Node-only helpers (environment, wallet from a mnemonic, deployment files)
// live behind the "unrugged-launch-off-chain/node" subpath so they never
// reach a browser bundle.
export * from "./contract.js";
export * from "./schedule.js";
export * from "./settings.js";

// The MeshJS pieces the app needs, re-exported so the app and this library
// share one copy of @meshsdk/core (classes are checked by identity).
export {
  addWitnesses,
  BlockfrostProvider,
  customNetwork,
  deserializeAddress,
  TxBuilder,
  YaciProvider,
} from "@meshsdk/core";
export {
  vestingScriptAddress,
  SETTINGS_TOKEN_NAME,
} from "@contracts-library/meshjs";
export * from "./locks.js";
export * from "./koios.js";
