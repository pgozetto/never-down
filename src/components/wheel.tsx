const SHAPE = "M30.4 24.4L30.4 10L33.6 10L33.6 24.4ZM36.24 25.49L46.42 15.31L48.69 17.58L38.51 27.76ZM39.6 30.4L54 30.4L54 33.6L39.6 33.6ZM38.51 36.24L48.69 46.42L46.42 48.69L36.24 38.51ZM33.6 39.6L33.6 54L30.4 54L30.4 39.6ZM27.76 38.51L17.58 48.69L15.31 46.42L25.49 36.24ZM24.4 33.6L10 33.6L10 30.4L24.4 30.4ZM25.49 27.76L15.31 17.58L17.58 15.31L27.76 25.49ZM29.9 12.6L28.7 5.4L35.3 5.4L34.1 12.6ZM44.23 16.8L48.48 10.86L53.14 15.52L47.2 19.77ZM51.4 29.9L58.6 28.7L58.6 35.3L51.4 34.1ZM47.2 44.23L53.14 48.48L48.48 53.14L44.23 47.2ZM34.1 51.4L35.3 58.6L28.7 58.6L29.9 51.4ZM19.77 47.2L15.52 53.14L10.86 48.48L16.8 44.23ZM12.6 34.1L5.4 35.3L5.4 28.7L12.6 29.9ZM16.8 19.77L10.86 15.52L15.52 10.86L19.77 16.8ZM32 15.2a16.8 16.8 0 1 1 0 33.6a16.8 16.8 0 1 1 0 -33.6ZM32 20a12 12 0 1 0 0 24a12 12 0 1 0 0 -24Z";

/** The ship's wheel from src/app/icon.svg in one flat color: that of the text around it. */
export function Wheel({ size }: { size: number }) {
  return (
    <svg className="wheel" width={size} height={size} viewBox="4 4 56 56" aria-hidden="true">
      <path d={SHAPE} fill="currentColor" /><circle cx="32" cy="32" r="4.9" fill="#ba1200" />
    </svg>
  );
}

/** Turns while something loads. It stays hidden for the first half second, so a fast page shows no flicker. */
export function Loader() {
  return <div className="loader" role="status" aria-label="Loading"><Wheel size={56} /></div>;
}
