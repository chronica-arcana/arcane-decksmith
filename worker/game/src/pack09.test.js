/** Kartenpaket 9: die beliebtesten Einzelkarten – Handlungen anderer Spieler, X in Zusatzkosten, „modified“, Suche in Bibliothek und Friedhof. */
import { describe, expect, it } from "vitest";
import { parseCardText } from "./cardText.js";
import { gameView } from "./gameLogic.js";
import { newGame } from "./testkit.js";

const creature = (name, power, toughness, text = "", extra = {}) => ({ name, type: `Creature — ${name}`, cost: "{G}", power, toughness, mv: 2, text, ...extra });
const BEAR = creature("Bear", 2, 2);
const GIANT = creature("Giant", 5, 5);
const ROCK = { name: "Rock", type: "Artifact", cost: "{1}", mv: 1 };
const spell = (name, text, cost = "{G}", type = "Sorcery") => ({ name, type, cost, text });
const permanent = (name, text, type = "Enchantment") => ({ name, type, cost: "{G}", text });
const setup = (cards, options) => {
  const kit = newGame(cards, options);
  kit.lands("u0", 8);
  return kit;
};
const seen = (kit, uid, id) => gameView(kit.game, uid).players.flatMap(player => ["hand", "battlefield", "graveyard", "exile"].flatMap(zone => player[zone] ?? [])).find(card => card?.id === id);
const cast = (kit, name, extra, answers) => {
  const id = kit.put("u0", name, "hand");
  kit.cast(id, extra, answers);
  return id;
};
const activate = (kit, uid, id, extra = {}, answers = [], at = 0) => {
  const ability = seen(kit, uid, id).abilities[at];
  const result = kit.act(uid, { type: "activate", id, index: ability.index, ...extra });
  if (result.ok) kit.settle(answers);
  return result;
};
const names = (kit, uid, zone = "battlefield") => kit.game.players[uid][zone].map(id => kit.def(id).name);
const count = (kit, uid, name, zone) => names(kit, uid, zone).filter(item => item === name).length;
const toCombat = kit => kit.until(game => game.turn.active === "u0" && game.turn.phase === "attackers" && game.stack.length === 0);
const swing = (kit, ids, answers = []) => {
  toCombat(kit);
  expect(kit.act("u0", { type: "declareAttackers", attackers: ids.map(id => ({ id, target: "u1" })) })).toMatchObject({ ok: true });
  kit.until(game => game.turn.phase === "main2" || game.turn.phase === "end", answers);
};
const first = choice => choice.options.slice(0, Math.max(1, choice.min));
const byName = (kit, name) => choice => [choice.options.find(id => kit.card(id) && kit.def(id).name === name)];
const parse = (text, typeLine = "Creature") => parseCardText({ name: "~", typeLine, oracleText: text });

describe("Handlungen anderer Spieler", () => {
  it("„Its controller loses … and you gain …“: jeder Teil trifft den Richtigen", () => {
    const kit = setup([BEAR, permanent("Ravens", "Whenever a creature attacks you or a planeswalker you control, that creature's controller loses 1 life and you gain 1 life.")]);
    kit.put("u1", "Ravens");
    const bear = kit.put("u0", "Bear");
    swing(kit, [bear]);
    expect(kit.me.life).toBe(19);
    expect(kit.foe.life).toBe(19); // 20 + 1 − 2
  });

  it("Mengen aus deiner Sicht werden nicht beim anderen Spieler gezählt", () => {
    const parsed = parse("Destroy target creature. Its controller loses life equal to the number of creatures you control.", "Sorcery");
    expect(JSON.stringify(parsed.spell.effects)).not.toContain("asEach");
  });

  it("„Destroy target … Its controller creates …“", () => {
    const kit = setup([BEAR, spell("Lost", "Destroy target creature, enchantment, or planeswalker. Its controller creates two Map tokens.")]);
    const bear = kit.put("u1", "Bear");
    cast(kit, "Lost", { targets: [bear] });
    expect(count(kit, "u1", "Bear")).toBe(0);
    expect(count(kit, "u1", "Map")).toBe(2);
    expect(count(kit, "u0", "Map")).toBe(0);
  });

  it("„Its owner gains 4 life“ meint den Besitzer, nicht den, der die Karte gestohlen hat", () => {
    const kit = setup([BEAR, spell("Steal", "Gain control of target creature."), spell("Peace", "Destroy target creature. Its owner gains 4 life.")]);
    const bear = kit.put("u1", "Bear");
    cast(kit, "Steal", { targets: [bear] });
    expect(kit.card(bear).owner).toBe("u0");
    cast(kit, "Peace", { targets: [bear] });
    expect(kit.foe.life).toBe(24);
    expect(kit.me.life).toBe(20);
  });

  it("„Each player searches …“: jeder sucht selbst und mischt die eigene Bibliothek", () => {
    const kit = setup([spell("Ruin", "Each player searches their library for a basic land card, puts it onto the battlefield, then shuffles.")]);
    cast(kit, "Ruin", {}, [first, first]);
    expect(count(kit, "u0", "Forest")).toBe(9);
    expect(count(kit, "u1", "Forest")).toBe(1);
  });

  it("„Each player may put … from their hand“: nur wer will", () => {
    const kit = setup([GIANT, BEAR, spell("Show", "Each player may put an artifact, creature, enchantment, or land card from their hand onto the battlefield.")]);
    kit.put("u0", "Giant", "hand");
    kit.put("u1", "Bear", "hand");
    const asked = [];
    cast(kit, "Show", {}, Array(6).fill(choice => {
      asked.push(choice.userId);
      return choice.options.includes("yes") ? [choice.userId === "u0" ? "yes" : "no"] : first(choice);
    }));
    expect(count(kit, "u0", "Giant")).toBe(1);
    expect(count(kit, "u1", "Bear")).toBe(0);
    expect(new Set(asked)).toEqual(new Set(["u0", "u1"]));
  });

  it("Tempting Offer: je mitmachendem Gegner einmal mehr", () => {
    const kit = setup([BEAR, GIANT, spell("Offer", "Tempting offer — Return a creature card from your graveyard to the battlefield. Each opponent may return a creature card from their graveyard to the battlefield. For each opponent who does, return a creature card from your graveyard to the battlefield.")]);
    for (let i = 0; i < 3; i += 1) kit.put("u0", "Bear", "graveyard");
    kit.put("u1", "Giant", "graveyard");
    cast(kit, "Offer", {}, [first, () => ["yes"], first, first]);
    expect(count(kit, "u0", "Bear")).toBe(2);
    expect(count(kit, "u1", "Giant")).toBe(1);
  });

  it("„Each opponent who can't …“", () => {
    const kit = setup([BEAR, permanent("Breaker", "When ~ enters, each opponent sacrifices a creature of their choice. Each opponent who can't discards a card.")], { players: 3 });
    kit.put("u1", "Bear");
    kit.put("u1", "Bear", "hand");
    kit.put("u2", "Bear", "hand");
    cast(kit, "Breaker", {}, Array(4).fill(first));
    expect(count(kit, "u1", "Bear")).toBe(0);
    expect(kit.game.players.u1.hand).toHaveLength(1);
    expect(kit.game.players.u2.hand).toHaveLength(0);
  });

  it("Aufzählung: opfern, abwerfen, Leben verlieren – und danach zählt „you“ wieder für dich", () => {
    const kit = setup([BEAR, ROCK, spell("Cruel", "Target opponent sacrifices a creature or planeswalker of their choice, discards a card, and loses 3 life. You draw a card and gain 3 life.")]);
    kit.put("u1", "Bear");
    kit.put("u1", "Rock", "hand");
    cast(kit, "Cruel", { targets: ["u1"] }, [first, first]);
    expect(count(kit, "u1", "Bear")).toBe(0);
    expect(kit.foe.hand).toHaveLength(0);
    expect(kit.foe.life).toBe(17);
    expect(kit.me.life).toBe(23);
    expect(kit.me.hand).toHaveLength(1);
  });

  it("„its controller may draw a card“ fragt den Beherrscher der Kreatur", () => {
    const kit = setup([BEAR, permanent("Fecund", "Whenever a creature dies, that creature's controller may draw a card."), spell("Kill", "Destroy target creature.")]);
    kit.put("u0", "Fecund");
    const bear = kit.put("u1", "Bear");
    let who = null;
    cast(kit, "Kill", { targets: [bear] }, [choice => {
      who = choice.userId;
      return ["yes"];
    }]);
    expect(who).toBe("u1");
    expect(kit.foe.hand).toHaveLength(1);
    expect(kit.me.hand).toHaveLength(0);
  });

  it("„becomes blocked by a creature, that creature's controller …“ meint den Blocker", () => {
    const kit = setup([BEAR, creature("Boar", 5, 5, "Whenever Boar becomes blocked by a creature, that creature's controller draws a card.")]);
    const boar = kit.put("u0", "Boar");
    const bear = kit.put("u1", "Bear");
    toCombat(kit);
    kit.act("u0", { type: "declareAttackers", attackers: [{ id: boar, target: "u1" }] });
    kit.until(game => game.combat?.phaseWaiting && game.turn.phase === "blockers");
    const [mine, foes] = [kit.me.hand.length, kit.foe.hand.length];
    kit.act("u1", { type: "declareBlockers", blocks: [{ blocker: bear, attacker: boar }] });
    kit.settle();
    expect(kit.foe.hand.length).toBe(foes + 1);
    expect(kit.me.hand.length).toBe(mine);
  });

  it("„Whenever enchanted creature is dealt damage, its controller loses that much life“", () => {
    const kit = setup([GIANT, { name: "Veins", type: "Enchantment — Aura", cost: "{G}", text: "Enchant creature\nWhenever enchanted creature is dealt damage, its controller loses that much life." }, spell("Bolt", "Bolt deals 3 damage to any target.")]);
    const giant = kit.put("u1", "Giant");
    cast(kit, "Veins", { targets: [giant] });
    cast(kit, "Bolt", { targets: [giant] });
    expect(kit.foe.life).toBe(17);
    expect(kit.me.life).toBe(20);
  });

  it("Manawert und Stärke einer Karte, die es nicht mehr gibt", () => {
    const kit = setup([GIANT, spell("Grisly", "Destroy target nonartifact creature. Its controller mills cards equal to that creature's power.")]);
    const giant = kit.put("u1", "Giant");
    cast(kit, "Grisly", { targets: [giant] });
    expect(kit.foe.graveyard).toHaveLength(6);
  });

  it("„Each player sacrifices all permanents they control that are one or more colors“", () => {
    const kit = setup([BEAR, ROCK, spell("Dust", "Each player sacrifices all permanents they control that are one or more colors.")]);
    for (const uid of ["u0", "u1"]) {
      kit.put(uid, "Bear");
      kit.put(uid, "Rock");
    }
    cast(kit, "Dust");
    for (const uid of ["u0", "u1"]) {
      expect(count(kit, uid, "Bear")).toBe(0);
      expect(count(kit, uid, "Rock")).toBe(1);
    }
    expect(count(kit, "u0", "Forest")).toBe(8);
  });
});

describe("X in zusätzlichen Kosten und einmalige Fähigkeiten", () => {
  it("„Sacrifice X creatures“: X bestimmt Opfer und Wirkung", () => {
    const kit = setup([BEAR, creature("Krav", 2, 2, "{G}, Sacrifice X creatures: Target player draws X cards and gains X life. Put X +1/+1 counters on Krav.")]);
    const krav = kit.put("u0", "Krav");
    const bears = [kit.put("u0", "Bear"), kit.put("u0", "Bear"), kit.put("u0", "Bear")];
    expect(seen(kit, "u0", krav).abilities[0].pays[0].n).toBe("X");
    expect(activate(kit, "u0", krav, { x: 2, targets: ["u0"], pay: bears.slice(0, 2) })).toMatchObject({ ok: true });
    expect(count(kit, "u0", "Bear")).toBe(1);
    expect(kit.me.life).toBe(22);
    expect(kit.me.hand).toHaveLength(2);
    expect(kit.power(krav)).toBe(4);
  });

  it("mehr als vorhanden lässt sich nicht zahlen", () => {
    const kit = setup([permanent("Reef", "{T}: Add {C}.\n{1}, {T}: Put a storage counter on Reef.\n{1}, Remove X storage counters from Reef: Add X mana in any combination of {U} and/or {B}.", "Land")]);
    const reef = kit.put("u0", "Reef");
    kit.card(reef).counters.storage = 2;
    const { abilities } = seen(kit, "u0", reef);
    const at = abilities.findIndex(ability => ability.pays?.some(pay => pay.n === "X"));
    expect(activate(kit, "u0", reef, { x: 3 }, [], at).ok).toBeFalsy();
    expect(activate(kit, "u0", reef, { x: 2 }, [first, first], at)).toMatchObject({ ok: true });
    expect(kit.card(reef).counters.storage ?? 0).toBe(0);
    expect((kit.me.pool.U ?? 0) + (kit.me.pool.B ?? 0)).toBe(2);
  });

  it("„twice X“ bei Spielsteinen", () => {
    const kit = setup([ROCK, spell("Pests", "Destroy up to X target artifacts and/or enchantments. Create twice X 1/1 black and green Pest creature tokens with \"When this token dies, you gain 1 life.\"", "{X}{G}")]);
    const rock = kit.put("u1", "Rock");
    cast(kit, "Pests", { x: 2, targets: [rock, "", "", "", ""] });
    expect(count(kit, "u1", "Rock")).toBe(0);
    expect(count(kit, "u0", "Pest")).toBe(4);
  });

  it("ein geopfertes Treasure bezahlt nicht zugleich das Mana", () => {
    const kit = newGame([creature("Hireling", 3, 2, "{B}, Sacrifice X Treasures: Target creature gets -X/-X until end of turn."), GIANT, spell("Hoard", "Create two Treasure tokens.", "")]);
    const hireling = kit.put("u0", "Hireling");
    const giant = kit.put("u1", "Giant");
    cast(kit, "Hoard");
    const treasures = kit.me.battlefield.filter(id => kit.def(id).name === "Treasure");
    expect(activate(kit, "u0", hireling, { x: 2, targets: [giant], pay: treasures }).ok).toBeFalsy();
    expect(activate(kit, "u0", hireling, { x: 1, targets: [giant], pay: treasures.slice(0, 1) })).toMatchObject({ ok: true });
    expect(count(kit, "u0", "Treasure")).toBe(0);
    expect(kit.power(giant)).toBe(4);
  });

  it("X = 0 ohne Marken hinterlässt keinen kaputten Zähler", () => {
    const kit = setup([creature("Haruspex", 3, 3, "{T}, Remove X +1/+1 counters from Haruspex: Add X mana of any one color.")]);
    const id = kit.put("u0", "Haruspex");
    expect(activate(kit, "u0", id, { x: 0 })).toMatchObject({ ok: true });
    expect(kit.power(id)).toBe(3);
    expect(kit.card(id).counters).toEqual({});
  });

  it("Exhaust: jede dieser Fähigkeiten nur einmal", () => {
    const kit = setup([creature("Racer", 2, 2, "Exhaust — {G}: Put a +1/+1 counter on Racer.")]);
    const racer = kit.put("u0", "Racer");
    expect(activate(kit, "u0", racer)).toMatchObject({ ok: true });
    expect(kit.power(racer)).toBe(3);
    expect(seen(kit, "u0", racer).abilities[0].ok).toBe(false);
    expect(activate(kit, "u0", racer).ok).toBeFalsy();
  });
});

describe("Bibliothek, Friedhof, Rückkehr", () => {
  it("sucht in Bibliothek und Friedhof zugleich, mit Grenze X", () => {
    const kit = setup([BEAR, GIANT, spell("Finale", "Search your library and/or graveyard for a creature card with mana value X or less and put it onto the battlefield. If you search your library this way, shuffle. If X is 10 or more, creatures you control get +X/+X and gain haste until end of turn.", "{X}{G}")]);
    const bear = kit.put("u0", "Bear", "graveyard");
    let options = [];
    cast(kit, "Finale", { x: 2 }, [choice => {
      options = choice.options;
      return [bear];
    }]);
    expect(options).toContain(bear);
    expect(options.length).toBeGreaterThan(1);
    expect(kit.me.battlefield).toContain(bear);
    expect(kit.power(bear)).toBe(2);
  });

  it("„another target card from your graveyard“ findet nicht sich selbst", () => {
    const kit = setup([{ ...creature("Retriever", 1, 1, "When Retriever dies, return another target artifact card from your graveyard to your hand."), type: "Artifact Creature — Myr" }, ROCK, spell("Kill", "Destroy target creature.")]);
    const retriever = kit.put("u0", "Retriever");
    const rock = kit.put("u0", "Rock", "graveyard");
    let options = null;
    cast(kit, "Kill", { targets: [retriever] }, [choice => {
      options = choice.options;
      return [rock];
    }]);
    expect(options).not.toContain(retriever);
    expect(kit.me.hand).toContain(rock);
  });

  it("… und behält die Grenze beim Manawert", () => {
    const { triggers: [trigger] } = parse("When ~ dies, return another target creature card with mana value 3 or less from your graveyard to the battlefield.");
    expect(trigger.specs[0]).toMatchObject({ filter: { anyTypes: ["creature"], mvMax: 3 }, another: true });
  });

  it("Enduring: kommt als reine Verzauberung zurück und stirbt danach endgültig", () => {
    const kit = setup([{ ...creature("Enduring", 3, 3, "When Enduring dies, if it was a creature, return it to the battlefield under its owner's control. It's an enchantment."), type: "Enchantment Creature — Elk" }, spell("Kill", "Destroy target permanent.")]);
    const elk = kit.put("u0", "Enduring");
    cast(kit, "Kill", { targets: [elk] });
    expect(kit.me.battlefield).toContain(elk);
    expect(kit.def(elk).types.creature).toBeFalsy();
    expect(kit.def(elk).types.enchantment).toBeTruthy();
    cast(kit, "Kill", { targets: [elk] });
    expect(kit.me.graveyard).toContain(elk);
  });

  it("„You may cast that card this turn“ erlaubt genau diese Karte aus dem Friedhof", () => {
    const kit = setup([creature("Emry", 1, 2, "{T}: Choose target artifact card in your graveyard. You may cast that card this turn."), ROCK]);
    const emry = kit.put("u0", "Emry");
    const [rock, other] = [kit.put("u0", "Rock", "graveyard"), kit.put("u0", "Rock", "graveyard")];
    expect(activate(kit, "u0", emry, { targets: [rock] })).toMatchObject({ ok: true });
    expect(kit.act("u0", { type: "cast", id: other, targets: [] }).ok).toBeFalsy();
    kit.cast(rock);
    expect(kit.me.battlefield).toContain(rock);
  });

  it("„Each player may shuffle hand and graveyard …, each player who does draws seven“", () => {
    const kit = setup([BEAR, spell("Step", "Each player may shuffle their hand and graveyard into their library. Each player who does draws seven cards.")]);
    kit.put("u0", "Bear", "graveyard");
    kit.put("u1", "Bear", "graveyard");
    cast(kit, "Step", {}, Array(2).fill(choice => [choice.userId === "u0" ? "yes" : "no"]));
    expect(kit.me.hand).toHaveLength(7);
    expect(kit.foe.hand).toHaveLength(0);
    expect(count(kit, "u1", "Bear", "graveyard")).toBe(1);
  });
});

describe("Kampf und Dauerwirkungen", () => {
  it("„modified“: Marken, eigene Ausrüstung", () => {
    const kit = setup([BEAR, creature("Kodama", 3, 3, "Modified creatures you control have trample.\nWhenever a modified creature you control deals combat damage to a player, draw a card.")]);
    kit.put("u0", "Kodama");
    const [plain, grown] = [kit.put("u0", "Bear"), kit.put("u0", "Bear")];
    kit.card(grown).counters["+1/+1"] = 1;
    toCombat(kit);
    const hand = kit.me.hand.length;
    swing(kit, [plain, grown]);
    expect(kit.me.hand.length).toBe(hand + 1);
    expect(kit.foe.life).toBe(15);
  });

  it("„power greater than its base power“: einmal je Schadensereignis", () => {
    const kit = setup([BEAR, creature("Kutzil", 3, 3, "Whenever one or more creatures you control each with power greater than its base power deals combat damage to a player, draw a card.")]);
    const kutzil = kit.put("u0", "Kutzil");
    const [a, b] = [kit.put("u0", "Bear"), kit.put("u0", "Bear")];
    toCombat(kit);
    const hand = kit.me.hand.length;
    kit.card(a).counters["+1/+1"] = 1;
    kit.card(b).counters["+1/+1"] = 1;
    swing(kit, [kutzil, a, b]);
    expect(kit.me.hand.length).toBe(hand + 1);
  });

  it("Coat of Arms zählt gemeinsame Kreaturentypen für jede Kreatur", () => {
    const kit = setup([BEAR, GIANT, permanent("Coat", "Each creature gets +1/+1 for each other creature on the battlefield that shares at least one creature type with it.", "Artifact")]);
    const [a, b, giant] = [kit.put("u0", "Bear"), kit.put("u0", "Bear"), kit.put("u0", "Giant")];
    const foe = kit.put("u1", "Bear");
    kit.put("u0", "Coat");
    for (const id of [a, b, foe]) expect(kit.power(id)).toBe(4);
    expect(kit.power(giant)).toBe(5);
  });

  it("Thousand-Year Elixir: Fähigkeiten sofort, Angreifen nicht", () => {
    const tapper = creature("Tapper", 1, 1, "{T}: You gain 1 life.");
    const kit = setup([tapper, permanent("Elixir", "You may activate abilities of creatures you control as though those creatures had haste.", "Artifact")]);
    const id = kit.put("u0", "Tapper", "battlefield", { sick: true });
    expect(activate(kit, "u0", id).ok).toBeFalsy();
    kit.put("u0", "Elixir");
    expect(activate(kit, "u0", id)).toMatchObject({ ok: true });
    expect(kit.me.life).toBe(21);
  });

  it("„Lands you control enter untapped“ schlägt getapptes Eintreten", () => {
    const kit = setup([permanent("Explorer", "Lands you control enter untapped."), permanent("Guildgate", "Guildgate enters tapped.\n{T}: Add {G}.", "Land"), spell("Growth", "Search your library for a basic land card, put it onto the battlefield tapped, then shuffle.")]);
    kit.put("u0", "Explorer");
    const gate = kit.put("u0", "Guildgate", "hand");
    kit.act("u0", { type: "playLand", id: gate });
    kit.settle();
    expect(kit.card(gate).tapped).toBeFalsy();
    const before = new Set(kit.me.battlefield);
    cast(kit, "Growth", {}, [first]);
    const [land] = kit.me.battlefield.filter(id => !before.has(id));
    expect(kit.card(land).tapped).toBeFalsy();
  });

  it("„You gain hexproof until end of turn“ schützt den Spieler nur in diesem Zug", () => {
    const kit = setup([spell("Truce", "You and permanents you control gain hexproof until end of turn.", "{G}", "Instant"), spell("Shock", "Target player loses 2 life.", "{G}", "Instant")]);
    kit.lands("u1", 2);
    cast(kit, "Truce");
    const shock = kit.put("u1", "Shock", "hand");
    kit.act("u0", { type: "pass" });
    expect(kit.act("u1", { type: "cast", id: shock, targets: ["u0"] }).ok).toBeFalsy();
    kit.until(game => game.turn.active === "u1" && game.turn.phase === "main1" && game.priority === "u1" && game.stack.length === 0);
    expect(kit.act("u1", { type: "cast", id: shock, targets: ["u0"] })).toMatchObject({ ok: true });
  });

  it("„Those creatures gain flying until your next turn“ hält über den Gegnerzug", () => {
    const kit = setup([BEAR, spell("Rise", "Put a +1/+1 counter on each creature you control. Those creatures gain flying until your next turn.")]);
    const bear = kit.put("u0", "Bear");
    cast(kit, "Rise");
    const flies = () => seen(kit, "u0", bear).keywords?.some(word => /flying/i.test(word));
    expect(kit.power(bear)).toBe(3);
    expect(flies()).toBe(true);
    kit.until(game => game.turn.active === "u1" && game.turn.phase === "main1");
    expect(flies()).toBe(true);
    kit.until(game => game.turn.active === "u0" && game.turn.phase === "main1");
    expect(flies()).toBeFalsy();
  });
});

describe("Schutz in Schlüsselwortzeilen, Mana", () => {
  it("„Flying, protection from red“ wird getrennt gelesen", () => {
    expect(parse("Flying, protection from black and from red").protection).toEqual(["B", "R"]);
    expect(parse("Flying, first strike, lifelink, protection from Demons and from Dragons").protectFrom).toEqual([{ type: "demon" }, { type: "dragon" }]);
    expect(parse("Flying, protection from red").notes.join()).not.toContain("protection");
  });

  it("Schutz vor farbigen Zaubern gilt nicht für Fähigkeiten", () => {
    const kit = setup([creature("Titan", 15, 15, "Flying, protection from spells that are one or more colors, annihilator 6"), spell("Kill", "Destroy target creature."), creature("Archer", 1, 1, "{T}: Archer deals 1 damage to target creature.")]);
    const titan = kit.put("u1", "Titan");
    const archer = kit.put("u0", "Archer");
    const kill = kit.put("u0", "Kill", "hand");
    expect(kit.act("u0", { type: "cast", id: kill, targets: [titan] }).ok).toBeFalsy();
    expect(activate(kit, "u0", archer, { targets: [titan] })).toMatchObject({ ok: true });
  });

  it("Banding bleibt ehrlich als offen stehen", () => expect(parse("Flying; banding").notes).toContain("Banding"));

  it("Sunburst: Ladungsmarken auf Artefakten, +1/+1 auf Kreaturen", () => {
    expect(parse("Sunburst", "Artifact").enterCountersIf[0].kind).toBe("charge");
    expect(parse("Sunburst", "Artifact Creature — Construct").enterCountersIf[0].kind).toBe("+1/+1");
  });

  it("Manafähigkeiten benutzen den Stapel nicht", () => {
    const kit = setup([permanent("Lotus", "{T}, Sacrifice Lotus: Add three mana of any one color.", "Artifact")]);
    const lotus = kit.put("u0", "Lotus");
    const [ability] = seen(kit, "u0", lotus).abilities;
    expect(kit.act("u0", { type: "activate", id: lotus, index: ability.index })).toMatchObject({ ok: true });
    expect(kit.game.stack).toHaveLength(0);
    kit.settle([() => ["color:B"]]);
    expect(kit.me.pool.B).toBe(3);
  });

  it("„If ~ has a luck counter on it, instead add …“", () => {
    const parsed = parse("{T}: Add {C}. If ~ has a luck counter on it, instead add one mana of any color.", "Land");
    expect(parsed.manaAbilities).toHaveLength(2);
    expect(parsed.manaAbilities[0].cond).toEqual({ kind: "not", cond: parsed.manaAbilities[1].cond });
  });

  it("„at the beginning of each player's first main phase, that player adds {G}{G}“", () => {
    const kit = setup([permanent("Vineyard", "At the beginning of each player's first main phase, that player adds {G}{G}.")]);
    kit.put("u0", "Vineyard");
    kit.until(game => game.turn.active === "u1" && game.turn.phase === "main1" && game.stack.length === 0);
    expect(kit.foe.pool.G).toBe(2);
  });

  it("Culling Ritual: Mana je zerstörtem Permanent", () => {
    const kit = setup([BEAR, spell("Ritual", "Destroy each nonland permanent with mana value 2 or less. Add {B} or {G} for each permanent destroyed this way.")]);
    kit.put("u1", "Bear");
    kit.put("u1", "Bear");
    kit.put("u0", "Bear");
    cast(kit, "Ritual", {}, [first, first]);
    expect((kit.me.pool.B ?? 0) + (kit.me.pool.G ?? 0)).toBe(3);
  });
});

describe("Einzelkarten aus dem ersten Block", () => {
  it("Schaltet angreifende Spielsteine auf denselben Gegner", () => {
    const kit = setup([creature("Najeela", 3, 2, "Whenever Najeela attacks, create a 1/1 white Warrior creature token that's tapped and attacking.")]);
    const najeela = kit.put("u0", "Najeela");
    swing(kit, [najeela]);
    expect(count(kit, "u0", "Warrior")).toBe(1);
    expect(kit.foe.life).toBe(16);
  });

  it("„If it's …, it also gains …“ prüft das Ziel", () => {
    const text = "Target creature gets +1/+0 until end of turn. If it's a Bear, it also gains flying until end of turn.";
    for (const [name, flies] of [["Bear", true], ["Giant", false]]) {
      const kit = setup([BEAR, GIANT, spell("Rush", text)]);
      const id = kit.put("u0", name);
      cast(kit, "Rush", { targets: [id] });
      expect(Boolean(seen(kit, "u0", id).keywords?.some(word => /flying/i.test(word)))).toBe(flies);
    }
  });

  it("Zusätzliche Kampfphase mit Enttappen aller Kreaturen", () => {
    const kit = setup([BEAR, creature("Moraug", 6, 6, "Whenever Moraug attacks, untap all creatures you control. After this phase, there's an additional combat phase. This ability triggers only once each turn.")]);
    const moraug = kit.put("u0", "Moraug");
    toCombat(kit);
    kit.act("u0", { type: "declareAttackers", attackers: [{ id: moraug, target: "u1" }] });
    kit.until(game => game.turn.phase !== "attackers");
    kit.until(game => game.turn.phase === "attackers" && game.stack.length === 0);
    expect(kit.game.turn.active).toBe("u0");
    expect(kit.act("u0", { type: "declareAttackers", attackers: [{ id: moraug, target: "u1" }] })).toMatchObject({ ok: true });
  });
});

describe("Dritter Block: Einzelkarten", () => {
  it("Exilieren und zurückholen holt die Karte aus dem Exil", () => {
    const kit = setup([creature("Elf", 1, 1, "When ~ enters, draw a card."), spell("Blink", "Exile target creature you control, then return that card to the battlefield under its owner's control with a +1/+1 counter on it.")]);
    const elf = kit.put("u0", "Elf");
    cast(kit, "Blink", { targets: [elf] });
    expect(kit.me.battlefield).toContain(elf);
    expect(kit.card(elf).counters["+1/+1"]).toBe(1);
    expect(kit.me.exile).not.toContain(elf);
  });

  it("Zwei Ziele verschiedener Kartentypen verlassen das Spiel kurz", () => {
    const kit = setup([ROCK, BEAR, spell("Ghost", "Exile two target artifacts, creatures, and/or lands you control, then return those cards to the battlefield under your control.")]);
    const [rock, bear] = [kit.put("u0", "Rock"), kit.put("u0", "Bear")];
    kit.card(rock).counters.charge = 1;
    kit.card(bear).counters["+1/+1"] = 1;
    cast(kit, "Ghost", { targets: [rock, bear] });
    expect(kit.me.battlefield).toEqual(expect.arrayContaining([rock, bear]));
    expect(kit.card(rock).counters.charge ?? 0).toBe(0);
    expect(kit.card(bear).counters["+1/+1"] ?? 0).toBe(0);
  });

  it("„artifacts and/or enchantments“ sind Kartentypen, keine Untertypen", () => {
    const kit = setup([ROCK, permanent("Aura", "Creatures you control get +1/+1."), spell("Vigor", "Destroy up to two target artifacts and/or enchantments.")]);
    const ids = [kit.put("u1", "Rock"), kit.put("u1", "Aura")];
    cast(kit, "Vigor", { targets: ids });
    expect(kit.foe.graveyard).toEqual(expect.arrayContaining(ids));
  });

  it("Mischungen aus Typ und Untertyp treffen beides", () => {
    expect(parse("Destroy target creature, planeswalker, or Vehicle.", "Sorcery").spell.specs[0]).toMatchObject({ kind: "permanent", anyTypes: ["creature", "planeswalker"], orSubtype: "vehicle" });
    expect(parse("{T}: ~ deals 2 damage to target player or battle.").activated[0].specs[0].kind).toBe("playerOrBattle");
  });

  it("„Repeat the following process X times“", () => {
    const kit = setup([spell("Torment", "Repeat the following process X times. Each opponent loses 3 life unless that player sacrifices a nonland permanent of their choice or discards a card.", "{X}{G}")]);
    kit.foe.hand.splice(0);
    cast(kit, "Torment", { x: 3 });
    expect(kit.foe.life).toBe(11);
  });

  it("Oberste Karte des Gegners exilieren und wirken", () => {
    const kit = setup([BEAR, creature("Thief", 2, 2, "Whenever ~ deals combat damage to a player, exile the top card of that player's library. Until end of turn, you may cast that card.")]);
    const thief = kit.put("u0", "Thief");
    const bear = kit.put("u1", "Bear", "library");
    kit.foe.library.push(...kit.foe.library.splice(kit.foe.library.indexOf(bear), 1));
    swing(kit, [thief]);
    expect(kit.card(bear).playBy).toBe("u0");
    kit.cast(bear);
    expect(kit.me.battlefield).toContain(bear);
  });

  it("Mehrere Karten kostenlos wirken: jede für sich", () => {
    const kit = setup([BEAR, GIANT, creature("Storm", 3, 3, "Whenever ~ attacks, exile the top card of each player's library, then you may cast any number of spells from among those cards without paying their mana costs.")]);
    const storm = kit.put("u0", "Storm");
    toCombat(kit);
    const mine = kit.put("u0", "Bear", "library");
    const theirs = kit.put("u1", "Giant", "library");
    for (const [player, id] of [[kit.me, mine], [kit.foe, theirs]]) player.library.push(...player.library.splice(player.library.indexOf(id), 1));
    expect(kit.act("u0", { type: "declareAttackers", attackers: [{ id: storm, target: "u1" }] })).toMatchObject({ ok: true });
    kit.until(game => game.stack.length === 0 && Boolean(kit.card(theirs).freeCast));
    expect(kit.card(mine).freeCast).toBeTruthy();
    expect(kit.card(mine).freeCast.group).not.toBe(kit.card(theirs).freeCast.group);
  });

  it("„choose one that hasn't been chosen this turn“", () => {
    const kit = setup([BEAR, permanent("Monument", "Whenever a creature you control enters, choose one that hasn't been chosen this turn —\n• You gain 2 life.\n• Each opponent loses 3 life.", "Artifact")]);
    kit.put("u0", "Monument");
    const offered = [];
    const pick = choice => (offered.push(choice.options.length), choice.options.slice(0, 1));
    cast(kit, "Bear", {}, [pick, pick]);
    cast(kit, "Bear", {}, [pick, pick]);
    expect(kit.me.life).toBe(22);
    expect(kit.foe.life).toBe(17);
    cast(kit, "Bear", {}, [pick, pick]);
    expect([kit.me.life, kit.foe.life]).toEqual([22, 17]);
  });

  it("Die n-te Marke löst genau einmal aus", () => {
    const kit = setup([permanent("Clock", "{G}: Put an hour counter on ~.\nWhen the third hour counter is put on ~, you gain 5 life.", "Artifact")]);
    const clock = kit.put("u0", "Clock");
    for (let i = 0; i < 4; i += 1) activate(kit, "u0", clock);
    expect(kit.card(clock).counters.hour).toBe(4);
    expect(kit.me.life).toBe(25);
  });

  it("Wirken aus der Hand ohne Manakosten", () => {
    const kit = newGame([GIANT, permanent("All", "You may cast spells from your hand without paying their mana costs.")]);
    kit.put("u0", "All");
    const giant = kit.put("u0", "Giant", "hand");
    kit.cast(giant);
    expect(kit.me.battlefield).toContain(giant);
  });

  it("„counter that spell“, wenn kein Mana bezahlt wurde", () => {
    const kit = newGame([GIANT, permanent("All", "You may cast spells from your hand without paying their mana costs."), permanent("Bauble", "Whenever a player casts a spell, if no mana was spent to cast it, counter that spell.", "Artifact")]);
    kit.put("u0", "All");
    kit.put("u1", "Bauble");
    const giant = kit.put("u0", "Giant", "hand");
    kit.cast(giant);
    expect(kit.me.graveyard).toContain(giant);
  });

  it("Für jede exilierte Kreatur handelt ihr Beherrscher", () => {
    const kit = setup([BEAR, spell("Swine", "Exile X target creatures. For each creature exiled this way, its controller creates a 2/2 green Boar creature token.", "{X}{G}")]);
    const ids = [kit.put("u0", "Bear"), kit.put("u1", "Bear"), kit.put("u1", "Bear")];
    cast(kit, "Swine", { x: 3, targets: [...ids, "", ""] });
    expect([count(kit, "u0", "Boar"), count(kit, "u1", "Boar")]).toEqual([1, 2]);
  });

  it("Beliebig viele Karten tappen: X ist ihre Zahl", () => {
    const kit = setup([creature("Myr", 1, 1), creature("Sphere", 4, 7, "Whenever ~ attacks, you may tap X untapped Myr you control. If you do, ~ gets +X/+0 until end of turn and deals X damage to the player or planeswalker it's attacking.")]);
    const sphere = kit.put("u0", "Sphere");
    kit.put("u0", "Myr");
    kit.put("u0", "Myr");
    swing(kit, [sphere], [choice => choice.options]);
    expect(kit.foe.life).toBe(20 - 6 - 2);
  });

  it("Je Kartentyp bleibt ein Permanent, der Rest wird geopfert", () => {
    const kit = setup([BEAR, ROCK, spell("Edict", "Each opponent chooses a permanent they control of each permanent type and sacrifices the rest.")]);
    for (const name of ["Bear", "Bear", "Rock", "Rock"]) kit.put("u1", name);
    cast(kit, "Edict", {}, [first, first]);
    expect([count(kit, "u1", "Bear"), count(kit, "u1", "Rock")]).toEqual([1, 1]);
  });

  it("Geteilte Bedingungen: jede verlassende Kreaturenkarte zählt", () => {
    const kit = setup([BEAR, creature("Konrad", 5, 4, "Whenever another creature dies, or a creature card is put into a graveyard from anywhere other than the battlefield, or a creature card leaves your graveyard, ~ deals 1 damage to each opponent."), spell("Filler", "You gain 1 life."), spell("Clean", "Exile all cards from target player's graveyard.")]);
    kit.put("u0", "Konrad");
    for (let i = 0; i < 2; i += 1) kit.put("u0", "Bear", "graveyard");
    cast(kit, "Filler");
    const before = kit.foe.life;
    cast(kit, "Clean", { targets: ["u0"] });
    expect(kit.foe.life).toBe(before - 2);
  });

  it("Gruppe des vorigen Satzes erhält Fähigkeiten", () => {
    const kit = setup([BEAR, spell("Retreat", "Put a +1/+1 counter on each creature you control. Those creatures gain vigilance until end of turn.")]);
    const bears = [kit.put("u0", "Bear"), kit.put("u0", "Bear")];
    cast(kit, "Retreat");
    for (const id of bears) expect(seen(kit, "u0", id)).toMatchObject({ power: 3, keywords: expect.arrayContaining(["vigilance"]) });
  });
});
