import { Activity, Bike, Dumbbell, Footprints, Mountain, Waves } from "lucide-react";

/**
 * Muñequito corriendo dibujado a trazos (sin dependencias).
 * Cabeza sólida + tronco inclinado, brazos en bombeo y piernas en zancada.
 * Deliberadamente sin pies ni huellas: correr nunca usa `Footprints`.
 */
function RunnerGlyph() {
  return (
    <>
      <circle cx="15.8" cy="4.4" r="1.9" fill="currentColor" stroke="none" />
      {/* Tronco inclinado hacia adelante */}
      <path d="M14.8 6.7 11.8 11.2" />
      {/* Brazo delantero flexionado, mano alta junto a la cara */}
      <path d="M14.4 7.6 16.9 10 15.4 8.1" />
      {/* Brazo trasero flexionado, mano baja junto a la cadera */}
      <path d="M14.4 7.6 12.2 10.6 10.8 12.6" />
      {/* Pierna delantera: rodilla alta y pie descendiendo */}
      <path d="M11.8 11.2 14.9 13.9 16.1 18.6" />
      {/* Pierna trasera en extensión */}
      <path d="M11.8 11.2 8.8 14.9 5.1 16.9" />
    </>
  );
}

const SVG_PROPS = {
  viewBox: "0 0 24 24",
  width: 24,
  height: 24,
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  "aria-hidden": true,
  focusable: false,
} as const;

export function RunningPersonIcon({ className }: { className?: string }) {
  return (
    <svg {...SVG_PROPS} className={className}>
      <RunnerGlyph />
    </svg>
  );
}

/** Carrera en pantalla: el mismo corredor dentro del marco de un monitor. */
function VirtualRunningPersonIcon({ className }: { className?: string }) {
  return (
    <svg {...SVG_PROPS} className={className}>
      <rect x="2.5" y="3" width="19" height="13" rx="2" />
      <path d="M12 16v3" />
      <path d="M8.5 19.5h7" />
      <g transform="translate(4.4 2.8) scale(0.66)">
        <RunnerGlyph />
      </g>
    </svg>
  );
}

/** Carrera de montaña: corredor algo elevado sobre una línea de cumbres. */
function TrailRunningPersonIcon({ className }: { className?: string }) {
  return (
    <svg {...SVG_PROPS} className={className}>
      <g transform="translate(1 -1.4) scale(0.88)">
        <RunnerGlyph />
      </g>
      <path d="M2.5 20.8 6.5 16.9l2.7 2.7 3.6-3 3.2 2.8 2-1.6 3.5 3" />
    </svg>
  );
}

export function ActivityTypeIcon({
  type,
  className,
}: {
  type?: string | null;
  className?: string;
}) {
  const key = (type ?? "").trim().toLowerCase().replace(/[\s_-]+/g, "");

  switch (key) {
    case "run":
      return <RunningPersonIcon className={className} />;
    case "virtualrun":
      return <VirtualRunningPersonIcon className={className} />;
    case "trailrun":
      return <TrailRunningPersonIcon className={className} />;
    case "ride":
    case "virtualride":
      return <Bike className={className} aria-hidden="true" />;
    case "swim":
      return <Waves className={className} aria-hidden="true" />;
    case "walk":
      return <Footprints className={className} aria-hidden="true" />;
    case "hike":
      return <Mountain className={className} aria-hidden="true" />;
    case "weighttraining":
      return <Dumbbell className={className} aria-hidden="true" />;
    default:
      return <Activity className={className} aria-hidden="true" />;
  }
}
