import { useMemo, useState } from "react";
import { activeFilterCount, cardMatchesFilters, emptyCardFilters } from "../cardFilters";
import type { CardRecord } from "../types";
import CardFilterDialog from "./CardFilterDialog";
import { IconButton } from "./Icon";

/** Mehr Kartenbilder auf einmal machen große Sammlungen am Handy zäh. */
const PAGE_SIZE = 120;

export interface CardAllowance {
  /** Exemplare genau dieser Karte im Deck. */
  inDeck: number;
  /** Exemplare aller Drucke dieses Namens im Deck. */
  byName: number;
  /** Erlaubte Anzahl; `Infinity` = beliebig viele. */
  limit: number;
  canAdd: boolean;
}

/** Kartenauswahl des manuellen Deckbaus: Sammlung als Kartenbilder mit Suche und Filter, daneben als zweiter Reiter das Deck in derselben Darstellung. */
export default function ManualCardPicker({ cards, deckCards, allowance, noteFor, deckLabel, onAdd, onRemove, onOpenCard }: {
  cards: CardRecord[];
  deckCards: CardRecord[];
  allowance: (card: CardRecord) => CardAllowance;
  deckLabel: string;
  /** Regelverstoß dieser Karte. */
  noteFor?: (card: CardRecord) => string | undefined;
  onAdd: (card: CardRecord) => void;
  onRemove: (card: CardRecord) => void;
  onOpenCard: (card: CardRecord) => void;
}) {
  const [tab, setTab] = useState<"collection" | "deck">("collection");
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState(emptyCardFilters);
  const [searchOpen, setSearchOpen] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [limit, setLimit] = useState(PAGE_SIZE);

  const shown = tab === "deck" ? deckCards : cards;
  const visible = useMemo(() => {
    const search = query.trim().toLowerCase();
    return shown
      .filter(card => cardMatchesFilters(card, "", filters) && (!search || card.name.toLowerCase().includes(search)))
      .sort((a, b) => a.name.localeCompare(b.name, "de"));
  }, [shown, filters, query]);

  const reset = () => {
    setFilters(emptyCardFilters());
    setQuery("");
  };
  const filterCount = activeFilterCount(filters);
  const restricted = filterCount > 0 || query.trim() !== "";
  const resultLabel = `${visible.length} von ${shown.length} ${tab === "deck" ? "Karten im Deck" : "erlaubten Karten"}`;

  return (
    <section className="manual-picker" aria-label="Karten auswählen">
      <div className="manual-picker-bar">
        <div className="segmented" role="tablist" aria-label="Ansicht">
          <button type="button" role="tab" aria-selected={tab === "collection"} onClick={() => setTab("collection")}>Sammlung</button>
          <button type="button" role="tab" aria-selected={tab === "deck"} onClick={() => setTab("deck")}>Deck ({deckLabel})</button>
        </div>
        <div className="manual-picker-tools">
          <IconButton icon="search" label="Suche" badge={query.trim() ? 1 : 0} onClick={() => setSearchOpen(true)} />
          <IconButton icon="filter" label="Filter" badge={filterCount} onClick={() => setFilterOpen(true)} />
        </div>
        {searchOpen && (
          <form
            className="search-overlay"
            role="search"
            onSubmit={event => {
              event.preventDefault();
              setSearchOpen(false);
            }}
          >
            <input
              autoFocus
              type="search"
              value={query}
              placeholder="Kartenname…"
              aria-label="Kartenname suchen"
              onChange={event => setQuery(event.target.value)}
              onKeyDown={event => {
                if (event.key === "Escape") setSearchOpen(false);
              }}
            />
            <button type="submit" className="secondary" aria-label="Suchfeld ausblenden">×</button>
          </form>
        )}
      </div>

      {tab === "deck" && deckCards.length === 0 ? <div className="notice">Das Deck ist noch leer.</div> : (
        <>
          <p className="muted manual-picker-result">
            <span role="status">{resultLabel}</span>
            {restricted && <button type="button" className="linkbtn" onClick={reset}>Zurücksetzen</button>}
          </p>
          {visible.length === 0 ? (
            <div className="notice">{tab === "deck" ? "Keine Karte im Deck" : "Keine erlaubte Karte aus deiner Sammlung"} passt zu Suche und Filter.</div>
          ) : (
            <div className="card-grid">
              {visible.slice(0, limit).map(card => {
                const { inDeck, byName, limit: allowed, canAdd } = allowance(card);
                const note = noteFor?.(card);
                return (
                  <article key={card.id} className={`collection-card manual-pick${inDeck > 0 ? " picked" : ""}`}>
                    <button type="button" className="manual-pick-image" onClick={() => onOpenCard(card)} aria-label={`${card.name} anzeigen`}>
                      {card.imageUri ? <img src={card.imageUri} alt="" loading="lazy" /> : <span className="collection-card-image-placeholder">Kein Bild</span>}
                    </button>
                    <div className="card-body">
                      <h3>{card.name}</h3>
                      <div className="meta">{card.set && `${card.set.toUpperCase()} · `}MV {card.manaValue} · {card.count > 0 ? `${card.count}× im Besitz` : "nicht im Besitz"}</div>
                      {note && <div className="manual-pick-note">⚠ {note}</div>}
                      <div className="stepper">
                        <button type="button" className="secondary" disabled={inDeck === 0} onClick={() => onRemove(card)} aria-label={`${card.name} aus dem Deck nehmen`}>−</button>
                        <span title="Im Deck / erlaubt">{byName}/{Number.isFinite(allowed) ? allowed : "∞"}</span>
                        <button type="button" className="secondary" disabled={!canAdd} onClick={() => onAdd(card)} aria-label={`${card.name} zum Deck hinzufügen`}>+</button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
          {visible.length > limit && (
            <button type="button" className="secondary manual-picker-more" onClick={() => setLimit(current => current + PAGE_SIZE)}>
              Mehr anzeigen ({visible.length - limit})
            </button>
          )}
        </>
      )}

      {filterOpen && (
        <CardFilterDialog
          cards={shown}
          filters={filters}
          onChange={setFilters}
          resultLabel={resultLabel}
          canReset={restricted}
          onReset={reset}
          onClose={() => setFilterOpen(false)}
        />
      )}
    </section>
  );
}
