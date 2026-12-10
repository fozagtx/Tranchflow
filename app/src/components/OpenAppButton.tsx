"use client";

import { useRouter } from "next/navigation";
import type { ReactNode } from "react";

import { useWallet } from "@/lib/wallet";

/** "Open app": connect in place if needed, then go to the dashboard. */
export function OpenAppButton({ className, children = "Open app", onClick }: { className: string; children?: ReactNode; onClick?(): void }) {
  const { connected, openPicker } = useWallet();
  const router = useRouter();
  return (
    <button
      type="button"
      className={className}
      onClick={() => {
        onClick?.();
        if (connected) router.push("/dashboard");
        else openPicker(() => router.push("/dashboard"));
      }}
    >
      {children}
    </button>
  );
}
