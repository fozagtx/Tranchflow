// Sluice mark: a gate held between two posts, with the water it lets through
// running out beneath it. The gate's slats are cut out (even-odd fill) so the
// mark works on any background.
export const GATE =
  "M7.4 3.2H16.6A1.3 1.3 0 0 1 17.9 4.5V11.4H6.1V4.5A1.3 1.3 0 0 1 7.4 3.2Z" +
  "M8.2 5.6H15.8V6.6H8.2Z M8.2 8.1H15.8V9.1H8.2Z";
const WAVES = "M2.5 15.6c1.6 0 1.6-1.3 3.2-1.3s1.6 1.3 3.2 1.3 1.6-1.3 3.1-1.3 1.6 1.3 3.2 1.3 1.6-1.3 3.2-1.3 1.6 1.3 3.1 1.3";
const WAVES2 = "M5.6 19.6c1.6 0 1.6-1.3 3.2-1.3s1.6 1.3 3.2 1.3 1.6-1.3 3.2-1.3 1.6 1.3 3.2 1.3";

export function Mark({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M4.2 2.2V12.6M19.8 2.2V12.6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      <path d={GATE} fill="currentColor" fillRule="evenodd" />
      <path d={WAVES} stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      <path d={WAVES2} stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeOpacity="0.55" />
    </svg>
  );
}
