import type { DeckRecord } from "../types";

/**
 * Live-Verbindung zwischen Hauptfenster und Synergie-Fenster (gleicher Browser, ohne Server).
 * Das Hauptfenster meldet gespeicherte Decks und ungespeicherte Entwürfe des Editors.
 */
type DeckMessage =
  | { type: "deck"; deck: DeckRecord }
  | { type: "hello"; deckId: string };

const CHANNEL = "arcane-synergy";

function open(): BroadcastChannel | null {
  return typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel(CHANNEL);
}

export function publishDeck(deck: DeckRecord) {
  const channel = open();
  channel?.postMessage({ type: "deck", deck } satisfies DeckMessage);
  channel?.close();
}

/** Beantwortet Nachfragen neu geöffneter Fenster mit dem aktuellen Entwurf. */
export function answerDeckRequests(current: () => DeckRecord): () => void {
  const channel = open();
  if (!channel) return () => undefined;
  channel.onmessage = (event: MessageEvent<DeckMessage>) => {
    const message = event.data;
    const deck = current();
    if (message.type === "hello" && message.deckId === deck.id) {
      channel.postMessage({ type: "deck", deck } satisfies DeckMessage);
    }
  };
  return () => channel.close();
}

export function subscribeDeck(deckId: string, onDeck: (deck: DeckRecord) => void): () => void {
  const channel = open();
  if (!channel) return () => undefined;
  channel.onmessage = (event: MessageEvent<DeckMessage>) => {
    const message = event.data;
    if (message.type === "deck" && message.deck.id === deckId) onDeck(message.deck);
  };
  channel.postMessage({ type: "hello", deckId } satisfies DeckMessage);
  return () => channel.close();
}
