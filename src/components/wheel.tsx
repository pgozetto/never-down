/** The ship's wheel from src/app/icon.svg. `tile` adds the dark square behind it. */
export function Wheel({ size, tile }: { size: number; tile?: boolean }) {
  return (
    <svg width={size} height={size} viewBox={tile ? "0 0 64 64" : "5 5 54 54"} aria-hidden="true">
      {tile && <rect width="64" height="64" rx="14" fill="#031927" />}
      <path d="M32 32L32 12M32 32L46.14 17.86M32 32L52 32M32 32L46.14 46.14M32 32L32 52M32 32L17.86 46.14M32 32L12 32M32 32L17.86 17.86" fill="none" stroke="#9dd1f1" strokeWidth="3.2"/>
      <path d="M32 11L32 8.6M46.85 17.15L48.55 15.45M53 32L55.4 32M46.85 46.85L48.55 48.55M32 53L32 55.4M17.15 46.85L15.45 48.55M11 32L8.6 32M17.15 17.15L15.45 15.45" fill="none" stroke="#9dd1f1" strokeWidth="5.4" strokeLinecap="round"/>
      <circle cx="32" cy="32" r="14.6" fill="none" stroke="#9dd1f1" strokeWidth="4.6"/>
      <circle cx="32" cy="32" r="6.6" fill="#ba1200" stroke="#031927" strokeWidth="2.2"/>
    </svg>
  );
}
