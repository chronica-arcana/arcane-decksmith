import { describe, expect, it } from "vitest";
import { evaluateBracket } from "./bracket";
import { canAddCopy, missingPowerIds, synergyCardsFromDeck } from "./deckInput";
import { exportDiff } from "./exportDiff";
import { buildSynergyGraph, LOOP_WEIGHT } from "./graph";
import { drawHand } from "./hand";
import { connectivityOf, scoreColor, scoreGraph } from "./score";
import { applyChanges, diffChanges, INITIAL_SIM, simReducer } from "./simulation";
import { tagsOf } from "./tags";
import type { SynergyCard } from "./types";
import type { CardRecord, DeckRecord } from "../types";

function card(name: string, typeLine: string, oracleText = "", extra: Partial<SynergyCard> = {}): SynergyCard {
  return {
    id: name.toLowerCase(), name, typeLine, oracleText, count: 1, manaCost: "", cmc: 2, colorIdentity: [],
    isCommander: false, isBasicLand: /^Basic/.test(typeLine), isOwned: true, isSimulated: false, gameChanger: false, ...extra
  };
}

const altar = card("Ashnod's Altar", "Artifact", "Sacrifice a creature: Add {C}{C}.");
const artist = card("Blood Artist", "Creature — Vampire", "Whenever Blood Artist or another creature dies, target player loses 1 life and you gain 1 life.");
const fodder = card("Doomed Traveler", "Creature — Human Soldier", "When Doomed Traveler dies, create a 1/1 white Spirit creature token with flying.");
const vanilla = card("Grizzly Bears", "Creature — Bear");
const rip = card("Rest in Peace", "Enchantment", "When Rest in Peace enters, exile all graveyards.\nIf a card or token would be put into a graveyard from anywhere, exile it instead.");
const recursion = card("Reanimate", "Sorcery", "Put target creature card from a graveyard onto the battlefield under your control. You lose life equal to its mana value.");
const edge = (cards: SynergyCard[], a: SynergyCard, b: SynergyCard) =>
  buildSynergyGraph(cards).edges.filter(item => [item.source, item.target].sort().join() === [a.id, b.id].sort().join());

describe("Tags", () => {
  it("erkennt Rollen aus dem Regeltext und ignoriert Erinnerungstext", () => {
    expect(tagsOf(altar)).toContain("sac_outlet");
    expect(tagsOf(artist)).toEqual(expect.arrayContaining(["death_payoff", "death_drain", "lifegain"]));
    expect(tagsOf(fodder)).toEqual(expect.arrayContaining(["sac_fodder", "token_maker"]));
    expect(tagsOf(card("Treasure Map", "Artifact", "Create a Treasure token. (It's an artifact with \"{T}, Sacrifice this token: Add one mana of any color.\")"))).not.toContain("sac_outlet");
  });

  it("gezielte Friedhofsverbannung ist kein Konflikt mit dem eigenen Spiel", () => {
    expect(tagsOf(rip)).toContain("graveyard_hate");
    expect(tagsOf(card("Bojuka Bog", "Land", "When Bojuka Bog enters, exile target player's graveyard."))).not.toContain("graveyard_hate");
  });
});

describe("Karten, die auf das ganze Team wirken", () => {
  const thicket = card("Thickest in the Thicket", "Enchantment", "When this enchantment enters, put X +1/+1 counters on target creature, where X is that creature's power.\nAt the beginning of your end step, draw two cards if you control the creature with the greatest power or tied for the greatest power.", { cmc: 5 });
  const giant = card("Koloss", "Creature — Giant", "", { cmc: 7 });
  const anthem = card("Glorious Anthem", "Enchantment", "Creatures you control get +1/+1.");
  const reasons = (cards: SynergyCard[], a: SynergyCard, b: SynergyCard) => edge(cards, a, b).flatMap(item => item.reasons.map(reason => reason.ruleId));

  it("Thickest in the Thicket arbeitet mit jeder Kreatur, am besten mit starken und mit Verstärkern", () => {
    const cards = [thicket, giant, vanilla, anthem];
    expect(edge(cards, thicket, vanilla)).toHaveLength(1);
    expect(edge(cards, thicket, giant)[0].weight).toBeGreaterThan(edge(cards, thicket, vanilla)[0].weight);
    expect(reasons(cards, thicket, giant)).toContain("power-body");
    expect(reasons(cards, thicket, anthem)).toContain("power-boost");
    expect(connectivityOf(buildSynergyGraph(cards)).get(thicket.id)).toBe("connected");
  });

  it("ein Bonus für alle Kreaturen verbindet Kreaturen und Spielsteinerzeuger, aber keine übrigen Karten", () => {
    const maker = card("Raise the Alarm", "Instant", "Create two 1/1 white Soldier creature tokens.");
    const cards = [anthem, vanilla, maker, altar];
    expect(reasons(cards, anthem, vanilla)).toEqual(["team-boost"]);
    expect(reasons(cards, anthem, maker)).toContain("team-boost");
    expect(edge(cards, anthem, altar)).toEqual([]);
  });

  it("gezielte, farb- oder stammesgebundene Boni und Entfernung gelten nicht als teamweit", () => {
    for (const text of ["Target creature you control gains hexproof until end of turn.", "White creatures you control get +1/+1.", "Other Merfolk creatures you control get +1/+1.", "Creatures you don't control get -1/-1."]) {
      expect(tagsOf(card("Probe", "Enchantment", text)), text).not.toContain("team_boost");
    }
    const swords = tagsOf(card("Swords to Plowshares", "Instant", "Exile target creature. Its controller gains life equal to its power."));
    expect(swords).not.toContain("power_payoff");
    expect(swords).not.toContain("creature_care");
  });

  it.each([
    ["Umwandlung", card("Lightning Rift", "Enchantment", "Whenever a player cycles a card, you may pay {1}. If you do, Lightning Rift deals 2 damage to any target."), card("Windfall Bird", "Creature — Bird", "Flying\nCycling {U}"), "cycling"],
    ["Kreaturenzauber", card("Beast Whisperer", "Creature — Elf Druid", "Whenever you cast a creature spell, draw a card."), vanilla, "creature-spells"],
    ["−1/−1-Marker", card("Obelisk Spider", "Creature — Spider", "Whenever you put one or more -1/-1 counters on a creature, each opponent loses 1 life and you gain 1 life."), card("Incremental Blight", "Sorcery", "Put a -1/-1 counter on target creature."), "minus-counters"],
    ["Enttappen", card("Seedborn Muse", "Creature — Spirit", "Untap all permanents you control during each other player's untap step."), card("Llanowar Elves", "Creature — Elf Druid", "{T}: Add {G}."), "untap-team"],
    ["Opfern durch beliebige Spieler", card("Mayhem Devil", "Creature — Devil", "Whenever a player sacrifices a permanent, Mayhem Devil deals 1 damage to any target."), altar, "outlet-payoff"],
    ["Aktivierte Fähigkeiten", card("Training Grounds", "Enchantment", "Activated abilities of creatures you control cost {2} less to activate."), card("Shivan Dragon", "Creature — Dragon", "Flying\n{R}: Shivan Dragon gets +1/+0 until end of turn."), "activated"]
  ])("%s", (_, a, b, rule) => {
    expect(reasons([a, b], a, b)).toContain(rule);
  });
});

describe("Graph", () => {
  it("verbindet Futter, Outlet und Payoff mit Begründung", () => {
    const [found] = edge([altar, artist, fodder], altar, artist);
    expect(found).toMatchObject({ kind: "synergy", weight: 2 });
    expect(found.reasons[0].text).toContain("Ashnod's Altar löst Blood Artist");
    expect(edge([altar, artist, fodder], altar, fodder)).toHaveLength(1);
  });

  it("ist unabhängig von der Kartenreihenfolge", () => {
    const cards = [altar, artist, fodder, vanilla, rip, recursion];
    const ids = (list: SynergyCard[]) => buildSynergyGraph(list).edges.map(item => `${item.id}:${item.weight}`);
    expect(ids(cards)).toEqual(ids([...cards].reverse()));
  });

  it("markiert bekannte Loops besonders stark", () => {
    const blood = card("Exquisite Blood", "Enchantment", "Whenever an opponent loses life, you gain that much life.");
    const bond = card("Sanguine Bond", "Enchantment", "Whenever you gain life, target opponent loses that much life.");
    const graph = buildSynergyGraph([blood, bond]);
    expect(graph.combos).toHaveLength(1);
    expect(graph.edges.find(item => item.kind === "loop")?.weight).toBe(LOOP_WEIGHT);
  });

  it("zeigt Reibung zwischen Friedhofsverbannung und Rückholung", () => {
    expect(edge([rip, recursion], rip, recursion)[0].kind).toBe("conflict");
  });

  it("warnt bei hohem Manaverbrauch ohne Beschleunigung und nicht mit genug davon", () => {
    const commander = card("Boss", "Legendary Creature — Dragon", "", { isCommander: true, cmc: 6 });
    const big = Array.from({ length: 8 }, (_, i) => card(`Koloss ${i}`, "Creature — Giant", "", { cmc: 7 }));
    const land = card("Swamp", "Basic Land — Swamp", "", { count: 40 });
    const ramp = Array.from({ length: 6 }, (_, i) => card(`Stein ${i}`, "Artifact", "{T}: Add {C}."));
    const hungry = (cards: SynergyCard[]) => buildSynergyGraph(cards).edges.filter(item => item.reasons.some(r => r.ruleId === "mana-hungry")).length;
    expect(hungry([commander, ...big, land])).toBe(8);
    expect(hungry([commander, ...big, land, ...ramp])).toBe(0);
  });

  it("verbindet Stämme und erkennt isolierte Karten; Basisländer zählen nicht", () => {
    const lord = card("Lord", "Creature — Zombie", "Other Zombies you control get +1/+1.");
    const zombie = card("Schlurfer", "Creature — Zombie");
    const graph = buildSynergyGraph([lord, zombie, vanilla, card("Swamp", "Basic Land — Swamp")]);
    expect(graph.edges[0].reasons[0].ruleId).toBe("tribe:zombie");
    const state = connectivityOf(graph);
    expect(state.get("grizzly bears")).toBe("isolated");
    expect(state.get("swamp")).toBe("basic");
  });
});

describe("Score", () => {
  const score = (cards: SynergyCard[]) => scoreGraph(buildSynergyGraph(cards));
  const many = (count: number, base: SynergyCard) => Array.from({ length: count }, (_, i) => ({ ...base, id: `${base.id} ${i}`, name: `${base.name} ${i}` }));
  // Ohne Eigennamen im Text, damit die Kopien ihren Text auf sich selbst beziehen
  const outlet = card("Altar", "Artifact", "Sacrifice a creature: Scry 1.");
  const payoff = card("Priester", "Creature — Cleric", "Whenever a creature you control dies, scry 1.");
  const body = card("Futter", "Creature — Rat", "When this creature dies, scry 1.");
  const plan = [...many(8, outlet), ...many(8, payoff), ...many(8, body)];

  it("erkennt den Deckplan mit Auslösern und Belohnungen und sinkt mit Karten ohne Beitrag und Konflikten", () => {
    const tight = score(plan);
    expect(tight.plan[0]).toMatchObject({ label: "Opfern und Sterben", payoffs: 16, balance: 1 });
    expect(tight.score).toBeGreaterThan(70);
    const dead = score([...plan, ...many(6, vanilla)]);
    expect(dead.outside).toHaveLength(6);
    expect(dead.score).toBeLessThan(tight.score);
    expect(score([...plan, rip]).score).toBeLessThan(tight.score);
  });

  it("bleibt bei leeren Decks und ohne gemeinsamen Plan bei 0", () => {
    expect(score([]).score).toBe(0);
    expect(score([vanilla])).toMatchObject({ score: 0, plan: [] });
    expect(score([vanilla]).hint).toContain("Kein klarer Deckplan");
  });

  it("wertet Grundversorgung bis zum Richtwert neutral, darüber hinaus als Karten ohne Beitrag", () => {
    const swamps = card("Swamp", "Basic Land — Swamp", "", { count: 76 });
    const exile = card("Verbannung", "Instant", "Exile target creature.");
    const before = score([...plan, swamps]);
    const some = [...plan, { ...swamps, count: 66 }, ...many(10, exile)];
    expect(score(some).score).toBe(before.score);
    expect(connectivityOf(buildSynergyGraph(some)).get("verbannung 0")).toBe("neutral");
    const tooMany = score([...plan, { ...swamps, count: 46 }, ...many(30, exile)]);
    expect(tooMany.supply[0]).toMatchObject({ count: 30, target: 14 });
    expect(tooMany.outside).toHaveLength(16);
    expect(tooMany.score).toBeLessThan(before.score);
  });

  it("lässt eine einzelne Belohnung nicht als vollen Plan gelten", () => {
    const whisperer = card("Flüsterer", "Creature — Elf", "Whenever you cast a creature spell, scry 1.");
    const thin = score([whisperer, ...many(20, vanilla)]);
    expect(thin.plan[0].balance).toBeLessThan(0.25);
    expect(thin.hint).toContain("kommt nur 1 Belohnung.");
    expect(thin.score).toBeLessThan(score(plan).score - 15);
  });

  it("zählt reine Stammesdecks hoch, auch ohne zweites Thema", () => {
    const lord = card("Lord", "Creature — Zombie", "Other Zombies you control have menace.");
    expect(score([...many(6, lord), ...many(14, card("Schlurfer", "Creature — Zombie"))]).score).toBeGreaterThan(70);
  });

  it("Farbskala: rot, orange/gelb, grün", () => {
    expect(scoreColor(29)).toBe("#ff5a5a");
    expect(scoreColor(30)).toMatch(/^hsl/);
    expect(scoreColor(69)).toMatch(/^hsl/);
    expect(scoreColor(70)).toBe("#4ade80");
  });
});

describe("Bracket (Stand Dezember 2026)", () => {
  const evaluate = (cards: SynergyCard[], cedh = false) => evaluateBracket(buildSynergyGraph(cards), { cedh });
  const named = (...names: string[]) => names.map(name => card(name, "Artifact"));

  it("Game Changer und Fast Mana bestimmen die Stufe", () => {
    expect(evaluate([vanilla]).bracket).toBe(2);
    expect(evaluate(named("Rhystic Study")).bracket).toBe(3);
    expect(evaluate(named("Sol Ring")).bracket).toBe(2);
    expect(evaluate(named("Mana Vault")).bracket).toBe(4);
    expect(evaluate(named("Rhystic Study", "Smothering Tithe", "Cyclonic Rift", "Necropotence")).bracket).toBe(4);
    expect(evaluate(named("Mana Vault", "Chrome Mox", "Mox Diamond", "Mox Opal")).bracket).toBe(5);
  });

  it("Landverwehrung, Kombos, Extrazüge und cEDH", () => {
    const denial = evaluate([card("Armageddon", "Sorcery", "Destroy all lands.")]);
    expect(denial.bracket).toBe(5);
    expect(denial.reasons[0].cards).toEqual(["Armageddon"]);
    expect(evaluate(named("Exquisite Blood", "Sanguine Bond")).bracket).toBe(4);
    const turn = (name: string) => card(name, "Sorcery", "Take an extra turn after this one.");
    expect(evaluate([turn("A")]).bracket).toBe(2);
    expect(evaluate([turn("A"), turn("B")]).bracket).toBe(4);
    expect(evaluate([vanilla], true).bracket).toBe(5);
  });

  it("nennt den Weg zur nächsten Stufe", () => {
    expect(evaluate(named("Rhystic Study")).next[0]).toContain("3 weitere Game Changer");
    expect(evaluate([card("Armageddon", "Sorcery", "Destroy all lands.")]).next).toEqual([]);
  });
});

describe("Simulation und Export", () => {
  const base = [altar, artist, card("Swamp", "Basic Land — Swamp", "", { count: 3 })];
  const start = simReducer(INITIAL_SIM, { type: "start" });
  const incoming = { ...fodder, isOwned: false };

  it("fügt hinzu, entfernt, tauscht und macht rückgängig", () => {
    let state = simReducer(start, { type: "remove", id: "swamp" });
    state = simReducer(state, { type: "replace", id: altar.id, card: incoming });
    const cards = applyChanges(base, state.present);
    expect(cards.find(item => item.id === "swamp")?.count).toBe(2);
    expect(cards.some(item => item.id === altar.id)).toBe(false);
    expect(cards.find(item => item.id === fodder.id)).toMatchObject({ isSimulated: true, isOwned: false });
    expect(diffChanges(base, state.present).swaps).toEqual([{ from: "Ashnod's Altar", to: "Doomed Traveler" }]);
    state = simReducer(state, { type: "undo" });
    expect(applyChanges(base, state.present).some(item => item.id === altar.id)).toBe(true);
    state = simReducer(state, { type: "redo" });
    expect(applyChanges(base, state.present).some(item => item.id === altar.id)).toBe(false);
  });

  it("zweimal getauscht ergibt ein Paar; wieder hinzugefügt hebt die Entfernung auf", () => {
    let state = simReducer(start, { type: "replace", id: altar.id, card: incoming });
    state = simReducer(state, { type: "replace", id: fodder.id, card: vanilla });
    expect(diffChanges(base, state.present)).toMatchObject({ swaps: [{ from: "Ashnod's Altar", to: "Grizzly Bears" }], added: [{ name: "Grizzly Bears" }] });
    state = simReducer(simReducer(start, { type: "remove", id: altar.id }), { type: "add", card: altar });
    expect(diffChanges(base, state.present)).toEqual({ added: [], removed: [], swaps: [] });
  });

  it("außerhalb des Modus passiert nichts; Deckänderungen bleiben mit der Simulation vereinbar", () => {
    expect(simReducer(INITIAL_SIM, { type: "remove", id: altar.id })).toBe(INITIAL_SIM);
    const state = simReducer(start, { type: "remove", id: altar.id });
    expect(diffChanges([artist], state.present).removed).toEqual([]);
  });

  it("exportiert Listen, Tauschpaare, Score- und Bracket-Veränderung", () => {
    const diff = diffChanges(base, simReducer(start, { type: "replace", id: altar.id, card: incoming }).present);
    const input = { deckName: "Aristokraten", diff, scoreBefore: 68, scoreAfter: 81, bracketBefore: "Bracket 2 – Battlecruiser", bracketAfter: "Bracket 3 – Clash" };
    const text = exportDiff(input, "text");
    expect(text).toContain("Score: 68 → 81 (+13)");
    expect(text).toContain("Bracket: Bracket 2 – Battlecruiser → Bracket 3 – Clash");
    expect(text).toContain("+ 1 Doomed Traveler (nicht im Besitz)");
    expect(text).toContain("− 1 Ashnod's Altar");
    expect(text).toContain("Ashnod's Altar -> Doomed Traveler");
    expect(exportDiff(input, "markdown")).toContain("## Hinzugefügt (+)");
    expect(exportDiff(input, "csv")).toContain('"Tausch","1","Ashnod\'s Altar","Doomed Traveler",""');
  });
});

describe("Deck-Übernahme und Starthand", () => {
  const record = (id: string, name: string, extra: Partial<CardRecord> = {}) =>
    ({ id, name, set: "x", collectorNumber: "1", lang: "en", foil: false, count: 1, addedAt: 0, updatedAt: 0, manaValue: 1, colors: [], colorIdentity: [], typeLine: "Creature", oracleText: "", ...extra }) as CardRecord;
  const deck = {
    id: "d", name: "D", format: "commander", commanderIds: ["c"], sideboard: [], colors: [], createdAt: 0, updatedAt: 0,
    cards: [{ id: "a1", name: "Rat", count: 1, manaValue: 1, role: "", reason: "", available: 1 }, { id: "a2", name: "Rat", count: 2, manaValue: 1, role: "", reason: "", available: 1 }],
    sourceCards: [record("c", "Boss"), record("a1", "Rat"), record("a2", "Rat")]
  } as DeckRecord;

  it("fasst Druckversionen zusammen, markiert Kommandant und Besitz", () => {
    const cards = synergyCardsFromDeck(deck, [], new Set(["boss"]));
    expect(cards).toHaveLength(2);
    expect(cards[0]).toMatchObject({ name: "Boss", isCommander: true, isOwned: true });
    expect(cards[1]).toMatchObject({ name: "Rat", count: 3, isOwned: false });
    expect(canAddCopy(cards, cards[1], "commander")).toBe(false);
  });

  it("ergänzt die nachgeladene Stärke bei älteren Sammlungseinträgen", () => {
    expect(missingPowerIds(deck, [])).toEqual(["c", "a1", "a2"]);
    const pool = [record("a1", "Rat", { power: "4" }), record("c", "Boss", { power: "*" }), record("a1", "Rat"), record("a2", "Rat")];
    expect(missingPowerIds(deck, pool)).toEqual(["a2"]);
    const cards = synergyCardsFromDeck(deck, pool, new Set());
    expect(cards.map(item => item.power)).toEqual([undefined, 4]);
  });

  it("zieht 7 Karten ohne Kommandant und nie mehr Exemplare als vorhanden", () => {
    const cards = [card("Boss", "Creature", "", { isCommander: true }), card("Swamp", "Basic Land", "", { count: 5 }), altar, artist, fodder];
    const hand = drawHand(cards);
    expect(hand).toHaveLength(7);
    expect(hand).not.toContain("boss");
    expect(hand.filter(id => id === altar.id).length).toBeLessThanOrEqual(1);
    expect(drawHand([altar])).toEqual([altar.id]);
  });
});
