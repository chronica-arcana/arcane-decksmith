import { useSyncExternalStore } from "react";

/** Eine Karte auf dem Bildschirm: Mittelpunkt, halbe Größe und Entfernung zur Kamera. */
export interface CardArea {
  id: string;
  x: number;
  y: number;
  halfWidth: number;
  halfHeight: number;
  depth: number;
  dimmed: boolean;
}

/** So weit darf ein Finger neben einer kleinen Karte liegen. */
const TOLERANCE = 16;

/** Welche Karte ist gemeint? Getroffene zuerst (die vorderste), sonst die nächste in Fingerbreite; abgedunkelte nur ersatzweise. */
export function pickCard(cards: CardArea[], x: number, y: number, tolerance = TOLERANCE): string | null {
  const gap = (card: CardArea) => Math.hypot(Math.max(0, Math.abs(x - card.x) - card.halfWidth), Math.max(0, Math.abs(y - card.y) - card.halfHeight));
  const near = cards
    .filter(card => card.depth > 0)
    .map(card => ({ card, gap: gap(card) }))
    .filter(item => item.gap <= tolerance)
    .sort((a, b) => Number(a.card.dimmed) - Number(b.card.dimmed) || a.gap - b.gap || a.card.depth - b.card.depth);
  return near[0]?.card.id ?? null;
}

const HOLD_MS = 480;
/** Bis hierhin gilt eine Berührung als ruhig, darüber dreht sie die Wolke. */
const SLOP = 10;

/** Unterscheidet Antippen, langes Drücken und Bewegungen; Drehen und Zoomen übernimmt weiter die Kamerasteuerung. */
export class TouchGestures {
  /** Zuletzt wurde mit dem Finger bedient: Überfahren und Klicks der Maus zählen dann nicht. */
  active = false;
  private readonly down = new Set<number>();
  private start: { x: number; y: number } | null = null;
  private timer = 0;

  constructor(private readonly element: HTMLElement, private readonly on: { tap: (x: number, y: number) => void; hold: (x: number, y: number) => void; mode: (touch: boolean) => void }) {
    element.addEventListener("pointerdown", this.onDown, true);
    element.addEventListener("pointermove", this.onMove, true);
    window.addEventListener("pointerup", this.onUp, true);
    window.addEventListener("pointercancel", this.onCancel, true);
  }

  destroy() {
    this.abort();
    this.element.removeEventListener("pointerdown", this.onDown, true);
    this.element.removeEventListener("pointermove", this.onMove, true);
    window.removeEventListener("pointerup", this.onUp, true);
    window.removeEventListener("pointercancel", this.onCancel, true);
  }

  private abort() {
    clearTimeout(this.timer);
    this.start = null;
  }

  private setMode(touch: boolean) {
    if (touch === this.active) return;
    this.active = touch;
    this.on.mode(touch);
  }

  private readonly onDown = (event: PointerEvent) => {
    this.setMode(event.pointerType === "touch");
    if (!this.active) return;
    if (event.isPrimary) this.down.clear();
    this.down.add(event.pointerId);
    this.abort();
    if (this.down.size > 1) return; // zweiter Finger: Zoomen
    const start = { x: event.clientX, y: event.clientY };
    this.start = start;
    this.timer = window.setTimeout(() => {
      this.start = null;
      this.on.hold(start.x, start.y);
    }, HOLD_MS);
  };

  private readonly onMove = (event: PointerEvent) => {
    if (event.pointerType !== "touch") return this.setMode(false);
    if (this.start && Math.hypot(event.clientX - this.start.x, event.clientY - this.start.y) > SLOP) this.abort();
  };

  private readonly onUp = (event: PointerEvent) => {
    if (!this.down.delete(event.pointerId) || !this.start) return;
    const { x, y } = this.start;
    this.abort();
    this.on.tap(x, y);
  };

  private readonly onCancel = (event: PointerEvent) => {
    this.down.delete(event.pointerId);
    this.abort();
  };
}

const TOUCH_QUERY = "(pointer: coarse), (max-width: 720px)";

/** Bedienleiste und Blätter am unteren Rand statt Rechtsklick und Überfahren? */
export function useTouchLayout(): boolean {
  return useSyncExternalStore(
    notify => {
      const query = window.matchMedia?.(TOUCH_QUERY);
      query?.addEventListener("change", notify);
      return () => query?.removeEventListener("change", notify);
    },
    () => window.matchMedia?.(TOUCH_QUERY).matches ?? false
  );
}
