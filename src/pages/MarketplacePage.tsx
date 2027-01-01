import { useEffect, useMemo, useState, type ReactNode } from "react";
import CardFilterDialog from "../components/CardFilterDialog";
import CollectionFilterDialog from "../components/CollectionFilterDialog";
import { IconButton } from "../components/Icon";
import { activeFilterCount, emptyCardFilters, type CardFilterState } from "../cardFilters";
import { finishCountsFor } from "../collectionState";
import { limitGroups } from "../collectionView";
import {
  loadFilteredMarketPage,
  loadMarketSets,
  marketplaceSupported,
  type MarketCursor
} from "../marketDb";
import {
  MAX_DISPLAY_NAME,
  clampOffer,
  listingFilterFor,
  listingRefinerFor,
  listingTotal,
  marketFilterFor,
  validateDisplayName,
  type CardFacts,
  type MarketListing,
  type OfferInput
} from "../marketplace";
import { getCards } from "../scryfall";
import type { CardRecord, DeckRecord } from "../types";
import { useCollectionFilters, type CollectionFilters } from "../useCollectionFilters";
import "../marketplace.css";

type MarketplacePageProps = {
  uid: string;
  collection: CardRecord[];
  /** Für den Filter „Deck-Nutzung“. */
  decks: DeckRecord[];
  myListings: MarketListing[];
  displayName: string;
  /** Fehlermeldung, falls die eigenen Marktplatz-Daten nicht geladen werden konnten. */
  loadError: string;
  onRetryLoad: () => void;
  onSaveOffers: (offers: OfferInput[], displayName: string) => Promise<void>;
  onRemoveListing: (listing: MarketListing) => Promise<void>;
};

type Tab = "browse" | "mine" | "add";

type LoadedPage = {
  key: string;
  listings: MarketListing[];
  cursor: MarketCursor | null;
  hasMore: boolean;
  error: string;
};

const EURO = new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" });

function euro(value: number | undefined): string {
  return value === undefined ? "–" : EURO.format(value);
}

function offeredLabel(listing: MarketListing): string {
  const parts: string[] = [];
  if (listing.offered.nonfoil > 0) parts.push(`Non-Foil ${listing.offered.nonfoil}×`);
  if (listing.offered.foil > 0) parts.push(`Foil ${listing.offered.foil}×`);
  return parts.join(" · ");
}

/** Nachgeschlagene Karten bleiben für die Sitzung gemerkt, damit weitere Filterklicks nicht erneut laden. */
const knownFacts = new Map<string, CardFacts>();

async function lookupFacts(cardIds: string[], collection: CardRecord[]): Promise<Map<string, CardFacts>> {
  const wanted = new Set(cardIds);
  for (const card of collection) if (wanted.has(card.id)) knownFacts.set(card.id, card);
  const missing = cardIds.filter(id => !knownFacts.has(id));
  if (missing.length > 0) for (const card of await getCards(missing)) knownFacts.set(card.id, card);
  return knownFacts;
}

/** Symbolleiste wie in der Sammlung: Filterknopf, Trefferzahl und Zurücksetzen. */
function FilterToolbar({ count, note, onOpen, onReset, children }: { count: number; note?: string; onOpen: () => void; onReset: () => void; children?: ReactNode }) {
  return (
    <div className="icon-toolbar" role="toolbar" aria-label="Karten filtern">
      <IconButton icon="filter" label="Suche und Filter" badge={count} onClick={onOpen} />
      {children}
      {note && <span className="muted icon-toolbar-note">{note}</span>}
      {count > 0 && <button type="button" className="linkbtn" onClick={onReset}>Filter zurücksetzen</button>}
    </div>
  );
}

/** Symbolleiste samt Filterfenster für eigene Karten. */
function CollectionFilterControls({ view, resultLabel }: { view: CollectionFilters; resultLabel: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <FilterToolbar count={view.count} note={resultLabel} onOpen={() => setOpen(true)} onReset={view.reset} />
      {open && <CollectionFilterDialog view={view} resultLabel={resultLabel} onClose={() => setOpen(false)} />}
    </>
  );
}

function NoMatches() {
  return (
    <div className="panel collection-empty-state">
      <strong>Keine Karten für diese Filter gefunden.</strong>
      <span className="muted">Passe Suche oder Filter an.</span>
    </div>
  );
}

function ListingCard({ listing, own }: { listing: MarketListing; own: boolean }) {
  return (
    <article className="market-card">
      {listing.imageUri
        ? <img src={listing.imageUri} alt={listing.name} loading="lazy" />
        : <div className="market-card-noimage">Kein Bild</div>}
      <div className="market-card-body">
        <h3>{listing.name}</h3>
        <div className="meta">
          {listing.setName ?? listing.set.toUpperCase()} · #{listing.collectorNumber} · {listing.lang.toUpperCase()}
        </div>
        <div className="market-offered">{offeredLabel(listing)}</div>
        <div className="meta">
          Richtpreis: {listing.offered.nonfoil > 0 ? euro(listing.priceEur) : ""}
          {listing.offered.nonfoil > 0 && listing.offered.foil > 0 ? " / " : ""}
          {listing.offered.foil > 0 ? `Foil ${euro(listing.priceEurFoil)}` : ""}
        </div>
        <div className="market-owner">
          {own ? <span className="market-own-badge">Dein Angebot</span> : <>von <strong>{listing.ownerName}</strong></>}
        </div>
      </div>
    </article>
  );
}

function BrowseTab({ uid, collection, refreshToken }: { uid: string; collection: CardRecord[]; refreshToken: number }) {
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState<LoadedPage | null>(null);
  const [moreBusy, setMoreBusy] = useState(false);
  const [missingInMySets, setMissingInMySets] = useState(false);
  const [hideOwned, setHideOwned] = useState(false);
  const [filters, setFilters] = useState<CardFilterState>(emptyCardFilters);
  const [filterOpen, setFilterOpen] = useState(false);
  const [marketSets, setMarketSets] = useState<Array<{ set: string; setName?: string }>>([]);
  const accept = useMemo(() => {
    const checks = [marketFilterFor(collection, { missingInMySets, hideOwned }), listingFilterFor(filters)].filter(check => check !== null);
    return checks.length > 0 ? (listing: MarketListing) => checks.every(check => check(listing)) : null;
  }, [collection, missingInMySets, hideOwned, filters]);
  const refine = useMemo(() => listingRefinerFor(filters, ids => lookupFacts(ids, collection)), [collection, filters]);
  const filtering = accept !== null || refine !== null;
  const filterCount = activeFilterCount(filters) + (missingInMySets ? 1 : 0) + (hideOwned ? 1 : 0);
  const resetFilters = () => {
    setFilters(emptyCardFilters());
    setMissingInMySets(false);
    setHideOwned(false);
  };
  const openFilter = () => {
    setFilterOpen(true);
    loadMarketSets()
      .then(setMarketSets)
      .catch(cause => console.error("Sets des Marktplatzes konnten nicht geladen werden:", cause));
  };

  const filterKey = [filters.colors, filters.types, filters.sets, filters.mana].map(values => [...values].sort().join(",")).join("|");
  const key = `${search}#${refreshToken}#${missingInMySets}#${hideOwned}#${filterKey}`;
  const loading = page?.key !== key;

  useEffect(() => {
    let active = true;

    loadFilteredMarketPage({ search, accept, refine })
      .then(result => {
        if (active) setPage({ key, listings: result.listings, cursor: result.cursor, hasMore: result.hasMore, error: "" });
      })
      .catch(cause => {
        console.error("Marktplatz konnte nicht geladen werden:", cause);
        if (active) {
          setPage({
            key,
            listings: [],
            cursor: null,
            hasMore: false,
            error: cause instanceof Error ? cause.message : "Der Marktplatz konnte nicht geladen werden."
          });
        }
      });

    return () => {
      active = false;
    };
  }, [key, search, accept, refine]);

  const loadMore = async () => {
    if (!page || !page.cursor || moreBusy) return;
    setMoreBusy(true);
    try {
      const next = await loadFilteredMarketPage({ search, cursor: page.cursor, accept, refine });
      setPage(current =>
        current && current.key === key
          ? { ...current, listings: [...current.listings, ...next.listings], cursor: next.cursor, hasMore: next.hasMore }
          : current
      );
    } catch (cause) {
      setPage(current =>
        current ? { ...current, error: cause instanceof Error ? cause.message : "Weitere Angebote konnten nicht geladen werden." } : current
      );
    } finally {
      setMoreBusy(false);
    }
  };

  return (
    <>
      <form
        className="searchbar market-searchbar"
        onSubmit={event => {
          event.preventDefault();
          setSearch(searchInput.trim());
        }}
      >
        <input
          value={searchInput}
          onChange={event => setSearchInput(event.target.value)}
          placeholder="Kartenname (Anfang), z. B. Sol Ring"
          aria-label="Angebote durchsuchen"
        />
        <button className="primary" type="submit">Suchen</button>
        {search && (
          <button
            className="secondary"
            type="button"
            onClick={() => {
              setSearchInput("");
              setSearch("");
            }}
          >
            Zurücksetzen
          </button>
        )}
      </form>
      <FilterToolbar count={filterCount} onOpen={openFilter} onReset={resetFilters}>
        <div className="market-filters" role="group" aria-label="Schnellfilter">
          <label>
            <input type="checkbox" checked={missingInMySets} onChange={event => setMissingInMySets(event.target.checked)} />
            Nur fehlende aus meinen Sets
          </label>
          <label>
            <input type="checkbox" checked={hideOwned} onChange={event => setHideOwned(event.target.checked)} />
            Dubletten ausblenden
          </label>
        </div>
      </FilterToolbar>
      {filterOpen && (
        <CardFilterDialog
          cards={marketSets.length > 0 ? marketSets : page?.listings ?? []}
          filters={filters}
          onChange={setFilters}
          resultLabel={loading ? "Suche läuft…" : `${page?.listings.length ?? 0}${page?.hasMore ? "+" : ""} ${page?.listings.length === 1 && !page.hasMore ? "Angebot" : "Angebote"}`}
          canReset={filterCount > 0}
          onReset={resetFilters}
          onClose={() => setFilterOpen(false)}
        />
      )}
      <p className="muted market-hint">
        Die Suche findet Karten, deren Name mit deiner Eingabe beginnt. Ohne Suche siehst du die neuesten Angebote.
        {missingInMySets && " Als deine Sets zählen alle Sets, aus denen du mindestens eine Karte besitzt."}
        {hideOwned && " Dubletten sind Karten, die du schon besitzt, egal in welchem Druck."}
      </p>

      {loading ? (
        <div className="loading">Angebote werden geladen…</div>
      ) : page?.error && page.listings.length === 0 ? (
        <div className="panel" role="alert">
          <p>{page.error}</p>
        </div>
      ) : page && page.listings.length === 0 ? (
        <div className="panel collection-empty-state">
          <strong>
            {filtering
              ? page.hasMore ? "Unter den bisher durchsuchten Angeboten passt keines." : "Kein Angebot passt zu diesen Filtern."
              : search ? "Keine Angebote zu dieser Suche." : "Noch keine Angebote im Marktplatz."}
          </strong>
          {filtering && page.hasMore ? (
            <button className="secondary" type="button" onClick={() => void loadMore()} disabled={moreBusy}>
              {moreBusy ? "Suche…" : "Weitersuchen"}
            </button>
          ) : (
            <span className="muted">
              {filtering ? "Schalte einen Filter aus, um mehr zu sehen." : search ? "Versuche einen anderen Namensanfang." : "Biete in deiner Sammlung Karten zum Tausch an."}
            </span>
          )}
        </div>
      ) : (
        <>
          <div className="market-grid">
            {page?.listings.map(listing => (
              <ListingCard key={listing.id} listing={listing} own={listing.ownerId === uid} />
            ))}
          </div>
          {page?.error && <p className="market-field-error" role="alert">{page.error}</p>}
          {page?.hasMore && (
            <div className="market-more">
              <button className="secondary" type="button" onClick={() => void loadMore()} disabled={moreBusy}>
                {moreBusy ? "Lade…" : "Weitere Angebote laden"}
              </button>
            </div>
          )}
        </>
      )}
    </>
  );
}

function MyOfferRow({
  listing,
  card,
  disabled,
  onSave,
  onRemove
}: {
  listing: MarketListing;
  card: CardRecord | undefined;
  disabled: boolean;
  onSave: (nonfoil: number, foil: number) => Promise<void>;
  onRemove: () => Promise<void>;
}) {
  const owned = card ? finishCountsFor(card) : { nonfoil: 0, foil: 0 };
  const [nonfoil, setNonfoil] = useState(String(listing.offered.nonfoil));
  const [foil, setFoil] = useState(String(listing.offered.foil));
  const [busy, setBusy] = useState(false);

  const parse = (value: string) => {
    const parsed = Number.parseInt(value, 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  };

  const changed = parse(nonfoil) !== listing.offered.nonfoil || parse(foil) !== listing.offered.foil;

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="market-offer-row">
      {listing.imageUri
        ? <img src={listing.imageUri} alt="" loading="lazy" />
        : <div className="market-offer-noimage" aria-hidden="true">?</div>}
      <div className="market-offer-info">
        <strong>{listing.name}</strong>
        <span className="muted">
          {listing.setName ?? listing.set.toUpperCase()} · #{listing.collectorNumber}
          {!card ? " · nicht mehr in der Sammlung" : ""}
        </span>
      </div>
      <label>
        <span>Non-Foil (max. {owned.nonfoil})</span>
        <input
          type="number"
          min={0}
          max={owned.nonfoil}
          inputMode="numeric"
          value={nonfoil}
          disabled={disabled || busy || owned.nonfoil === 0}
          onChange={event => setNonfoil(event.target.value)}
        />
      </label>
      <label>
        <span>Foil (max. {owned.foil})</span>
        <input
          type="number"
          min={0}
          max={owned.foil}
          inputMode="numeric"
          value={foil}
          disabled={disabled || busy || owned.foil === 0}
          onChange={event => setFoil(event.target.value)}
        />
      </label>
      <div className="market-offer-actions">
        <button
          className="primary"
          type="button"
          disabled={disabled || busy || !changed || !card}
          onClick={() => void run(() => onSave(parse(nonfoil), parse(foil)))}
        >
          Speichern
        </button>
        <button
          className="secondary"
          type="button"
          disabled={disabled || busy}
          onClick={() => void run(onRemove)}
        >
          Entfernen
        </button>
      </div>
    </div>
  );
}

/** Karte zu einem eigenen Angebot; ist sie nicht mehr in der Sammlung, zählen die Angaben des Angebots. */
function cardOfListing(listing: MarketListing, card: CardRecord | undefined): CardRecord {
  return card ?? {
    id: listing.cardId, name: listing.name, set: listing.set, setName: listing.setName, collectorNumber: listing.collectorNumber, lang: listing.lang,
    foil: false, count: 0, addedAt: 0, updatedAt: 0, manaValue: 0, colors: [], colorIdentity: [], typeLine: listing.typeLine
  };
}

function MineTab({
  collection,
  decks,
  myListings,
  displayName,
  onSaveOffers,
  onRemoveListing
}: Pick<MarketplacePageProps, "collection" | "decks" | "myListings" | "displayName" | "onSaveOffers" | "onRemoveListing">) {
  const cardsById = useMemo(() => new Map(collection.map(card => [card.id, card] as const)), [collection]);
  const listingByCard = useMemo(() => new Map(myListings.map(listing => [listing.cardId, listing] as const)), [myListings]);
  const offeredCards = useMemo(() => myListings.map(listing => cardOfListing(listing, cardsById.get(listing.cardId))), [myListings, cardsById]);
  const view = useCollectionFilters(offeredCards, decks);
  const [name, setName] = useState(displayName);
  const [nameBusy, setNameBusy] = useState(false);
  const [message, setMessage] = useState("");

  const nameCheck = validateDisplayName(name);
  const nameChanged = nameCheck.ok && nameCheck.name !== displayName;
  const shown = view.filtered.flatMap(card => listingByCard.get(card.id) ?? []);
  const copies = shown.reduce((sum, listing) => sum + listingTotal(listing.offered), 0);

  const saveName = async () => {
    if (!nameCheck.ok) return;
    setNameBusy(true);
    setMessage("");
    try {
      await onSaveOffers([], nameCheck.name);
      setMessage("Anzeigename gespeichert.");
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : "Anzeigename konnte nicht gespeichert werden.");
    } finally {
      setNameBusy(false);
    }
  };

  const reportError = (cause: unknown) => {
    setMessage(cause instanceof Error ? cause.message : "Aktion fehlgeschlagen.");
  };

  return (
    <>
      <div className="panel market-profile">
        <label className="market-name-field">
          <span>Dein Anzeigename (für andere Spieler sichtbar)</span>
          <input
            value={name}
            maxLength={MAX_DISPLAY_NAME}
            onChange={event => setName(event.target.value)}
            placeholder="z. B. Mox-Meister"
          />
        </label>
        <button className="primary" type="button" onClick={() => void saveName()} disabled={nameBusy || !nameChanged}>
          {nameBusy ? "Speichere…" : "Namen speichern"}
        </button>
        {name.length > 0 && !nameCheck.ok && <p className="market-field-error" role="alert">{nameCheck.error}</p>}
        {message && <p className="muted" role="status">{message}</p>}
      </div>

      {myListings.length === 0 ? (
        <div className="panel collection-empty-state">
          <strong>Du bietest noch keine Karten an.</strong>
          <span className="muted">
            Wechsle auf „Karten hinzufügen“, um Karten aus deiner Sammlung anzubieten.
          </span>
        </div>
      ) : (
        <>
          <CollectionFilterControls view={view} resultLabel={`${shown.length} Karten · ${copies} Exemplare im Marktplatz`} />
          {shown.length === 0 && <NoMatches />}
          {view.groups.map(([groupName, cards]) => cards.length > 0 && (
            <div key={groupName} className="collection-group">
              {view.group !== "none" && <h3 className="group-title">{groupName}</h3>}
              <div className="market-offer-list">
                {cards.flatMap(({ id }) => listingByCard.get(id) ?? []).map(listing => (
                  <MyOfferRow
                    key={`${listing.id}-${listing.offered.nonfoil}-${listing.offered.foil}`}
                    listing={listing}
                    card={cardsById.get(listing.cardId)}
                    disabled={false}
                    onSave={async (nonfoil, foil) => {
                      const card = cardsById.get(listing.cardId);
                      if (!card) return;
                      try {
                        await onSaveOffers([{ card, nonfoil, foil }], displayName || listing.ownerName);
                        setMessage("");
                      } catch (cause) {
                        reportError(cause);
                      }
                    }}
                    onRemove={async () => {
                      try {
                        await onRemoveListing(listing);
                        setMessage("");
                      } catch (cause) {
                        reportError(cause);
                      }
                    }}
                  />
                ))}
              </div>
            </div>
          ))}
        </>
      )}
    </>
  );
}

const ADD_PAGE_SIZE = 24;

function parseCount(value: string): number {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

function AddCard({
  card,
  listing,
  canOffer,
  onOffer
}: {
  card: CardRecord;
  listing: MarketListing | undefined;
  canOffer: boolean;
  onOffer: (card: CardRecord, nonfoil: number, foil: number) => Promise<void>;
}) {
  const owned = finishCountsFor(card);
  const [nonfoil, setNonfoil] = useState(() =>
    String(listing?.offered.nonfoil ?? (owned.nonfoil > 0 ? 1 : 0))
  );
  const [foil, setFoil] = useState(() =>
    String(listing?.offered.foil ?? (owned.nonfoil > 0 ? 0 : 1))
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const wanted = clampOffer(card, parseCount(nonfoil), parseCount(foil));
  const total = wanted.nonfoil + wanted.foil;
  const unchanged =
    listing !== undefined &&
    wanted.nonfoil === listing.offered.nonfoil &&
    wanted.foil === listing.offered.foil;
  const removing = listing !== undefined && total === 0;

  const label = busy
    ? "Speichere…"
    : removing
      ? "Angebot entfernen"
      : listing
        ? unchanged ? "Angeboten ✓" : "Angebot aktualisieren"
        : "Im Marktplatz anbieten";

  const submit = async () => {
    setBusy(true);
    setError("");
    try {
      await onOffer(card, wanted.nonfoil, wanted.foil);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Angebot konnte nicht gespeichert werden.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <article className="market-card market-add-card">
      {card.imageUri
        ? <img src={card.imageUri} alt={card.name} loading="lazy" />
        : <div className="market-card-noimage">Kein Bild</div>}
      <div className="market-card-body">
        <h3>{card.name}</h3>
        <div className="meta">
          {card.setName ?? card.set.toUpperCase()} · #{card.collectorNumber}
        </div>
        <div className="meta">
          Besitz: Non-Foil {owned.nonfoil}× · Foil {owned.foil}×
        </div>
        {listing && <span className="market-own-badge">Angeboten: {listingTotal(listing.offered)}×</span>}

        <div className="market-add-amounts">
          <label>
            <span>Non-Foil</span>
            <input
              type="number"
              min={0}
              max={owned.nonfoil}
              inputMode="numeric"
              value={nonfoil}
              disabled={busy || owned.nonfoil === 0}
              onChange={event => setNonfoil(event.target.value)}
            />
          </label>
          <label>
            <span>Foil</span>
            <input
              type="number"
              min={0}
              max={owned.foil}
              inputMode="numeric"
              value={foil}
              disabled={busy || owned.foil === 0}
              onChange={event => setFoil(event.target.value)}
            />
          </label>
        </div>

        <button
          className={removing ? "secondary full" : "primary full"}
          type="button"
          disabled={busy || !canOffer || (listing ? unchanged : total === 0)}
          title={!canOffer ? "Bitte zuerst einen gültigen Anzeigenamen eingeben." : undefined}
          onClick={() => void submit()}
        >
          {label}
        </button>
        {error && <p className="market-field-error" role="alert">{error}</p>}
      </div>
    </article>
  );
}

function AddTab({
  collection,
  decks,
  myListings,
  displayName,
  onSaveOffers
}: Pick<MarketplacePageProps, "collection" | "decks" | "myListings" | "displayName" | "onSaveOffers">) {
  const [limit, setLimit] = useState(ADD_PAGE_SIZE);
  const [nameInput, setNameInput] = useState<string | null>(null);

  const name = nameInput ?? displayName;
  const nameCheck = validateDisplayName(name);

  const listingByCard = useMemo(
    () => new Map(myListings.map(listing => [listing.cardId, listing] as const)),
    [myListings]
  );

  const owned = useMemo(() => collection.filter(card => card.count > 0), [collection]);

  const view = useCollectionFilters(owned, decks);
  const copies = view.filtered.reduce((sum, card) => sum + card.count, 0);
  const shown = limitGroups(view.groups, limit);
  const hidden = view.filtered.length - limit;

  const offer = async (card: CardRecord, nonfoil: number, foil: number) => {
    if (!nameCheck.ok) throw new Error(nameCheck.error);
    await onSaveOffers([{ card, nonfoil, foil }], nameCheck.name);
  };

  if (owned.length === 0) {
    return (
      <div className="panel collection-empty-state">
        <strong>Deine Sammlung ist noch leer.</strong>
        <span className="muted">
          Füge zuerst Karten über die Kartensuche oder den Import zu deiner Sammlung hinzu.
        </span>
      </div>
    );
  }

  return (
    <>
      <div className="panel market-profile">
        <label className="market-name-field">
          <span>Dein Anzeigename (für andere Spieler sichtbar)</span>
          <input
            value={name}
            maxLength={MAX_DISPLAY_NAME}
            onChange={event => setNameInput(event.target.value)}
            placeholder="z. B. Mox-Meister"
            autoComplete="nickname"
          />
        </label>
        {name.length > 0 && !nameCheck.ok && (
          <p className="market-field-error" role="alert">{nameCheck.error}</p>
        )}
        {name.length === 0 && (
          <p className="muted market-hint">
            Ohne Anzeigenamen kannst du nichts anbieten. Er wird mit deinem ersten Angebot gespeichert.
          </p>
        )}
      </div>

      <CollectionFilterControls view={view} resultLabel={`${view.filtered.length} Kartenarten · ${copies} Exemplare`} />

      {view.filtered.length === 0 ? (
        <NoMatches />
      ) : (
        <>
          {shown.map(([groupName, cards]) => (
            <div key={groupName} className="collection-group">
              {view.group !== "none" && <h3 className="group-title">{groupName}</h3>}
              <div className="market-grid">
                {cards.map(card => (
                  <AddCard
                    key={card.id}
                    card={card}
                    listing={listingByCard.get(card.id)}
                    canOffer={nameCheck.ok}
                    onOffer={offer}
                  />
                ))}
              </div>
            </div>
          ))}
          {hidden > 0 && (
            <div className="market-more">
              <button
                className="secondary"
                type="button"
                onClick={() => setLimit(current => current + ADD_PAGE_SIZE)}
              >
                Weitere Karten anzeigen ({hidden})
              </button>
            </div>
          )}
        </>
      )}
    </>
  );
}

export default function MarketplacePage(props: MarketplacePageProps) {
  const [tab, setTab] = useState<Tab>("browse");
  const [refreshToken, setRefreshToken] = useState(0);

  if (!marketplaceSupported) {
    return (
      <section>
        <div className="pagehead">
          <div>
            <h2>Marktplatz</h2>
          </div>
        </div>
        <div className="panel" role="status">
          <strong>Der Marktplatz braucht ein Konto.</strong>
          <p className="muted">
            Die Anmeldung ist nicht eingerichtet (Supabase-Zugangsdaten fehlen), deshalb ist der Marktplatz nicht verfügbar.
          </p>
        </div>
      </section>
    );
  }

  return (
    <section>
      <div className="pagehead">
        <div>
          <h2>Marktplatz</h2>
          <p className="muted">
            Karten, die andere Spieler zum Tausch anbieten. Du siehst Karte, Anzahl, Richtpreis und Anzeigenamen.
          </p>
        </div>
        <button className="secondary" type="button" onClick={() => setRefreshToken(token => token + 1)}>
          Aktualisieren
        </button>
      </div>

      {props.loadError && (
        <div className="panel market-error" role="alert">
          <strong>Deine Marktplatz-Daten konnten nicht geladen werden.</strong>
          <p className="muted">
            {props.loadError} Wurde die Datenbank-Migration ausgeführt
            (Supabase → SQL Editor → supabase/migrations)?
          </p>
          <button className="secondary" type="button" onClick={props.onRetryLoad}>
            Erneut versuchen
          </button>
        </div>
      )}

      <div className="market-tabs" role="tablist" aria-label="Marktplatz">
        {([
          ["browse", "Angebote anderer Spieler"],
          ["mine", `Meine Angebote (${props.myListings.length})`],
          ["add", "Karten hinzufügen"]
        ] as Array<[Tab, string]>).map(([value, label]) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={tab === value}
            className={tab === value ? "market-tab active" : "market-tab"}
            onClick={() => setTab(value)}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === "browse" ? (
        <BrowseTab uid={props.uid} collection={props.collection} refreshToken={refreshToken} />
      ) : tab === "mine" ? (
        <MineTab
          key={props.displayName}
          collection={props.collection}
          decks={props.decks}
          myListings={props.myListings}
          displayName={props.displayName}
          onSaveOffers={props.onSaveOffers}
          onRemoveListing={props.onRemoveListing}
        />
      ) : (
        <AddTab
          collection={props.collection}
          decks={props.decks}
          myListings={props.myListings}
          displayName={props.displayName}
          onSaveOffers={props.onSaveOffers}
        />
      )}
    </section>
  );
}
