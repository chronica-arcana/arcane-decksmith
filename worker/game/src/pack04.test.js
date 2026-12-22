import { describe, expect, it } from "vitest";
import { gapsOf } from "./automationGaps.js";
import { parseCardText } from "./cardText.js";
import { _internals, cannotBlockReason } from "./gameLogic.js";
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

describe("Veränderte Permanents", () => {
  const has = (kit, id, word) => _internals.hasKeyword(kit.game, kit.card(id), word);

  it("Manland: wird bis zum Zugende zur Kreatur, bleibt ein Land und behält sein Mana", () => {
    const kit = newGame([{ name: "Riff", type: "Land", text: "{T}: Add {U} or {B}.\n{0}: Until end of turn, this land becomes a 4/4 blue and black Shark creature with deathtouch. It's still a land." }]);
    const reef = kit.put("u0", "Riff");
    expect(kit.act("u0", { type: "activate", id: reef, index: 0, targets: [] }).ok).toBe(true);
    kit.settle();
    expect(kit.def(reef).types).toMatchObject({ land: true, creature: true });
    expect(kit.def(reef).typeLine).toBe("Land Creature — Shark");
    expect(kit.power(reef)).toBe(4);
    expect(has(kit, reef, "deathtouch")).toBe(true);
    kit.attack([reef]);
    kit.until(game => game.turn.number === 2);
    expect(kit.foe.life).toBe(16);
    expect(kit.def(reef).types.creature).toBe(false);
  });

  it("Frosch-Aura: verliert alle Fähigkeiten, neuer Typ und Grundwerte; danach ist alles wieder da", () => {
    const aura = { name: "Frosch", type: "Enchantment — Aura", cost: "", mv: 0, text: "Enchant creature\nEnchanted creature loses all abilities and is a blue Frog creature with base power and toughness 1/1." };
    const kit = newGame([aura, { name: "Drache", type: "Creature — Dragon", cost: "", mv: 0, power: 6, toughness: 6, keywords: ["Flying"], text: "Flying\n{0}: You gain 1 life." }, spell("Destroy target enchantment.")]);
    const [dragon, frog, cure] = [kit.put("u1", "Drache"), kit.put("u0", "Frosch", "hand"), kit.put("u0", "Zauber", "hand")];
    kit.cast(frog, { targets: [dragon] });
    expect(kit.def(dragon).typeLine).toBe("Creature — Frog");
    expect([kit.power(dragon), has(kit, dragon, "flying"), kit.def(dragon).rules.activated.length]).toEqual([1, false, 0]);
    kit.cast(cure, { targets: [frog] });
    expect([kit.power(dragon), has(kit, dragon, "flying"), kit.def(dragon).rules.activated.length]).toEqual([6, true, 1]);
  });

  it("Sliver-Art: verliehene Fähigkeit gilt für alle passenden Kreaturen und nutzt deren eigene Quelle", () => {
    const kit = newGame([creature("All Elves have \"{T}: This creature deals 1 damage to any target.\""), { name: "Alb", type: "Creature — Elf", cost: "", mv: 0, power: 1, toughness: 1, text: "" }, BEAR]);
    const [zeta, elf, bear] = [kit.put("u0", "Zeta"), kit.put("u0", "Alb"), kit.put("u0", "Bär")];
    kit.cast(kit.put("u0", "Alb", "hand"));
    expect([zeta, elf, bear].map(id => kit.def(id).rules?.activated?.length ?? 0)).toEqual([1, 1, 0]);
    expect(kit.act("u0", { type: "activate", id: elf, index: 0, targets: ["u1"] }).ok).toBe(true);
    kit.settle();
    expect(kit.foe.life).toBe(19);
    expect(kit.card(elf).tapped).toBe(true);
  });

  it("verliehener Auslöser über eine Gruppe: „Elves you control have …“", () => {
    const kit = newGame([thing("Elves you control have \"Whenever this creature attacks, draw a card.\""), creature("")]);
    kit.put("u0", "Ding");
    const zeta = kit.put("u0", "Zeta");
    kit.attack([zeta]);
    kit.settle();
    expect(kit.me.hand).toHaveLength(1);
  });

  it("„can't attack you“ (Aura) sperrt nur den Kontrolleur der Aura", () => {
    const aura = { name: "Fessel", type: "Enchantment — Aura", cost: "", mv: 0, text: "Enchant creature\nEnchanted creature can't attack you or planeswalkers you control." };
    const kit = newGame([aura, BEAR], { players: 3 });
    const [bear, chain] = [kit.put("u0", "Bär"), kit.put("u1", "Fessel")];
    kit.card(chain).attachedTo = bear;
    kit.until(game => game.turn.phase === "attackers");
    expect(kit.act("u0", { type: "declareAttackers", attackers: [{ id: bear, target: "u1" }] }).ok).toBe(false);
    expect(kit.act("u0", { type: "declareAttackers", attackers: [{ id: bear, target: "u2" }] }).ok).toBe(true);
  });

  it("„must be blocked if able“ und „can block an additional creature“", () => {
    const kit = newGame([creature("~ must be blocked if able."), BEAR, { ...creature("~ can block an additional creature each combat."), name: "Wächter", toughness: 9 }]);
    const [zeta, bear, guard] = [kit.put("u0", "Zeta"), kit.put("u0", "Bär"), kit.put("u1", "Wächter")];
    kit.attack([zeta, bear]);
    kit.until(game => game.combat?.phaseWaiting);
    expect(kit.act("u1", { type: "declareBlockers", blocks: [] }).ok).toBe(false);
    expect(kit.act("u1", { type: "declareBlockers", blocks: [{ blocker: guard, attacker: zeta }, { blocker: guard, attacker: bear }] }).ok).toBe(true);
    kit.until(game => game.turn.phase === "main2");
    expect(kit.foe.life).toBe(20);
    expect(kit.card(guard).damage).toBe(4);
  });

  it("Schutz vor einem Typ, Schaden nach Widerstandskraft und bedingte Aura", () => {
    const gear = { name: "Schild", type: "Artifact — Equipment", cost: "", mv: 0, text: "Equipped creature has protection from Giants.\nAs long as equipped creature is an Elf, it gets +0/+3 and assigns combat damage equal to its toughness rather than its power.\nEquip {0}" };
    const kit = newGame([gear, creature(""), GIANT]);
    const [shield, zeta, giant] = [kit.put("u0", "Schild"), kit.put("u0", "Zeta"), kit.put("u1", "Riese")];
    kit.card(shield).attachedTo = zeta;
    expect(cannotBlockReason(kit.game, kit.card(zeta), kit.card(giant))).toBe("Schutz");
    kit.attack([zeta]);
    kit.until(game => game.turn.phase === "main2");
    expect(kit.foe.life).toBe(15);
  });

  it("„until your next turn“ überdauert das Zugende", () => {
    const kit = newGame([spell("Until your next turn, target creature gets -2/-0 and can't block."), BEAR]);
    const [bear, hex] = [kit.put("u1", "Bär"), kit.put("u0", "Zauber", "hand")];
    kit.cast(hex, { targets: [bear] });
    expect(kit.power(bear)).toBe(0);
    kit.until(game => game.turn.number === 2);
    expect([kit.power(bear), has(kit, bear, "cant-block")]).toEqual([0, true]);
    kit.until(game => game.turn.number === 3);
    expect([kit.power(bear), has(kit, bear, "cant-block")]).toEqual([2, false]);
  });

  it("nennt eine Karte sich in der verliehenen Fähigkeit selbst, bleibt die Zeile offen (Blazing Torch)", () => {
    const parsed = parseCardText({ name: "Fackel", typeLine: "Artifact — Equipment", oracleText: "Equipped creature has \"{T}, Sacrifice Fackel: Fackel deals 2 damage to any target.\"\nEquip {1}" });
    expect(parsed.shaping).toBeUndefined();
  });
});
