import { useEffect, useLayoutEffect, useRef, useState } from "react";

export type MenuItem =
  | { type: "action"; label: string; run: () => void; checked?: boolean; disabled?: boolean; danger?: boolean }
  | { type: "heading"; label: string };

/** Menü am Mauszeiger oder, mit `sheet`, als Blatt am unteren Rand für die Bedienung mit dem Finger. */
export default function ContextMenu({ x, y, title, items, sheet = false, onClose }: { x: number; y: number; title: string; items: MenuItem[]; sheet?: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const pressed = useRef(false);
  const [position, setPosition] = useState({ left: x, top: y });

  // Am Fensterrand nach innen schieben
  useLayoutEffect(() => {
    const box = ref.current?.getBoundingClientRect();
    if (!box) return;
    setPosition({ left: Math.max(8, Math.min(x, window.innerWidth - box.width - 8)), top: Math.max(8, Math.min(y, window.innerHeight - box.height - 8)) });
    ref.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus({ preventScroll: true });
  }, [x, y]);

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      // Das Blatt schließt über seinen Hintergrund: Sonst träfe derselbe Tipp noch die Fläche darunter
      if (!sheet && !ref.current?.contains(event.target as Node)) onClose();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") return onClose();
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
      event.preventDefault();
      const buttons = [...(ref.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? [])];
      const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
      buttons[(index + (event.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length]?.focus();
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [onClose, sheet]);

  const menu = (
    <div ref={ref} className={`synergy-menu${sheet ? " sheet" : ""}`} role="menu" aria-label={title} style={sheet ? undefined : position} onContextMenu={event => event.preventDefault()}>
      <div className="synergy-menu-title">{title}</div>
      {items.map((item, index) =>
        item.type === "heading" ? (
          <div key={index} className="synergy-menu-heading" role="presentation">{item.label}</div>
        ) : (
          <button
            key={index}
            type="button"
            role={item.checked === undefined ? "menuitem" : "menuitemcheckbox"}
            aria-checked={item.checked}
            className={item.danger ? "danger-item" : ""}
            disabled={item.disabled}
            onClick={() => {
              onClose();
              item.run();
            }}
          >
            <span aria-hidden="true">{item.checked ? "✓" : ""}</span>
            {item.label}
          </button>
        )
      )}
    </div>
  );
  if (!sheet) return menu;
  return (
    <div
      onPointerDownCapture={() => { pressed.current = true; }}
      onClickCapture={event => {
        // Nach langem Drücken landet das Loslassen als Klick im gerade geöffneten Blatt (detail 0 = Tastatur)
        if (!pressed.current && event.detail > 0) event.stopPropagation();
      }}
    >
      <div className="synergy-sheet-backdrop" aria-hidden="true" onClick={onClose} />
      {menu}
    </div>
  );
}
