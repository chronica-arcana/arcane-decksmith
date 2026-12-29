/** Einfarbige Linien-Symbole; sie übernehmen Farbe und Größe der Umgebung und sehen auf jedem Gerät gleich aus. */
const PATHS = {
  filter: "M3 5h18l-7 8.5V20l-4-2v-4.5L3 5z",
  search: "M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM15.5 15.5 21 21",
  progress: "M12 21a9 9 0 1 1 9-9M8 12l3 3 9-10",
  stats: "M4 20h16M6.5 20v-7M12 20V5M17.5 20v-10",
  binder: "M6 3h12a1.5 1.5 0 0 1 1.5 1.5v15A1.5 1.5 0 0 1 18 21H6a1.5 1.5 0 0 1-1.5-1.5v-15A1.5 1.5 0 0 1 6 3zM9 3v18M2.5 8h4M2.5 16h4",
  menu: "M4 6h16M4 12h16M4 18h16",
  hand: "M4 8.5l5-2 4.5 12-5 2zM9.5 6 14 4l5.5 1.5L16 18l-3-.5",
  swords: "M4 3.5 15 15M20 3.5 9 15M4 3.5v3M4 3.5h3M20 3.5v3M20 3.5h-3M12.5 17.5l5-5M11.5 17.5l-5-5M15.5 15.5l4 4M8.5 15.5l-4 4"
} as const;

export type IconName = keyof typeof PATHS;

export default function Icon({ name, size = 22 }: { name: IconName; size?: number }) {
  return (
    <svg className="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}

/** Knopf nur mit Symbol. Die Beschriftung steht im Tooltip und für Vorleseprogramme bereit; `badge` zeigt z. B. aktive Filter. */
export function IconButton({ icon, label, badge = 0, pressed, onClick }: { icon: IconName; label: string; badge?: number; pressed?: boolean; onClick: () => void }) {
  return (
    <button type="button" className={`icon-button${badge > 0 ? " active" : ""}`} aria-label={badge > 0 ? `${label} (${badge} aktiv)` : label} title={label} aria-pressed={pressed} onClick={onClick}>
      <Icon name={icon} />
      {badge > 0 && <span className="icon-badge" aria-hidden="true">{badge}</span>}
    </button>
  );
}
