export function CuotaMark({ size = 30 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M34.93 4.15 A28 28 0 0 1 59.85 29.07 L47.42 30.38 A15.5 15.5 0 0 0 33.62 16.58 Z"
        fill="#A9D966"
      />
      <path
        d="M59.17 38.77 A28 28 0 0 1 33.95 59.93 L33.08 47.46 A15.5 15.5 0 0 0 47.04 35.75 Z"
        fill="#294FDB"
      />
      <path
        d="M30.05 59.93 A28 28 0 0 1 4.07 33.95 L16.54 33.08 A15.5 15.5 0 0 0 30.92 47.46 Z"
        fill="#294FDB"
      />
      <path
        d="M4.07 30.05 A28 28 0 0 1 30.05 4.07 L30.92 16.54 A15.5 15.5 0 0 0 16.54 30.92 Z"
        fill="#294FDB"
      />
    </svg>
  );
}
