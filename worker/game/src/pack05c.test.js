import { afterEach, describe, expect, it, vi } from "vitest";
import { gapsOf } from "./automationGaps.js";
import { gameView } from "./gameLogic.js";
import { newGame } from "./testkit.js";

const BEAR = { name: "Bär", type: "Creature — Bear", cost: "{1}{G}", power: 2, toughness: 2 };
const GIANT = { name: "Riese", type: "Creature — Giant", cost: "{4}", mv: 4, power: 5, toughness: 5 };
const creature = (text, extra = {}) => ({ name: "Zeta", type: "Creature — Elf", cost: "{G}", mv: 1, power: 4, toughness: 4, text, ...extra });
const spell = (text, extra = {}) => ({ name: "Zauber", type: "Sorcery", cost: "{G}", mv: 1, text, ...extra });
const curse = text => ({ name: "Fluch", type: "Enchantment — Aura Curse", cost: "{G}", mv: 1, text: `Enchant player\n${text}` });
const open = (type, text) => gapsOf({ name: "Zeta", type, text });
const pick = label => choice => [choice.options.find(id => choice.labels?.[id] === label || id === label)];
/** Zauber aus der Hand mit einem Land wirken. */
const play = (kit, extra = {}, answers = [], name = "Zauber") => {
  const id = kit.put("u0", name, "hand");
  kit.lands("u0", 1);
  kit.cast(id, extra, answers);
  return id;
};
const tokens = (kit, name) => kit.me.battlefield.filter(id => kit.def(id).name === name).length;

afterEach(() => vi.restoreAllMocks());

describe("Würfel", () => {
  const TABLE = spell("Roll a d20.\n1—9 | Draw a card.\n10—19 | Draw two cards.\n20 | Draw three cards.");
  it.each([[0, 1], [0.45, 2], [0.99, 3]])("Tabelle: Zufall %f zieht %i", (random, cards) => {
    const kit = newGame([TABLE, BEAR]);
    vi.spyOn(Math, "random").mockReturnValue(random);
    play(kit);
    expect(kit.me.hand).toHaveLength(cards);
  });

  it("„equal to the result“ nutzt den Wurf", () => {
    const kit = newGame([spell("Roll a d6. You create a number of Treasure tokens equal to the result.")]);
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    play(kit);
    expect(tokens(kit, "Treasure")).toBe(4);
  });

  it("unverstandene Zeile lässt die Karte offen, die Anzeige bleibt lesbar", () => {
    const gaps = open("Sorcery", "Roll a d20.\n1—9 | Draw a card.\n10—20 | Zorble the frumious.");
    expect(gaps.length).toBeGreaterThan(0);
    expect(JSON.stringify(gaps)).not.toContain("%20");
  });
});

describe("Verlies und Initiative", () => {
  it("durchläuft Lost Mine of Phandelver bis zum Ende", () => {
    const kit = newGame([spell("Venture into the dungeon."), BEAR]);
    play(kit, {}, [pick("Lost Mine of Phandelver")]);
    expect(kit.me.dungeon).toEqual({ key: "mine", room: "Cave Entrance" });
    expect(gameView(kit.game, "u0").players.find(player => player.userId === "u0").dungeon).toMatchObject({ room: "Cave Entrance" });
    play(kit, {}, [pick("Mine Tunnels")]);
    expect(tokens(kit, "Treasure")).toBe(1);
    play(kit, {}, [pick("Dark Pool")]);
    expect([kit.me.life, kit.foe.life]).toEqual([21, 19]);
    const hand = kit.me.hand.length;
    play(kit);
    expect(kit.me.hand).toHaveLength(hand + 1);
    expect([kit.me.dungeon, kit.me.dungeonsDone]).toEqual([undefined, ["Lost Mine of Phandelver"]]);
  });

  it("Initiative: Undercity betreten, Kampfschaden nimmt sie ab", () => {
    const kit = newGame([spell("You take the initiative."), BEAR]);
    const bear = kit.put("u1", "Bär");
    play(kit);
    expect([kit.game.initiative, kit.me.dungeon.room]).toEqual(["u0", "Secret Entrance"]);
    kit.until(game => game.turn.active === "u1" && game.turn.phase === "attackers");
    expect(kit.act("u1", { type: "declareAttackers", attackers: [{ id: bear, target: "u0" }] })).toMatchObject({ ok: true });
    kit.until(game => game.initiative === "u1" || game.turn.active === "u0");
    expect([kit.game.initiative, kit.foe.dungeon?.key]).toEqual(["u1", "undercity"]);
  });
});

describe("Clash und Abstimmung", () => {
  it("Clash: höherer Manawert gewinnt", () => {
    const kit = newGame([spell("Clash with an opponent. If you win, draw a card."), GIANT, BEAR]);
    const top = (player, name) => player.library.push(...player.library.splice(player.library.findIndex(id => kit.def(id).name === name), 1));
    const id = kit.put("u0", "Zauber", "hand");
    kit.lands("u0", 1);
    top(kit.me, "Riese");
    top(kit.foe, "Bär");
    kit.cast(id, {}, [["top"], ["bottom"]]);
    expect(kit.me.hand.map(card => kit.def(card).name)).toEqual(["Riese"]);
    expect(kit.def(kit.foe.library[0]).name).toBe("Bär");
  });

  it("Mehrheit und Gleichstand", () => {
    const text = "Will of the council — Starting with you, each player votes for death or taxes. If death gets more votes, you gain 5 life. If taxes gets more votes or the vote is tied, draw a card.";
    const run = votes => {
      const kit = newGame([spell(text), BEAR]);
      play(kit, {}, votes.map(vote => [vote]));
      return [kit.me.life, kit.me.hand.length];
    };
    expect(run(["death", "death"])).toEqual([25, 0]);
    expect(run(["death", "taxes"])).toEqual([20, 1]);
  });

  it("je Stimme", () => {
    const kit = newGame([spell("Council's dilemma — Starting with you, each player votes for time or money. For each time vote, draw a card. For each money vote, create a Treasure token."), BEAR]);
    play(kit, {}, [["time"], ["money"]]);
    expect([kit.me.hand.length, tokens(kit, "Treasure")]).toEqual([1, 1]);
  });
});

describe("Flüche", () => {
  it("wirkt nur beim verzauberten Spieler", () => {
    const kit = newGame([curse("At the beginning of enchanted player's upkeep, that player loses 2 life."), BEAR], { players: 3 });
    const id = play(kit, { targets: ["u1"] }, [], "Fluch");
    expect(kit.me.battlefield).toContain(id);
    expect(kit.card(id).attachedTo).toBe("u1");
    kit.until(game => game.turn.active === "u1" && game.turn.phase === "main1");
    kit.until(game => game.turn.active === "u2" && game.turn.phase === "main1");
    expect([kit.foe.life, kit.game.players.u2.life]).toEqual([18, 20]);
  });

  it("statische Wirkung trifft nur seine Kreaturen", () => {
    const kit = newGame([curse("Creatures enchanted player controls get -1/-1."), BEAR], { players: 3 });
    const [a, b] = [kit.put("u1", "Bär"), kit.put("u2", "Bär")];
    play(kit, { targets: ["u1"] }, [], "Fluch");
    expect([kit.power(a), kit.power(b)]).toEqual([1, 2]);
  });
});

describe("Kleinere Schlüsselwörter", () => {
  it("Phasing: jeden eigenen Zug aus- bzw. eingephast", () => {
    const kit = newGame([creature("Phasing")]);
    const id = kit.put("u0", "Zeta");
    const myTurn = n => kit.until(game => game.turn.active === "u0" && game.turn.number >= n && game.turn.phase === "main1");
    const start = kit.game.turn.number;
    myTurn(start + 1);
    expect(kit.me.battlefield).not.toContain(id);
    myTurn(kit.game.turn.number + 1);
    expect(kit.me.battlefield).toContain(id);
  });

  it("Splice: fügt den Text dem Arcane-Zauber hinzu und bleibt auf der Hand", () => {
    const kit = newGame([spell("You gain 1 life.", { name: "Arkan", type: "Instant — Arcane" }), spell("Draw a card.\nSplice onto Arcane {G}", { name: "Spleiß", type: "Instant — Arcane" }), BEAR]);
    const [base, extra] = [kit.put("u0", "Arkan", "hand"), kit.put("u0", "Spleiß", "hand")];
    kit.lands("u0", 2);
    expect(kit.act("u0", { type: "cast", id: base, targets: [] }).ok).toBe(true);
    const index = kit.def(extra).rules.activated.find(ability => ability.zone === "hand").index;
    expect(kit.act("u0", { type: "activate", id: extra, index, targets: [] })).toMatchObject({ ok: true });
    kit.settle();
    expect([kit.me.life, kit.me.hand.length, kit.me.hand.includes(extra)]).toEqual([21, 2, true]);
  });

  it("Provoke: das Ziel muss blocken", () => {
    const kit = newGame([creature("Provoke"), BEAR]);
    const id = kit.put("u0", "Zeta");
    const bear = kit.put("u1", "Bär");
    kit.card(bear).tapped = true;
    kit.attack([id]);
    kit.settle([[bear], ["yes"]]);
    expect(kit.card(bear).tapped).toBe(false);
    expect(kit.card(bear).mustBlock).toMatchObject({ id });
    kit.until(game => game.combat?.phaseWaiting);
    expect(kit.act("u1", { type: "declareBlockers", blocks: [] }).ok).toBe(false);
    expect(kit.act("u1", { type: "declareBlockers", blocks: [{ blocker: bear, attacker: id }] }).ok).toBe(true);
  });

  it("Amplify zählt Handkarten gleichen Typs", () => {
    const kit = newGame([creature("Amplify 2"), { ...BEAR, type: "Creature — Elf" }]);
    kit.put("u0", "Bär", "hand");
    kit.put("u0", "Bär", "hand");
    const id = play(kit, {}, [], "Zeta");
    expect(kit.power(id)).toBe(8);
  });

  it("Escape mit Marken", () => {
    const kit = newGame([creature("Escape—{G}, Exile two other cards from your graveyard.\nZeta escapes with two +1/+1 counters on it."), BEAR]);
    const id = kit.put("u0", "Zeta", "graveyard");
    const pay = [kit.put("u0", "Bär", "graveyard"), kit.put("u0", "Bär", "graveyard")];
    kit.lands("u0", 1);
    kit.cast(id, { pay });
    expect([kit.me.battlefield.includes(id), kit.power(id)]).toEqual([true, 6]);
  });

  it("Forage bezahlt mit drei Friedhofskarten", () => {
    const kit = newGame([creature("{G}, Forage: Draw a card."), BEAR]);
    const id = kit.put("u0", "Zeta");
    kit.lands("u0", 1);
    expect(kit.act("u0", { type: "activate", id, index: 0, targets: [] }).ok).toBe(false);
    for (let i = 0; i < 3; i += 1) kit.put("u0", "Bär", "graveyard");
    expect(kit.act("u0", { type: "activate", id, index: 0, targets: [] })).toMatchObject({ ok: true });
    kit.settle();
    expect([kit.me.graveyard.length, kit.me.exile.length, kit.me.hand.length]).toEqual([0, 3, 1]);
  });

  it("Typecycling sucht den Kreaturentyp", () => {
    const kit = newGame([creature("Wizardcycling {G}"), { ...BEAR, name: "Magier", type: "Creature — Human Wizard" }]);
    const id = kit.put("u0", "Zeta", "hand");
    kit.lands("u0", 1);
    expect(kit.act("u0", { type: "cycle", id })).toMatchObject({ ok: true });
    kit.settle();
    expect(kit.me.hand.map(card => kit.def(card).name)).toEqual(["Magier"]);
  });

  it("Blitz gegen Aufpreis im gegnerischen Zug", () => {
    const kit = newGame([creature("You may cast Zeta as though it had flash if you pay {2} more to cast it.")]);
    const id = kit.put("u0", "Zeta", "hand");
    kit.lands("u0", 3);
    kit.game.turn.active = "u1";
    kit.game.priority = "u0";
    expect(kit.act("u0", { type: "cast", id, targets: [] }).ok).toBe(false);
    expect(kit.act("u0", { type: "cast", id, targets: [], alt: 0 })).toMatchObject({ ok: true });
    kit.settle();
    expect([kit.me.battlefield.includes(id), kit.me.battlefield.filter(card => kit.card(card).tapped).length]).toEqual([true, 3]);
  });
});

describe("Flüche im Kampf und Verteilen", () => {
  it("„is attacked“: Besitzer und angreifender Gegner profitieren", () => {
    const kit = newGame([curse("Whenever enchanted player is attacked, create a Treasure token. Each opponent attacking that player does the same."), BEAR], { players: 3 });
    const [mine, other] = [kit.put("u0", "Bär"), kit.put("u2", "Bär")];
    play(kit, { targets: ["u1"] }, [], "Fluch");
    kit.attack([mine]);
    kit.settle();
    expect(tokens(kit, "Treasure")).toBe(1);
    kit.until(game => game.turn.active === "u2" && game.turn.phase === "attackers");
    kit.act("u2", { type: "declareAttackers", attackers: [{ id: other, target: "u1" }] });
    kit.settle();
    expect(tokens(kit, "Treasure")).toBe(2);
    expect(kit.game.players.u2.battlefield.filter(id => kit.def(id).name === "Treasure")).toHaveLength(1);
  });

  it("Verteilen auf mehrere Ziele", () => {
    const kit = newGame([spell("Distribute three +1/+1 counters among one, two, or three target creatures."), BEAR]);
    const [a, b] = [kit.put("u0", "Bär"), kit.put("u0", "Bär")];
    play(kit, { targets: [a, a, b] });
    expect([kit.power(a), kit.power(b)]).toEqual([4, 3]);
  });
});

describe("Verdeckte Karten", () => {
  it("„face-down creature“: Auslöser beim Eintritt, Bonus nur solange verdeckt, gezieltes Aufdecken", () => {
    const kit = newGame([
      { name: "Wache", type: "Enchantment", text: "Face-down creatures you control get +1/+1.\nWhenever a face-down creature you control enters, draw a card." },
      { name: "Morphling", type: "Creature — Shapeshifter", cost: "{4}{G}", mv: 5, power: 3, toughness: 3, text: "Morph {4}{G}" },
      spell("Turn target face-down creature face up."), BEAR
    ]);
    kit.put("u0", "Wache");
    const id = kit.put("u0", "Morphling", "hand");
    kit.lands("u0", 3);
    kit.cast(id, { alt: 0 });
    expect([kit.power(id), kit.me.hand.length]).toEqual([3, 1]);
    const bear = kit.put("u0", "Bär");
    expect(kit.power(bear)).toBe(2);
    play(kit, { targets: [id] });
    expect([kit.def(id).name, kit.power(id)]).toEqual(["Morphling", 3]);
  });

  it("Morph mit Vorzeigekosten", () => {
    const kit = newGame([{ name: "Räuber", type: "Creature — Rogue", cost: "{G}", mv: 1, power: 1, toughness: 1, text: "Morph—Reveal a green card in your hand." }, BEAR]);
    const id = kit.put("u0", "Räuber", "hand");
    kit.lands("u0", 3);
    kit.cast(id, { alt: 0 });
    expect(kit.act("u0", { type: "activate", id, index: 0, targets: [] }).ok).toBe(false);
    const bear = kit.put("u0", "Bär", "hand");
    expect(kit.act("u0", { type: "activate", id, index: 0, targets: [], pay: [bear] })).toMatchObject({ ok: true });
    expect(kit.def(id).name).toBe("Räuber");
  });
});
