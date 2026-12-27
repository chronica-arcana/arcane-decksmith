import { normalizedText } from "./tags";
import type { SynergyCard } from "./types";

/**
 * Liest aus dem Regeltext, was eine Karte in der Tempo-Simulation (goldfish.ts) bewirkt:
 * Kosten, Mana, Landsuche und Kartenziehen. Alles andere bleibt unberücksichtigt.
 */

/** Manafarben als Bits; C ist farbloses Mana. */
const BITS: Record<string, number> = { W: 1, U: 2, B: 4, R: 8, G: 16, C: 32 };
export const COLORLESS = BITS.C;
export const COLOR_NAMES: Array<[bit: number, name: string]> = [[1, "Weiß"], [2, "Blau"], [4, "Schwarz"], [8, "Rot"], [16, "Grün"], [32, "Farblos"]];

export interface ManaAbility {
  /** Farben, die eine Quelle erzeugen kann. */
  colors: number;
  /** Mana je Zug, abzüglich eigener Aktivierungskosten. */
  amount: number;
  /** Eine Farbe wird beim Ausspielen festgelegt („choose a color“) und kommt zu `colors` hinzu. */
  chosen: boolean;
}

/** Welche Länder eine Suche findet. */
export interface LandSearch {
  basicOnly: boolean;
  /** Erlaubte Standardlandtypen als Farbbits; 0 = beliebig. */
  types: number;
}

/** Wann ein Land ungetappt kommt: immer, nie, in den ersten Zügen oder ab einer Zahl anderer Länder. */
export type Entry = "untapped" | "tapped" | "early" | { lands: number };

export interface CardProfile {
  id: string;
  isLand: boolean;
  isBasic: boolean;
  /** Standardlandtypen als Farbbits. */
  landTypes: number;
  /** Gesamtkosten in Mana. */
  cost: number;
  /** Farbige Symbole als Bitmasken; Hybridsymbole haben mehrere Bits. */
  pips: number[];
  mana?: ManaAbility;
  entry: Entry;
  /** So viele Länder müssen liegen, damit das Land Mana gibt (Temple of the False God). */
  needsLands: number;
  /** Bringt beim Ausspielen ein eigenes Land zurück auf die Hand. */
  bounce: boolean;
  /** Land, das sofort ein anderes Land sucht (Fetchland). */
  fetch: boolean;
  search: LandSearch;
  /** Mana-Kreatur: erst im nächsten Zug nutzbar. */
  slow: boolean;
  /** Länder, die aus der Bibliothek ins Spiel bzw. auf die Hand kommen. */
  landsToPlay: number;
  landsTapped: boolean;
  landsToHand: number;
  /** Zusätzliche Landabwürfe: einmalig und in jedem Zug. */
  extraDrop: number;
  extraDropEachTurn: number;
  /** Einmaliges Mana aus Treasures. */
  treasure: number;
  draw: number;
  discard: number;
  /** Karten je Zug, solange die Karte liegt; 0,5 bedeutet jeden zweiten Zug. */
  drawEachTurn: number;
  /** Mana, das eine wiederholbare Ziehfähigkeit kostet. */
  drawCost: number | null;
  /** Kosten für Landcycling. */
  landcycling: number | null;
  /** Rückseite ist ein Land. */
  backLand: CardProfile | null;
}

const NUMBERS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, x: 2, that: 2, cards: 2, "": 1 };
const count = (word: string | undefined) => NUMBERS[word ?? ""] ?? (Number(word) || 1);
const LAND_TYPES: Array<[string, number]> = [["plains", 1], ["island", 2], ["swamp", 4], ["mountain", 8], ["forest", 16]];
const LAND_WORD = "(?:lands?|plains|islands?|swamps?|mountains?|forests?|gates?|deserts?)";

const landTypes = (text: string) => LAND_TYPES.filter(([word]) => new RegExp(`\\b${word}\\b`).test(text)).reduce((mask, [, bit]) => mask | bit, 0);
const landSearch = (text: string): LandSearch => ({ basicOnly: /\bbasic\b/.test(text), types: landTypes(text) });

const symbols = (text: string) => [...text.matchAll(/\{([^}]+)\}/g)].map(match => match[1].toUpperCase());
const maskOf = (symbol: string) => [...symbol].reduce((mask, letter) => mask | (BITS[letter] ?? 0), 0);

/** Gesamtkosten und farbige Symbole. X zählt als 2, Phyrexianisches Mana wird mit Leben bezahlt. */
export function readCost(manaCost: string): { cost: number; pips: number[] } {
  let cost = 0;
  const pips: number[] = [];
  for (const symbol of symbols(manaCost)) {
    if (/^\d+$/.test(symbol)) cost += Number(symbol);
    else if (symbol === "X") cost += 2;
    else if (symbol.includes("P") || /^[TQE]$/.test(symbol)) continue;
    else if (symbol.startsWith("2/")) cost += 2;
    else {
      cost += 1;
      const mask = maskOf(symbol);
      if (mask) pips.push(mask);
    }
  }
  return { cost, pips };
}

/** „add {G}{G}“, „add {W} or {U}“, „add two mana of any one color“ */
function readAdded(text: string, identity: number): ManaAbility {
  const any = /any (?:one )?(?:color|type|combination)|commander's color|colors? of/.test(text);
  const colors = symbols(text).reduce((mask, symbol) => mask | maskOf(symbol), any ? identity || COLORLESS : 0);
  const first = text.split(/,| or /)[0];
  const listed = symbols(first).length;
  const word = /\b(\w+)(?: additional)? mana\b/.exec(text)?.[1];
  return { colors, chosen: /chosen color/.test(text), amount: listed > 0 ? listed : Math.max(1, Math.min(3, count(word))) };
}

/** Alle Tap-Fähigkeiten für Mana zusammengefasst: Farben vereinigt, höchster Ertrag. */
function readMana(text: string, identity: number): ManaAbility | undefined {
  let result: ManaAbility | undefined;
  const conditional: ManaAbility[] = [];
  const merge = ({ colors, amount, chosen }: ManaAbility) => {
    if (amount > 0 && (colors || chosen)) result = { colors: (result?.colors ?? 0) | colors, amount: Math.max(result?.amount ?? 0, amount), chosen: chosen || (result?.chosen ?? false) };
  };
  for (const [, cost, added, rest] of text.matchAll(/^([^:\n"]*\{t\}[^:\n"]*): (?:choose a color\. |for each [^,\n]*, )?add ([^.\n]*)([^\n]*)/gm)) {
    if (/sacrifice|discard|exile|\{e\}|remove (?!an? \w+ counter from ~)/.test(cost)) continue;
    const ability = readAdded(added, identity);
    ability.amount -= readCost(cost).cost;
    if (/only if you control (?:three|four|five|seven) or more/.test(rest)) conditional.push(ability);
    else merge(ability);
  }
  // Mehr Mana nur unter Bedingung: zählt nur, wenn die Karte sonst keines gibt
  if (!result) conditional.forEach(merge);
  // Verzauberungen auf einem Land: Utopia Sprawl, Wild Growth
  const aura = /whenever enchanted (?:land|forest|plains|island|swamp|mountain) is tapped for mana, (?:its controller|you) adds? ([^.\n]*)/.exec(text);
  if (aura) merge(readAdded(aura[1], identity));
  const granted = /enchanted (?:land|forest) has "\{t\}: add ([^."]*)/.exec(text);
  if (granted) {
    const ability = readAdded(granted[1], identity);
    merge({ ...ability, amount: ability.amount - 1 });
  }
  return result;
}

function readEntry(text: string): Entry {
  const sentence = /(?:~|it|this land) enters (?:the battlefield )?tapped([^.\n]*)/.exec(text);
  if (!sentence) return "untapped";
  const condition = sentence[1];
  if (/you may (?:pay|reveal)[^\n]*if you don't, (?:~|it) enters/.test(text)) return "untapped";
  if (!/unless|if /.test(condition)) return "tapped";
  if (/opponents|a player has|player has \d/.test(condition)) return "untapped";
  if (/two or fewer other lands/.test(condition)) return "early";
  if (/two or more (?:other|basic) lands/.test(condition)) return { lands: 2 };
  if (/three or more/.test(condition)) return { lands: 3 };
  if (/first, second, or third turn/.test(condition)) return "early";
  if (/unless you control (?:an? |your commander)/.test(condition)) return { lands: 1 };
  return { lands: 2 };
}

/** Satzanfänge, bei denen eine Wirkung sofort beim Ausspielen eintritt. */
const onEnter = /^when(?:ever)? (?:~|you cast ~)[^,]*(?:enters|cast ~)[^,]*, /;

function readFace(card: SynergyCard, text: string, type: string, manaCost: string, identity: number): CardProfile {
  const isLand = /\bland\b/.test(type) && !/\b(?:instant|sorcery)\b/.test(type);
  const spell = /\b(?:instant|sorcery)\b/.test(type);
  const { cost, pips } = isLand ? { cost: 0, pips: [] } : manaCost ? readCost(manaCost) : { cost: card.cmc, pips: [] };
  const profile: CardProfile = {
    id: card.id, isLand, isBasic: card.isBasicLand, landTypes: isLand ? landTypes(type) : 0, search: { basicOnly: true, types: 0 }, cost, pips, entry: "untapped", needsLands: 0, bounce: false, fetch: false, slow: /\bcreature\b/.test(type) && !/^(?:[\w ]+, )*haste\b/m.test(text),
    landsToPlay: 0, landsTapped: false, landsToHand: 0, extraDrop: 0, extraDropEachTurn: 0, treasure: 0, draw: 0, discard: 0, drawEachTurn: 0, drawCost: null, landcycling: null, backLand: null
  };

  const printed = profile.landTypes | (isLand ? LAND_TYPES.filter(([word]) => new RegExp(`each land is an? ${word}`).test(text)).reduce((mask, [, bit]) => mask | bit, 0) : 0);
  const ability = spell ? undefined : readMana(text, identity);
  if (printed || ability) profile.mana = { colors: printed | (ability?.colors ?? 0), amount: ability?.amount ?? 1, chosen: ability?.chosen ?? false };

  if (card.isBasicLand && !profile.mana) profile.mana = { colors: COLORLESS, amount: 1, chosen: false };

  if (isLand) {
    profile.entry = readEntry(text);
    profile.needsLands = /activate only if you control five or more lands/.test(text) ? 5 : 0;
    profile.bounce = /when ~ enters, (?:sacrifice it unless you )?return an? (?:untapped )?[^.]*land you control to its owner's hand/.test(text);
    const search = new RegExp(`^([^:\\n]*)sacrifice ~[^:\\n]*: search your library for ([^.\\n]*${LAND_WORD}[^.\\n]*)`, "m").exec(text);
    // Kostet das Suchen kein Mana, wird immer gesucht (auch bei Ländern mit eigenem farblosen Mana)
    if (search && (!profile.mana || (profile.mana.colors === COLORLESS && readCost(search[1]).cost === 0))) {
      profile.fetch = true;
      profile.search = landSearch(search[2]);
      profile.mana = undefined;
      profile.entry = /onto the battlefield tapped/.test(search[2]) ? "tapped" : profile.entry;
    }
    return profile;
  }

  if (profile.mana) {
    profile.slow ||= readEntry(text) === "tapped" || /tap an untapped creature you control: add/.test(text);
    // Everflowing Chalice: ohne Kicker gibt sie kein Mana
    const kicker = /multikicker (\{\d\})/.exec(text);
    if (kicker) profile.cost += readCost(kicker[1]).cost;
  }

  for (const raw of text.split("\n")) {
    // Fähigkeitswort am Anfang und verliehene Fähigkeiten in Anführungszeichen ausblenden
    const line = raw.replace(/^(?!i+(?:, i+)* —)(?:• )?[^—.:"]{2,60} — (?=when|at the beginning|\{|[a-z])/, match => (match.startsWith("•") ? "• " : "")).replace(/"[^"]*"/g, "");
    const activated = /^([^:"]*): (.*)$/.exec(line);
    const loyalty = /^(?:\[?\+?\d+\]?|0): /.test(line);
    const enter = onEnter.test(line) || (/^when ~ enters/.test(line));
    const saga = /^i{1,2}(?:, i+)* —/.test(line);
    const direct = (spell && !/^(?:• )?(?:when|whenever|at the beginning)\b/.test(line)) || enter || saga;
    // Fähigkeit, die sich selbst opfert: Kosten gehören zum Ausspielen dazu (Wayfarer's Bauble)
    const selfSacrifice = activated && /sacrifice ~/.test(activated[1]) && !/sacrifice an?|discard|remove/.test(activated[1]);
    const effect = activated && !loyalty ? activated[2] : line;

    const search = new RegExp(`(?<!(?:controller|player|opponent)[^.]*)search(?:es)? your library for (?:up to )?(\\w+) ([^.]*?${LAND_WORD}[^.]*)`).exec(effect);
    if (search && (direct || selfSacrifice) && !/cycling/.test(line.split(" ")[0])) {
      const all = search[1] === "basic" || search[1] === "any" ? 1 : count(search[1]);
      const rest = effect.slice(search.index);
      const split = /put one (?:of them |of those cards )?onto the battlefield/.test(rest);
      profile.search = landSearch(search[0]);
      if (/onto the battlefield/.test(rest)) {
        profile.landsToPlay += split ? 1 : all;
        profile.landsToHand += split ? all - 1 : 0;
        profile.landsTapped ||= /onto the battlefield tapped/.test(rest);
      } else if (/into your hand/.test(rest)) profile.landsToHand += all;
      if (selfSacrifice) profile.cost += readCost(activated[1]).cost;
    }
    if (!activated && /put (?:a|up to \w+) (?:basic )?land cards? from your hand onto the battlefield/.test(line) && direct) profile.extraDrop += 1;
    const drops = /you may play (an|two|three|up to \w+) additional lands?/.exec(line);
    if (drops) {
      if (/each of your turns|on each/.test(line)) profile.extraDropEachTurn += count(drops[1]);
      else if (direct) profile.extraDrop += count(drops[1]);
    }

    const treasure = /creates? (\w+)(?: tapped)? treasure tokens?/.exec(line);
    if (treasure && direct && !/controller creates|opponent creates/.test(line)) profile.treasure += count(treasure[1]);

    readDraw(profile, line, { direct, activated, loyalty });

    const cycling = new RegExp(`(?:basic )?${LAND_WORD.replace("lands?", "land")}cycling (\\{[^\\s,]+\\})`).exec(line);
    if (cycling) profile.landcycling = readCost(cycling[1]).cost;
  }
  // Zusätzliche Kosten: Harrow opfert ein Land, Thrill of Possibility wirft eine Karte ab
  if (/^as an additional cost to cast ~, sacrifice a land/m.test(text)) profile.landsToPlay -= 1;
  if (/^as an additional cost to cast ~, discard a card/m.test(text)) profile.discard += 1;
  if (/skip your draw step/.test(text)) profile.drawEachTurn = Math.max(0, profile.drawEachTurn - 1);
  return profile;
}

const FOREIGN = /(?:its controller|that player|(?:target|an|each) opponent|each other player|defending player)[^.,]*draws?/;
const SEARCH_CARD = new RegExp(`search your library for an? (?!basic|${LAND_WORD}\\b)[^.]*card`);

function readDraw(profile: CardProfile, line: string, kind: { direct: boolean; activated: RegExpExecArray | null; loyalty: boolean }) {
  // Bei „whenever you draw a card, …“ zählt nur die Wirkung nach dem Komma
  const trigger = /^(?:• )?when(?:ever)?\b[^,]*,/.exec(line)?.[0] ?? "";
  const effect = line.slice(trigger.length);
  const everyone = /^at the beginning of each player's|^whenever a player/.test(line);
  const sentence = effect.split(/(?<=\.) /).find(part => /\bdraws?\b/.test(part)) ?? "";
  if (!everyone && FOREIGN.test(sentence) && !/\byou (?:may )?(?:each )?draw|you and (?:that|target|each) [^,.]*draw/.test(sentence)) return;
  const drawn = /\bdraws? (a|an|one|two|three|four|five|six|seven|x|that many|cards equal)(?: additional)?(?: cards?)?/.exec(effect);
  const exiled = /exile the top (\w+)(?: cards?)?(?: of your library)?[^]*you may (?:play|cast)/.exec(effect);
  const hand = /put (one|two|three) (?:of (?:them|those cards)|(?:\w+ )?cards?[^.]*) into your hand/.exec(effect);
  let amount = drawn ? count(drawn[1].split(" ")[0]) : exiled ? (exiled[1] === "card" ? 1 : count(exiled[1])) : hand && /look at|reveal the top|surveil/.test(effect) ? count(hand[1]) : 0;
  // Gesuchte Karte auf die Hand zählt wie eine gezogene
  if (amount === 0 && SEARCH_CARD.test(effect) && /into your hand/.test(effect)) amount = 1;
  // Neue Hand statt der alten: nur der Unterschied zählt
  if (/discards? (?:all the cards in )?(?:your|their) hand/.test(effect)) amount = Math.max(0, amount - 3);
  if (amount === 0) return;
  if (kind.loyalty) {
    profile.drawEachTurn = Math.max(profile.drawEachTurn, amount);
  } else if (kind.activated && !/^i[iv, ]* —/.test(line)) {
    const cost = kind.activated[1];
    if (/sacrifice|discard|remove|exile|tap (?:an|two|three)|return|−|-\d|reveal|\{e\}/.test(cost) || /cycling|equip/.test(cost)) return;
    profile.drawCost = Math.min(profile.drawCost ?? 99, readCost(cost).cost);
  } else if (kind.direct) {
    // Modi („choose one“): der beste zählt
    profile.draw = line.startsWith("•") ? Math.max(profile.draw, amount) : profile.draw + amount;
    const lost = /then discards? (a|two|three) cards?|and discards? (a|two|three) cards?/.exec(line);
    if (lost) profile.discard += count(lost[1] ?? lost[2]);
  } else if (/^(?:• )?at the beginning of (?:your|each(?: player's)?) (?!next)/.test(line) || /^you may draw an additional card|if you would draw a card[^.]*draw two/.test(line)) {
    profile.drawEachTurn += /\bif\b|unless/.test(line.split(/draws?/)[0]) ? amount / 2 : amount;
  } else if (/^(?:• )?whenever\b/.test(line)) {
    // Auslöser im Spielverlauf: vorsichtig geschätzt mit einer Karte alle zwei Züge
    profile.drawEachTurn = Math.max(profile.drawEachTurn, 0.5);
  }
}

/** Farbidentität des Decks als Bits. */
export function identityOf(cards: SynergyCard[]): number {
  return cards.filter(card => card.isCommander).flatMap(card => card.colorIdentity).reduce((mask, color) => mask | (BITS[color] ?? 0), 0);
}

export function manaProfile(card: SynergyCard, identity: number): CardProfile {
  const texts = normalizedText(card).split(/\n\s*\/\/\s*\n/);
  // Standardländer ohne geladene Kartendaten: Der Name nennt den Landtyp
  const types = (card.typeLine || (card.isBasicLand ? `basic land — ${card.name}` : "")).toLowerCase().split(" // ");
  const front = readFace(card, texts[0] ?? "", types[0] ?? "", card.manaCost.split(" // ")[0].trim(), identity);
  if (!front.isLand && types.length > 1 && /\bland\b/.test(types[1]) && !/transform|\bcraft\b/.test(texts[0] ?? "")) {
    front.backLand = readFace({ ...card, isBasicLand: false }, texts[1] ?? "", types[1], "", identity);
  }
  return front;
}
