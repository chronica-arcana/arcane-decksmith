import { describe, expect, it } from "vitest";
import { parseCardText } from "./cardText.js";
import { newGame } from "./testkit.js";

const BEAR = { name: "Bär", type: "Creature — Bear", cost: "", mv: 2, power: 2, toughness: 2 };
const FILL = { name: "Fels", type: "Artifact", cost: "", mv: 0 };
const spell = (text, extra = {}) => ({ name: "Zauber", type: "Sorcery", cost: "", mv: 0, text, ...extra });
const thing = (text, extra = {}) => ({ name: "Ding", type: "Artifact", cost: "", mv: 0, text, ...extra });
const open = card => { const parsed = parseCardText({ name: card.name, typeLine: card.type, oracleText: card.text }); return [...parsed.notes, ...(parsed.spell?.unparsed ?? []), ...parsed.triggers.flatMap(t => t.unparsed), ...parsed.activated.flatMap(a => a.unparsed)]; };
const library = (kit, uid, n) => { for (let i = 0; i < n; i += 1) kit.put(uid, "Fels", "library"); };

describe("„that much“ und „that many“", () => {
  it("Schaden des Auslösers wird weitergegeben", () => {
    const kit = newGame([{ ...BEAR, name: "Reflektor", text: "Whenever this creature deals combat damage to a player, it deals that much damage to target creature." }, { ...BEAR, name: "Riese", power: 5, toughness: 3 }]);
    const [mine, foe] = [kit.put("u0", "Reflektor"), kit.put("u1", "Riese")];
    kit.attack([mine]);
    kit.settle([[foe]]);
    kit.until(game => game.turn.phase === "main2", [[foe]]);
    expect(kit.game.players.u1.life).toBe(18);
    expect(kit.card(foe).damage).toBe(2);
  });

  it("Lebensgewinn: ebenso viele Karten", () => {
    const kit = newGame([thing("Whenever you gain life, target opponent mills that many cards."), spell("You gain 3 life."), FILL]);
    kit.put("u0", "Ding");
    library(kit, "u1", 6);
    const before = kit.game.players.u1.library.length;
    kit.cast(kit.put("u0", "Zauber", "hand"));
    kit.settle([["u1"]]);
    expect(before - kit.game.players.u1.library.length).toBe(3);
  });

  it("ein anderer Bezug bleibt offen", () => {
    expect(open(thing("Whenever you gain life, reveal any number of cards from your hand. Target opponent mills that many cards."))).not.toHaveLength(0);
  });
});

describe("Handtausch", () => {
  it("jeder wirft ab und zieht ebenso viele minus eine", () => {
    const kit = newGame([spell("Each player discards all the cards in their hand, then draws that many cards minus one."), FILL]);
    const id = kit.put("u0", "Zauber", "hand");
    for (const uid of ["u0", "u1"]) library(kit, uid, 8);
    const hands = ["u0", "u1"].map(uid => kit.game.players[uid].hand.length - (uid === "u0" ? 1 : 0));
    kit.cast(id);
    expect(["u0", "u1"].map(uid => kit.game.players[uid].hand.length)).toEqual(hands.map(n => Math.max(0, n - 1)));
  });

  it("bis zu zwei abwerfen, ebenso viele ziehen", () => {
    const kit = newGame([spell("Discard up to two cards, then draw that many cards."), FILL]);
    const id = kit.put("u0", "Zauber", "hand");
    const cards = [kit.put("u0", "Fels", "hand"), kit.put("u0", "Fels", "hand")];
    library(kit, "u0", 5);
    const [hand, lib] = [kit.game.players.u0.hand.length, kit.game.players.u0.library.length];
    kit.cast(id, {}, [cards]);
    expect(kit.game.players.u0.library.length).toBe(lib - 2);
    expect(kit.game.players.u0.hand.length).toBe(hand - 1);
  });
});

describe("Aktivierungsgrenzen", () => {
  it("„only once“ und „only if … and only as a sorcery“", () => {
    const kit = newGame([thing("{0}: You gain 1 life. Activate only once.\n{0}: You gain 5 life. Activate only as a sorcery and only if you control a creature."), BEAR]);
    const id = kit.put("u0", "Ding");
    const use = index => kit.act("u0", { type: "activate", id, index });
    expect(use(1).ok).toBe(false);
    expect(use(0).ok).toBe(true);
    kit.settle();
    expect(use(0).ok).toBe(false);
    kit.put("u0", "Bär");
    expect(use(1).ok).toBe(true);
    kit.settle();
    expect(kit.game.players.u0.life).toBe(26);
  });
});

describe("Verzaubern, Starthand, doppelte Auslöser, Klone", () => {
  it("„Enchant nonblack creature“ und „creature or Vehicle“ sind verstanden, „Enchant opponent“ mit unbekannter Zeile nicht", () => {
    for (const what of ["nonblack creature", "creature or Vehicle", "artifact or creature", "land you control", "planeswalker"]) {
      expect(open({ name: "Aura", type: "Enchantment — Aura", text: `Enchant ${what}` }), what).toEqual([]);
    }
    expect(open({ name: "Aura", type: "Enchantment — Aura", text: "Enchant opponent\nEnchanted opponent zorbles." })).not.toEqual([]);
  });

  it("eine angreifende Kreatur löst mit dem Verdoppler zweimal aus", () => {
    const kit = newGame([thing("If a creature attacking causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time."), { ...BEAR, text: "Whenever this creature attacks, you gain 2 life." }]);
    kit.put("u0", "Ding");
    kit.attack([kit.put("u0", "Bär")]);
    kit.settle();
    expect(kit.game.players.u0.life).toBe(24);
  });

  it("der Verdoppler für eine Kreaturenart betrifft nur diese", () => {
    const kit = newGame([thing("If a triggered ability of another Bear you control triggers, that ability triggers an additional time."), { ...BEAR, text: "Whenever this creature attacks, you gain 2 life." }, { ...BEAR, name: "Elf", type: "Creature — Elf", text: "Whenever this creature attacks, you gain 1 life." }]);
    kit.put("u0", "Ding");
    kit.attack([kit.put("u0", "Bär"), kit.put("u0", "Elf")]);
    kit.settle();
    expect(kit.game.players.u0.life).toBe(25);
  });

  it("ein Klon übernimmt die zusätzliche Fähigkeit", () => {
    const kit = newGame([{ name: "Klon", type: "Creature — Shapeshifter", cost: "", mv: 0, power: 0, toughness: 0, text: "You may have ~ enter as a copy of any creature on the battlefield, except it has \"Whenever this creature attacks, you gain 3 life.\"" }, BEAR]);
    const bear = kit.put("u0", "Bär");
    const id = kit.put("u0", "Klon", "hand");
    kit.cast(id);
    if (kit.game.choice) kit.settle([[bear]]);
    kit.card(id).sinceSeq = 0;
    kit.card(id).enterTurn = -1;
    const rules = kit.game.xdefs[kit.card(id).def]?.rules;
    expect(kit.card(id).cloneOf).toBeTruthy();
    expect(rules.triggers).toHaveLength(1);
  });

  it("„you may have target opponent lose life“ fragt nach", () => {
    const kit = newGame([thing("When this artifact enters, you may have target opponent lose 3 life.")]);
    const id = kit.put("u0", "Ding", "hand");
    kit.cast(id);
    kit.settle([["u1"], ["yes"]]);
    expect(kit.game.players.u1.life).toBe(17);
  });
});

describe("Offspring, Devour, Rückkehr und bedingtes Aufblitzen", () => {
  it("Offspring: mit Zusatzkosten kommt eine 1/1-Kopie dazu", () => {
    const kit = newGame([{ ...BEAR, name: "Maus", power: 3, toughness: 3, text: "Offspring {1}" }]);
    kit.lands("u0", 1);
    const id = kit.put("u0", "Maus", "hand");
    kit.cast(id, { kicked: true });
    const copies = kit.me.battlefield.filter(other => other !== id && kit.def(other).name === "Maus");
    expect(copies).toHaveLength(1);
    expect([kit.power(copies[0]), kit.power(id)]).toEqual([1, 3]);
  });

  it("Devour: geopferte Kreaturen bringen Marken", () => {
    const kit = newGame([{ ...BEAR, name: "Fresser", power: 0, toughness: 0, text: "Devour 2" }, BEAR]);
    const food = [kit.put("u0", "Bär"), kit.put("u0", "Bär")];
    const id = kit.put("u0", "Fresser", "hand");
    kit.cast(id, {}, [food]);
    expect(kit.power(id)).toBe(4);
    expect(kit.me.graveyard).toEqual(expect.arrayContaining(food));
  });

  it("„Until end of turn, target creature gains \"When ~ dies, return it …\"“", () => {
    const kit = newGame([spell("Until end of turn, target creature gains \"When this creature dies, return it to the battlefield tapped under its owner's control with a +1/+1 counter on it.\""), { ...spell("Destroy target creature."), name: "Mord" }, BEAR]);
    const bear = kit.put("u0", "Bär");
    kit.cast(kit.put("u0", "Zauber", "hand"), { targets: [bear] });
    kit.cast(kit.put("u0", "Mord", "hand"), { targets: [bear] });
    expect(kit.me.battlefield).toContain(bear);
    expect(kit.card(bear)).toMatchObject({ tapped: true, counters: { "+1/+1": 1 } });
  });

  it("Aufblitzen nur mit erfüllter Bedingung", () => {
    const kit = newGame([{ ...BEAR, name: "Barde", text: "You may cast this spell as though it had flash if you control a Bear." }, BEAR, { ...BEAR, name: "Elf", type: "Creature — Elf" }]);
    const id = kit.put("u0", "Barde", "hand");
    kit.put("u0", "Elf");
    kit.until(game => game.turn.phase === "attackers");
    expect(kit.act("u0", { type: "cast", id, targets: [] }).ok).toBe(false);
    kit.put("u0", "Bär");
    expect(kit.act("u0", { type: "cast", id, targets: [] }).ok).toBe(true);
  });
});
