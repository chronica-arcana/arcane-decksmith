import { describe, expect, it } from "vitest";
import { gapsOf } from "./automationGaps.js";
import { _internals } from "./gameLogic.js";
import { couldSpend } from "./manaPayment.js";
import { newGame } from "./testkit.js";

const BEAR = { name: "Bär", type: "Creature — Bear", cost: "{1}{G}", power: 2, toughness: 2 };
const GIANT = { name: "Riese", type: "Creature — Giant", cost: "{4}", mv: 4, power: 5, toughness: 5 };
const STONE = { name: "Stein", type: "Artifact", cost: "{1}", mv: 1 };
const creature = (text, extra = {}) => ({ name: "Zeta", type: "Creature — Elf", cost: "", mv: 0, power: 2, toughness: 2, text, ...extra });
const thing = (text, extra = {}) => ({ name: "Ding", type: "Enchantment", cost: "", mv: 0, text, ...extra });
const spell = (text, extra = {}) => ({ name: "Zauber", type: "Sorcery", cost: "", mv: 0, text, ...extra });

describe("Suchen", () => {
  it("Manabetrag gleich einer Menge, Rest bleibt ausgeblendet", () => {
    const kit = newGame([spell("Search your library for a creature card with mana value less than or equal to the number of creatures you control, put it onto the battlefield, then shuffle."), BEAR, GIANT]);
    const id = kit.put("u0", "Zauber", "hand");
    kit.put("u0", "Bär");
    kit.put("u0", "Bär");
    let names = [];
    kit.cast(id, {}, [choice => ((names = [...new Set(choice.options.map(option => kit.def(option).name))]), [choice.options[0]])]);
    expect(names).toEqual(["Bär"]);
    expect(kit.me.battlefield.filter(card => kit.def(card).name === "Bär").length).toBe(3);
  });

  it("verschiedene Namen werden verlangt", () => {
    const kit = newGame([spell("Search your library for up to two creature cards with different names, reveal them, put them into your hand, then shuffle."), BEAR, GIANT]);
    const id = kit.put("u0", "Zauber", "hand");
    kit.act("u0", { type: "cast", id, targets: [] });
    while (!kit.game.choice) kit.act(kit.game.priority, { type: "pass" });
    const pick = name => kit.game.choice.options.filter(option => kit.def(option).name === name);
    expect(kit.act("u0", { type: "choose", ids: pick("Bär").slice(0, 2) }).ok).toBe(false);
    expect(kit.act("u0", { type: "choose", ids: [pick("Bär")[0], pick("Riese")[0]] }).ok).toBe(true);
    expect(kit.me.hand.length).toBe(2);
  });
});

describe("Modale Zauber", () => {
  it("„Choose one or both“: beide Modi mit eigenen Zielen", () => {
    const kit = newGame([spell("Choose one or both —\n• Destroy target artifact.\n• Target creature gets +1/+1 until end of turn."), BEAR, STONE]);
    const [id, stone, bear] = [kit.put("u0", "Zauber", "hand"), kit.put("u1", "Stein"), kit.put("u0", "Bär")];
    kit.cast(id, { modes: [0, 1], targets: [stone, bear] });
    expect(kit.foe.graveyard).toContain(stone);
    expect(kit.power(bear)).toBe(3);
  });

  it("Kampf als zweiter Modus trifft die richtigen Ziele", () => {
    const kit = newGame([spell("Choose one or both —\n• Destroy target artifact.\n• Target creature you control fights target creature you don't control."), BEAR, GIANT, STONE]);
    const [id, stone, giant, bear] = [kit.put("u0", "Zauber", "hand"), kit.put("u1", "Stein"), kit.put("u0", "Riese"), kit.put("u1", "Bär")];
    kit.cast(id, { modes: [0, 1], targets: [stone, giant, bear] });
    expect(kit.foe.graveyard).toEqual(expect.arrayContaining([stone, bear]));
    expect(kit.card(giant).damage).toBe(2);
  });

  it("Spree und Escalate kosten je gewähltem Modus", () => {
    const spree = "Spree\n+ {1} — You gain 3 life.\n+ {2} — Draw a card.";
    const escalate = "Escalate {2}\nChoose one or more —\n• You gain 3 life.\n• Draw a card.";
    for (const [text, one, both] of [[spree, 1, 3], [escalate, 0, 2]]) {
      const kit = newGame([spell(text)]);
      const [a, b] = [kit.put("u0", "Zauber", "hand"), kit.put("u0", "Zauber", "hand")];
      kit.lands("u0", one);
      kit.cast(a, { modes: [0] });
      expect(kit.me.life).toBe(23);
      kit.lands("u0", both - 1);
      expect(kit.act("u0", { type: "cast", id: b, modes: [0, 1], targets: [] }).ok).toBe(false);
      kit.lands("u0", 1);
      kit.cast(b, { modes: [0, 1] });
      expect(kit.me.life).toBe(26);
    }
  });

  it("Entwine: einer oder gegen Aufpreis alle; unbekannte Zeilen bleiben offen", () => {
    const kit = newGame([spell("Choose one —\n• You gain 3 life.\n• Draw a card.\nEntwine {1}")]);
    const id = kit.put("u0", "Zauber", "hand");
    expect(kit.act("u0", { type: "cast", id, modes: [0, 1], targets: [] }).ok).toBe(false);
    kit.lands("u0", 1);
    kit.cast(id, { modes: [0, 1] });
    expect([kit.me.life, kit.me.hand.length]).toEqual([23, 1]);
    expect(gapsOf({ name: "Zauber", type: "Sorcery", text: "Teamwork 4\nChoose one —\n• You gain 3 life.\n• Draw a card." })).toEqual(["Teamwork 4"]);
  });
});

describe("Verzögerte Wirkungen", () => {
  it("„At the beginning of the next end step, …“ wirkt genau einmal", () => {
    const kit = newGame([spell("At the beginning of the next end step, you gain 4 life.")]);
    kit.cast(kit.put("u0", "Zauber", "hand"));
    expect(kit.me.life).toBe(20);
    kit.until(game => game.turn.active === "u1");
    expect(kit.me.life).toBe(24);
    kit.until(game => game.turn.active === "u0");
    expect(kit.me.life).toBe(24);
  });

  it("„When you next cast …“ kopiert nur den nächsten passenden Zauber", () => {
    const kit = newGame([spell("When you next cast an instant or sorcery spell this turn, copy that spell. You may choose new targets for the copy."), spell("You gain 2 life.", { name: "Trank" }), creature("")]);
    kit.cast(kit.put("u0", "Zauber", "hand"));
    kit.cast(kit.put("u0", "Zeta", "hand"));
    kit.cast(kit.put("u0", "Trank", "hand"));
    expect(kit.me.life).toBe(24);
    kit.cast(kit.put("u0", "Trank", "hand"));
    expect(kit.me.life).toBe(26);
  });

  it("„destroy that creature at end of combat“", () => {
    const kit = newGame([creature("Whenever this creature blocks or becomes blocked by a creature, destroy that creature at end of combat.", { toughness: 9 }), GIANT]);
    const [zeta, giant] = [kit.put("u0", "Zeta"), kit.put("u1", "Riese")];
    kit.attack([zeta]);
    kit.until(game => game.combat?.phaseWaiting);
    kit.act("u1", { type: "declareBlockers", blocks: [{ blocker: giant, attacker: zeta }] });
    kit.until(game => game.turn.phase === "main2");
    expect(kit.foe.graveyard).toContain(giant);
  });
});

describe("„… unless …“", () => {
  it("Gegner opfert oder verliert Leben", () => {
    const text = "Target opponent loses 5 life unless that player sacrifices a creature of their choice.";
    for (const pay of [true, false]) {
      const kit = newGame([spell(text), BEAR]);
      const bear = kit.put("u1", "Bär");
      kit.cast(kit.put("u0", "Zauber", "hand"), { targets: ["u1"] }, pay ? [["0"], [bear]] : [["no"]]);
      expect(kit.foe.life).toBe(pay ? 20 : 15);
      expect(kit.foe.graveyard.includes(bear)).toBe(pay);
    }
  });

  it("wer nicht zahlen kann, wird nicht gefragt; jeder Gegner entscheidet für sich", () => {
    const kit = newGame([spell("Each opponent loses 3 life unless they discard a card."), BEAR], { players: 3 });
    const card = kit.put("u1", "Bär", "hand");
    kit.cast(kit.put("u0", "Zauber", "hand"), {}, [["0"], [card]]);
    expect([kit.foe.life, kit.game.players.u2.life]).toEqual([20, 17]);
  });

  it("„sacrifice it unless you return a Forest“", () => {
    const kit = newGame([creature("When this creature enters, sacrifice it unless you return an untapped Forest you control to its owner's hand.")]);
    const [a, b] = [kit.put("u0", "Zeta", "hand"), kit.put("u0", "Zeta", "hand")];
    kit.cast(a);
    expect(kit.me.graveyard).toContain(a);
    const [forest] = kit.lands("u0", 1);
    kit.cast(b, {}, [["0"], [forest]]);
    expect(kit.me.battlefield).toContain(b);
    expect(kit.me.hand).toContain(forest);
  });
});

describe("Mehrere Ziele, Kämpfe und Zauber auf dem Stapel", () => {
  it("„Any number of target creatures each get …“", () => {
    const kit = newGame([spell("Any number of target creatures each get +1/+1 and gain flying until end of turn."), BEAR]);
    const [id, a, b] = [kit.put("u0", "Zauber", "hand"), kit.put("u0", "Bär"), kit.put("u0", "Bär")];
    kit.cast(id, { targets: [a, b, ...Array(8).fill("")] });
    expect([kit.power(a), kit.power(b), _internals.hasKeyword(kit.game, kit.card(b), "flying")]).toEqual([3, 3, true]);
  });

  it("„fights another target creature“ verlangt zwei verschiedene", () => {
    const kit = newGame([spell("Target creature you control fights another target creature."), BEAR, GIANT]);
    const [id, bear, giant] = [kit.put("u0", "Zauber", "hand"), kit.put("u0", "Bär"), kit.put("u0", "Riese")];
    expect(kit.act("u0", { type: "cast", id, targets: [bear, bear] }).ok).toBe(false);
    kit.cast(id, { targets: [giant, bear] });
    expect(kit.me.graveyard).toContain(bear);
  });
});

describe("Schlüsselwörter und Kosten", () => {
  it("Annihilator und Afflict treffen den verteidigenden Spieler", () => {
    const kit = newGame([creature("Annihilator 1\nAfflict 2"), BEAR], { players: 3 });
    const zeta = kit.put("u0", "Zeta");
    const [bear, other] = [kit.put("u1", "Bär"), kit.put("u2", "Bär")];
    const wall = kit.put("u1", "Bär");
    kit.attack([zeta]);
    kit.settle([[bear]]);
    kit.act("u1", { type: "declareBlockers", blocks: [{ blocker: kit.foe.battlefield.includes(wall) ? wall : bear, attacker: zeta }] });
    kit.settle();
    expect(kit.foe.battlefield.filter(id => kit.def(id).types.creature).length).toBe(1);
    expect([kit.foe.life, kit.game.players.u2.life]).toEqual([18, 20]);
    expect(kit.game.players.u2.battlefield).toContain(other);
  });

  it("Myriad: Kopie greift den anderen Gegner an und verschwindet nach dem Kampf", () => {
    const kit = newGame([creature("Myriad")], { players: 3 });
    kit.attack([kit.put("u0", "Zeta")]);
    kit.until(game => game.turn.phase === "main2");
    expect([kit.foe.life, kit.game.players.u2.life]).toEqual([18, 18]);
    expect(kit.me.battlefield.filter(id => kit.card(id).token)).toEqual([]);
  });

  it("Exploit: „When ~ exploits a creature“ nur nach dem Opfern", () => {
    for (const yes of [true, false]) {
      const kit = newGame([creature("Exploit\nWhen this creature exploits a creature, you gain 3 life."), BEAR]);
      const bear = kit.put("u0", "Bär");
      kit.cast(kit.put("u0", "Zeta", "hand"), {}, yes ? [["yes"], [bear]] : [["no"]]);
      expect(kit.me.life).toBe(yes ? 23 : 20);
    }
  });

  it("Scavenge aus dem Friedhof und Transmute aus der Hand", () => {
    const kit = newGame([creature("Scavenge {1}", { power: 3 }), spell("You gain 1 life.\nTransmute {1}", { name: "Wandel", cost: "{4}", mv: 4 }), BEAR, GIANT]);
    const [zeta, bear, wandel] = [kit.put("u0", "Zeta", "graveyard"), kit.put("u0", "Bär"), kit.put("u0", "Wandel", "hand")];
    kit.lands("u0", 2);
    expect(kit.act("u0", { type: "activate", id: zeta, index: 0, targets: [bear] }).ok).toBe(true);
    kit.settle();
    expect(kit.power(bear)).toBe(5);
    expect(kit.me.exile).toContain(zeta);
    expect(kit.act("u0", { type: "activate", id: wandel, index: 0, targets: [] }).ok).toBe(true);
    kit.settle([choice => [choice.options.find(option => kit.def(option).name === "Riese")]]);
    expect(kit.me.hand.map(id => kit.def(id).name)).toEqual(["Riese"]);
  });

  it("Marken als Kosten und Karte mit zufälligem Abwurf", () => {
    const kit = newGame([thing("Remove three spore counters from this enchantment: You gain 1 life.\nDiscard a card at random: You gain 2 life."), BEAR]);
    const ding = kit.put("u0", "Ding");
    kit.card(ding).counters.spore = 3;
    expect(kit.act("u0", { type: "activate", id: ding, index: 0, targets: [] }).ok).toBe(true);
    kit.settle();
    expect(kit.act("u0", { type: "activate", id: ding, index: 0, targets: [] }).ok).toBe(false);
    expect(kit.act("u0", { type: "activate", id: ding, index: 1, targets: [] }).ok).toBe(false);
    const bear = kit.put("u0", "Bär", "hand");
    expect(kit.act("u0", { type: "activate", id: ding, index: 1, targets: [] }).ok).toBe(true);
    kit.settle();
    expect(kit.me.life).toBe(23);
    expect(kit.me.graveyard).toContain(bear);
  });

  it("Sunburst zählt die ausgegebenen Farben; „if {G}{G} was spent“", () => {
    const kit = newGame([creature("Sunburst\nWhen this creature enters, if {G}{G} was spent to cast it, you gain 3 life.", { cost: "{2}", mv: 2 })]);
    kit.lands("u0", 2);
    const zeta = kit.put("u0", "Zeta", "hand");
    kit.cast(zeta);
    expect(kit.card(zeta).counters["+1/+1"]).toBe(1);
    expect(kit.me.life).toBe(23);
    expect(couldSpend([["W", "B"], ["W"]], ["W", "B"])).toBe(true);
    expect(couldSpend([["W", "B"]], ["W", "B"])).toBe(false);
  });

  it("Dethrone nur gegen den Spieler mit den meisten Lebenspunkten", () => {
    for (const [life, counters] of [[20, 1], [15, undefined]]) {
      const kit = newGame([creature("Dethrone")]);
      const zeta = kit.put("u0", "Zeta");
      kit.foe.life = life;
      kit.attack([zeta]);
      kit.settle();
      expect(kit.card(zeta).counters["+1/+1"]).toBe(counters);
    }
  });
});

describe("Marken verdoppeln", () => {
  it("„each kind of counter“ verdoppelt auch andere Marken als +1/+1", () => {
    const kit = newGame([spell("Double the number of each kind of counter on target creature you control."), BEAR]);
    const [id, bear] = [kit.put("u0", "Zauber", "hand"), kit.put("u0", "Bär")];
    Object.assign(kit.card(bear).counters, { "+1/+1": 2, charge: 3 });
    kit.cast(id, { targets: [bear] });
    expect(kit.card(bear).counters).toMatchObject({ "+1/+1": 4, charge: 6 });
  });
});

describe("Dauerhafte Regeln", () => {
  it("„You have hexproof“ schützt nur vor Gegnern", () => {
    const kit = newGame([thing("You have hexproof."), spell("Target player gains 2 life.")]);
    kit.put("u1", "Ding");
    const id = kit.put("u0", "Zauber", "hand");
    expect(kit.act("u0", { type: "cast", id, targets: ["u1"] }).ok).toBe(false);
    kit.cast(id, { targets: ["u0"] });
    expect(kit.me.life).toBe(22);
  });

  it("„Skip your draw step“", () => {
    const kit = newGame([thing("Skip your draw step.")]);
    kit.put("u0", "Ding");
    kit.until(game => game.turn.active === "u1");
    kit.until(game => game.turn.active === "u0");
    expect(kit.me.hand.length).toBe(0);
  });

  it("„All creatures able to block ~ do so“", () => {
    const kit = newGame([creature("All creatures able to block this creature do so."), BEAR]);
    const zeta = kit.put("u0", "Zeta");
    const [a, b] = [kit.put("u1", "Bär"), kit.put("u1", "Bär")];
    kit.attack([zeta]);
    kit.until(game => game.combat?.phaseWaiting);
    expect(kit.act("u1", { type: "declareBlockers", blocks: [{ blocker: a, attacker: zeta }] }).ok).toBe(false);
    expect(kit.act("u1", { type: "declareBlockers", blocks: [{ blocker: a, attacker: zeta }, { blocker: b, attacker: zeta }] }).ok).toBe(true);
  });
});
