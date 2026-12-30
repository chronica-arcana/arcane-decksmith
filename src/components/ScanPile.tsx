import type { CSSProperties } from "react";

export type PileCard = { key: number; name: string; image?: string; price?: number };

/** Höher wird der Stapel nicht; darunter liegende Karten zählen nur noch in der Anzahl mit. */
const VISIBLE = 14;
const EUR = new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" });

/**
 * Isometrischer Kartenstapel; der Wert der abgelegten Karte steigt kurz auf und
 * verschwindet. Nur `newest` wird animiert, nicht was nach „Rückgängig“ wieder oben liegt.
 */
export default function ScanPile({ cards, newest }: { cards: PileCard[]; newest: number | null }) {
  const top = cards.at(-1);
  if (!top) return null;
  const visible = cards.slice(-VISIBLE);
  const total = cards.reduce((sum, card) => sum + (card.price ?? 0), 0);
  return (
    <div className="scan-pile" role="img" aria-label={`${cards.length} gescannte Karten, zusammen ${EUR.format(total)}`}>
      <div className="scan-pile-scene" style={{ "--height": visible.length } as CSSProperties}>
        <div className="scan-pile-plane">
          {visible.map((card, index) => (
            <div key={card.key} className="scan-pile-slot" style={{ "--level": index, "--turn": `${((card.key * 37) % 7) - 3}deg` } as CSSProperties}>
              <div className={`scan-pile-card${card.key === newest ? " drops" : ""}`}>{card.image ? <img src={card.image} alt="" /> : <span>{card.name}</span>}</div>
            </div>
          ))}
        </div>
        {top.key === newest && <span key={top.key} className="scan-price">{top.price === undefined ? "Kein Preis" : EUR.format(top.price)}</span>}
      </div>
      <p className="scan-pile-total"><strong>{cards.length}</strong> · {EUR.format(total)}</p>
    </div>
  );
}
