/** Unrugged mark: a closed ring (the lock) holding a check. */
export function Mark({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="9.1" stroke="currentColor" strokeWidth="1.4" />
      <path d="M7.8 12.3l2.7 2.7 5.7-6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="12" cy="2.9" r="1.5" fill="currentColor" />
    </svg>
  );
}
