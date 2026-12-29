import { useEffect, useMemo, useState } from "react";
import { artCrop, colorShares, sortDecks, timeAgo } from "../deckOverview";
import { deckBracket } from "../synergy/deckBracket";
import type { GameChangerList } from "../synergy/bracket";
import { missingCardIds } from "../synergy/deckInput";
import { useGameChangers } from "../synergy/useDeckBracket";
import type { CardRecord, DeckRecord } from "../types";
import "../decks.css";

const COLOR_NAMES: Record<string, string> = { W: "Weiß", U: "Blau", B: "Schwarz", R: "Rot", G: "Grün", C: "Farblos" };

const cardImage = (card: CardRecord | undefined) => card?.imageUri ?? card?.imageUris?.large ?? card?.imageUris?.normal ?? card?.imageUris?.small;

/** Bild des Commanders, sonst der ersten Karte, die kein Land ist. */
function deckArtwork(deck: DeckRecord, find: (id: string) => CardRecord | undefined): string | undefined {
  const cards = deck.cards.map(card => find(card.id));
  const isLand = (card: CardRecord | undefined) => /\bLand\b/i.test(card?.typeLine ?? "");
  const image = [...deck.commanderIds.map(find), ...cards.filter(card => !isLand(card)), ...cards].map(cardImage).find(Boolean);
  return image && artCrop(image);
}

function DeckTile({ deck, pool, poolById, gameChangers, onOpen }: {
  deck: DeckRecord;
  pool: CardRecord[];
  poolById: Map<string, CardRecord>;
  gameChangers: GameChangerList;
  onOpen: () => void;
}) {
  const { art, shares, commanders } = useMemo(() => {
    const sources = new Map(deck.sourceCards?.map(card => [card.id, card]));
    const find = (id: string) => poolById.get(id) ?? sources.get(id);
    return {
      art: deckArtwork(deck, find),
      shares: colorShares(deck, find),
      commanders: deck.commanderIds.map(id => find(id)?.name).filter(Boolean).join(" + ")
    };
  }, [deck, poolById]);

  // Jede Kachel rechnet einzeln nach dem Anzeigen, damit viele Decks die Seite nicht blockieren
  const [bracket, setBracket] = useState<string | null>(null);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const cards = [...pool, ...(deck.sourceCards ?? [])];
      // Ohne alle Regeltexte wäre das Bracket zu niedrig: dann nennt es erst die Deckseite, die sie nachlädt
      const known = deck.format === "commander" && deck.cards.length > 0 && missingCardIds(deck, cards).length === 0;
      setBracket(known ? deckBracket(deck, cards, gameChangers)?.label ?? null : null);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [deck, pool, gameChangers]);
  const count = deck.cards.reduce((sum, card) => sum + card.count, 0) + (deck.format === "commander" ? deck.commanderIds.length : 0);

  return (
    <button type="button" className="deck-tile" onClick={onOpen} aria-label={`${deck.name} öffnen`}>
      <span className="deck-tile-art" style={art ? { backgroundImage: `url("${art}")` } : undefined} />
      <span className="deck-tile-facts">{count} Karten • {timeAgo(deck.updatedAt)}</span>
      <span className="deck-tile-colors" role="img" aria-label={`Farben: ${shares.map(share => COLOR_NAMES[share.color]).join(", ")}`}>
        {shares.map(({ color, count: weight }) => (
          <span key={color} className={`deck-tile-color color-${color.toLowerCase()}`} style={{ flexGrow: weight }}>
            <img src={`https://svgs.scryfall.io/card-symbols/${color}.svg`} alt="" loading="lazy" />
          </span>
        ))}
      </span>
      <span className="deck-tile-body">
        <strong>{deck.name}</strong>
        <span>
          {deck.format === "commander" ? "Commander" : "Standard"}
          {bracket && ` – ${bracket}`}
        </span>
        <small>{commanders || (deck.format === "commander" ? "Kein Commander gewählt" : " ")}</small>
      </span>
    </button>
  );
}

export default function DeckLibrary({ decks, pool, onOpenDeck, onAddOwnDeck, onAddPrecon }: {
  decks: DeckRecord[];
  pool: CardRecord[];
  onOpenDeck: (deckId: string) => void;
  onAddOwnDeck: () => void;
  onAddPrecon: () => void;
}) {
  const sorted = useMemo(() => sortDecks(decks), [decks]);
  const poolById = useMemo(() => new Map(pool.map(card => [card.id, card])), [pool]);
  const gameChangers = useGameChangers();

  return (
    <section>
      <div className="pagehead">
        <div>
          <h2>Decks</h2>
          <p className="muted">
            {decks.length === 1 ? "1 gespeichertes Deck" : `${decks.length} gespeicherte Decks`}
          </p>
        </div>
        <div className="row">
          <button className="secondary" type="button" onClick={onAddOwnDeck}>Eigenes Deck hinzufügen</button>
          <button className="secondary" type="button" onClick={onAddPrecon}>Precon-Deck hinzufügen</button>
        </div>
      </div>

      {decks.length === 0 ? (
        <div className="panel empty-state">
          <h3>Noch keine Decks gespeichert</h3>
          <p className="muted">
            Erstelle unter „Deck bauen“ ein Deck oder füge hier ein eigenes oder ein Precon-Deck hinzu.
          </p>
        </div>
      ) : (
        <div className="deck-tiles">
          {sorted.map(deck => (
            <DeckTile key={deck.id} deck={deck} pool={pool} poolById={poolById} gameChangers={gameChangers} onOpen={() => onOpenDeck(deck.id)} />
          ))}
        </div>
      )}
    </section>
  );
}
