/** ReburiedAnimation - decorative SVG: the tombstone sinks and soil covers it (REQ-D3.6). */

export function ReburiedAnimation() {
  return (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 160 120" className="w-40 h-30" role="presentation">
      <defs>
        <clipPath id="rn-reburied-clip">
          <rect x="0" y="0" width="160" height="100" />
        </clipPath>
      </defs>
      <g clipPath="url(#rn-reburied-clip)">
        <g className="rn-tombstone-sink">
          <path d="M50 100V40a30 30 0 0 1 60 0v60z" fill="#78716c" />
          <path d="M80 30v30M68 42h24" stroke="#292524" strokeWidth="4" />
        </g>
      </g>
      <g className="rn-soil-cover">
        <path d="M0 84q20-10 40 0t40 0 40 0 40 0V120H0z" fill="#3b2a1e" />
      </g>
    </svg>
  );
}
