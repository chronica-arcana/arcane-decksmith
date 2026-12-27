import { COLOR_NAMES, COLORLESS, identityOf, manaProfile, type CardProfile, type LandSearch } from "./manaProfile";
import type { SynergyCard } from "./types";

/**
 * Tempo und Konstanz: spielt ein Commander-Deck viele Male ohne Gegner durch und zählt, wie oft
 * es rund läuft. Kein Maß für die Siegchance – Removal, Konter und Gegner fehlen.
 */
export interface GoldfishResult {
  games: number;
  /** Anteil der Spiele ohne größere Probleme (0–1), siehe `isSmooth`. */
  smooth: number;
  /** Starthand ohne Mulligan behalten. */
  keep: number;
  /** Mindestens 4 Länder in Zug 4. */
  lands: number;
  /** Nach Zug 7 mindestens 2 Länder, aber höchstens eine andere Karte auf der Hand. */
  flood: number;
  /** Kommandant spätestens im Zug seines Manabetrags; `null` ohne Kommandant oder wenn er zu teuer ist. */
  commander: number | null;
  /** Mindestens eine Karte bis Zug 7 scheitert nur an der Farbe. */
  colorTrouble: number;
  /** Farbe, die dabei am häufigsten fehlt. */
  missingColor: string | null;
  /** Drei Karten des stärksten Themas bis Zug 5 gespielt; `null` ohne Deckplan. */
  plan: number | null;
  /** Durchschnittlich ausgegebenes Mana bis Zug 7. */
  mana: number;
}

export interface GoldfishInput {
  cards: SynergyCard[];
  /** Unverändertes Deck: Beide Decks bekommen dieselben Hände, damit nur der Tausch den Unterschied macht. */
  reference?: SynergyCard[];
  /** Karten des stärksten Themas. */
  plan: string[];
  games?: number;
  /** Andere Zufallsfolge, z. B. zum Messen der Streuung. */
  seed?: number;
}

export const GAMES = 5000;
const TURNS = 7;
/** Bis zu diesem Zug geht Ramp vor. */
const RAMP_UNTIL = 4;
const PLAN_CARDS = 3;

/** Kleiner, schneller Zufallsgenerator (mulberry32) mit voller Periode von 2^32. */
export function randomFrom(seed: number): () => number {
  let state = seed | 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

const expand = (cards: SynergyCard[]) =>
  [...cards].filter(card => !card.isCommander).sort((a, b) => (a.id < b.id ? -1 : 1)).flatMap(card => Array.from({ length: card.count }, () => card.id));

/** Kartenplätze der Bibliothek. Getauschte Karten übernehmen die frei gewordenen Plätze. */
export function librarySlots(cards: SynergyCard[], reference: SynergyCard[] = cards): string[] {
  const added = new Map<string, number>();
  for (const id of expand(cards)) added.set(id, (added.get(id) ?? 0) + 1);
  const slots: Array<string | null> = expand(reference).map(id => {
    const left = added.get(id) ?? 0;
    if (left === 0) return null;
    added.set(id, left - 1);
    return id;
  });
  const fresh = [...added].flatMap(([id, left]) => Array.from({ length: left }, () => id));
  return [...slots.map(id => id ?? fresh.shift() ?? null).filter((id): id is string => id !== null), ...fresh];
}

const bitCount = (mask: number) => {
  let bits = 0;
  for (let rest = mask; rest; rest &= rest - 1) bits += 1;
  return bits;
};

interface Source {
  colors: number;
  used: boolean;
  /** Treasure: nach einmaliger Nutzung weg. */
  once: boolean;
}

/** Zuletzt an der Farbe gescheitertes Symbol (nur gültig, wenn `pay` fehlschlägt). */
let failedPip = 0;

/** Bezahlt zuerst farbige Symbole, jeweils mit der unflexibelsten Quelle. `null`, wenn es nicht reicht. */
function pay(sources: Source[], card: CardProfile): Source[] | null {
  failedPip = 0;
  const free = sources.filter(source => !source.used).sort((a, b) => bitCount(a.colors) - bitCount(b.colors) + (a.once ? 10 : 0) - (b.once ? 10 : 0));
  if (free.length < card.cost) return null;
  const spent: Source[] = [];
  const pips = card.pips.length > 1 ? [...card.pips].sort((a, b) => bitCount(a) - bitCount(b)) : card.pips;
  for (const pip of pips) {
    const index = free.findIndex(source => source.colors & pip);
    if (index < 0) {
      failedPip = pip;
      return null;
    }
    spent.push(...free.splice(index, 1));
  }
  return spent.concat(free.slice(0, card.cost - card.pips.length));
}

interface Deck {
  slots: CardProfile[];
  commanders: CardProfile[];
  plan: Set<string>;
  identity: number;
}

interface GameLog {
  mulligans: number;
  landsOnFour: number;
  manaOnFive: number;
  idle: number;
  spent: number;
  flood: boolean;
  commanderTurn: number;
  planTurn: number;
  /** Erster Zug mit Farbproblem und das fehlende Symbol. */
  stuckTurn: number;
  stuckPip: number;
}

/** 3 bis 5 Länder oder 2 Länder und etwas für höchstens 2 Mana. */
function keeps(hand: CardProfile[]): boolean {
  const lands = hand.filter(card => card.isLand).length;
  return (lands >= 3 && lands <= 5) || (lands === 2 && hand.some(card => !card.isLand && card.cost <= 2));
}

function playGame(deck: Deck, random: () => number): GameLog {
  let library: CardProfile[] = [];
  let hand: CardProfile[] = [];
  let mulligans = 0;
  for (; ; mulligans += 1) {
    library = [...deck.slots];
    for (let i = library.length - 1; i > 0; i -= 1) {
      const j = Math.floor(random() * (i + 1));
      [library[i], library[j]] = [library[j], library[i]];
    }
    hand = library.splice(-7);
    if (mulligans >= 3 || keeps(hand)) break;
  }

  const zone = [...deck.commanders];
  let sources: Source[] = [];
  let arriving: Source[] = [];
  let lands = 0;
  let drawRate = 0;
  let drawPool = 0;
  let extraDrops = 0;
  let planCards = 0;
  const abilities: number[] = [];
  const log: GameLog = { mulligans, landsOnFour: 0, manaOnFive: 0, idle: 0, spent: 0, flood: false, commanderTurn: Infinity, planTurn: Infinity, stuckTurn: Infinity, stuckPip: 0 };
  let turn = 0;
  let drops = 0;

  const discardWorst = () => {
    const landCount = hand.filter(card => card.isLand).length;
    const value = (card: CardProfile) => (card.isLand ? (landCount > 3 ? 20 : -1) : card.cost);
    let worst = 0;
    for (let i = 1; i < hand.length; i += 1) if (value(hand[i]) > value(hand[worst])) worst = i;
    hand.splice(worst, 1);
  };
  const draw = () => { const card = library.pop(); if (card) hand.push(card); };
  // Der erste Mulligan ist in Commander kostenlos
  for (let i = 1; i < mulligans; i += 1) discardWorst();

  /** Wie dringend eine Farbe gebraucht wird: Symbole auf Hand und Kommandant gegen vorhandene Quellen. */
  const demand = () => {
    const need = [0, 0, 0, 0, 0, 0];
    const wanted = [...hand, ...zone];
    for (const card of wanted) for (const pip of card.pips) for (let i = 0; i < 6; i += 1) if (pip & (1 << i)) need[i] += 1 / bitCount(pip);
    for (const source of [...sources, ...arriving]) for (let i = 0; i < 6; i += 1) if (source.colors & (1 << i)) need[i] /= 3;
    return need;
  };
  const best = (mask: number, need: number[]) => {
    let result = 0;
    for (let i = 0; i < 6; i += 1) if (mask & (1 << i) && (!result || need[i] > need[Math.log2(result)])) result = 1 << i;
    return result;
  };
  const worth = (mask: number, need: number[]) => need.reduce((sum, value, i) => (mask & (1 << i) ? sum + value : sum), 0);

  const findLand = (search: LandSearch) => {
    const need = demand();
    let found = -1;
    let value = -1;
    library.forEach((card, index) => {
      if (!card.isLand || !card.mana || (search.basicOnly ? !card.isBasic : !card.landTypes && search.types !== 0)) return;
      if (search.types && !(card.landTypes & search.types)) return;
      const score = worth(card.mana.colors, need);
      if (score > value) [found, value] = [index, score];
    });
    if (found < 0) return null;
    // Danach wird gemischt; die Reihenfolge ist bereits zufällig, das Entnehmen genügt
    return library.splice(found, 1)[0];
  };
  const addSources = (card: CardProfile, tapped: boolean) => {
    if (!card.mana) return;
    let { colors } = card.mana;
    if (card.mana.chosen) colors |= best(deck.identity & ~colors, demand());
    for (let i = 0; i < card.mana.amount; i += 1) (tapped ? arriving : sources).push({ colors: colors || COLORLESS, used: false, once: false });
  };

  const entersTapped = (card: CardProfile) =>
    card.entry === "tapped" || (card.entry === "early" && lands > 2) || (typeof card.entry === "object" && lands < card.entry.lands);
  const playLand = () => {
    const need = demand();
    const open = sources.filter(source => !source.used).length;
    // Lohnt sich ein ungetapptes Land gerade? Sonst ist ein getapptes jetzt am günstigsten
    const useful = hand.some(card => !card.isLand && card.cost === open + 1) || zone.some(card => card.cost === open + 1);
    let choice = -1;
    let value = -Infinity;
    hand.forEach((card, index) => {
      const land = card.isLand ? card : card.backLand;
      if (!land || (land.bounce && lands === 0)) return;
      // Doppelseitige Karten nur als Land, wenn sonst eines fehlt
      const colors = land.fetch ? land.search.types || deck.identity : (land.mana?.colors ?? 0) | (land.mana?.chosen ? deck.identity : 0);
      const score = worth(colors, need) + (land.mana?.amount ?? 1) * 0.5 + (entersTapped(land) === useful ? -1 : 0) + (card.isLand ? 0 : -50) + (land.needsLands > lands + 1 ? -5 : 0);
      if (score > value) [choice, value] = [index, score];
    });
    if (choice < 0 || (!hand[choice].isLand && lands >= 5)) return false;
    const [card] = hand.splice(choice, 1);
    const land = card.isLand ? card : card.backLand!;
    const tapped = entersTapped(land);
    drops -= 1;
    lands += 1;
    if (land.fetch) {
      const found = findLand(land.search);
      if (found) addSources(found, tapped || entersTapped(found));
    } else if (land.needsLands <= lands) addSources(land, tapped);
    if (land.bounce) {
      // `lands` bleibt: Ein Bounceland gibt so viel Mana wie zwei Länder
      const index = deck.slots.findIndex(slot => slot.isBasic);
      const back = sources.findIndex(source => !source.once);
      if (back >= 0) {
        const [returned] = sources.splice(back, 1);
        hand.push({ ...(index >= 0 ? deck.slots[index] : land), bounce: false, entry: "untapped", mana: { colors: returned.colors, amount: 1, chosen: false } });
      }
    }
    return true;
  };
  const playLands = () => { while (drops > 0 && playLand()); };

  const cast = (card: CardProfile, spent: Source[]) => {
    for (const source of spent) source.used = true;
    sources = sources.filter(source => !(source.once && source.used));
    log.spent += card.cost;
    const index = zone.indexOf(card);
    if (index >= 0) {
      zone.splice(index, 1);
      if (card === deck.commanders[0]) log.commanderTurn = turn;
    } else hand.splice(hand.indexOf(card), 1);
    if (deck.plan.has(card.id)) {
      planCards += 1;
      if (planCards === PLAN_CARDS) log.planTurn = turn;
    }
    addSources(card, card.slow);
    for (let i = 0; i < card.treasure; i += 1) sources.push({ colors: deck.identity || COLORLESS, used: false, once: true });
    if (card.landsToPlay < 0) sources.splice(sources.findIndex(source => !source.once), 1);
    for (let i = 0; i < card.landsToPlay; i += 1) {
      const found = findLand(card.search);
      if (!found) break;
      lands += 1;
      addSources(found, card.landsTapped || entersTapped(found));
    }
    for (let i = 0; i < card.landsToHand; i += 1) {
      const found = findLand(card.search);
      if (found) hand.push(found);
    }
    for (let i = 0; i < card.draw; i += 1) draw();
    for (let i = 0; i < card.discard && hand.length > 0; i += 1) discardWorst();
    drops += card.extraDrop + card.extraDropEachTurn;
    extraDrops += card.extraDropEachTurn;
    drawRate += card.drawEachTurn;
    if (card.drawCost !== null) abilities.push(card.drawCost);
    playLands();
  };

  const worthCasting = (card: CardProfile) => {
    const ramp = card.mana !== undefined || card.landsToPlay > 0;
    if (ramp && turn <= RAMP_UNTIL) return 50 + (card.mana?.amount ?? card.landsToPlay);
    if (zone.includes(card)) return 40;
    return card.cost + (deck.plan.has(card.id) ? 0.5 : 0) + (card.draw > 0 || card.drawEachTurn > 0 ? 0.5 : 0);
  };

  for (turn = 1; turn <= TURNS; turn += 1) {
    sources = [...sources, ...arriving];
    arriving = [];
    for (const source of sources) source.used = false;
    draw();
    for (drawPool += drawRate; drawPool >= 1; drawPool -= 1) draw();
    drops = 1 + extraDrops;

    if (!hand.some(card => card.isLand)) {
      const cycler = hand.find(card => card.landcycling !== null && card.landcycling <= sources.length);
      if (cycler) {
        const found = findLand({ basicOnly: true, types: 0 });
        if (found) {
          hand[hand.indexOf(cycler)] = found;
          for (const source of sources.slice(0, cycler.landcycling!)) source.used = true;
        }
      }
    }
    playLands();
    if (turn === 4) log.landsOnFour = lands;
    if (turn === 5) log.manaOnFive = sources.length;

    if (log.stuckTurn === Infinity) {
      const open = sources.filter(source => !source.used).length;
      for (const card of [...hand, ...zone]) {
        if (card.isLand || card.cost > open || pay(sources, card) || !failedPip) continue;
        log.stuckTurn = turn;
        log.stuckPip = failedPip;
        break;
      }
    }

    let active = false;
    for (;;) {
      const open = sources.filter(source => !source.used).length;
      let choice: CardProfile | null = null;
      let cost: Source[] = [];
      let value = -1;
      for (const card of [...hand, ...zone]) {
        if (card.isLand || card.cost > open) continue;
        const score = worthCasting(card);
        if (score <= value) continue;
        const paid = pay(sources, card);
        if (paid) [choice, cost, value] = [card, paid, score];
      }
      if (!choice) break;
      active = true;
      cast(choice, cost);
    }
    // Übriges Mana in wiederholbares Kartenziehen
    for (const cost of abilities) {
      const open = sources.filter(source => !source.used && !source.once);
      if (open.length < cost) continue;
      for (const source of open.slice(0, cost)) source.used = true;
      draw();
      active = true;
    }
    if (!active && turn >= 2) log.idle += 1;
  }
  const unused = hand.filter(card => card.isLand).length;
  log.flood = unused >= 2 && hand.length - unused <= 1;
  return log;
}

/** Höchstens ein Mulligan, 4 Mana in Zug 5, bis dahin kein Farbproblem, höchstens ein Zug ohne Aktion. */
const isSmooth = (log: GameLog) => log.mulligans <= 1 && log.manaOnFive >= 4 && log.stuckTurn > 5 && log.idle <= 1;

/** `null`, wenn sich das Deck nicht sinnvoll durchspielen lässt (zu wenige Karten oder fehlende Regeltexte). */
export function goldfish({ cards, reference, plan, games = GAMES, seed = 0 }: GoldfishInput): GoldfishResult | null {
  if (!canGoldfish(cards)) return null;
  const identity = identityOf(cards);
  const profiles = new Map(cards.map(card => [card.id, manaProfile(card, identity)]));
  const deck: Deck = {
    slots: librarySlots(cards, reference).map(id => profiles.get(id)!),
    commanders: cards.filter(card => card.isCommander).map(card => profiles.get(card.id)!),
    plan: new Set(plan),
    identity
  };
  const logs = Array.from({ length: games }, (_, game) => playGame(deck, randomFrom(Math.imul(seed * 1000003 + game + 1, 0x9e3779b1))));
  const share = (test: (log: GameLog) => boolean) => logs.filter(test).length / games;
  const target = deck.commanders[0]?.cost ?? Infinity;
  const missing = COLOR_NAMES.map(([bit, name]) => ({ name, count: logs.filter(log => log.stuckPip & bit).length })).sort((a, b) => b.count - a.count)[0];
  return {
    games,
    smooth: share(isSmooth),
    keep: share(log => log.mulligans === 0),
    lands: share(log => log.landsOnFour >= 4),
    flood: share(log => log.flood),
    commander: target <= TURNS ? share(log => log.commanderTurn <= Math.max(1, target)) : null,
    colorTrouble: share(log => log.stuckTurn <= TURNS),
    missingColor: missing.count > 0 ? missing.name : null,
    plan: plan.length > 0 ? share(log => log.planTurn <= 5) : null,
    mana: logs.reduce((sum, log) => sum + log.spent, 0) / games
  };
}

/** Höchstens so viele Karten dürfen ohne Regeltext sein. */
const MISSING_TEXT_LIMIT = 0.05;

export function canGoldfish(cards: SynergyCard[]): boolean {
  const library = cards.filter(card => !card.isCommander);
  const size = library.reduce((sum, card) => sum + card.count, 0);
  const unknown = library.filter(card => !card.isBasicLand && (!card.typeLine || (!card.oracleText && !/\bCreature\b/.test(card.typeLine)))).reduce((sum, card) => sum + card.count, 0);
  return size >= 60 && library.some(card => card.isBasicLand || /\bLand\b/.test(card.typeLine)) && unknown / size <= MISSING_TEXT_LIMIT;
}
