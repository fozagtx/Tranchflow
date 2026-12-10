// Unrugged mark: a padlock whose body is a woven rug, fringe and all.
// The rug pattern is cut out (even-odd fill) so the mark works on any background.
export const MARK_BODY =
  "M6.1 10.2H17.9A1.6 1.6 0 0 1 19.5 11.8V17.2A1.6 1.6 0 0 1 17.9 18.8H6.1A1.6 1.6 0 0 1 4.5 17.2V11.8A1.6 1.6 0 0 1 6.1 10.2Z" +
  "M12 12.6L13.9 14.5L12 16.4L10.1 14.5Z" +
  "M7.7 13.6L8.6 14.5L7.7 15.4L6.8 14.5Z" +
  "M16.3 13.6L17.2 14.5L16.3 15.4L15.4 14.5Z";

export function Mark({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M8 10.2V7.6a4 4 0 0 1 8 0v2.6" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
      <path d={MARK_BODY} fill="currentColor" fillRule="evenodd" />
      <path d="M7 18.8v2.3M9.9 18.8v2.3M12 18.8v2.3M14.1 18.8v2.3M17 18.8v2.3" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
    </svg>
  );
}
