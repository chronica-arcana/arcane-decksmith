import { useEffect, useMemo, useRef, useState } from "react";
import { useDialogA11y } from "../../components/useDialogA11y";
import { normalizeCard, searchCards } from "../../scryfall";
import type { CardRecord } from "../../types";
import { synergyId, toSynergyCard } from "../deckInput";
import type { SynergyCard } from "../types";

const LIMIT = 24;

/** Kartensuche für die Simulation: erst die eigene Sammlung, dann alle Karten über Scryfall. */
export default function CardPicker({ title, collection, owned, colors, blocked, onPick, onClose }: {
  title: string;
  collection: CardRecord[];
  owned: Set<string>;
  /** Farbidentität des Commander-Decks; `null` ohne Einschränkung. */
  colors: string[] | null;
  blocked: (card: SynergyCard) => boolean;
  onPick: (card: SynergyCard) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useDialogA11y(ref, onClose);
  const [query, setQuery] = useState("");
  const [remote, setRemote] = useState<{ query: string; cards: CardRecord[]; error: string }>({ query: "", cards: [], error: "" });
  const term = query.trim();

  useEffect(() => {
    if (term.length < 2) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      searchCards(term)
        .then(cards => { if (!cancelled) setRemote({ query: term, cards: cards.map(card => normalizeCard(card)), error: "" }); })
        .catch((error: unknown) => {
          if (cancelled) return;
          // 404 heißt bei Scryfall schlicht „keine Treffer“
          const none = error instanceof Error && /404/.test(error.message);
          setRemote({ query: term, cards: [], error: none ? "" : "Scryfall ist gerade nicht erreichbar. Es werden nur Karten deiner Sammlung angezeigt." });
        });
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [term]);

  const results = useMemo(() => {
    if (term.length < 2) return [];
    const found = new Map<string, SynergyCard>();
    const local = collection.filter(card => card.count > 0 && card.oracleText !== undefined && card.name.toLowerCase().includes(term.toLowerCase()));
    for (const card of [...local, ...(remote.query === term ? remote.cards : [])]) {
      const id = synergyId(card.name);
      if (!found.has(id)) found.set(id, toSynergyCard(card, { isOwned: owned.has(id) }));
    }
    return [...found.values()].slice(0, LIMIT);
  }, [collection, owned, remote, term]);

  const loading = term.length >= 2 && remote.query !== term;
  return (
    <div className="synergy-backdrop" onPointerDown={event => { if (event.target === event.currentTarget) onClose(); }}>
      <div ref={ref} className="synergy-dialog synergy-picker" role="dialog" aria-modal="true" aria-label={title}>
        <button type="button" className="synergy-close" onClick={onClose} aria-label="Schließen">×</button>
        <h2>{title}</h2>
        <input autoFocus type="search" value={query} placeholder="Kartenname (englisch) oder Scryfall-Suche" aria-label="Karte suchen" onChange={event => setQuery(event.target.value)} />
        <ul>
          {results.map(card => {
            const offColor = colors !== null && card.colorIdentity.some(color => !colors.includes(color));
            const full = blocked(card);
            return (
              <li key={card.id}>
                <button type="button" disabled={full} onClick={() => onPick(card)}>
                  {card.imageUrl ? <img src={card.imageUrl} alt="" loading="lazy" /> : <span className="synergy-no-image" />}
                  <span>
                    <b>{card.name}</b>
                    <small>{card.typeLine}</small>
                    <small className={card.isOwned ? "owned" : "missing"}>{card.isOwned ? "In deiner Sammlung" : "Nicht im Besitz"}{offColor && " · außerhalb der Farbidentität"}{full && " · bereits im Deck"}</small>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        {remote.query === term && remote.error && <p className="synergy-warning" role="alert">{remote.error}</p>}
        {loading ? <p className="synergy-note">Suche läuft…</p> : term.length >= 2 && results.length === 0 && !remote.error && <p className="synergy-note">Keine Karte gefunden.</p>}
      </div>
    </div>
  );
}
