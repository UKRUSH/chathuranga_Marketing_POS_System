import { cn } from "@/lib/utils";

/**
 * Decorative illustration for the sign-in screens: the business in one loop — the warehouse
 * door rolls up, the van drives the route to a shop, a parcel is handed over, "Delivered".
 * Pure SVG + CSS keyframes (app/globals.css, "Sign-in scene"); a still frame when the user
 * prefers reduced motion. Hidden from screen readers.
 *
 * `tone="nav"` sits on the navy brand panel; `"canvas"` on the light page (phones).
 * `compact` crops to the street (no route map) for small screens.
 */
export function DeliveryScene({ tone = "nav", compact = false, className }: { tone?: "nav" | "canvas"; compact?: boolean; className?: string }) {
  return (
    <svg
      aria-hidden
      focusable="false"
      viewBox={compact ? "0 92 520 204" : "0 0 520 296"}
      data-tone={tone}
      data-compact={compact ? "" : undefined}
      className={cn("ls-scene block h-auto w-full overflow-hidden", className)}
    >
      <defs>
        <pattern id="ls-dots" width="16" height="16" patternUnits="userSpaceOnUse">
          <circle cx="2" cy="2" r="1" className="ls-dot" />
        </pattern>
        <linearGradient id="ls-beam" x1="0" x2="1">
          <stop offset="0" stopColor="var(--chart-3)" stopOpacity="0.45" />
          <stop offset="1" stopColor="var(--chart-3)" stopOpacity="0" />
        </linearGradient>
      </defs>

      {/* map texture */}
      <rect width="520" height="250" fill="url(#ls-dots)" />

      {/* ---------- route map ---------- */}
      <g className="ls-route">
        <path d="M 120 104 C 170 30, 250 34, 290 62 S 390 104, 440 82" pathLength="100" className="ls-route-track" />
        <path d="M 120 104 C 170 30, 250 34, 290 62 S 390 104, 440 82" pathLength="100" className="ls-route-progress" />
        <circle cx="205" cy="45" r="4" className="ls-stop" />
        <circle cx="330" cy="86" r="4" className="ls-stop" />
      </g>

      {/* ---------- warehouse ---------- */}
      <g>
        <rect x="24" y="148" width="148" height="102" rx="3" className="ls-building" />
        <path d="M 14 152 L 98 110 L 182 152 Z" className="ls-roof" />
        <rect x="70" y="126" width="56" height="13" rx="3" className="ls-sign" />
        <text x="98" y="135.5" textAnchor="middle" className="ls-sign-text">
          WAREHOUSE
        </text>
        <circle cx="164" cy="141" r="3" className="ls-beacon" />
        {/* stock on pallets */}
        <g className="ls-boxes">
          <rect x="34" y="214" width="22" height="18" rx="2" />
          <rect x="58" y="214" width="22" height="18" rx="2" />
          <rect x="46" y="194" width="22" height="18" rx="2" />
          <rect x="34" y="232" width="46" height="4" rx="1" className="ls-pallet" />
        </g>
        {/* loading bay with roll-up door */}
        <rect x="98" y="180" width="62" height="70" rx="2" className="ls-bay" />
        <g className="ls-door">
          <rect x="98" y="180" width="62" height="70" rx="2" className="ls-door-panel" />
          {[192, 204, 216, 228, 240].map((y) => (
            <line key={y} x1="102" x2="156" y1={y} y2={y} className="ls-door-slat" />
          ))}
        </g>
      </g>

      {/* ---------- shop ---------- */}
      <g>
        <rect x="384" y="172" width="116" height="78" rx="3" className="ls-building" />
        <rect x="402" y="142" width="80" height="13" rx="3" className="ls-sign" />
        <text x="442" y="151.5" textAnchor="middle" className="ls-sign-text">
          GROCERY
        </text>
        {/* awning */}
        {Array.from({ length: 8 }, (_, i) => (
          <rect key={i} x={378 + i * 16} y="158" width="16" height="16" className={i % 2 ? "ls-awning-b" : "ls-awning-a"} />
        ))}
        {Array.from({ length: 8 }, (_, i) => (
          <circle key={i} cx={386 + i * 16} cy="174" r="8" className={i % 2 ? "ls-awning-b" : "ls-awning-a"} />
        ))}
        <rect x="394" y="194" width="46" height="30" rx="2" className="ls-window" />
        <line x1="394" x2="440" y1="209" y2="209" className="ls-shelf" />
        <rect x="452" y="204" width="28" height="46" rx="2" className="ls-shop-door" />
        <circle cx="474" cy="228" r="1.6" className="ls-knob" />
      </g>

      {/* destination pin */}
      <g transform="translate(440 82)">
        <circle r="7" className="ls-pin-pulse" />
        <path d="M 0 6 C -9 -4, -9 -14, 0 -16 C 9 -14, 9 -4, 0 6 Z" className="ls-pin" />
        <circle cy="-8" r="3" className="ls-pin-dot" />
      </g>

      {/* ---------- road ---------- */}
      <rect x="0" y="250" width="520" height="2" className="ls-kerb" />
      <rect x="0" y="252" width="520" height="34" className="ls-road" />
      <line x1="0" x2="520" y1="269" y2="269" className="ls-lane" />

      {/* parcel handed over at the shop */}
      <g transform="translate(398 234)">
        <g className="ls-parcel">
          <rect x="-7" y="-7" width="14" height="12" rx="1.5" className="ls-parcel-box" />
          <line x1="0" x2="0" y1="-7" y2="5" className="ls-parcel-tape" />
        </g>
      </g>

      {/* ---------- van ---------- */}
      <g transform="translate(104 200)">
        <g className="ls-van">
          <path d="M 98 30 L 150 20 L 150 44 Z" fill="url(#ls-beam)" className="ls-beam" />
          <ellipse cx="50" cy="62" rx="48" ry="4" className="ls-shadow" />
          <g className="ls-speed">
            <line x1="-26" x2="-8" y1="20" y2="20" />
            <line x1="-34" x2="-10" y1="32" y2="32" />
            <line x1="-22" x2="-8" y1="44" y2="44" />
          </g>
          {/* cargo box */}
          <rect x="0" y="6" width="64" height="44" rx="4" className="ls-van-body" />
          <rect x="0" y="34" width="64" height="5" className="ls-van-stripe" />
          <text x="32" y="27" textAnchor="middle" className="ls-van-text">
            CMS
          </text>
          {/* cab */}
          <path d="M 64 16 L 84 16 C 90 16, 93 20, 96 28 L 98 36 L 98 50 L 64 50 Z" className="ls-cab" />
          <path d="M 68 20 L 83 20 C 87 20, 89 24, 91 31 L 68 31 Z" className="ls-glass" />
          <rect x="94" y="38" width="4" height="4" rx="1" className="ls-headlight" />
          {/* wheels */}
          {[20, 78].map((cx) => (
            <g key={cx} transform={`translate(${cx} 51)`}>
              <g className="ls-wheel">
                <circle r="9" className="ls-tyre" />
                <circle r="4" className="ls-hub" />
                <line x1="-4" x2="4" y1="0" y2="0" className="ls-spoke" />
                <line x1="0" x2="0" y1="-4" y2="4" className="ls-spoke" />
              </g>
            </g>
          ))}
        </g>
      </g>

      {/* "Delivered" confirmation */}
      <g transform="translate(372 98)">
        <g className="ls-bubble">
          <rect x="0" y="0" width="112" height="26" rx="13" className="ls-bubble-bg" />
          <circle cx="14" cy="13" r="8" className="ls-check-bg" />
          <path d="M 10 13 L 13 16 L 18.5 10" className="ls-check" />
          <text x="28" y="17" className="ls-bubble-text">
            Delivered
          </text>
        </g>
      </g>
    </svg>
  );
}
