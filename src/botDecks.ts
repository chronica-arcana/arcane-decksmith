import { loadPreconDeckList, type PreconDeckSummary } from "./precons";

/** Kennung eines fertigen Decks für den Spielserver (`precon:<Dateiname>`); `RANDOM_PRECON` wird vor dem Start ausgelost. */
export const PRECON_PREFIX = "precon:";
export const RANDOM_PRECON = "precon?";

export class BotDeckError extends Error {}

/** Fertige Commander-Decks, neueste zuerst; Collector-Fassungen sind dieselben Decks mit anderen Bildern und fallen weg. */
export const playablePrecons = (decks: PreconDeckSummary[]): PreconDeckSummary[] =>
  decks.filter(deck => deck.type === "Commander Deck" && !/collector/i.test(`${deck.name} ${deck.fileName}`));

/** Ersetzt „zufällig“ durch verschiedene fertige Decks. */
export function drawPrecons(ids: string[], precons: PreconDeckSummary[], random: () => number = Math.random): string[] {
  const taken = new Set(ids);
  return ids.map(id => {
    if (id !== RANDOM_PRECON) return id;
    const open = precons.filter(deck => !taken.has(PRECON_PREFIX + deck.fileName));
    if (open.length === 0) throw new BotDeckError("Es ist gerade kein fertiges Deck verfügbar. Bitte wähle ein eigenes Deck für den Bot.");
    const pick = PRECON_PREFIX + open[Math.floor(random() * open.length)].fileName;
    taken.add(pick);
    return pick;
  });
}

export async function resolveBotDecks(ids: string[]): Promise<string[]> {
  if (!ids.includes(RANDOM_PRECON)) return ids;
  let decks: PreconDeckSummary[];
  try {
    decks = await loadPreconDeckList();
  } catch (error) {
    throw new BotDeckError(error instanceof Error ? error.message : "Die fertigen Decks sind gerade nicht erreichbar.");
  }
  return drawPrecons(ids, playablePrecons(decks));
}
