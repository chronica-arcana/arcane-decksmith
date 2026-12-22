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

describe("Schaden", () => {
  it("„equal to its power“ meint beim Sterben die eigene letzte Stärke, nicht die des Ziels", () => {
    const kit = newGame([creature("When this creature dies, it deals damage equal to its power to target creature."), GIANT, spell("Destroy target creature.")]);
    const [zeta, giant, kill] = [kit.put("u0", "Zeta"), kit.put("u1", "Riese"), kit.put("u0", "Zauber", "hand")];
    kit.card(zeta).counters["+1/+1"] = 1;
    kit.cast(kill, { targets: [zeta] }, [choice => [giant].filter(id => choice.options.includes(id))]);
    expect(kit.card(giant).damage).toBe(3);
  });

  it("teilt Schaden frei auf: ein Ziel darf mehrere Punkte bekommen, aber nur so viele Ziele wie erlaubt", () => {
    const kit = newGame([spell("Zauber deals 3 damage divided as you choose among one or two target creatures."), BEAR, GIANT]);
    const [bolt, bear, giant, third] = [kit.put("u0", "Zauber", "hand"), kit.put("u1", "Bär"), kit.put("u1", "Riese"), kit.put("u1", "Bär")];
    expect(kit.act("u0", { type: "cast", id: bolt, targets: [bear, giant, third] }).ok).toBe(false);
    kit.cast(bolt, { targets: [bear, giant, bear] });
    expect(kit.foe.graveyard).toContain(bear);
    expect(kit.card(giant).damage).toBe(1);
  });

  it("mehrere Empfänger: „4 damage to any target and 3 damage to each of up to two other targets“", () => {
    const kit = newGame([spell("Zauber deals 4 damage to any target and 3 damage to each of up to two other targets."), GIANT, BEAR]);
    const [bolt, giant] = [kit.put("u0", "Zauber", "hand"), kit.put("u1", "Riese")];
    expect(kit.act("u0", { type: "cast", id: bolt, targets: ["u1", "u1", ""] }).ok).toBe(false);
    kit.cast(bolt, { targets: ["u1", giant, ""] });
    expect([kit.foe.life, kit.card(giant).damage]).toEqual([16, 3]);
  });

  it("„each opponent and each creature they control“ verschont die eigene Seite", () => {
    const kit = newGame([spell("Zauber deals 1 damage to each opponent and each creature they control."), GIANT]);
    const [sweep, mine, theirs] = [kit.put("u0", "Zauber", "hand"), kit.put("u0", "Riese"), kit.put("u1", "Riese")];
    kit.cast(sweep);
    expect([kit.me.life, kit.foe.life, kit.card(mine).damage, kit.card(theirs).damage]).toEqual([20, 19, 0, 1]);
  });

  it("dauerhafte Verhinderung für angreifende eigene Kreaturen (Dolmen Gate)", () => {
    const kit = newGame([thing("Prevent all combat damage that would be dealt to attacking creatures you control."), BEAR, GIANT, BOLT]);
    const [, bear, giant, bolt] = [kit.put("u0", "Ding"), kit.put("u0", "Bär"), kit.put("u1", "Riese"), kit.put("u0", "Blitz", "hand")];
    kit.attack([bear]);
    kit.until(game => game.combat?.phaseWaiting);
    kit.act("u1", { type: "declareBlockers", blocks: [{ blocker: giant, attacker: bear }] });
    kit.until(game => game.turn.phase === "main2");
    expect(kit.me.battlefield).toContain(bear);
    expect(kit.card(giant).damage).toBe(2);
    kit.cast(bolt, { targets: [bear] });
    expect(kit.me.graveyard).toContain(bear); // nur Kampfschaden wird verhindert
  });

  it("„prevent that damage and put that many +1/+1 counters on it“, Umleitung und unverhinderbarer Schaden", () => {
    const kit = newGame([creature("If damage would be dealt to ~, prevent that damage and put that many +1/+1 counters on it."), { ...creature("All damage that would be dealt to you is dealt to ~ instead."), name: "Paria", toughness: 9 }, BOLT, spell("Damage can't be prevented this turn.")]);
    const [zeta, a, b, c, free] = [kit.put("u0", "Zeta"), ...Array.from({ length: 3 }, () => kit.put("u0", "Blitz", "hand")), kit.put("u0", "Zauber", "hand")];
    kit.cast(a, { targets: [zeta] });
    expect([kit.card(zeta).damage, kit.card(zeta).counters["+1/+1"]]).toEqual([0, 3]);
    const shield = kit.put("u0", "Paria");
    kit.cast(b, { targets: ["u0"] });
    expect([kit.me.life, kit.card(shield).damage]).toEqual([20, 3]);
    kit.cast(free);
    kit.cast(c, { targets: [zeta] });
    expect(kit.card(zeta).damage).toBe(3);
  });

  it("Schutzkreis: Quelle wählen, deren nächster Schaden entfällt", () => {
    const kit = newGame([thing("{0}: The next time a red source of your choice would deal damage to you this turn, prevent that damage."), { ...BOLT, cost: "{R}", text: "Blitz deals 3 damage to any target." }, { ...creature(""), name: "Roter", cost: "{R}" }]);
    const [circle, red] = [kit.put("u0", "Ding"), kit.put("u1", "Roter")];
    expect(kit.act("u0", { type: "activate", id: circle, index: 0, targets: [] }).ok).toBe(true);
    kit.settle([choice => (expect(choice.options).toEqual([red]), [red])]);
    const shields = kit.game.shields;
    expect(shields).toHaveLength(1);
    expect(shields[0]).toMatchObject({ once: true, owner: "u0" });
  });

  it("ein ungültig gewordenes Ziel lässt die übrigen Ziele bestehen", () => {
    const kit = newGame([{ ...spell("Zauber deals 2 damage to each of two target creatures."), type: "Instant" }, GIANT, BOLT, BEAR]);
    const [twin, giant, bear, bolt] = [kit.put("u0", "Zauber", "hand"), kit.put("u1", "Riese"), kit.put("u1", "Bär"), kit.put("u0", "Blitz", "hand")];
    kit.act("u0", { type: "cast", id: twin, targets: [giant, bear] });
    kit.game.priority = "u0";
    kit.act("u0", { type: "cast", id: bolt, targets: [bear] });
    kit.settle();
    expect(kit.foe.graveyard).toContain(bear);
    expect(kit.card(giant).damage).toBe(2);
  });

  it("Mengen: Auren an der Kreatur und Karten im Friedhof", () => {
    const aura = { name: "Band", type: "Enchantment — Aura", cost: "", mv: 0, text: "Enchant creature" };
    const kit = newGame([creature("~ gets +2/+2 for each Aura attached to it."), aura, { ...creature("~'s power is equal to 1 plus the number of creature cards in your graveyard."), name: "Eta", power: 0 }, BEAR]);
    const zeta = kit.put("u0", "Zeta");
    for (let i = 0; i < 2; i += 1) kit.card(kit.put("u0", "Band")).attachedTo = zeta;
    expect(kit.power(zeta)).toBe(6);
    const eta = kit.put("u0", "Eta");
    kit.put("u0", "Bär", "graveyard");
    kit.put("u0", "Bär", "graveyard");
    expect(kit.power(eta)).toBe(3);
  });
});

describe("Kosten, Marken und Embleme", () => {
  const COSTLY = (text, extra = {}) => ({ name: "Zauber", type: "Sorcery", cost: "{G}", mv: 1, text, ...extra });

  it("Zusatzkosten mit Auswahl: opfern oder Mana zahlen", () => {
    const card = COSTLY("As an additional cost to cast this spell, sacrifice a creature or pay {3}.\nYou gain 5 life.");
    const kit = newGame([card, BEAR]);
    const [first, second, bear] = [kit.put("u0", "Zauber", "hand"), kit.put("u0", "Zauber", "hand"), kit.put("u0", "Bär")];
    kit.lands("u0", 5);
    expect(kit.act("u0", { type: "cast", id: first, targets: [] }).ok).toBe(false);
    kit.cast(first, { pay: [bear] });
    expect(kit.me.graveyard).toContain(bear);
    expect(kit.act("u0", { type: "cast", id: second, targets: [] }).ok).toBe(false);
    kit.cast(second, { alt: 0 });
    expect(kit.me.life).toBe(30);
    expect(kit.me.battlefield.filter(id => kit.card(id).tapped)).toHaveLength(5);
  });

  it("freiwillige Zusatzkosten merkt sich der Zauber", () => {
    const kit = newGame([spell("As an additional cost to cast this spell, you may sacrifice an artifact.\nYou gain 2 life. If this spell's additional cost was paid, you gain 5 life instead."), { name: "Stein", type: "Artifact", cost: "{1}" }]);
    const [first, second, stone] = [kit.put("u0", "Zauber", "hand"), kit.put("u0", "Zauber", "hand"), kit.put("u0", "Stein")];
    kit.cast(first);
    expect(kit.me.life).toBe(22);
    kit.cast(second, { alt: 0, pay: [stone] });
    expect(kit.me.life).toBe(27);
  });

  it("„costs {2} less if it targets …“ hängt vom gewählten Ziel ab", () => {
    const kit = newGame([COSTLY("This spell costs {2} less to cast if it targets a Bear.\nDestroy target creature.", { cost: "{2}{G}", mv: 3 }), BEAR, GIANT]);
    const [kill, bear, giant] = [kit.put("u0", "Zauber", "hand"), kit.put("u1", "Bär"), kit.put("u1", "Riese")];
    kit.lands("u0", 1);
    expect(kit.act("u0", { type: "cast", id: kill, targets: [giant] }).ok).toBe(false);
    kit.cast(kill, { targets: [bear] });
    expect(kit.foe.graveyard).toContain(bear);
  });

  it("der erste Kreaturenzauber je Zug kostet weniger", () => {
    const kit = newGame([thing("The first creature spell you cast each turn costs {1} less to cast."), BEAR]);
    kit.put("u0", "Ding");
    const [a, b] = [kit.put("u0", "Bär", "hand"), kit.put("u0", "Bär", "hand")];
    kit.lands("u0", 2);
    kit.cast(a);
    expect(kit.act("u0", { type: "cast", id: b, targets: [] }).ok).toBe(false);
  });

  it("Marken beim Betreten: je Karte im Friedhof und von anderen Karten zusätzlich", () => {
    const kit = newGame([creature("This creature enters with a +1/+1 counter on it for each creature card in your graveyard."), thing("Each other Elf you control enters with an additional +1/+1 counter on it."), BEAR]);
    kit.put("u0", "Bär", "graveyard");
    kit.put("u0", "Bär", "graveyard");
    kit.put("u0", "Ding");
    const zeta = kit.put("u0", "Zeta", "hand");
    kit.cast(zeta);
    expect(kit.card(zeta).counters["+1/+1"]).toBe(3);
  });

  it("Lhurgoyf: Widerstandskraft gleich Stärke plus 1", () => {
    const kit = newGame([creature("Zeta's power is equal to the number of creature cards in all graveyards and its toughness is equal to that number plus 1.", { power: "*", toughness: "1+*" }), BEAR]);
    const zeta = kit.put("u0", "Zeta");
    kit.put("u1", "Bär", "graveyard");
    expect([kit.power(zeta), _internals.toughnessOf(kit.game, kit.card(zeta))]).toEqual([1, 2]);
  });

  it("„can't attack or block unless …“ und „can't attack alone“", () => {
    const kit = newGame([creature("This creature can't attack or block unless you control two or more lands."), { ...creature("This creature can't attack or block alone."), name: "Eta" }, BEAR]);
    const [zeta, eta, bear] = [kit.put("u0", "Zeta"), kit.put("u0", "Eta"), kit.put("u0", "Bär")];
    kit.until(game => game.turn.phase === "attackers");
    const attack = (...ids) => kit.act("u0", { type: "declareAttackers", attackers: ids.map(id => ({ id, target: "u1" })) }).ok;
    expect(attack(zeta)).toBe(false);
    expect(attack(eta)).toBe(false);
    kit.lands("u0", 2);
    expect(attack(zeta, eta, bear)).toBe(true);
  });

  it("Emblem wirkt weiter, ist aber kein Permanent", () => {
    const kit = newGame([spell('You get an emblem with "Creatures you control get +2/+2 and have flying."'), spell("Destroy target permanent.", { name: "Bruch" }), BEAR]);
    const [make, bruch, bear] = [kit.put("u0", "Zauber", "hand"), kit.put("u0", "Bruch", "hand"), kit.put("u0", "Bär")];
    kit.cast(make);
    expect(kit.power(bear)).toBe(4);
    expect(_internals.hasKeyword(kit.game, kit.card(bear), "flying")).toBe(true);
    const emblem = kit.me.battlefield.find(id => kit.def(id).types.emblem);
    expect(kit.act("u0", { type: "cast", id: bruch, targets: [emblem] }).ok).toBe(false);
  });

  it("„As long as enchanted creature is white, it gets …“ meint die Kreatur, nicht die Aura", () => {
    const rules = parseCardText({ name: "Band", typeLine: "Enchantment — Aura", oracleText: "Enchant creature\nAs long as enchanted creature is white, it gets +1/+1 and has lifelink." });
    expect(rules.statics[0].scope).toBe("host");
  });
});
