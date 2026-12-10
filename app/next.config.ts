import path from "node:path";

import type { NextConfig } from "next";

// The off-chain library (../off-chain, linked as a file: dependency) and
// MeshJS run only in route handlers and server components. They load
// WebAssembly and Node built-ins, so Next requires them at runtime instead of
// bundling them. The repo root is Turbopack's root so the link resolves.
const nextConfig: NextConfig = {
  turbopack: { root: path.join(__dirname, "..") },
  serverExternalPackages: [
    "unrugged-launch-off-chain",
    "@meshsdk/core",
    "@meshsdk/core-cst",
    "@contracts-library/meshjs",
  ],
};

export default nextConfig;
