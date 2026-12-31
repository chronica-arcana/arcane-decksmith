/** Kartenpaket 8: Einschränkungen, Tappen/Enttappen, Kosten, Schadensverhütung. */
import { describe, expect, it } from "vitest";
import { parseCardText } from "./cardText.js";
import { gameView, legalAttack } from "./gameLogic.js";
import { newGame } from "./testkit.js";

const creature = (name, power, toughness, text = "", extra = {}) => ({ name, type: `Creature — ${name}`, cost: "{G}", power, toughness, mv: 2, text, ...extra });
const BEAR = creature("Bear", 2, 2);
const GIANT = creature("Giant", 5, 5);
const ROCK = { name: "Rock", type: "Artifact", cost: "{1}", mv: 1 };
const spell = (name, text, cost = "{G}", type = "Instant") => ({ name, type, cost, text });
const aura = (name, text) => ({ name, type: "Enchantment", cost: "{G}", text });
const setup = (cards, options) => {
  const kit = newGame(cards, options);
  kit.lands("u0", 8);
  return kit;
};
const seen = (kit, uid, id) => gameView(kit.game, uid).players.flatMap(player => ["hand", "battlefield", "graveyard", "exile"].flatMap(zone => player[zone] ?? [])).find(card => card?.id === id);
const cast = (kit, name, extra, answers) => kit.cast(kit.put("u0", name, "hand"), extra, answers);
const activate = (kit, uid, id, extra = {}, answers = []) => {
  const [ability] = seen(kit, uid, id).abilities;
  const result = kit.act(uid, { type: "activate", id, index: ability.index, ...extra });
  if (result.ok) kit.settle(answers);
  return result;
};
const tappedLands = kit => kit.me.battlefield.filter(id => kit.def(id).types.land && kit.card(id).tapped).length;
/** Was kostet der Zauber? (getappte Länder) */
const paid = (kit, name, extra) => {
  const before = tappedLands(kit);
  cast(kit, name, extra);
  return tappedLands(kit) - before;
};
const toCombat = kit => kit.until(game => game.turn.active === "u0" && game.turn.phase === "attackers" && game.stack.length === 0);
const attack = (kit, ids, target = "u1") => {
  if (kit.game.turn.phase !== "attackers") toCombat(kit);
  return kit.act("u0", { type: "declareAttackers", attackers: ids.map(id => ({ id, target })) });
};
const toBlocks = kit => kit.until(game => game.combat?.phaseWaiting && game.turn.phase === "blockers");
const block = (kit, blocker, attacker) => {
  toBlocks(kit);
  return kit.act("u1", { type: "declareBlockers", blocks: [{ blocker, attacker }] });
};
const fight = (kit, ids, target) => {
  expect(attack(kit, ids, target)).toMatchObject({ ok: true });
  kit.until(game => game.turn.phase === "main2" || game.turn.phase === "end");
};
const nextTurnOf = (kit, uid) => {
  const { number } = kit.game.turn;
  kit.until(game => game.turn.number > number && game.turn.active === uid && game.turn.phase === "main1" && game.stack.length === 0);
};

describe("Einschränkungen im Kampf", () => {
  it("„can't attack or block unless …“ prüft die Bedingung", () => {
    const kit = setup([BEAR, ROCK, creature("Golem", 5, 5, "Golem can't attack or block unless you control another artifact.", { type: "Artifact Creature — Golem" })]);
    const golem = kit.put("u0", "Golem");
    kit.put("u0", "Bear"); // sonst entfällt der Angriffsschritt
    toCombat(kit);
    expect(attack(kit, [golem]).ok).toBeFalsy();
    kit.put("u0", "Rock");
    expect(attack(kit, [golem])).toMatchObject({ ok: true });
  });
  it("„can't be blocked except by …“", () => {
    const kit = setup([BEAR, creature("Bird", 1, 1, "Flying", { keywords: ["Flying"] }), creature("Sneak", 3, 3, "Sneak can't be blocked except by creatures with flying.")]);
    const sneak = kit.put("u0", "Sneak");
    const bear = kit.put("u1", "Bear");
    const bird = kit.put("u1", "Bird");
    attack(kit, [sneak]);
    expect(block(kit, bear, sneak).ok).toBeFalsy();
    expect(block(kit, bird, sneak)).toMatchObject({ ok: true });
  });
  it("Zauber: Zielkreatur kann diesen Zug nicht blocken; danach wieder", () => {
    const kit = setup([BEAR, GIANT, spell("Daze", "Target creature can't block this turn.")]);
    const bear = kit.put("u0", "Bear");
    const giant = kit.put("u1", "Giant");
    kit.put("u1", "Bear"); // sonst entfällt der Blockschritt
    cast(kit, "Daze", { targets: [giant] });
    attack(kit, [bear]);
    expect(block(kit, giant, bear).ok).toBeFalsy();
    nextTurnOf(kit, "u1");
    nextTurnOf(kit, "u0");
    attack(kit, [bear]);
    expect(block(kit, giant, bear)).toMatchObject({ ok: true });
  });
  it("Angriffssteuer für alle Kreaturen: zahlen oder nicht angreifen", () => {
    const kit = setup([BEAR, aura("Toll", "Creatures can't attack you unless their controller pays {2} for each creature they control that's attacking you.")]);
    kit.put("u1", "Toll");
    const bears = [kit.put("u0", "Bear"), kit.put("u0", "Bear")];
    expect(attack(kit, bears)).toMatchObject({ ok: true });
    expect(tappedLands(kit)).toBe(4);
  });
});

describe("Widersprüchliche Angriffspflichten halten die Partie nicht auf", () => {
  it("zwei Pflichtangreifer, aber nur einer darf: einer genügt, keiner nicht", () => {
    const kit = setup([creature("Fury", 3, 3, "Fury attacks each combat if able."), aura("Arbiter", "No more than one creature can attack each combat.")]);
    kit.put("u1", "Arbiter");
    const furies = [kit.put("u0", "Fury"), kit.put("u0", "Fury")];
    toCombat(kit);
    expect(kit.act("u0", { type: "pass" }).ok).toBeFalsy();
    expect(attack(kit, furies).ok).toBeFalsy();
    expect(attack(kit, [furies[0]])).toMatchObject({ ok: true });
  });
  it("jeder Gegner muss angegriffen werden, aber es gibt nur eine Kreatur", () => {
    const kit = setup([BEAR, aura("Trove", "Each opponent must attack you or a planeswalker you control with at least one creature each combat if able.")], { players: 3 });
    kit.put("u1", "Trove");
    kit.put("u2", "Trove");
    const bear = kit.put("u0", "Bear");
    toCombat(kit);
    expect(attack(kit, []).ok).toBeFalsy();
    expect(legalAttack(kit.game, "u0", [])).toHaveLength(1);
    expect(attack(kit, [bear], "u2")).toMatchObject({ ok: true });
  });
  it("genug Kreaturen: beide Gegner sind Pflicht", () => {
    const kit = setup([BEAR, aura("Trove", "Each opponent must attack you or a planeswalker you control with at least one creature each combat if able.")], { players: 3 });
    kit.put("u1", "Trove");
    kit.put("u2", "Trove");
    const bears = [kit.put("u0", "Bear"), kit.put("u0", "Bear")];
    toCombat(kit);
    expect(attack(kit, bears, "u2").ok).toBeFalsy();
    expect(new Set(legalAttack(kit.game, "u0", []).map(entry => entry.target))).toEqual(new Set(["u1", "u2"]));
  });
});

describe("Verbote beim Wirken und Aktivieren", () => {
  it("höchstens ein Zauber pro Zug", () => {
    const kit = setup([BEAR, aura("Rule", "Each player can't cast more than one spell each turn.")]);
    kit.put("u1", "Rule");
    cast(kit, "Bear");
    expect(kit.act("u0", { type: "cast", id: kit.put("u0", "Bear", "hand"), targets: [] }).ok).toBeFalsy();
  });
  it("„Activated abilities of creatures can't be activated“", () => {
    const kit = setup([creature("Pinger", 1, 1, "{G}: You gain 1 life."), aura("Hush", "Activated abilities of creatures can't be activated.")]);
    const pinger = kit.put("u0", "Pinger");
    expect(activate(kit, "u0", pinger)).toMatchObject({ ok: true });
    kit.put("u1", "Hush");
    expect(activate(kit, "u0", pinger).ok).toBeFalsy();
    expect(kit.me.life).toBe(21);
  });
  it("„Any player may activate this ability“: auch der Gegner, die Wirkung gehört ihm", () => {
    const kit = setup([{ ...ROCK, name: "Well", text: "{1}: You gain 2 life. Any player may activate this ability." }]);
    const well = kit.put("u1", "Well");
    expect(seen(kit, "u0", well).abilities).toHaveLength(1);
    expect(activate(kit, "u0", well)).toMatchObject({ ok: true });
    expect([kit.me.life, kit.foe.life]).toEqual([22, 20]);
  });
});

describe("Tappen und Enttappen", () => {
  it("Kreatur bleibt im nächsten Enttappsegment getappt, danach nicht mehr", () => {
    const kit = setup([BEAR, spell("Frost", "Tap target creature. It doesn't untap during its controller's next untap step.")]);
    const bear = kit.put("u1", "Bear");
    cast(kit, "Frost", { targets: [bear] });
    expect(kit.card(bear).tapped).toBe(true);
    nextTurnOf(kit, "u1");
    expect(kit.card(bear).tapped).toBe(true);
    nextTurnOf(kit, "u0");
    nextTurnOf(kit, "u1");
    expect(kit.card(bear).tapped).toBe(false);
  });
  it("„those creatures“ meint die ganze Gruppe", () => {
    const kit = setup([BEAR, spell("Rally", "Creatures you control get +1/+1 until end of turn. Untap those creatures.")]);
    const bears = [kit.put("u0", "Bear"), kit.put("u0", "Bear")];
    for (const id of bears) kit.card(id).tapped = true;
    cast(kit, "Rally");
    expect(bears.map(id => [kit.card(id).tapped, kit.power(id)])).toEqual([[false, 3], [false, 3]]);
  });
  it("Marken auf alle, dann „They gain …“ für alle", () => {
    const kit = setup([BEAR, spell("March", "Put a +1/+1 counter on each creature you control. They gain indestructible until end of turn."), spell("Wrath", "Destroy all creatures.")]);
    const bears = [kit.put("u0", "Bear"), kit.put("u0", "Bear")];
    const foe = kit.put("u1", "Bear");
    cast(kit, "March");
    cast(kit, "Wrath");
    expect(bears.every(id => kit.me.battlefield.includes(id))).toBe(true);
    expect(kit.foe.battlefield).not.toContain(foe);
  });
});

describe("Kosten", () => {
  it("Zauber mit Ziel kosten weniger", () => {
    const kit = setup([BEAR, creature("Duelist", 2, 2, "Spells you cast that target a creature cost {2} less to cast."), spell("Grow", "Target creature gets +1/+1 until end of turn.", "{3}{G}"), spell("Rest", "You gain 1 life.", "{3}{G}")]);
    kit.put("u0", "Duelist");
    const bear = kit.put("u0", "Bear");
    expect(paid(kit, "Grow", { targets: [bear] })).toBe(2);
    expect(paid(kit, "Rest")).toBe(4);
  });
  it("Fähigkeiten kosten weniger, aber nie unter ein Mana", () => {
    const kit = setup([creature("Mage", 1, 1, "{2}: You gain 1 life."), aura("Grounds", "Activated abilities of creatures you control cost {2} less to activate. This effect can't reduce the mana in that cost to less than one mana.")]);
    kit.put("u0", "Grounds");
    activate(kit, "u0", kit.put("u0", "Mage"));
    expect(tappedLands(kit)).toBe(1);
  });
  it("nur der nächste Zauber wird billiger", () => {
    const kit = setup([spell("Prep", "The next spell you cast this turn costs {2} less to cast."), spell("Rest", "You gain 1 life.", "{2}{G}")]);
    cast(kit, "Prep");
    expect(paid(kit, "Rest")).toBe(1);
    expect(paid(kit, "Rest")).toBe(3);
  });
  it("„Artifact creature spells“: nur Karten, die beides sind", () => {
    const golem = creature("Golem", 1, 1, "", { type: "Artifact Creature — Golem", cost: "{3}" });
    const kit = setup([golem, { ...ROCK, cost: "{3}" }, creature("Smith", 1, 1, "Artifact creature spells you cast cost {2} less to cast.")]);
    kit.put("u0", "Smith");
    expect(paid(kit, "Golem")).toBe(1);
    expect(paid(kit, "Rock")).toBe(3);
  });
  it("gegnerische Zauber auf die Kreatur kosten mehr", () => {
    const kit = setup([creature("Regent", 4, 4, "Spells your opponents cast that target Regent cost {2} more to cast."), spell("Shrink", "Target creature gets -1/-1 until end of turn.")]);
    expect(paid(kit, "Shrink", { targets: [kit.put("u1", "Regent")] })).toBe(3);
  });
});

describe("Schadensverhütung und -umleitung", () => {
  it("Verhinderter Kampfschaden wird zu Spielsteinen", () => {
    const kit = setup([GIANT, spell("Veil", "Prevent all combat damage that would be dealt to you this turn. For each 1 damage prevented this way, create a 2/1 white and black Inkling creature token with flying.")]);
    const giant = kit.put("u1", "Giant");
    kit.until(game => game.turn.active === "u1" && game.turn.phase === "attackers" && game.stack.length === 0);
    const ink = kit.put("u0", "Veil", "hand");
    kit.act("u1", { type: "declareAttackers", attackers: [{ id: giant, target: "u0" }] });
    if (kit.game.priority === "u1") kit.act("u1", { type: "pass" });
    expect(kit.act("u0", { type: "cast", id: ink, targets: [] })).toMatchObject({ ok: true });
    kit.settle();
    kit.until(game => game.turn.phase === "main2" && game.stack.length === 0);
    const made = kit.me.battlefield.filter(id => kit.card(id).token);
    expect(kit.me.life).toBe(20);
    expect(made).toHaveLength(5);
    expect(kit.def(made[0]).name).toBe("Inkling");
  });
  it("Schaden an dir und deinen Permanents wird halbiert, beim Gegner verdoppelt", () => {
    const kit = setup([GIANT, creature("Angel", 1, 1, "If a source would deal damage to an opponent or a permanent an opponent controls, that source deals double that damage to that player or permanent instead.\nIf a source would deal damage to you or a permanent you control, prevent half that damage, rounded up."), spell("Bolt", "Bolt deals 3 damage to any target.")]);
    kit.put("u0", "Angel");
    cast(kit, "Bolt", { targets: ["u1"] });
    cast(kit, "Bolt", { targets: ["u0"] });
    expect([kit.me.life, kit.foe.life]).toEqual([19, 14]);
  });
  it("„that damage is dealt to ~ instead“: Umleitung auf die eigene Kreatur", () => {
    const kit = setup([creature("Guard", 0, 6, "All damage that would be dealt to you is dealt to Guard instead."), spell("Bolt", "Bolt deals 3 damage to any target.")]);
    const guard = kit.put("u0", "Guard");
    cast(kit, "Bolt", { targets: ["u0"] });
    expect(kit.me.life).toBe(20);
    expect(kit.card(guard).damage).toBe(3);
  });
  it("„the damage can't be prevented“ gilt nur für diesen Zauber und nur ab X = 5", () => {
    const kit = setup([aura("Aegis", "If a source would deal damage to you, prevent that damage."), spell("Flare", "Flare deals X damage to any target. If X is 5 or more, this spell can't be countered and the damage can't be prevented.", "{X}{G}")]);
    kit.put("u1", "Aegis");
    cast(kit, "Flare", { x: 1, targets: ["u1"] });
    expect(kit.foe.life).toBe(20);
    cast(kit, "Flare", { x: 5, targets: ["u1"] });
    expect(kit.foe.life).toBe(15);
  });
  it("gewählte Quelle: der nächste Schaden wird verhindert, der übernächste nicht", () => {
    const kit = setup([creature("Pinger", 1, 1, "{G}: Pinger deals 1 damage to any target."), { ...ROCK, name: "Circle", text: "{1}: The next time a source of your choice would deal damage to you this turn, prevent that damage." }]);
    const pinger = kit.put("u0", "Pinger");
    activate(kit, "u0", kit.put("u0", "Circle"), {}, [() => [pinger]]);
    activate(kit, "u0", pinger, { targets: ["u0"] });
    expect(kit.me.life).toBe(20);
    activate(kit, "u0", pinger, { targets: ["u0"] });
    expect(kit.me.life).toBe(19);
  });
  it("Schaden an der Kreatur wird zu Marken", () => {
    const kit = setup([BEAR, creature("Hydra", 1, 3, "If a creature would deal combat damage to Hydra, prevent that damage and put a +1/+1 counter on Hydra.")]);
    const bear = kit.put("u0", "Bear");
    const hydra = kit.put("u1", "Hydra");
    attack(kit, [bear]);
    expect(block(kit, hydra, bear)).toMatchObject({ ok: true });
    kit.until(game => game.turn.phase === "main2" && game.stack.length === 0);
    expect(kit.card(hydra).damage ?? 0).toBe(0);
    expect(kit.card(hydra).counters["+1/+1"]).toBe(1);
  });
  it("gemeinsamer Vorrat für mehrere Empfänger bleibt eine Lücke statt doppelt zu zählen", () => {
    expect(parseCardText({ name: "Zeta", typeLine: "Instant", oracleText: "Prevent the next X damage that would be dealt to you and/or permanents you control this turn." }).spell.unparsed).toHaveLength(1);
  });
});

describe("Spielsteine für den betroffenen Spieler", () => {
  it("„that player creates …“", () => {
    const kit = setup([creature("Rogue", 2, 2, "Whenever Rogue deals combat damage to a player, that player creates that many 1/1 red Survivor creature tokens.")]);
    fight(kit, [kit.put("u0", "Rogue")]);
    expect(kit.foe.battlefield.filter(id => kit.card(id).token)).toHaveLength(2);
    expect(kit.me.battlefield.filter(id => kit.card(id).token)).toHaveLength(0);
  });
});

describe("„Activated abilities of … can't be activated“", () => {
  it("sperrt Fähigkeiten samt Mana, mit „unless they're mana abilities“ nur die übrigen", () => {
    const stone = { ...ROCK, name: "Stone", text: "{T}: Add {G}." };
    const tap = (kit, id) => kit.act("u0", { type: "tapMana", id }).ok;
    const strict = setup([stone, aura("Silence", "Activated abilities of artifacts can't be activated.")]);
    const loose = setup([stone, aura("Hush", "Activated abilities of artifacts and creatures can't be activated unless they're mana abilities.")]);
    strict.put("u1", "Silence");
    loose.put("u1", "Hush");
    expect(tap(strict, strict.put("u0", "Stone"))).toBeFalsy();
    expect(tap(loose, loose.put("u0", "Stone"))).toBe(true);
  });
});
