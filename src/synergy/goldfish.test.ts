import { describe, expect, it } from "vitest";
import { canGoldfish, goldfish, librarySlots, randomFrom } from "./goldfish";
import { reportRows, smoothChange, weakestPoint } from "./goldfishReport";
import { manaProfile, readCost } from "./manaProfile";
import type { SynergyCard } from "./types";

const card = (name: string, typeLine: string, oracleText = "", manaCost = "", extra: Partial<SynergyCard> = {}): SynergyCard => ({
  id: name.toLowerCase(), name, count: 1, typeLine, oracleText, manaCost, cmc: readCost(manaCost).cost, colorIdentity: [], isCommander: false,
  isBasicLand: /^Basic/.test(typeLine), isOwned: true, isSimulated: false, gameChanger: false, ...extra
});
const ALL = 31;
const read = (typeLine: string, text: string, cost = "{2}") => manaProfile(card("Testkarte", typeLine, text, /Land/.test(typeLine) ? "" : cost), ALL);

describe("Mana-Profil", () => {
  it("liest Kosten samt Hybrid-, Phyrexianischen und X-Symbolen", () => {
    expect(readCost("{2}{W}{W/U}")).toEqual({ cost: 4, pips: [1, 3] });
    expect(readCost("{X}{G/P}{2/R}")).toEqual({ cost: 4, pips: [] });
  });

  it("erkennt Farben und Tempo von Ländern", () => {
    expect(read("Basic Land — Swamp", "").mana).toMatchObject({ colors: 4, amount: 1 });
    expect(read("Land", "This land enters tapped.\n{T}: Add {W} or {U}.")).toMatchObject({ entry: "tapped", mana: { colors: 3 } });
    expect(read("Land — Forest Plains", "({T}: Add {G} or {W}.)\nAs this land enters, you may pay 2 life. If you don't, it enters tapped.").entry).toBe("untapped");
    expect(read("Land", "This land enters tapped unless you control two or fewer other lands.\n{T}: Add {B} or {R}.").entry).toBe("early");
    expect(read("Land", "This land enters tapped unless you control two or more basic lands.\n{T}: Add {G}.").entry).toEqual({ lands: 2 });
    expect(read("Land", "{T}: Add {C}{C}. Activate only if you control five or more lands.")).toMatchObject({ needsLands: 5, mana: { amount: 2 } });
    expect(read("Land", "This land enters tapped.\nWhen this land enters, return a land you control to its owner's hand.\n{T}: Add {W}{U}.")).toMatchObject({ bounce: true, mana: { amount: 2 } });
    expect(read("Land", "{T}, Sacrifice this land: Search your library for a basic land card, put it onto the battlefield tapped, then shuffle.")).toMatchObject({ fetch: true, entry: "tapped", search: { basicOnly: true } });
    expect(read("Land", "This land enters tapped. As it enters, choose a color other than green.\n{T}: Add {G} or one mana of the chosen color.").mana).toMatchObject({ colors: 16, chosen: true });
  });

  it("erkennt Ramp", () => {
    expect(read("Artifact", "{T}: Add {C}{C}.")).toMatchObject({ slow: false, mana: { colors: 32, amount: 2 } });
    expect(read("Artifact", "{1}, {T}: Add {R}{G}.").mana).toMatchObject({ colors: 24, amount: 1 });
    expect(read("Creature — Elf", "{T}: Add {G}.")).toMatchObject({ slow: true, mana: { colors: 16 } });
    expect(read("Sorcery", "Search your library for up to two basic land cards, reveal those cards, put one onto the battlefield tapped and the other into your hand, then shuffle.")).toMatchObject({ landsToPlay: 1, landsToHand: 1, landsTapped: true });
    expect(read("Artifact", "{2}, {T}, Sacrifice this artifact: Search your library for a basic land card, put that card onto the battlefield tapped, then shuffle.", "{1}")).toMatchObject({ cost: 3, landsToPlay: 1 });
    expect(read("Artifact", "Multikicker {2}\nThis artifact enters with a charge counter on it for each time it was kicked.\n{T}: Add {C} for each charge counter on this artifact.", "{0}").cost).toBe(2);
    expect(read("Instant", "Exile target creature. Its controller may search their library for a basic land card, put that card onto the battlefield tapped, then shuffle.").landsToPlay).toBe(0);
  });

  it("erkennt einmaliges und wiederholtes Kartenziehen", () => {
    expect(read("Sorcery", "Draw two cards, then discard two cards.")).toMatchObject({ draw: 2, discard: 2, drawEachTurn: 0 });
    expect(read("Creature — Elemental", "Flying\nWhen this creature enters, draw two cards.").draw).toBe(2);
    expect(read("Enchantment", "At the beginning of your upkeep, you draw a card and you lose 1 life.").drawEachTurn).toBe(1);
    expect(read("Enchantment", "Whenever a creature you control dies, draw a card.").drawEachTurn).toBe(0.5);
    expect(read("Artifact", "{4}, {T}: Draw a card.").drawCost).toBe(4);
    expect(read("Instant", "Destroy target creature. Its controller draws a card.").draw).toBe(0);
    expect(read("Creature — Wizard", "Whenever you draw a card, this creature deals 1 damage to any target.").drawEachTurn).toBe(0);
  });

  it("kennt Länder auf der Rückseite", () => {
    const profile = manaProfile(card("Vorne // Hinten", "Instant // Land", "Destroy target creature.\n//\nThis land enters tapped.\n{T}: Add {B}.", "{2}{B}"), ALL);
    expect(profile).toMatchObject({ isLand: false, backLand: { isLand: true, entry: "tapped", mana: { colors: 4 } } });
  });
});

const commander = (extra: Partial<SynergyCard> = {}) => card("Chef", "Legendary Creature — Human", "Vigilance", "{2}{W}", { isCommander: true, colorIdentity: ["W"], ...extra });
const plains = (count: number) => card("Plains", "Basic Land — Plains", "", "", { count });
const bears = (count: number, cost = "{2}{W}") => card("Bär", "Creature — Bear", "", cost, { count });
const play = (cards: SynergyCard[], options = {}) => goldfish({ cards, plan: [], games: 3000, ...options })!;

const choose = (n: number, k: number) => { let result = 1; for (let i = 0; i < k; i += 1) result = (result * (n - i)) / (i + 1); return result; };
const exactLands = (deck: number, lands: number, hand: number, wanted: number) => (choose(lands, wanted) * choose(deck - lands, hand - wanted)) / choose(deck, hand);

describe("Testspiele", () => {
  it("trifft die exakte Wahrscheinlichkeit für spielbare Starthände", () => {
    // Ohne Karten für höchstens 2 Mana zählen genau die Hände mit 3 bis 5 Ländern
    const exact = [3, 4, 5].reduce((sum, wanted) => sum + exactLands(99, 37, 7, wanted), 0);
    expect(play([commander(), plains(37), bears(62)], { games: 8000 }).keep).toBeCloseTo(exact, 1);
    expect(Math.abs(play([commander(), plains(37), bears(62)], { games: 8000 }).keep - exact)).toBeLessThan(0.02);
  });

  it("liefert für dasselbe Deck immer dasselbe Ergebnis, unabhängig von der Reihenfolge", () => {
    const cards = [commander(), plains(37), bears(62)];
    expect(play(cards)).toEqual(play([...cards].reverse()));
  });

  it("erkennt falsche Farben und nennt die fehlende", () => {
    const good = play([commander(), plains(37), bears(62)]);
    const bad = play([commander({ colorIdentity: ["W", "B"] }), plains(33), card("Swamp", "Basic Land — Swamp", "", "", { count: 4 }), bears(62, "{1}{B}{B}")]);
    expect(good.colorTrouble).toBe(0);
    expect(good.missingColor).toBeNull();
    expect(bad.colorTrouble).toBeGreaterThan(0.8);
    expect(bad.missingColor).toBe("Schwarz");
    expect(bad.smooth).toBeLessThan(good.smooth - 0.3);
  });

  it("reagiert auf Länderzahl und Ramp in der richtigen Richtung", () => {
    const base = [commander({ manaCost: "{4}{W}" }), plains(37), bears(62, "{3}{W}")];
    const few = [commander({ manaCost: "{4}{W}" }), plains(28), bears(71, "{3}{W}")];
    const many = [commander({ manaCost: "{4}{W}" }), plains(52), bears(47, "{3}{W}")];
    const ramp = [commander({ manaCost: "{4}{W}" }), plains(37), bears(50, "{3}{W}"), card("Stein", "Artifact", "{T}: Add {C}.", "{2}", { count: 12 })];
    const normal = play(base);
    expect(play(few).lands).toBeLessThan(normal.lands - 0.05);
    expect(play(many).flood).toBeGreaterThan(normal.flood + 0.05);
    expect(play(ramp).commander!).toBeGreaterThan(normal.commander! + 0.1);
  });

  it("misst den Deckplan nur, wenn es einen gibt, und den Kommandanten nur, wenn er bezahlbar ist", () => {
    const cards = [commander({ manaCost: "{8}{W}" }), plains(37), bears(62)];
    expect(play(cards)).toMatchObject({ plan: null, commander: null });
    expect(play(cards, { plan: ["bär"] }).plan).toBeGreaterThan(0.1);
  });

  it("gibt beim Tausch beiden Decks dieselben Hände", () => {
    const base = [commander(), plains(37), bears(61), card("Alt", "Sorcery", "Destroy.", "{2}{W}")];
    const swapped = [commander(), plains(37), bears(61), card("Zwilling", "Sorcery", "Destroy.", "{2}{W}")];
    expect(librarySlots(swapped, base)).toEqual(librarySlots(base).map(id => (id === "alt" ? "zwilling" : id)));
    expect(play(swapped, { reference: base })).toEqual(play(base));
    expect(librarySlots(base.slice(0, 3), base)).toHaveLength(98);
  });

  it("verweigert Decks ohne genug Karten, Länder oder Regeltexte", () => {
    expect(canGoldfish([commander(), plains(20)])).toBe(false);
    expect(canGoldfish([commander(), bears(99)])).toBe(false);
    expect(canGoldfish([commander(), plains(37), bears(50), card("Unbekannt", "", "", "", { count: 12 })])).toBe(false);
    expect(goldfish({ cards: [commander(), plains(20)], plan: [] })).toBeNull();
  });

  it("nutzt einen Zufall ohne kurze Wiederholung", () => {
    const next = randomFrom(7);
    expect(new Set(Array.from({ length: 50_000 }, next)).size).toBeGreaterThan(49_900);
  });
});

describe("Auswertung", () => {
  const typical = { games: 5000, smooth: 0.6, keep: 0.76, lands: 0.84, flood: 0.07, commander: 0.72, colorTrouble: 0.32, missingColor: "Weiß", plan: 0.48, mana: 24.3 };

  it("nennt die größte Schwäche und schweigt bei typischen Werten", () => {
    expect(weakestPoint(typical)).toBe("");
    expect(weakestPoint({ ...typical, colorTrouble: 0.6, lands: 0.8 })).toBe("In 60 % der Spiele fehlt dir eine Farbe, am häufigsten Weiß.");
    expect(weakestPoint({ ...typical, commander: null, plan: null })).toBe("");
  });

  it("zeigt Einzelwerte mit Vergleich und lässt fehlende weg", () => {
    expect(reportRows(typical).find(row => row.id === "commander")).toMatchObject({ value: "72 %", precons: "49–83 %" });
    expect(reportRows(typical).find(row => row.id === "mana")).toMatchObject({ value: "24,3", precons: "22–26" });
    expect(reportRows({ ...typical, commander: null }).some(row => row.id === "commander")).toBe(false);
  });

  it("zeigt nur klare Unterschiede", () => {
    expect(smoothChange(typical, { ...typical, smooth: 0.607 })).toBe(0);
    expect(smoothChange(typical, { ...typical, smooth: 0.57 })).toBe(-3);
    expect(smoothChange(null, typical)).toBe(0);
  });
});
