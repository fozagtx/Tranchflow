import Link from "next/link";

// Tranchflow mark: three tranches stepping up. The two released ones are
// solid; the last, still locked, is yellow with a keyhole.
export function Mark({ size = 22 }: { size?: number | string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="1.500" y="13.5" width="6" height="8.500" rx="1.8" fill="#111110" />
      <rect x="9" y="8" width="6" height="14" rx="1.8" fill="#111110" />
      <rect x="16.5" y="2" width="6" height="20" rx="1.8" fill="#FFC81E" />
      <circle cx="19.5" cy="10.6" r="1.4" fill="#111110" />
      <path d="M19.5 11.4V14.4" stroke="#111110" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

export function Wordmark({ href = "/" }: { href?: string }) {
  return (
    <Link href={href} className="wordmark" aria-label="Tranchflow home">
      <Mark size="1.05em" />
      <span>Tranchflow</span>
    </Link>
  );
}
