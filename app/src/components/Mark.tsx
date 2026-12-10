// Tranchflow mark: three tranches stepping up. The two released ones are
// solid; the last, still locked, is an outline with a keyhole.
export function Mark({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="2.5" y="13.5" width="5.2" height="8" rx="1.7" fill="currentColor" />
      <rect x="9.4" y="8.5" width="5.2" height="13" rx="1.7" fill="currentColor" />
      <rect x="17.1" y="3.3" width="4.6" height="17.4" rx="1.6" stroke="currentColor" strokeWidth="1.6" />
      <circle cx="19.4" cy="10.4" r="1.15" fill="currentColor" />
      <path d="M19.4 11.2V13.4" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
    </svg>
  );
}
