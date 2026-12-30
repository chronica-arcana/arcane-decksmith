import { normalizeCollectorNumber } from "../printingMatch";
import type { ScryfallCard, ScryfallSet } from "../scryfall";
import { matchPrinting, parseScannerMetadata, type ScannerMetadata } from "./cardRecognition";
import { comparable, readingSimilarity, type NameIndex, type NameMatch } from "./nameIndex";

export type Identified =
  | { status: "found"; card: ScryfallCard }
  | { status: "searching"; name?: string; setCode?: string; collectorNumber?: string; printings: ScryfallCard[] };

export type IdentifierSources = {
  names: () => NameIndex | null;
  sets: () => ScryfallSet[];
  /** Genau eine Karte über Set-Kürzel und Nummer. */
  exact: (setCode: string, collectorNumber: string) => Promise<ScryfallCard | null>;
  /** Aufgedruckter Name einer Karte in einer anderen Sprache. */
  printedName: (setCode: string, collectorNumber: string, language: string) => Promise<string | null>;
  /** Alle gedruckten Versionen; `complete: false`, wenn es zu viele sind. */
  printings: (name: string) => Promise<{ cards: ScryfallCard[]; complete: boolean }>;
  /** Fremdsprachiger Name → englischer Name. */
  translate: (reading: string) => Promise<string | null>;
};

const SURE_NAME = 0.86;
const SAME_CARD = 0.6;
const MAX_READINGS = 12;
const MAX_TRANSLATIONS = 3;

/** Namen, unter denen eine Karte im Titel stehen kann. */
const titlesOf = (card: ScryfallCard): string[] => [card.name, ...card.name.split(" // "), card.printed_name ?? "", ...(card.card_faces ?? []).flatMap(face => [face.name ?? "", face.printed_name ?? ""])].filter(Boolean);

/**
 * Sammelt, was auf den letzten Bildern gelesen wurde, und bestimmt daraus die
 * Karte: erst der Name, dann Set-Kürzel und Nummer. Nur wenn die Merkmale
 * zusammenpassen, gilt eine Karte als erkannt.
 */
export class CardIdentifier {
  private readonly sources: IdentifierSources;
  private readonly onChange: () => void;
  private round = 0;
  private name: (NameMatch & { count: number }) | null = null;
  private titles: string[] = [];
  private readings: ScannerMetadata[] = [];
  private exact = new Map<string, { card: ScryfallCard | null; printed: string | null }>();
  private printings: { name: string; cards: ScryfallCard[]; complete: boolean } | null = null;
  private pending = new Set<string>();
  private translations = 0;

  constructor(sources: IdentifierSources, onChange: () => void) {
    this.sources = sources;
    this.onChange = onChange;
  }

  /** Neue Karte: alles bisher Gelesene verwerfen. */
  reset(): void {
    this.round += 1;
    this.name = null;
    this.titles = [];
    this.readings = [];
    this.exact.clear();
    this.printings = null;
    this.pending.clear();
    this.translations = 0;
  }

  observe(titleText: string, collectorText: string): void {
    this.readTitle(titleText);
    const metadata = parseScannerMetadata(collectorText, this.sources.sets());
    if (!metadata.collectorNumber && !metadata.setCode) return;
    this.readings = [...this.readings, metadata].slice(-MAX_READINGS);
    if (metadata.setCode && metadata.collectorNumber) this.lookUp(metadata.setCode, metadata.collectorNumber, metadata.language);
  }

  result(): Identified {
    const last = [...this.readings].reverse().find(reading => reading.setCode) ?? this.readings.at(-1);
    const searching: Identified = { status: "searching", name: this.name?.name, setCode: last?.setCode, collectorNumber: last?.collectorNumber, printings: this.printings?.name === this.name?.name ? this.printings?.cards ?? [] : [] };
    for (const [key, { card, printed }] of this.exact) {
      if (card && this.agrees(card, printed, this.timesRead(key))) return { status: "found", card };
    }
    if (this.name && this.printings?.name === this.name.name) {
      const { cards, complete } = this.printings;
      const card = matchPrinting(cards, this.readings);
      if (card && complete) return { status: "found", card };
      // Nur einmal gedruckt: Der Name allein ist eindeutig
      if (complete && cards.length === 1 && this.name.score >= SURE_NAME && this.name.count >= 2) return { status: "found", card: cards[0] };
    }
    return searching;
  }

  private agrees(card: ScryfallCard, printed: string | null, times: number): boolean {
    const names = printed ? [...titlesOf(card), printed] : titlesOf(card);
    if (this.titles.some(title => names.some(name => readingSimilarity(title, name) >= SAME_CARD))) return true;
    // Titel unlesbar (Sonderrahmen, Spiegelung): Set und Nummer müssen sich mehrfach bestätigen
    return !this.name && times >= 3;
  }

  private timesRead(key: string): number {
    return this.readings.filter(reading => reading.setCode && keyOf(reading.setCode, reading.collectorNumber ?? "") === key).length;
  }

  private readTitle(text: string): void {
    const line = text.split(/\r?\n/).map(part => part.trim()).sort((a, b) => comparable(b).length - comparable(a).length)[0] ?? "";
    if (comparable(line).length < 3) return;
    this.titles = [...this.titles, line].slice(-MAX_READINGS);
    const match = this.sources.names()?.find(line) ?? null;
    if (match) {
      if (this.name?.name === match.name) this.name = { ...match, score: Math.max(match.score, this.name.score), count: this.name.count + 1 };
      else if (!this.name || match.score > this.name.score) this.name = { ...match, count: 1 };
      if (this.name.score >= SURE_NAME || this.name.count >= 2) this.loadPrintings(this.name.name);
      return;
    }
    // Kein englischer Name: höchstens wenige Anfragen und nur, wenn derselbe Text zweimal gelesen wurde
    const repeated = this.titles.filter(title => readingSimilarity(title, line) >= 0.9).length >= 2;
    if (!this.name && repeated && comparable(line).length >= 5 && this.translations < MAX_TRANSLATIONS) {
      this.run(`translate:${comparable(this.commonTitle())}`, () => {
        this.translations += 1;
        return this.sources.translate(this.commonTitle());
      }, name => {
        if (!name || this.name) return;
        this.name = { name, score: 0.8, count: 1 };
        this.loadPrintings(name);
      });
    }
  }

  /** Die Lesart, die den übrigen am ähnlichsten ist. */
  private commonTitle(): string {
    const titles = this.titles.map(cleanTitle).filter(title => comparable(title).length >= 5);
    const support = (title: string) => titles.reduce((sum, other) => sum + readingSimilarity(other, title), 0) + (/[äöüß]/i.test(title) ? 0.1 : 0);
    return titles.sort((a, b) => support(b) - support(a))[0] ?? "";
  }

  private loadPrintings(name: string): void {
    if (this.printings?.name === name) return;
    this.run(`printings:${name}`, () => this.sources.printings(name), found => {
      if (this.name?.name === name) this.printings = { name, ...found };
    });
  }

  private lookUp(setCode: string, collectorNumber: string, language?: string): void {
    const key = keyOf(setCode, collectorNumber);
    if (this.exact.has(key)) return;
    // Sprache unleserlich und kein englischer Name: hier am ehesten eine deutsche Karte
    const foreign = language ? language !== "en" : !this.name;
    this.run(`exact:${key}`, async () => {
      const [card, printed] = await Promise.all([
        this.sources.exact(setCode, collectorNumber),
        foreign ? this.sources.printedName(setCode, collectorNumber, language ?? "de").catch(() => null) : null
      ]);
      return { card, printed };
    }, found => this.exact.set(key, found));
  }

  /** Startet eine Abfrage, ohne das Lesen der nächsten Bilder aufzuhalten. */
  private run<T>(key: string, load: () => Promise<T>, done: (value: T) => void): void {
    if (this.pending.has(key)) return;
    this.pending.add(key);
    const { round } = this;
    load()
      .then(value => {
        if (round !== this.round) return;
        done(value);
        this.onChange();
      })
      .catch(error => {
        console.warn("Scanner: Kartendaten nicht geladen", error);
        // Nach kurzer Pause darf dieselbe Abfrage erneut starten
        window.setTimeout(() => {
          if (round === this.round) this.pending.delete(key);
        }, 1500);
      });
  }
}

/** Entfernt am Rand mitgelesene Rahmenteile und Manasymbole: „( Sturmjägertalent 2 ¢“ → „Sturmjägertalent“. */
export function cleanTitle(line: string): string {
  const words = line.replace(/[^\p{L}\p{N}\s,'’-]/gu, " ").trim().split(/\s+/);
  const junk = (word: string) => (word.match(/\p{L}/gu) ?? []).length < 3;
  while (words.length > 1 && junk(words[0])) words.shift();
  while (words.length > 1 && junk(words[words.length - 1])) words.pop();
  return words.join(" ");
}

const keyOf = (setCode: string, collectorNumber: string) => `${setCode.toLowerCase()}:${normalizeCollectorNumber(collectorNumber)}`;
