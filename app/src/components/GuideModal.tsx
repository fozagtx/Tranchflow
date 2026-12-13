"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

const STEPS = [
  {
    tag: "01",
    title: "Pick what to do",
    body: "Lock tokens until a date, vest them to a team with a cliff, airdrop them to a list of wallets, or mint a new token with its team share locked from the start and backer shares they can sell early.",
    href: "/lock",
    cta: "See the products",
  },
  {
    tag: "02",
    title: "Choose a token and a schedule",
    body: "Pick any native token in your wallet, then the recipients and how they unlock: one date, or a cliff and a vesting period. The summary shows exactly what will be locked.",
    href: "/vesting",
    cta: "Try vesting",
  },
  {
    tag: "03",
    title: "Sign in your wallet",
    body: "Tranchflow builds the transaction and your wallet shows it to you. Once signed, IOG's ContractsLibrary vesting contract holds the tokens. Nobody can move them early, us included.",
    href: "/lock",
    cta: "Lock tokens",
  },
  {
    tag: "04",
    title: "Share the proof, claim on schedule",
    body: "Every lock gets a public row on its token's page, linked to its transaction. Recipients open Claim and take what has vested. Holders of date tokens swap them on the token's page from the unlock day.",
    href: "/launches",
    cta: "Browse tokens",
  },
];

export function GuideModal({ open, onClose }: { open: boolean; onClose(): void }) {
  const [step, setStep] = useState(0);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  useEffect(() => {
    if (open) setStep(0);
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowRight") setStep((s) => Math.min(STEPS.length - 1, s + 1));
      if (e.key === "ArrowLeft") setStep((s) => Math.max(0, s - 1));
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [open, onClose]);
  if (!open || !mounted) return null;
  const s = STEPS[step]!;
  const last = step === STEPS.length - 1;

  return createPortal(
    <div className="wm-back" onClick={onClose}>
      <div className="gm" role="dialog" aria-modal="true" aria-label="How Tranchflow works" onClick={(e) => e.stopPropagation()}>
        <div className="gm-art" aria-hidden>
          <svg viewBox="0 0 300 150">
            {[0, 1, 2, 3].map((i) => (
              <rect
                key={i}
                x={30 + i * 64}
                y={110 - (i + 1) * 22}
                width="46"
                height={(i + 1) * 22 + 10}
                rx="10"
                className={i <= step ? "gm-bar gm-bar--on" : "gm-bar"}
              />
            ))}
          </svg>
        </div>
        <div className="gm-body">
          <div className="gm-head">
            <span className="gm-tag">
              Step {s.tag} of 0{STEPS.length}
            </span>
            <button className="wm-x" onClick={onClose} aria-label="Close">
              ×
            </button>
          </div>
          <h2>{s.title}</h2>
          <p>{s.body}</p>
          <div className="gm-dots">
            {STEPS.map((_, i) => (
              <button key={i} className={i === step ? "on" : ""} onClick={() => setStep(i)} aria-label={`Step ${i + 1}`} />
            ))}
          </div>
          <div className="gm-actions">
            <Link href={s.href} className="btn ghost" onClick={onClose}>
              {s.cta}
            </Link>
            {last ? (
              <button className="btn" onClick={onClose}>
                Go to dashboard
              </button>
            ) : (
              <button className="btn" onClick={() => setStep(step + 1)}>
                Next
              </button>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
