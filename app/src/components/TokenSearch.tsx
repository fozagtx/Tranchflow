"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export function TokenSearch() {
  const router = useRouter();
  const [value, setValue] = useState("");
  const policy = value.trim().toLowerCase().slice(0, 56);
  const valid = /^[0-9a-f]{56}$/.test(policy);
  return (
    <form
      className="search"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) router.push(`/token/${policy}`);
      }}
    >
      <input
        className="input mono" style={{ borderRadius: 999, paddingLeft: 18 }}
        placeholder="Paste a policy id to check its lock"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        aria-label="Policy id"
      />
      <button className="btn" disabled={!valid}>
        Check lock
      </button>
    </form>
  );
}
