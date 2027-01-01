import type { CollectionSort } from "../collectionView";
import type { GroupBy } from "../types";
import type { CollectionFilters, DeckUsageFilter } from "../useCollectionFilters";
import CardFilterDialog from "./CardFilterDialog";

/** Filterfenster für eigene Karten (Sammlung und Marktplatz). */
export default function CollectionFilterDialog({ view, resultLabel, onClose }: { view: CollectionFilters; resultLabel: string; onClose: () => void }) {
  return (
    <CardFilterDialog
      cards={view.cards}
      filters={view.filters}
      onChange={view.setFilters}
      resultLabel={resultLabel}
      canReset={view.count > 0}
      onReset={view.reset}
      onClose={onClose}
      before={
        <div className="filter-fields">
          <label className="wide">
            Suche
            <input type="search" value={view.query} onChange={event => view.setQuery(event.target.value)} placeholder="Name, Set, Typ oder Kartentext" />
          </label>
          <label>
            Sortierung
            <select value={view.sort} onChange={event => view.setSort(event.target.value as CollectionSort)}>
              <option value="name">Name</option>
              <option value="mv">Mana Value</option>
              <option value="count">Anzahl</option>
              <option value="value">Wert</option>
            </select>
          </label>
          <label>
            Gruppierung
            <select value={view.group} onChange={event => view.setGroup(event.target.value as GroupBy)}>
              <option value="none">Keine</option>
              <option value="color">Farbe</option>
              <option value="type">Typ</option>
              <option value="set">Set</option>
              <option value="manaValue">Mana Value</option>
            </select>
          </label>
          {view.hasDecks && (
            <label>
              Deck-Nutzung
              <select value={view.usage} onChange={event => view.setUsage(event.target.value as DeckUsageFilter)}>
                <option value="all">Alle Karten</option>
                <option value="used">In Decks verwendet</option>
                <option value="unused">In keinem Deck</option>
              </select>
            </label>
          )}
        </div>
      }
    />
  );
}
