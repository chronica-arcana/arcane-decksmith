import { describe, expect, it } from "vitest";
import { gapsOf } from "./automationGaps.js";
import { gameView } from "./gameLogic.js";
import { newGame } from "./testkit.js";

const BEAR = { name: "Bär", type: "Creature — Bear", cost: "{1}{G}", power: 2, toughness: 2 };
const GIANT = { name: "Riese", type: "Creature — Giant", cost: "{4}", mv: 4, power: 5, toughness: 5 };
const BOLT = { name: "Blitz", type: "Instant", cost: "", mv: 0, text: "Blitz deals 3 damage to any target." };
const creature = (text, extra = {}) => ({ name: "Zeta", type: "Creature — Elf", cost: "{4}{G}{G}", mv: 6, power: 4, toughness: 4, text, ...extra });
const spell = (text, extra = {}) => ({ name: "Zauber", type: "Sorcery", cost: "{G}", mv: 1, text, ...extra });
const view = (kit, uid = "u0") => gameView(kit.game, uid);
const find = (list, id) => list.find(card => card.id === id);
const nextTurn = kit => {
  const { number } = kit.game.turn;
  kit.until(game => game.turn.number > number && game.turn.active === "u0" && game.turn.phase === "main1");
};

describe("Verdeckte Karten", () => {
  const morph = creature("Trample\nMegamorph {G}\nWhen this creature is turned face up, draw a card.\nAs this creature is turned face up, put two +1/+1 counters on it.");

  it("Morph: für {3} verdeckt wirken, ohne Stapel aufdecken", () => {
    const kit = newGame([morph]);
    const zeta = kit.put("u0", "Zeta", "hand");
    kit.lands("u0", 4);
    kit.cast(zeta, { alt: 0 });
    expect(kit.def(zeta)).toMatchObject({ name: "Verdeckte Kreatur", manaValue: 0, power: 2, keywords: [] });
    expect(kit.act("u0", { type: "activate", id: zeta, index: 0 }).ok).toBe(true);
    expect(kit.def(zeta).name).toBe("Zeta");
    expect(kit.power(zeta)).toBe(4 + 2 + 1);
    kit.settle();
    expect(kit.me.hand).toHaveLength(1);
  });

  it("der Gegner sieht nicht, was verdeckt liegt; der Besitzer schon", () => {
    const kit = newGame([morph]);
    const zeta = kit.put("u0", "Zeta", "hand");
    kit.lands("u0", 3);
    kit.cast(zeta, { alt: 0 });
    expect(JSON.stringify(view(kit, "u1"))).not.toContain("Zeta");
    expect(JSON.stringify(view(kit, "u0"))).toContain("Zeta");
  });

  it("misslingt das Bezahlen, bleibt die Karte offen auf der Hand", () => {
    const kit = newGame([morph]);
    const zeta = kit.put("u0", "Zeta", "hand");
    expect(kit.act("u0", { type: "cast", id: zeta, alt: 0, targets: [] }).ok).toBe(false);
    expect(kit.def(zeta).name).toBe("Zeta");
  });

  it("eine sterbende verdeckte Kreatur löst ihre eigenen Fähigkeiten nicht aus und liegt offen im Friedhof", () => {
    const kit = newGame([creature("Morph {G}\nWhen this creature dies, draw three cards."), BOLT]);
    const [zeta, bolt] = [kit.put("u0", "Zeta", "hand"), kit.put("u0", "Blitz", "hand")];
    kit.lands("u0", 3);
    kit.cast(zeta, { alt: 0 });
    kit.cast(bolt, { targets: [zeta] });
    expect(kit.me.graveyard).toContain(zeta);
    expect(kit.def(zeta).name).toBe("Zeta");
    expect(kit.me.hand).toHaveLength(0);
  });

  it("Disguise und Cloak geben Ward {2}, Manifest nicht", () => {
    const kit = newGame([creature("Disguise {G}"), spell("Cloak the top card of your library."), { ...spell("Manifest the top card of your library."), name: "Zeigen" }, BEAR]);
    const zeta = kit.put("u0", "Zeta", "hand");
    const cloak = kit.put("u0", "Zauber", "hand");
    const manifest = kit.put("u0", "Zeigen", "hand");
    kit.lands("u0", 8);
    kit.cast(zeta, { alt: 0 });
    expect(kit.def(zeta).rules.ward).toBe("{2}");
    const bear = kit.put("u0", "Bär", "library");
    kit.cast(cloak);
    expect(kit.me.battlefield).toContain(bear);
    expect(kit.def(bear).rules.ward).toBe("{2}");
    kit.cast(manifest);
    const top = kit.me.battlefield.at(-1);
    expect(kit.def(top)).toMatchObject({ name: "Verdeckte Kreatur" });
    expect(kit.def(top).rules.ward).toBeUndefined();
    // Bär ist eine Kreatur: für seine Manakosten aufdecken
    expect(kit.act("u0", { type: "activate", id: bear, index: 0 }).ok).toBe(true);
    expect(kit.def(bear).name).toBe("Bär");
  });

  it("Manifest dread: eine Karte verdeckt ins Spiel, die andere auf den Friedhof", () => {
    const kit = newGame([spell("Manifest dread."), BEAR, GIANT]);
    const id = kit.put("u0", "Zauber", "hand");
    const [bear, giant] = [kit.put("u0", "Bär", "library"), kit.put("u0", "Riese", "library")];
    kit.lands("u0", 1);
    kit.cast(id, {}, [[giant]]);
    expect(kit.me.battlefield).toContain(giant);
    expect(kit.me.graveyard).toContain(bear);
    expect(kit.power(giant)).toBe(2);
  });
});

describe("Besondere Wirkweisen", () => {
  it("Suspend: Zeitmarker laufen ab, dann kostenlos und mit Eile", () => {
    const kit = newGame([creature("Suspend 1—{G}")]);
    const zeta = kit.put("u0", "Zeta", "hand");
    kit.lands("u0", 1);
    expect(kit.act("u0", { type: "activate", id: zeta, index: 0 }).ok).toBe(true);
    expect(kit.me.exile).toContain(zeta);
    expect(kit.card(zeta).counters.time).toBe(1);
    nextTurn(kit);
    kit.cast(zeta);
    expect(kit.me.battlefield).toContain(zeta);
    kit.attack([zeta]);
  });

  it("Karten ohne Manakosten gehen nur über Suspend", () => {
    const kit = newGame([spell("Suspend 4—{G}\nTarget player draws three cards.", { cost: "" })]);
    const id = kit.put("u0", "Zauber", "hand");
    kit.lands("u0", 2);
    expect(kit.act("u0", { type: "cast", id, targets: ["u0"] }).ok).toBe(false);
    expect(find(Object.values(view(kit).players).flatMap(player => player.hand ?? []), id).play.ok).toBe(false);
  });

  it("Plot: erst in einem späteren Zug, dann kostenlos und nur in der Hauptphase", () => {
    const kit = newGame([creature("Plot {1}{G}")]);
    const zeta = kit.put("u0", "Zeta", "hand");
    kit.lands("u0", 2);
    expect(kit.act("u0", { type: "activate", id: zeta, index: 0 }).ok).toBe(true);
    expect(kit.act("u0", { type: "cast", id: zeta, targets: [] }).ok).toBe(false);
    kit.until(game => game.turn.active === "u1" && game.turn.phase === "main1");
    expect(kit.act("u0", { type: "cast", id: zeta, targets: [] }).ok).toBe(false);
    nextTurn(kit);
    kit.cast(zeta);
    expect(kit.me.battlefield).toContain(zeta);
  });

  it("Warp: am Zugende ins Exil, später normal aus dem Exil", () => {
    const kit = newGame([creature("Warp {G}", { cost: "{1}{G}", mv: 2 })]);
    const zeta = kit.put("u0", "Zeta", "hand");
    kit.lands("u0", 2);
    kit.cast(zeta, { alt: 0 });
    expect(kit.me.battlefield).toContain(zeta);
    kit.until(game => game.turn.active === "u1");
    expect(kit.me.exile).toContain(zeta);
    nextTurn(kit);
    kit.cast(zeta);
    kit.until(game => game.turn.active === "u1");
    expect(kit.me.battlefield).toContain(zeta);
  });

  it("Bestow: Aura, die beim Tod des Trägers wieder Kreatur wird", () => {
    const kit = newGame([creature("Bestow {G}\nEnchanted creature gets +4/+4.", { type: "Enchantment Creature — Spirit" }), BEAR, { ...BOLT, text: "Destroy target creature." }]);
    const [zeta, bear, kill] = [kit.put("u0", "Zeta", "hand"), kit.put("u0", "Bär"), kit.put("u0", "Blitz", "hand")];
    kit.lands("u0", 1);
    kit.cast(zeta, { alt: 0, targets: [bear] });
    expect(kit.def(zeta).types.creature).toBe(false);
    expect(kit.power(bear)).toBe(6);
    kit.cast(kill, { targets: [bear] });
    expect(kit.me.battlefield).toContain(zeta);
    expect(kit.def(zeta).types.creature).toBe(true);
    expect(kit.power(zeta)).toBe(4);
  });

  it("Prototype: kleiner, billiger, anderer Manawert", () => {
    const kit = newGame([creature("Prototype {G} — 1/3\nVigilance", { type: "Artifact Creature — Golem", cost: "{7}", mv: 7 })]);
    const zeta = kit.put("u0", "Zeta", "hand");
    kit.lands("u0", 1);
    kit.cast(zeta, { alt: 0 });
    expect(kit.def(zeta)).toMatchObject({ power: 1, toughness: 3, manaValue: 1 });
  });

  it("Mayhem nur aus dem Friedhof und nur, wenn in diesem Zug abgeworfen", () => {
    const kit = newGame([creature("Mayhem {G}"), spell("Discard a card, then draw a card.")]);
    const [zeta, old] = [kit.put("u0", "Zeta", "hand"), kit.put("u0", "Zeta", "graveyard")];
    const id = kit.put("u0", "Zauber", "hand");
    kit.lands("u0", 2);
    kit.cast(id);
    expect(kit.me.graveyard).toContain(zeta);
    expect(kit.act("u0", { type: "cast", id: old, alt: 0, targets: [] }).ok).toBe(false);
    kit.cast(zeta, { alt: 0 });
    expect(kit.me.battlefield).toContain(zeta);
  });

  it("Harmonize: getappte Kreatur senkt die Kosten um ihre Stärke, danach Exil", () => {
    const kit = newGame([spell("Draw a card.\nHarmonize {5}{G}"), GIANT]);
    const [id, giant] = [kit.put("u0", "Zauber", "graveyard"), kit.put("u0", "Riese")];
    kit.lands("u0", 1);
    expect(kit.act("u0", { type: "cast", id, alt: 0, targets: [] }).ok).toBe(false);
    kit.cast(id, { alt: 1, pay: [giant] });
    expect(kit.card(giant).tapped).toBe(true);
    expect(kit.me.exile).toContain(id);
    expect(kit.me.hand).toHaveLength(1);
  });

  it("Emerge: Opfer senkt die Kosten um seinen Manawert", () => {
    const kit = newGame([creature("Emerge {4}{G}"), GIANT]);
    const [zeta, giant] = [kit.put("u0", "Zeta", "hand"), kit.put("u0", "Riese")];
    kit.lands("u0", 1);
    kit.cast(zeta, { alt: 0, pay: [giant] });
    expect(kit.me.battlefield).toContain(zeta);
    expect(kit.me.graveyard).toContain(giant);
  });

  it("Miracle nur für die erste gezogene Karte des Zuges", () => {
    const kit = newGame([spell("You gain 5 life.\nMiracle {G}", { cost: "{8}{G}", mv: 9 })]);
    const held = kit.put("u0", "Zauber", "hand");
    kit.lands("u0", 1);
    kit.until(game => game.turn.active === "u1");
    const id = kit.put("u0", "Zauber", "library");
    nextTurn(kit);
    expect(kit.me.hand).toContain(id);
    expect(kit.act("u0", { type: "cast", id: held, alt: 0, targets: [] }).ok).toBe(false);
    kit.cast(id, { alt: 0 });
    expect(kit.me.life).toBe(25);
  });

  const unblocked = (kit, id, block = []) => {
    kit.attack([id]);
    if (kit.game.combat?.phaseWaiting) kit.act("u1", { type: "declareBlockers", blocks: block });
  };
  it("Ninjutsu: ungeblockter Angreifer zurück, der Ninja trifft", () => {
    const kit = newGame([creature("Ninjutsu {G}\nWhenever this creature deals combat damage to a player, draw a card."), BEAR]);
    const [zeta, bear] = [kit.put("u0", "Zeta", "hand"), kit.put("u0", "Bär")];
    kit.lands("u0", 1);
    expect(kit.act("u0", { type: "activate", id: zeta, index: 0, pay: [bear] }).ok).toBe(false);
    unblocked(kit, bear);
    expect(kit.act("u0", { type: "activate", id: zeta, index: 0, pay: [bear] }).ok).toBe(true);
    kit.until(game => game.turn.phase === "main2");
    expect(kit.me.hand).toContain(bear);
    expect(kit.foe.life).toBe(16);
    expect(kit.me.hand).toHaveLength(2);
  });

  it("Sneak: als Zauber nach den Blocks, kommt angreifend", () => {
    const kit = newGame([creature("Sneak {G}"), BEAR]);
    const [zeta, bear] = [kit.put("u0", "Zeta", "hand"), kit.put("u0", "Bär")];
    kit.lands("u0", 1);
    expect(kit.act("u0", { type: "cast", id: zeta, alt: 0, pay: [bear], targets: [] }).ok).toBe(false);
    unblocked(kit, bear);
    kit.cast(zeta, { alt: 0, pay: [bear] });
    kit.until(game => game.turn.phase === "main2");
    expect(kit.foe.life).toBe(16);
  });

  it("Reconfigure: angelegt keine Kreatur, danach wieder", () => {
    const kit = newGame([creature("Equipped creature gets +1/+1.\nReconfigure {G}", { type: "Artifact Creature — Equipment Cat" }), BEAR]);
    const [zeta, bear] = [kit.put("u0", "Zeta"), kit.put("u0", "Bär")];
    kit.lands("u0", 2);
    expect(kit.act("u0", { type: "activate", id: zeta, index: 1, targets: [] }).ok).toBe(false);
    expect(kit.act("u0", { type: "activate", id: zeta, index: 0, targets: [bear] }).ok).toBe(true);
    kit.settle();
    expect(kit.def(zeta).types.creature).toBe(false);
    expect(kit.power(bear)).toBe(3);
    expect(kit.act("u0", { type: "activate", id: zeta, index: 1, targets: [] }).ok).toBe(true);
    kit.settle();
    expect(kit.def(zeta).types.creature).toBe(true);
    expect(kit.power(bear)).toBe(2);
  });
});

describe("Zauber mit zweiter Fassung", () => {
  it("Cleave streicht den Text in eckigen Klammern", () => {
    const kit = newGame([spell("Cleave {G}{G}\nDestroy target creature [with power 3 or less]."), GIANT]);
    const [id, giant] = [kit.put("u0", "Zauber", "hand"), kit.put("u1", "Riese")];
    kit.lands("u0", 2);
    expect(kit.act("u0", { type: "cast", id, targets: [giant] }).ok).toBe(false);
    kit.cast(id, { alt: 0, targets: [giant] });
    expect(kit.foe.graveyard).toContain(giant);
  });

  it("Awaken: zusätzlich wird ein Land zur Kreatur", () => {
    const kit = newGame([spell("Draw a card.\nAwaken 3—{G}{G}")]);
    const id = kit.put("u0", "Zauber", "hand");
    const [land] = kit.lands("u0", 2);
    kit.cast(id, { alt: 0, targets: [land] });
    expect(kit.def(land).types).toMatchObject({ land: true, creature: true });
    expect(kit.power(land)).toBe(3);
    expect(kit.me.hand).toHaveLength(1);
  });

  it("Gift: nur mit Versprechen gilt der zweite Satz, der Gegner zieht zuerst", () => {
    const kit = newGame([spell("Gift a card\nYou gain 2 life. If the gift was promised, instead you gain 6 life.")]);
    const [one, two] = [kit.put("u0", "Zauber", "hand"), kit.put("u0", "Zauber", "hand")];
    kit.lands("u0", 2);
    kit.cast(one);
    expect([kit.me.life, kit.foe.hand.length]).toEqual([22, 0]);
    kit.cast(two, { alt: 0, targets: ["u1"] });
    expect([kit.me.life, kit.foe.hand.length]).toEqual([28, 1]);
  });

  it("Gift auf einer Kreatur: Geschenk und Bedingung beim Betreten", () => {
    const kit = newGame([creature("Gift a card\nWhen this creature enters, if the gift was promised, you gain 3 life.", { cost: "{G}" })]);
    const [one, two] = [kit.put("u0", "Zeta", "hand"), kit.put("u0", "Zeta", "hand")];
    kit.lands("u0", 2);
    kit.cast(one);
    expect([kit.me.life, kit.foe.hand.length]).toEqual([20, 0]);
    kit.cast(two, { alt: 0, targets: ["u1"] });
    expect([kit.me.life, kit.foe.hand.length]).toEqual([23, 1]);
  });
});

describe("Kopien beim Wirken", () => {
  it("Replicate: je Zahlung eine Kopie mit frei wählbarem Ziel", () => {
    const kit = newGame([spell("Replicate {G}\nDestroy target creature."), BEAR]);
    const id = kit.put("u0", "Zauber", "hand");
    const bears = [1, 2, 3].map(() => kit.put("u1", "Bär"));
    kit.lands("u0", 3);
    kit.cast(id, { kicked: 2, targets: [bears[0]] }, [[bears[1]], [bears[2]]]);
    expect(kit.foe.graveyard).toEqual(expect.arrayContaining(bears));
  });

  it("Casualty: Kreatur ab der Stärke opfern", () => {
    const kit = newGame([spell("Casualty 3\nYou gain 4 life."), BEAR, GIANT]);
    const [id, bear, giant] = [kit.put("u0", "Zauber", "hand"), kit.put("u0", "Bär"), kit.put("u0", "Riese")];
    kit.lands("u0", 1);
    expect(kit.act("u0", { type: "cast", id, alt: 0, pay: [bear], targets: [] }).ok).toBe(false);
    kit.cast(id, { alt: 0, pay: [giant] });
    expect(kit.me.life).toBe(28);
  });
});

it("Kartentexte der Gruppe sind lückenlos verstanden", () => {
  for (const [type, text] of [
    ["Sorcery", "Splice me not.\nPlot {1}{R}"],
    ["Creature — Ninja", "Commander ninjutsu {U}{B}"]
  ]) expect(gapsOf({ name: "Zeta", type, text }).filter(line => !/Splice/.test(line))).toEqual([]);
});
