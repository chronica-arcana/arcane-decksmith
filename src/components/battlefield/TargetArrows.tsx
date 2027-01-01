import { useEffect, useState } from "react";
import type { StackItem } from "../../gameClient";

type Arrow = { key: string; x1: number; y1: number; x2: number; y2: number; mine: boolean };

const center = (element: Element) => {
  const rect = element.getBoundingClientRect();
  return rect.width === 0 && rect.height === 0 ? null : { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2, rect };
};
const find = (attribute: string, id: string) => document.querySelector(`[data-${attribute}="${id}"]`);

/** Endpunkt am Rand des Ziels statt in seiner Mitte, damit die Karte lesbar bleibt. */
function edge(from: { x: number; y: number }, to: { x: number; y: number; rect: DOMRect }) {
  const dx = from.x - to.x;
  const dy = from.y - to.y;
  const scale = Math.min(1, 0.7 / Math.max(Math.abs(dx) / to.rect.width || 0, Math.abs(dy) / to.rect.height || 0, 0.001) / 2);
  return { x: to.x + dx * scale, y: to.y + dy * scale };
}

function measure(stack: StackItem[], you: string): Arrow[] {
  const top = stack.at(-1);
  if (!top) return [];
  const source = find("stack", top.sid);
  const from = source && center(source);
  if (!from) return [];
  return [...new Set(top.targets ?? [])].flatMap(id => {
    const element = find("card", id) ?? find("player", id) ?? find("stack", id);
    const to = element && center(element);
    if (!to) return []; // z. B. mobil das gerade nicht gezeigte Feld
    const end = edge(from, to);
    return [{ key: `${top.sid}-${id}`, x1: from.x, y1: from.y, x2: end.x, y2: end.y, mine: top.controller === you }];
  });
}

/** Pfeile vom obersten Stapelobjekt zu allem, worauf es zielt (Karten, Spieler, andere Zauber). */
export default function TargetArrows({ stack, you }: { stack: StackItem[]; you: string }) {
  const [arrows, setArrows] = useState<Arrow[]>([]);

  useEffect(() => {
    const update = () => setArrows(current => {
      const next = measure(stack, you);
      return JSON.stringify(next) === JSON.stringify(current) ? current : next;
    });
    // Karten fliegen beim Ausspielen an ihren Platz, deshalb wird kurz nachgemessen
    const frame = requestAnimationFrame(update);
    if (!stack.some(item => item.targets?.length)) return () => cancelAnimationFrame(frame);
    const timer = window.setInterval(update, 200);
    window.addEventListener("resize", update);
    return () => {
      cancelAnimationFrame(frame);
      window.clearInterval(timer);
      window.removeEventListener("resize", update);
    };
  }, [stack, you]);

  if (arrows.length === 0) return null;
  return (
    <svg className="target-arrows" aria-hidden="true">
      <defs>
        {["mine", "theirs"].map(side => (
          <marker key={side} id={`arrow-${side}`} className={side} viewBox="0 0 10 10" refX="7" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
            <path d="M0 0 10 5 0 10z" />
          </marker>
        ))}
      </defs>
      {arrows.map(({ key, x1, y1, x2, y2, mine }) => {
        // leicht gebogen, damit der Pfeil nicht längs über Kartenreihen liegt
        const bend = Math.min(60, Math.hypot(x2 - x1, y2 - y1) * 0.18);
        const side = mine ? "mine" : "theirs";
        return <path key={key} className={side} d={`M${x1} ${y1}Q${(x1 + x2) / 2 + bend} ${(y1 + y2) / 2} ${x2} ${y2}`} markerEnd={`url(#arrow-${side})`} />;
      })}
    </svg>
  );
}
