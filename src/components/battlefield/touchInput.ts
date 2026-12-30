import { useEffect, useRef } from "react";
import type { MouseEvent, PointerEvent } from "react";

/**
 * Womit zuletzt bedient wurde. Ein Klick verrät das nicht in jedem Browser selbst (Safari),
 * deshalb merkt sich die Seite die letzte Berührung oder Mausbewegung.
 */
let touch = false;
if (typeof window !== "undefined") {
  window.addEventListener("pointerdown", event => { touch = event.pointerType === "touch" || event.pointerType === "pen"; }, true);
  window.addEventListener("pointermove", event => { if (event.pointerType === "mouse") touch = false; }, true);
  window.addEventListener("keydown", () => { touch = false; }, true);
}
export const usesTouch = () => touch;

const HOLD_MS = 420;
/** So weit darf der Finger beim Halten verrutschen. */
const SLIP = 12;

/**
 * Rechtsklick für Maus und Finger: langes Drücken löst dasselbe aus. iPhone und iPad melden kein `contextmenu`, Android
 * meldet es zusätzlich; beides zusammen zählt nur einmal. `swallow` sagt beim Klick, ob er nur vom Loslassen stammt.
 */
export function useLongPress(open: ((x: number, y: number) => void) | undefined) {
  const press = useRef({ timer: 0, x: 0, y: 0, fired: false });
  useEffect(() => {
    const current = press.current;
    return () => window.clearTimeout(current.timer);
  }, []);
  const stop = () => window.clearTimeout(press.current.timer);
  return {
    swallow: (event: MouseEvent) => {
      const { fired } = press.current;
      press.current.fired = false;
      return fired && event.detail !== 0;
    },
    handlers: {
      onPointerDown: (event: PointerEvent) => {
        stop();
        press.current.fired = false;
        if (!open || !usesTouch()) return;
        const { clientX: x, clientY: y } = event;
        press.current = {
          x,
          y,
          fired: false,
          timer: window.setTimeout(() => {
            press.current.fired = true;
            // Falls der Browser doch etwas markiert hat: Auswahl aufheben, damit sein Menü nicht darüberliegt
            window.getSelection()?.removeAllRanges();
            open(x, y);
          }, HOLD_MS)
        };
      },
      onPointerMove: (event: PointerEvent) => {
        if (Math.hypot(event.clientX - press.current.x, event.clientY - press.current.y) > SLIP) stop();
      },
      onPointerUp: stop,
      onPointerCancel: stop,
      onContextMenu: (event: MouseEvent) => {
        if (!open) return;
        event.preventDefault();
        stop();
        if (press.current.fired) return;
        press.current.fired = usesTouch();
        open(event.clientX, event.clientY);
      }
    }
  };
}

/**
 * Für Menüs, die unter dem noch liegenden Finger aufgehen: Klicks zählen erst nach einer neuen Berührung im Menü,
 * sonst löst schon das Loslassen einen Eintrag aus. Tastatur (`detail` 0) geht immer.
 */
export function useFreshClicks() {
  const armed = useRef(false);
  return {
    onPointerDownCapture: () => { armed.current = true; },
    onClickCapture: (event: MouseEvent) => {
      if (armed.current || event.detail === 0) return;
      event.preventDefault();
      event.stopPropagation();
    }
  };
}
