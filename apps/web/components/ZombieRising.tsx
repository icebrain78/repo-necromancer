/** ZombieRising - decorative SVG of a zombie hand and head rising from the grave (REQ-D3.5). */

export function ZombieRising() {
  return (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 160 120" className="w-40 h-30" role="presentation">
      <defs>
        <clipPath id="rn-grave-clip">
          <rect x="0" y="0" width="160" height="92" />
        </clipPath>
      </defs>
      <g clipPath="url(#rn-grave-clip)">
        <g className="rn-zombie-rise">
          <circle cx="80" cy="60" r="22" fill="#86efac" />
          <circle cx="72" cy="56" r="4" fill="#0b0a10" />
          <circle cx="89" cy="56" r="4" fill="#0b0a10" />
          <path d="M70 70q10 8 20 0" stroke="#0b0a10" strokeWidth="3" fill="none" />
          <rect x="30" y="50" width="12" height="50" rx="6" fill="#86efac" />
          <rect x="118" y="40" width="12" height="60" rx="6" fill="#86efac" />
        </g>
      </g>
      <path d="M0 92q20-10 40 0t40 0 40 0 40 0V120H0z" fill="#3b2a1e" />
    </svg>
  );
}
