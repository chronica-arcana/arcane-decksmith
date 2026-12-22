import { describe, expect, it } from "vitest";
import { gapsOf } from "./automationGaps.js";
import { _internals } from "./gameLogic.js";
import { newGame } from "./testkit.js";

const BEAR = { name: "Bär", type: "Creature — Bear", cost: "{1}{G}", power: 2, toughness: 2 };
const GIANT = { name: "Riese", type: "Creature — Giant", cost: "{4}", mv: 4, power: 5, toughness: 5 };
const BOLT = { name: "Blitz", type: "Instant", cost: "", mv: 0, text: "Blitz deals 3 damage to any target." };
const creature = (text, extra = {}) => ({ name: "Zeta", type: "Creature — Elf", cost: "", mv: 0, power: 2, toughness: 2, text, ...extra });
const thing = (text, extra = {}) => ({ name: "Ding", type: "Enchantment", cost: "", mv: 0, text, ...extra });
const spell = (text, extra = {}) => ({ name: "Zauber", type: "Sorcery", cost: "", mv: 0, text, ...extra });

describe("Neue Ereignisse", () => {
  it("City of Brass: tappt das Land für Mana, kostet das 1 Leben", () => {
    const kit = newGame([{ name: "Messing", type: "Land", text: "Whenever this land becomes tapped, it deals 1 damage to you.\n{T}: Add one mana of any color." }]);
    const land = kit.put("u0", "Messing");
    expect(kit.act("u0", { type: "tapMana", id: land, color: "R" }).ok).toBe(true);
    kit.settle();
    expect(kit.me.life).toBe(19);
  });

  it("„attacks and isn't blocked“ löst nur ungeblockt aus", () => {
    for (const block of [false, true]) {
      const kit = newGame([creature("Whenever this creature attacks and isn't blocked, you gain 3 life."), BEAR]);
      const [zeta, wall] = [kit.put("u0", "Zeta"), kit.put("u1", "Bär")];
      kit.attack([zeta]);
      kit.until(game => game.combat?.phaseWaiting);
      kit.act("u1", { type: "declareBlockers", blocks: block ? [{ blocker: wall, attacker: zeta }] : [] });
      kit.settle();
      expect(kit.me.life).toBe(block ? 20 : 23);
    }
  });

  it("„When you cast this spell“ löst beim Wirken aus, nicht beim Betreten", () => {
    const kit = newGame([creature("When you cast this spell, draw two cards.")]);
    const zeta = kit.put("u0", "Zeta", "hand");
    kit.cast(zeta);
    expect(kit.me.hand).toHaveLength(2);
    expect(kit.me.battlefield).toContain(zeta);
  });

  it("Verbrechen: Ziel beim Gegner zählt, eigenes Ziel nicht", () => {
    const kit = newGame([thing("Whenever you commit a crime, you gain 2 life."), BOLT]);
    kit.put("u0", "Ding");
    const [first, second] = [kit.put("u0", "Blitz", "hand"), kit.put("u0", "Blitz", "hand")];
    kit.cast(first, { targets: ["u0"] });
    expect(kit.me.life).toBe(17);
    kit.cast(second, { targets: ["u1"] });
    expect(kit.me.life).toBe(19);
  });

  it("Schaden an einer Kreatur: „Whenever this creature is dealt damage“", () => {
    const kit = newGame([creature("Whenever this creature is dealt damage, draw a card.", { toughness: 6 }), BOLT]);
    const [zeta, bolt] = [kit.put("u0", "Zeta"), kit.put("u0", "Blitz", "hand")];
    kit.cast(bolt, { targets: [zeta] });
    expect(kit.me.hand).toHaveLength(1);
  });

  it("Angelic Destiny: stirbt die Trägerin, kommt die Aura auf die Hand zurück", () => {
    const aura = { name: "Schicksal", type: "Enchantment — Aura", cost: "", mv: 0, text: "Enchant creature\nEnchanted creature gets +4/+4.\nWhen enchanted creature dies, return this card to its owner's hand." };
    const kit = newGame([aura, BEAR, spell("Destroy target creature.")]);
    const [bear, destiny, kill] = [kit.put("u0", "Bär"), kit.put("u0", "Schicksal", "hand"), kit.put("u0", "Zauber", "hand")];
    kit.cast(destiny, { targets: [bear] });
    expect(kit.power(bear)).toBe(6);
    kit.cast(kill, { targets: [bear] });
    expect(kit.me.graveyard).toContain(bear);
    expect(kit.me.hand).toContain(destiny);
  });

  it("neue Auslöser gelten als vollständig automatisiert", () => {
    const card = oracleText => ({ name: "Zeta", typeLine: "Creature — Elf", oracleText });
    for (const text of ["Whenever this creature becomes tapped, draw a card.", "Whenever this creature attacks and isn't blocked, draw a card.", "Whenever you commit a crime, draw a card."]) expect(gapsOf(card(text))).toEqual([]);
  });
});

describe("Bedingungen", () => {
  it("„if a creature died this turn“ (Morbid): erst nach einem Todesfall", () => {
    const kit = newGame([spell("If a creature died this turn, draw two cards."), BEAR, BOLT]);
    const [early, late] = [kit.put("u0", "Zauber", "hand"), kit.put("u0", "Zauber", "hand")];
    kit.cast(early);
    expect(kit.me.hand).toEqual([late]);
    const [bear, bolt] = [kit.put("u1", "Bär"), kit.put("u0", "Blitz", "hand")];
    kit.cast(bolt, { targets: [bear] });
    kit.cast(late);
    expect(kit.me.hand).toHaveLength(2);
  });

  it("„died under your control“ zählt nur die eigenen Kreaturen", () => {
    const kit = newGame([spell("If a creature died under your control this turn, draw two cards."), BEAR, BOLT]);
    const [late, foe, bolt] = [kit.put("u0", "Zauber", "hand"), kit.put("u1", "Bär"), kit.put("u0", "Blitz", "hand")];
    kit.cast(bolt, { targets: [foe] });
    kit.cast(late);
    expect(kit.me.hand).toHaveLength(0);
  });

  it("Ascend: ab zehn bleibenden Karten gibt es den Segen, und er bleibt", () => {
    const kit = newGame([creature("Ascend\n~ gets +3/+3 as long as you have the city's blessing."), BOLT]);
    const [zeta, bolt] = [kit.put("u0", "Zeta"), kit.put("u0", "Blitz", "hand")];
    expect(kit.power(zeta)).toBe(2);
    kit.lands("u0", 9);
    kit.cast(bolt, { targets: ["u1"] });
    expect(kit.power(zeta)).toBe(5);
    kit.me.battlefield.splice(1, 5);
    expect(kit.power(zeta)).toBe(5);
  });

  it("„as long as ~ is equipped“, „an opponent has more life than you“ und Friedhofszähler", () => {
    const kit = newGame([creature("~ gets +2/+0 as long as an opponent has more life than you."), { ...creature("~ has flying as long as there are three or more creature cards in your graveyard."), name: "Eta" }, BEAR]);
    const [zeta, eta] = [kit.put("u0", "Zeta"), kit.put("u0", "Eta")];
    expect(kit.power(zeta)).toBe(2);
    kit.me.life = 5;
    expect(kit.power(zeta)).toBe(4);
    const flies = () => _internals.hasKeyword(kit.game, kit.card(eta), "flying");
    kit.put("u0", "Bär", "graveyard");
    kit.put("u0", "Bär", "graveyard");
    expect(flies()).toBe(false);
    kit.put("u0", "Bär", "graveyard");
    expect(flies()).toBe(true);
  });

  it("„the third time this ability has resolved this turn“ zählt je Zug", () => {
    const kit = newGame([creature("{0}: You gain 1 life. If this is the third time this ability has resolved this turn, draw a card.")]);
    const zeta = kit.put("u0", "Zeta");
    for (const expected of [0, 0, 1, 1]) {
      expect(kit.act("u0", { type: "activate", id: zeta, index: 0, targets: [] }).ok).toBe(true);
      kit.settle();
      expect(kit.me.hand).toHaveLength(expected);
    }
  });

  it("Celebration und „descended“", () => {
    const kit = newGame([spell("If two or more nonland permanents entered the battlefield under your control this turn, draw a card."), spell("If you descended this turn, draw a card.", { name: "Tiefe" }), { name: "Kram", type: "Artifact", cost: "", mv: 0 }]);
    const cards = Array.from({ length: 2 }, () => kit.put("u0", "Kram", "hand"));
    const [party, deep] = [kit.put("u0", "Zauber", "hand"), kit.put("u0", "Tiefe", "hand")];
    kit.cast(deep); // noch nichts gefallen
    expect(kit.me.hand).toHaveLength(3);
    for (const id of cards) kit.cast(id);
    kit.cast(party);
    expect(kit.me.hand).toHaveLength(1);
  });
});
