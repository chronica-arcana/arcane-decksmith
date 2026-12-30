import { useEffect, useState } from "react";
import type { GameCard } from "../../gameClient";
import type { MenuItem } from "./ContextMenu";
import { imageFor } from "./scryfallAssets";
import { useFreshClicks } from "./touchInput";

/** Karte auf Handy und Tablet: groß ansehen, darunter alles, was mit ihr möglich ist. Gespielt wird erst über einen Knopf. */
export default function CardSheet({ card, items, onClose }: { card: GameCard; items: MenuItem[]; onClose: () => void }) {
  const [flipped, setFlipped] = useState(false);
  const fresh = useFreshClicks();
  useEffect(() => {
    const key = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);

  const side = flipped && card.otherSide ? card.otherSide : card;
  const image = imageFor(side.imageUri, "large");
  // Verlangt ein Kartentext Handarbeit, steht sie oben; sonst das Ausspielen zuerst, gesperrte Einträge zuletzt
  const rank = (item: MenuItem) => (item.disabled ? 2 : item.main ? 0 : 1);
  const heading = items.findIndex(item => item.heading);
  const usual = heading < 0 ? items : items.slice(0, heading);
  const sorted = [...(heading < 0 ? [] : items.slice(heading)), ...[...usual].sort((a, b) => rank(a) - rank(b))];
  const nothing = items.length > 0 && items.every(item => item.disabled || item.heading);
  return (
    <div className="card-sheet" role="dialog" aria-modal="true" aria-label={side.name ?? "Verdeckte Karte"} {...fresh} onClick={event => event.target === event.currentTarget && onClose()}>
      {image ? (
        <img src={image} alt={side.name ?? "Verdeckte Karte"} onClick={onClose} />
      ) : (
        <div className="preview-text">
          <strong>{side.name ?? "Verdeckte Karte"}</strong>
          {!flipped && <span>{card.typeLine}</span>}
        </div>
      )}
      <div className="card-sheet-actions">
        {nothing && <p className="muted">Gerade ist mit dieser Karte nichts möglich.</p>}
        {sorted.map((item, index) =>
          item.heading ? (
            <p key={`${item.label}-${index}`} className="muted">{item.label}</p>
          ) : (
            <button
              key={`${item.label}-${index}`}
              type="button"
              className={item.main && !item.disabled ? "primary" : "secondary"}
              disabled={item.disabled}
              onClick={() => {
                onClose();
                item.onClick();
              }}
            >
              {item.label}
            </button>
          )
        )}
        {card.otherSide && <button type="button" className="secondary" onClick={() => setFlipped(value => !value)}>Andere Seite ansehen</button>}
        <button type="button" className="secondary" onClick={onClose}>Schließen</button>
      </div>
    </div>
  );
}
