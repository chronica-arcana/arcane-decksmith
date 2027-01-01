import { useMemo, useState } from "react";
import { activeFilterCount, cardMatchesFilters, emptyCardFilters, type CardFilterState } from "./cardFilters";
import { groupCards, sortCards, type CollectionSort } from "./collectionView";
import { deckUsageIndex } from "./deckUsage";
import type { CardRecord, DeckRecord, GroupBy } from "./types";

export type DeckUsageFilter = "all" | "used" | "unused";

/** Suche, Filter, Sortierung und Gruppierung eigener Karten: derselbe Stand für Sammlung und Marktplatz. */
export function useCollectionFilters(cards: CardRecord[], decks: DeckRecord[]) {
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState<GroupBy>("none");
  const [sort, setSort] = useState<CollectionSort>("name");
  const [filters, setFilters] = useState<CardFilterState>(emptyCardFilters);
  const [usage, setUsage] = useState<DeckUsageFilter>("all");
  const usageIndex = useMemo(() => deckUsageIndex(cards, decks), [cards, decks]);

  const filtered = useMemo(
    () =>
      sortCards(
        cards.filter(card =>
          cardMatchesFilters(card, query, filters) &&
          (usage === "all" || (usage === "used") === (usageIndex.get(card.id)?.length ?? 0) > 0)
        ),
        sort
      ),
    [cards, filters, query, sort, usage, usageIndex]
  );
  const groups = useMemo(() => groupCards(filtered, group), [filtered, group]);

  return {
    cards,
    hasDecks: decks.length > 0,
    query,
    setQuery,
    group,
    setGroup,
    sort,
    setSort,
    filters,
    setFilters,
    usage,
    setUsage,
    usageIndex,
    filtered,
    groups,
    count: activeFilterCount(filters) + (usage === "all" ? 0 : 1) + (query.trim() ? 1 : 0),
    reset: () => {
      setFilters(emptyCardFilters());
      setUsage("all");
      setQuery("");
    }
  };
}

export type CollectionFilters = ReturnType<typeof useCollectionFilters>;
