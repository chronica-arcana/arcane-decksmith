/** Kartenpaket 10: die nächsten beliebten Einzelkarten – X/X-Spielsteine, Hälften, Karten aus der Hand, Marker umziehen, Ward mit Kosten, Cycling mit X. */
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
const last = kit => kit.me.battlefield.at(-1);
const size = (kit, id) => [kit.def(id).power, kit.def(id).toughness];
const zombies = (kit, name, uid = "u0") => kit.game.players[uid].battlefield.filter(id => kit.def(id).name === name);
const top = (kit, uid, name) => {
  const id = kit.put(uid, name, "hand");
  kit.game.players[uid].hand.pop();
  kit.game.players[uid].library.push(id);
  return id;
};

describe("X/X-Spielsteine", () => {
  it("Größe nach einer gezählten Menge", () => {
    const kit = setup([spell("Tumble", "Create an X/X green Elemental creature token with trample, where X is the greatest power among creatures you control."), GIANT]);
    kit.put("u0", "Giant");
    cast(kit, "Tumble");
    const [token] = zombies(kit, "Elemental");
    expect(size(kit, token)).toEqual([5, 5]);
    expect(kit.def(token).keywords).toContain("trample");
  });

  it("X Spielsteine der Größe X aus dem bezahlten X", () => {
    const kit = setup([spell("Genesis", "Create X X/X green Ooze creature tokens.", "{X}{G}")]);
    cast(kit, "Genesis", { x: 3 });
    expect(zombies(kit, "Ooze").map(id => size(kit, id))).toEqual([[3, 3], [3, 3], [3, 3]]);
  });

  it("Verdoppler gelten auch hier", () => {
    const kit = setup([spell("Slime", "Create an X/X green Ooze creature token.", "{X}{G}"), permanent("Doubler", "If an effect would create one or more tokens under your control, it creates twice that many of those tokens instead.")]);
    kit.put("u0", "Doubler");
    cast(kit, "Slime", { x: 2 });
    expect(zombies(kit, "Ooze")).toHaveLength(2);
  });

  it("Shark Typhoon: Manawert des Zaubers und Cycling mit X", () => {
    const kit = setup([permanent("Typhoon", "Whenever you cast a noncreature spell, create an X/X blue Shark creature token with flying, where X is that spell's mana value.\nCycling {X}{1}{G}\nWhen you cycle this card, create an X/X blue Shark creature token with flying."), { name: "Big", type: "Sorcery", cost: "{4}", mv: 4, text: "You gain 1 life." }]);
    kit.put("u0", "Typhoon");
    cast(kit, "Big");
    expect(zombies(kit, "Shark").map(id => size(kit, id))).toEqual([[4, 4]]);
    const hand = kit.put("u0", "Typhoon", "hand");
    const cards = kit.me.hand.length;
    expect(kit.act("u0", { type: "cycle", id: hand })).toMatchObject({ ok: true });
    expect(kit.game.choice.options).toEqual(["2", "1", "0"]); // 4 Länder frei, {1}{G} fest
    expect(kit.me.hand).toContain(hand);
    kit.settle([() => ["2"]]);
    expect(zombies(kit, "Shark").map(id => size(kit, id))).toEqual([[4, 4], [2, 2]]);
    expect(kit.me.graveyard).toContain(hand);
    expect(kit.me.hand).toHaveLength(cards); // abgeworfen und eine gezogen
    expect(kit.me.battlefield.filter(id => kit.def(id).types.land && !kit.card(id).tapped)).toHaveLength(0);
  });

  it("Skyclave Apparition: der Besitzer der exilierten Karte bekommt den Spielstein", () => {
    const kit = setup([creature("Apparition", 2, 2, "When this creature enters, exile up to one target nonland, nontoken permanent you don't control with mana value 4 or less.\nWhen this creature leaves the battlefield, the exiled card's owner creates an X/X blue Illusion creature token, where X is the mana value of the exiled card."), creature("Prey", 1, 1, "", { mv: 3 }), spell("Kill", "Destroy target creature.")]);
    const prey = kit.put("u1", "Prey");
    const id = cast(kit, "Apparition", {}, [() => [prey]]);
    expect(kit.foe.exile).toContain(prey);
    cast(kit, "Kill", { targets: [id] });
    expect(zombies(kit, "Illusion", "u1").map(token => size(kit, token))).toEqual([[3, 3]]);
    expect(zombies(kit, "Illusion")).toHaveLength(0);
  });

  it("benannte, angreifende Spielsteine und „for each“", () => {
    const [boulder] = parse("Whenever you attack, create a 2/1 colorless Construct artifact creature token with flying named Ballistic Boulder that's tapped and attacking.").triggers[0].effects;
    expect(boulder).toMatchObject({ named: "Ballistic Boulder", tapped: true, attacking: true });
    const kit = setup([spell("Migration", "Create a 1/1 blue Bird creature token with flying for each basic land type among lands you control.")]);
    cast(kit, "Migration");
    expect(zombies(kit, "Bird")).toHaveLength(1);
  });

  it("Decayed: greift an, wird am Ende des Kampfes geopfert, kann nicht blocken", () => {
    const kit = setup([permanent("Jadar", "At the beginning of your end step, if you control no creatures with decayed, create a 2/2 black Zombie creature token with decayed.")]);
    kit.put("u0", "Jadar");
    kit.until(game => game.turn.active === "u1");
    const [zombie] = zombies(kit, "Zombie");
    expect(zombie).toBeDefined();
    kit.until(game => game.turn.active === "u0" && game.turn.phase === "attackers" && game.stack.length === 0);
    swing(kit, [zombie]);
    expect(kit.foe.life).toBe(18);
    expect(zombies(kit, "Zombie")).toHaveLength(0);
    kit.until(game => game.turn.active === "u1");
    expect(zombies(kit, "Zombie")).toHaveLength(1);
  });
});

describe("Hälften", () => {
  it("Bibliothek, Leben und Ziehen, auf- und abgerundet", () => {
    const kit = setup([spell("Trauma", "Target player mills half their library, rounded down."), spell("Abyss", "Target player draws cards equal to half the number of cards in their library and loses half their life. Round up each time.")]);
    kit.foe.life = 15;
    const before = kit.foe.library.length;
    cast(kit, "Trauma", { targets: ["u1"] });
    expect(kit.foe.graveyard).toHaveLength(Math.floor(before / 2));
    const left = kit.foe.library.length;
    cast(kit, "Abyss", { targets: ["u1"] });
    expect(kit.foe.hand).toHaveLength(Math.ceil(left / 2));
    expect(kit.foe.life).toBe(7);
  });

  it("„that player loses half their life“ trifft den Geschädigten, nicht dich", () => {
    const kit = setup([creature("Virtus", 1, 1, "Whenever Virtus deals combat damage to a player, that player loses half their life, rounded up.")]);
    const id = kit.put("u0", "Virtus");
    swing(kit, [id]);
    expect(kit.foe.life).toBe(9);
    expect(kit.me.life).toBe(20);
  });

  it("„You gain life equal to the life lost this way“", () => {
    const kit = setup([creature("Shard", 4, 4, "When this creature enters, if you cast it, target opponent loses half their life, rounded up. You gain life equal to the life lost this way.")]);
    cast(kit, "Shard", {}, [() => ["u1"]]);
    expect(kit.foe.life).toBe(10);
    expect(kit.me.life).toBe(30);
  });
});

describe("Karten aus der Hand aufs Schlachtfeld", () => {
  it("Aether Vial: nur genau der passende Manawert", () => {
    const kit = setup([permanent("Vial", "{T}: You may put a creature card with mana value equal to the number of charge counters on this artifact from your hand onto the battlefield.", "Artifact"), BEAR, creature("Small", 1, 1, "", { mv: 1 })]);
    const vial = kit.put("u0", "Vial");
    kit.card(vial).counters.charge = 2;
    const [bear, small] = [kit.put("u0", "Bear", "hand"), kit.put("u0", "Small", "hand")];
    let options;
    activate(kit, "u0", vial, {}, [() => ["yes"], choice => { options = choice.options; return [bear]; }]);
    expect(options).toEqual([bear]);
    expect(kit.me.battlefield).toContain(bear);
    expect(kit.me.hand).toEqual([small]);
  });

  it("Kaalia: getappt und angreifend gegen denselben Gegner", () => {
    const kit = setup([creature("Kaalia", 2, 2, "Flying\nWhenever Kaalia attacks an opponent, you may put an Angel, Demon, or Dragon creature card from your hand onto the battlefield tapped and attacking that opponent."), { ...GIANT, name: "Wyrm", type: "Creature — Dragon" }, BEAR]);
    const kaalia = kit.put("u0", "Kaalia");
    const wyrm = kit.put("u0", "Wyrm", "hand");
    kit.put("u0", "Bear", "hand");
    swing(kit, [kaalia], [() => ["yes"], () => [wyrm]]);
    expect(kit.card(wyrm).tapped).toBe(true);
    expect(kit.foe.life).toBe(13);
    expect(count(kit, "u0", "Bear", "hand")).toBe(1);
  });

  it("Kodama: gleich viel oder weniger, aber nicht in einer Kette mit sich selbst", () => {
    const kit = setup([creature("Kodama", 6, 6, "Whenever another permanent you control enters, if it wasn't put onto the battlefield with this ability, you may put a permanent card with equal or lesser mana value from your hand onto the battlefield."), BEAR, creature("Small", 1, 1, "", { mv: 1 }), GIANT]);
    kit.put("u0", "Kodama");
    const [a, b] = [kit.put("u0", "Small", "hand"), kit.put("u0", "Small", "hand")];
    cast(kit, "Bear", {}, [() => [a]]);
    expect(kit.me.battlefield).toContain(a);
    expect(kit.me.hand).toEqual([b]);
  });

  it("Talon Gates: Fähigkeit aus der Hand", () => {
    const kit = setup([{ name: "Gates", type: "Land", text: "{4}: Put this card from your hand onto the battlefield." }]);
    const id = kit.put("u0", "Gates", "hand");
    activate(kit, "u0", id);
    expect(kit.me.battlefield).toContain(id);
    expect(kit.me.hand).toHaveLength(0);
  });

  it("Spelunking: Leben nur für eine Höhle", () => {
    for (const [type, life] of [["Land — Cave", 24], ["Land", 20]]) {
      const kit = setup([permanent("Spelunk", "When this enchantment enters, draw a card, then you may put a land card from your hand onto the battlefield. If you put a Cave onto the battlefield this way, you gain 4 life."), { name: "Hole", type }, { name: "Filler", type: "Sorcery", cost: "{G}", text: "You gain 1 life." }]);
      top(kit, "u0", "Filler");
      const hole = kit.put("u0", "Hole", "hand");
      cast(kit, "Spelunk", {}, [() => ["yes"], () => [hole]]);
      expect(kit.me.battlefield).toContain(hole);
      expect(kit.me.life).toBe(life);
    }
  });
});

describe("Marker ziehen um", () => {
  const OZOLITH = permanent("Ozolith", "Whenever a creature you control leaves the battlefield, if it had counters on it, put those counters on ~.\nAt the beginning of combat on your turn, if ~ has counters on it, you may move all counters from ~ onto target creature.", "Artifact");
  it("The Ozolith nimmt alle Marker und gibt sie weiter, ohne sie zu verdoppeln", () => {
    const kit = setup([OZOLITH, BEAR, spell("Kill", "Destroy target creature.")]);
    const ozolith = kit.put("u0", "Ozolith");
    const [a, b] = [kit.put("u0", "Bear"), kit.put("u0", "Bear")];
    Object.assign(kit.card(a).counters, { "+1/+1": 2, flying: 1 });
    cast(kit, "Kill", { targets: [a] });
    expect(kit.card(ozolith).counters).toMatchObject({ "+1/+1": 2, flying: 1 });
    kit.until(game => game.turn.phase === "attackers" && game.stack.length === 0 && !game.choice, [() => [b], () => ["yes"]]);
    expect(kit.card(b).counters).toMatchObject({ "+1/+1": 2, flying: 1 });
    expect(Object.values(kit.card(ozolith).counters).some(n => n > 0)).toBe(false);
  });

  it("auch wenn die Kreatur auf die Hand zurückkehrt; ohne Marker geschieht nichts", () => {
    const kit = setup([OZOLITH, BEAR, spell("Bounce", "Return target creature to its owner's hand.")]);
    const ozolith = kit.put("u0", "Ozolith");
    const [a, b] = [kit.put("u0", "Bear"), kit.put("u0", "Bear")];
    kit.card(a).counters["+1/+1"] = 3;
    cast(kit, "Bounce", { targets: [b] });
    expect(kit.card(ozolith).counters["+1/+1"] ?? 0).toBe(0);
    cast(kit, "Bounce", { targets: [a] });
    expect(kit.card(ozolith).counters["+1/+1"]).toBe(3);
  });

  it("Host of the Hereafter: die Marker der gestorbenen Kreatur, nicht die eigenen", () => {
    const kit = setup([creature("Host", 2, 2, "Whenever this creature or another creature you control dies, if it had counters on it, put its counters on up to one target creature you control."), BEAR, spell("Kill", "Destroy target creature.")]);
    const host = kit.put("u0", "Host");
    kit.card(host).counters["+1/+1"] = 5;
    const [a, b] = [kit.put("u0", "Bear"), kit.put("u0", "Bear")];
    kit.card(a).counters["+1/+1"] = 1;
    cast(kit, "Kill", { targets: [a] }, [() => [b]]);
    expect(kit.card(b).counters["+1/+1"]).toBe(1);
    expect(kit.card(host).counters["+1/+1"]).toBe(5);
  });

  it("„put that many … counters on ~“ zählt den Schaden", () => {
    const kit = setup([creature("Regent", 4, 4, "Whenever this creature deals combat damage to a player, put that many growth counters on it.")]);
    const id = kit.put("u0", "Regent");
    swing(kit, [id]);
    expect(kit.card(id).counters.growth).toBe(4);
  });
});

describe("Ward mit anderen Kosten", () => {
  const RIPPER = creature("Ripper", 6, 5, "Flying\nWard—Sacrifice a creature.");
  const BOLT = spell("Bolt", "Destroy target creature.", "{G}", "Instant");
  it("wer nicht zahlen kann oder will, verliert den Zauber", () => {
    const kit = setup([RIPPER, BOLT, BEAR]);
    const ripper = kit.put("u1", "Ripper");
    cast(kit, "Bolt", { targets: [ripper] });
    expect(kit.foe.battlefield).toContain(ripper);
    expect(count(kit, "u0", "Bolt", "graveyard")).toBe(1);
  });

  it("wer opfert, trifft", () => {
    const kit = setup([RIPPER, BOLT, BEAR]);
    const ripper = kit.put("u1", "Ripper");
    const bear = kit.put("u0", "Bear");
    cast(kit, "Bolt", { targets: [ripper] }, [choice => [choice.options.find(option => option !== "no" && option !== "none")], () => [bear]]);
    expect(kit.me.graveyard).toContain(bear);
    expect(kit.foe.graveyard).toContain(ripper);
  });

  it("eigene Zauber lösen Ward nicht aus", () => {
    const kit = setup([RIPPER, BOLT]);
    const ripper = kit.put("u0", "Ripper");
    cast(kit, "Bolt", { targets: [ripper] });
    expect(kit.me.graveyard).toContain(ripper);
  });
});

describe("Verwandelnde Auren und Ausrüstung", () => {
  it("Darksteel Mutation: 0/1 Insekt, unzerstörbar, ohne eigene Fähigkeiten", () => {
    const kit = setup([permanent("Mutation", "Enchant creature\nEnchanted creature is an Insect artifact creature with base power and toughness 0/1 and has indestructible, and it loses all other abilities, card types, and creature types.", "Enchantment — Aura"), creature("Flyer", 5, 5, "Flying"), spell("Kill", "Destroy target creature.")]);
    const flyer = kit.put("u1", "Flyer");
    cast(kit, "Mutation", { targets: [flyer] });
    expect(size(kit, flyer)).toEqual([0, 1]);
    expect(kit.def(flyer).keywords).not.toContain("flying");
    expect(kit.def(flyer).types.artifact).toBe(true);
    cast(kit, "Kill", { targets: [flyer] });
    expect(kit.foe.battlefield).toContain(flyer);
  });

  it("Imprisoned in the Moon: ein farbloses Land, das {C} gibt", () => {
    const kit = setup([permanent("Moon", "Enchant creature, land, or planeswalker\nEnchanted permanent is a colorless land with \"{T}: Add {C}\" and loses all other card types and abilities.", "Enchantment — Aura"), GIANT]);
    const giant = kit.put("u1", "Giant");
    cast(kit, "Moon", { targets: [giant] });
    expect(kit.def(giant).types.creature).toBe(false);
    expect(kit.def(giant).types.land).toBe(true);
  });

  it("„and is a Knight in addition to its other types“ gilt wirklich", () => {
    const kit = setup([permanent("Sword", "Equipped creature gets +2/+0, has vigilance, and is a Knight in addition to its other types.\nEquip {1}", "Artifact — Equipment"), BEAR]);
    const [sword, bear] = [kit.put("u0", "Sword"), kit.put("u0", "Bear")];
    activate(kit, "u0", sword, { targets: [bear] });
    expect(kit.power(bear)).toBe(4);
    expect(kit.def(bear).typeLine).toBe("Creature — Bear Knight");
  });

  it("„Other creatures you control have hexproof“ schützt die anderen, nicht die Quelle", () => {
    const kit = setup([creature("Shalai", 3, 4, "You, planeswalkers you control, and other creatures you control have hexproof."), BEAR, spell("Kill", "Destroy target creature.")]);
    const [shalai, bear] = [kit.put("u1", "Shalai"), kit.put("u1", "Bear")];
    const kill = kit.put("u0", "Kill", "hand");
    expect(kit.act("u0", { type: "cast", id: kill, targets: [bear] })).toMatchObject({ ok: false });
    kit.cast(kill, { targets: [shalai] });
    expect(kit.foe.graveyard).toContain(shalai);
  });
});

describe("Verdeckt exiliert und später zurück", () => {
  it("Necropotence: Karte verdeckt ins Exil, im Endsegment auf die Hand, Ziehsegment entfällt", () => {
    const kit = setup([permanent("Necro", "Skip your draw step.\nWhenever you discard a card, exile that card from your graveyard.\nPay 1 life: Exile the top card of your library face down. Put that card into your hand at the beginning of your next end step."), BEAR]);
    const necro = kit.put("u0", "Necro");
    const bear = top(kit, "u0", "Bear");
    activate(kit, "u0", necro);
    expect(kit.me.life).toBe(19);
    expect(kit.me.exile).toEqual([bear]);
    expect(JSON.stringify(gameView(kit.game, "u1"))).not.toContain("\"Bear\"");
    kit.until(game => game.turn.active === "u1");
    expect(kit.me.hand).toEqual([bear]);
    expect(kit.me.exile).toHaveLength(0);
  });

  it("Nezahal: ins Exil und getappt zurück", () => {
    const kit = setup([creature("Nezahal", 7, 7, "You have no maximum hand size.\nDiscard three cards: Exile ~. Return it to the battlefield tapped under its owner's control at the beginning of the next end step."), BEAR]);
    const id = kit.put("u0", "Nezahal");
    const hand = [1, 2, 3].map(() => kit.put("u0", "Bear", "hand"));
    expect(activate(kit, "u0", id, { pay: hand })).toMatchObject({ ok: true });
    expect(kit.me.exile).toContain(id);
    expect(kit.me.hand).toHaveLength(0);
    kit.until(game => game.turn.active === "u1");
    expect(kit.me.battlefield).toContain(id);
  });

  it("„no maximum hand size for the rest of the game“", () => {
    const kit = setup([spell("Finale", "Draw X cards. If X is 10 or more, instead shuffle your graveyard into your library, draw X cards, untap up to five lands, and you have no maximum hand size for the rest of the game.\nExile ~.", "{X}{G}")]);
    kit.lands("u0", 4);
    const id = cast(kit, "Finale", { x: 10 });
    expect(kit.me.hand).toHaveLength(10);
    expect(kit.me.exile).toContain(id);
    kit.until(game => game.turn.active === "u1");
    expect(kit.me.hand).toHaveLength(10);
  });
});

describe("Sammeln, opfern, suchen", () => {
  it("Scapeshift: so viele Länder, wie geopfert wurden", () => {
    const kit = setup([spell("Shift", "Sacrifice any number of lands. Search your library for up to that many land cards, put them onto the battlefield tapped, then shuffle.")]);
    const forests = kit.me.battlefield.slice(0, 3);
    cast(kit, "Shift", {}, [() => forests, choice => choice.options.slice(0, choice.max)]);
    expect(kit.me.graveyard.filter(id => forests.includes(id))).toHaveLength(3);
    expect(count(kit, "u0", "Forest")).toBe(8);
  });

  it("The Earth King: so viele Länder, wie starke Kreaturen angreifen", () => {
    const kit = setup([permanent("King", "Whenever one or more creatures you control with power 4 or greater attack, search your library for up to that many basic land cards, put them onto the battlefield tapped, then shuffle."), GIANT, BEAR]);
    kit.put("u0", "King");
    const team = [kit.put("u0", "Giant"), kit.put("u0", "Giant"), kit.put("u0", "Bear")];
    swing(kit, team, [choice => choice.options.slice(0, choice.max)]);
    expect(count(kit, "u0", "Forest")).toBe(10);
  });

  it("Soul Shatter: nur die Kreatur mit dem größten Manawert", () => {
    const kit = setup([spell("Shatter", "Each opponent sacrifices a creature or planeswalker with the greatest mana value among creatures and planeswalkers they control."), BEAR, creature("Titan", 6, 6, "", { mv: 6 })]);
    kit.put("u1", "Bear");
    const titan = kit.put("u1", "Titan");
    cast(kit, "Shatter");
    expect(kit.foe.graveyard).toEqual([titan]);
  });

  it("Mount Doom: bis zu zwei bleiben, der Rest wird zerstört", () => {
    const kit = setup([permanent("Doom", "{T}: Choose up to two creatures, then destroy the rest.", "Land"), BEAR]);
    const [a, b, c] = [kit.put("u0", "Bear"), kit.put("u1", "Bear"), kit.put("u1", "Bear")];
    activate(kit, "u0", kit.put("u0", "Doom"), {}, [() => [a, b]]);
    expect(kit.me.battlefield).toContain(a);
    expect(kit.foe.battlefield).toContain(b);
    expect(kit.foe.graveyard).toContain(c);
  });

  it("Endurance: der ganze Friedhof unter die Bibliothek", () => {
    const kit = setup([spell("Under", "Up to one target player puts all the cards from their graveyard on the bottom of their library in a random order."), BEAR]);
    const dead = [kit.put("u1", "Bear", "graveyard"), kit.put("u1", "Bear", "graveyard")];
    cast(kit, "Under", { targets: ["u1"] });
    expect(kit.foe.graveyard).toHaveLength(0);
    expect(kit.foe.library.slice(0, 2).sort()).toEqual([...dead].sort());
  });

  it("„a Hero or enchantment card“ passt auf jede Seite einzeln", () => {
    const [, may] = parse("{T}: Mill four cards. You may put a Hero or enchantment card from among those cards into your hand.").activated[0].effects;
    expect(may.effects[0].filter).toEqual({ anyOf: [{ subtypes: ["hero"] }, { anyTypes: ["enchantment"] }] });
  });
});

describe("Auslöser", () => {
  it("Waste Not: je nach Art der abgeworfenen Karte", () => {
    const kit = setup([permanent("Waste", "Whenever an opponent discards a creature card, create a 2/2 black Zombie creature token.\nWhenever an opponent discards a land card, add {B}{B}.\nWhenever an opponent discards a noncreature, nonland card, draw a card."), BEAR, ROCK, spell("Rip", "Target player discards two cards.")]);
    kit.put("u0", "Waste");
    kit.put("u1", "Bear", "hand");
    kit.put("u1", "Rock", "hand");
    cast(kit, "Rip", { targets: ["u1"] }, [choice => choice.options.slice(0, 2)]);
    expect(zombies(kit, "Zombie")).toHaveLength(1);
    expect(kit.me.hand).toHaveLength(1);
    expect(kit.me.pool?.B ?? 0).toBe(0);
  });

  it("City of Traitors: erst ein anderes gespieltes Land kostet sie", () => {
    const kit = setup([{ name: "City", type: "Land", text: "When you play another land, sacrifice this land.\n{T}: Add {C}{C}." }]);
    const city = kit.put("u0", "City", "hand");
    expect(kit.act("u0", { type: "playLand", id: city })).toMatchObject({ ok: true });
    kit.settle();
    expect(kit.me.battlefield).toContain(city);
    kit.until(game => game.turn.active === "u0" && game.turn.number > 1 && game.turn.phase === "main1");
    const forest = kit.put("u0", "Forest", "hand");
    kit.act("u0", { type: "playLand", id: forest });
    kit.settle();
    expect(kit.me.graveyard).toContain(city);
  });

  it("„another permanent you control enters“ löst auch bei Nichtkreaturen aus", () => {
    const kit = setup([permanent("Watch", "Whenever another permanent you control enters, you gain 1 life."), ROCK]);
    kit.put("u0", "Watch");
    cast(kit, "Rock");
    expect(kit.me.life).toBe(21);
  });

  it("Pollywog Prodigy: nur billigere Nichtkreaturzauber als die eigene Stärke", () => {
    for (const [mv, drawn] of [[1, 1], [2, 0]]) {
      const kit = setup([creature("Frog", 2, 2, "Whenever an opponent casts a noncreature spell with mana value less than this creature's power, draw a card."), { name: "Gain", type: "Sorcery", cost: "{G}", mv, text: "You gain 1 life." }]);
      kit.put("u1", "Frog");
      cast(kit, "Gain");
      expect(kit.foe.hand).toHaveLength(drawn);
    }
  });

  it("Keeper of the Accord: nur wenn der Gegner mehr hat", () => {
    for (const more of [true, false]) {
      const kit = setup([creature("Keeper", 3, 4, "At the beginning of each opponent's end step, if that player controls more creatures than you, create a 1/1 white Soldier creature token."), BEAR]);
      kit.put("u1", "Keeper");
      kit.put("u0", "Bear");
      if (more) kit.put("u0", "Bear");
      kit.until(game => game.turn.active === "u1");
      expect(zombies(kit, "Soldier", "u1")).toHaveLength(more ? 1 : 0);
    }
  });

  it("Mangara: zwei Angreifer auf dich, eine Karte", () => {
    for (const [n, drawn] of [[2, 1], [1, 0]]) {
      const kit = setup([creature("Mangara", 2, 4, "Whenever an opponent attacks with creatures, if two or more of those creatures are attacking you and/or planeswalkers you control, draw a card."), BEAR]);
      kit.put("u1", "Mangara");
      const team = Array.from({ length: n }, () => kit.put("u0", "Bear"));
      swing(kit, team);
      expect(kit.foe.hand).toHaveLength(drawn);
    }
  });

  it("Well of Lost Dreams: höchstens so viel, wie Leben erhalten wurde", () => {
    const kit = setup([permanent("Well", "Whenever you gain life, you may pay {X}, where X is less than or equal to the amount of life you gained. If you do, draw X cards.", "Artifact"), spell("Heal", "You gain 3 life.")]);
    kit.put("u0", "Well");
    let options;
    cast(kit, "Heal", {}, [choice => { options = choice.options; return ["2"]; }]);
    expect(options).toEqual(["3", "2", "1", "0"]);
    expect(kit.me.hand).toHaveLength(2);
  });

  it("Springheart Nantuko: Kopie, sonst ein Insekt", () => {
    const text = "Enchant creature\nEnchanted creature gets +1/+1.\nWhenever a land you control enters, you may pay {1}{G} if this permanent is attached to a creature you control. If you do, create a token that's a copy of that creature. If you didn't create a token this way, create a 1/1 green Insect creature token.";
    for (const pays of [true, false]) {
      const kit = setup([permanent("Heart", text, "Enchantment — Aura"), GIANT]);
      const giant = kit.put("u0", "Giant");
      cast(kit, "Heart", { targets: [giant] });
      const forest = kit.put("u0", "Forest", "hand");
      kit.act("u0", { type: "playLand", id: forest });
      kit.settle([() => [pays ? "yes" : "no"]]);
      expect(count(kit, "u0", "Giant")).toBe(pays ? 2 : 1);
      expect(count(kit, "u0", "Insect")).toBe(pays ? 0 : 1);
    }
  });
});

describe("Weitere Handlungen", () => {
  it("„Exile ~.“ am Ende eines Zaubers: ins Exil statt in den Friedhof, auch nach einer Auswahl", () => {
    const kit = setup([spell("Recall", "Return target card from your graveyard to your hand. Exile ~."), spell("Wish", "Search your library for a creature card, reveal it, put it into your hand, then shuffle. Exile ~."), BEAR]);
    const bear = kit.put("u0", "Bear", "graveyard");
    const recall = cast(kit, "Recall", { targets: [bear] });
    const wish = cast(kit, "Wish");
    expect(kit.me.exile.sort()).toEqual([recall, wish].sort());
    expect(kit.me.graveyard).toHaveLength(0);
    expect(kit.me.hand).toHaveLength(2);
  });

  it("Twinflame: Kopien mit Eile, die im Endsegment ins Exil gehen", () => {
    const kit = setup([spell("Twin", "Choose any number of target creatures you control. For each of them, create a token that's a copy of that creature, except it has haste. Exile those tokens at the beginning of the next end step."), BEAR, GIANT]);
    const [bear, giant] = [kit.put("u0", "Bear"), kit.put("u0", "Giant")];
    cast(kit, "Twin", { targets: [bear, giant, ...Array(8).fill("")] });
    expect(count(kit, "u0", "Bear")).toBe(2);
    expect(count(kit, "u0", "Giant")).toBe(2);
    expect(kit.def(last(kit)).keywords.includes("haste") || (kit.card(last(kit)).tk ?? []).includes("haste")).toBe(true);
    kit.until(game => game.turn.active === "u1");
    expect(count(kit, "u0", "Bear")).toBe(1);
    expect(count(kit, "u0", "Giant")).toBe(1);
  });

  it("Connive X: ziehen, abwerfen, je Nichtland ein Marker", () => {
    const kit = setup([spell("Scheme", "Target creature you control connives X, where X is the number of creatures you control."), BEAR, ROCK]);
    const [a] = [kit.put("u0", "Bear"), kit.put("u0", "Bear")];
    const rock = kit.put("u0", "Rock", "hand");
    top(kit, "u0", "Forest");
    const forest = top(kit, "u0", "Forest");
    cast(kit, "Scheme", { targets: [a] }, [() => [rock, forest]]);
    expect(kit.card(a).counters["+1/+1"]).toBe(1);
    expect(kit.me.graveyard).toEqual(expect.arrayContaining([rock, forest]));
  });

  it("Siren Stormtamer: nur Zauber, die dich oder deine Kreaturen treffen", () => {
    const kit = setup([creature("Siren", 1, 1, "Flying\n{G}, Sacrifice this creature: Counter target spell or ability that targets you or a creature you control."), BEAR, spell("Bolt", "Destroy target creature.", "{G}", "Instant")]);
    kit.lands("u1", 1);
    const siren = kit.put("u1", "Siren");
    const [mine, theirs] = [kit.put("u0", "Bear"), kit.put("u1", "Bear")];
    const fire = target => {
      const id = kit.put("u0", "Bolt", "hand");
      expect(kit.act("u0", { type: "cast", id, targets: [target] })).toMatchObject({ ok: true });
      const { sid } = kit.game.stack.at(-1);
      if (kit.game.priority === "u0") kit.act("u0", { type: "pass" });
      return kit.act("u1", { type: "activate", id: siren, index: 0, targets: [sid] });
    };
    expect(kit.act("u1", { type: "activate", id: siren, index: 0, targets: [] }).ok).toBe(false);
    const bolt = kit.put("u0", "Bolt", "hand");
    kit.cast(bolt, { targets: [mine] }); // löst sich ohne Rückfrage auf: kein erlaubtes Ziel für die Sirene
    expect(kit.me.graveyard).toContain(mine);
    expect(fire(theirs).ok).toBe(true);
    kit.settle();
    expect(kit.foe.battlefield).toContain(theirs);
  });

  it("„you own“: auch gestohlene eigene, aber keine fremden Karten", () => {
    const kit = setup([permanent("Scepter", "{T}: Destroy target permanent you own.", "Artifact"), BEAR]);
    const scepter = kit.put("u0", "Scepter");
    const [mine, theirs] = [kit.put("u0", "Bear"), kit.put("u1", "Bear")];
    expect(activate(kit, "u0", scepter, { targets: [theirs] }).ok).toBe(false);
    expect(activate(kit, "u0", scepter, { targets: [mine] }).ok).toBe(true);
    expect(kit.me.graveyard).toContain(mine);
  });

  it("Mirror Entity: X/X und jeder Kreaturentyp", () => {
    const kit = setup([permanent("Mirror", "{X}: Until end of turn, creatures you control have base power and toughness X/X and gain all creature types."), BEAR]);
    const mirror = kit.put("u0", "Mirror");
    const bear = kit.put("u0", "Bear");
    activate(kit, "u0", mirror, { x: 4 });
    expect(kit.power(bear)).toBe(4);
    kit.until(game => game.turn.active === "u1");
    expect(kit.power(bear)).toBe(2);
  });

  it("Mishra’s Bauble: fremde Karte ansehen, später ziehen", () => {
    const kit = setup([permanent("Bauble", "{T}, Sacrifice this artifact: Look at the top card of target player's library. Draw a card at the beginning of the next turn's upkeep.", "Artifact"), BEAR]);
    const id = kit.put("u0", "Bauble");
    const bear = top(kit, "u1", "Bear");
    let shown;
    activate(kit, "u0", id, { targets: ["u1"] }, [choice => { shown = choice.options; return []; }]);
    expect(shown).toEqual([bear]);
    expect(kit.foe.library.at(-1)).toBe(bear);
    expect(kit.me.hand).toHaveLength(0);
    kit.until(game => game.turn.active === "u1" && game.turn.phase === "main1");
    expect(kit.me.hand).toHaveLength(1);
  });

  it("Cloud Key: gewählter Kartentyp wird billiger", () => {
    const kit = setup([permanent("Key", "As this artifact enters, choose artifact, creature, enchantment, instant, or sorcery.\nSpells you cast of the chosen type cost {1} less to cast.", "Artifact"), { ...BEAR, cost: "{1}{G}" }]);
    cast(kit, "Key", {}, [choice => [choice.options.find(option => /creature/i.test(option))]]);
    const free = () => kit.me.battlefield.filter(id => kit.def(id).types.land && !kit.card(id).tapped).length;
    const before = free();
    cast(kit, "Bear");
    expect(before - free()).toBe(1);
  });

  it("Hunter’s Insight: Karten in Höhe des Kampfschadens, nur in diesem Zug", () => {
    const kit = setup([spell("Insight", "Choose target creature you control. Whenever that creature deals combat damage to a player or planeswalker this turn, draw that many cards.", "{G}", "Instant"), GIANT]);
    const giant = kit.put("u0", "Giant");
    cast(kit, "Insight", { targets: [giant] });
    swing(kit, [giant]);
    expect(kit.me.hand).toHaveLength(5);
  });

  it("Arachnogenesis: so viele Spinnen wie Angreifer auf dich", () => {
    const kit = setup([spell("Arachno", "Create X 1/2 green Spider creature tokens with reach, where X is the number of creatures attacking you. Prevent all combat damage that would be dealt this turn by non-Spider creatures.", "{G}", "Instant"), BEAR]);
    kit.lands("u1", 1);
    const team = [kit.put("u0", "Bear"), kit.put("u0", "Bear")];
    const id = kit.put("u1", "Arachno", "hand");
    toCombat(kit);
    kit.act("u0", { type: "declareAttackers", attackers: team.map(attacker => ({ id: attacker, target: "u1" })) });
    kit.act("u0", { type: "pass" }); // das Antwortfenster vor dem Schaden
    expect(kit.act("u1", { type: "cast", id, targets: [] })).toMatchObject({ ok: true });
    kit.settle();
    expect(zombies(kit, "Spider", "u1")).toHaveLength(2);
    kit.until(game => game.turn.phase === "main2");
    expect(kit.foe.life).toBe(20);
  });
});

describe("Massenwirkungen mit Ausnahmen", () => {
  it("nur nicht verzauberte Kreaturen", () => {
    const kit = setup([spell("Rath", "Destroy all creatures that aren't enchanted. They can't be regenerated."), BEAR, GIANT, { name: "Halo", type: "Enchantment — Aura", cost: "{G}", text: "Enchant creature\nEnchanted creature gets +1/+1." }]);
    kit.put("u0", "Bear");
    const giant = kit.put("u1", "Giant");
    cast(kit, "Halo", { targets: [giant] });
    cast(kit, "Rath");
    expect([count(kit, "u0", "Bear"), count(kit, "u1", "Giant")]).toEqual([0, 1]);
  });

  it("legendäre Karten, Länder und Kommandeure bleiben", () => {
    const kit = setup([spell("Blast", "Exile all nonland permanents that aren't legendary."), spell("Slash", "Destroy all creatures and planeswalkers except for commanders."), BEAR, { ...GIANT, name: "Hero", type: "Legendary Creature — Giant" }]);
    kit.put("u1", "Bear");
    const hero = kit.put("u1", "Hero");
    cast(kit, "Blast");
    expect(names(kit, "u1")).toEqual(["Hero"]);
    expect(names(kit, "u0").length).toBe(8);
    kit.card(hero).cmd = true;
    cast(kit, "Slash");
    expect(count(kit, "u1", "Hero")).toBe(1);
  });

  it("stärker als das Ziel, zwei Gruppen, X", () => {
    const kit = setup([spell("Fell", "Destroy all creatures with power greater than target creature's power."), spell("Wake", "Destroy all creatures you don't control and all planeswalkers you don't control."), permanent("Deed", "{X}, Sacrifice this enchantment: Destroy each artifact, creature, and enchantment with mana value X or less."), BEAR, GIANT, ROCK]);
    const bear = kit.put("u0", "Bear");
    kit.put("u1", "Giant");
    kit.put("u1", "Bear");
    cast(kit, "Fell", { targets: [bear] });
    expect(names(kit, "u1")).toEqual(["Bear"]);
    cast(kit, "Wake");
    expect([names(kit, "u1").length, count(kit, "u0", "Bear")]).toEqual([0, 1]);
    kit.put("u1", "Rock");
    kit.lands("u0", 4);
    const deed = kit.put("u0", "Deed");
    expect(activate(kit, "u0", deed, { x: 1 })).toMatchObject({ ok: true });
    expect([count(kit, "u1", "Rock"), count(kit, "u0", "Bear")]).toEqual([0, 1]); // Bär hat Manawert 2
  });

  it("Farbe statt Untertyp und verzauberte Kreaturen", () => {
    expect(parse("Destroy all white creatures.", "Sorcery").spell.effects[0].specs).toEqual([expect.objectContaining({ colors: ["W"] })]);
    expect(parse("Destroy all enchanted creatures.", "Sorcery").spell.effects[0].specs).toEqual([expect.objectContaining({ enchanted: true })]);
  });

  it("alle Permanents eines Spielers auf die Hand, Exil bis zum Endsegment", () => {
    const kit = setup([spell("Rebuke", "Return all nonland permanents target player controls to their owner's hand."), spell("Vanish", "Exile all nonland permanents target player controls. Return the exiled cards to the battlefield under their owner's control at the beginning of the next end step."), BEAR, GIANT]);
    kit.put("u1", "Bear");
    kit.put("u0", "Giant");
    cast(kit, "Rebuke", { targets: ["u1"] });
    expect([count(kit, "u1", "Bear", "hand"), count(kit, "u0", "Giant")]).toEqual([1, 1]);
    cast(kit, "Vanish", { targets: ["u0"] });
    expect(count(kit, "u0", "Giant", "exile")).toBe(1);
    kit.until(game => game.turn.active === "u1");
    expect(count(kit, "u0", "Giant")).toBe(1);
  });

  it("Marker in Höhe der eigenen Stärke und der eigenen Widerstandskraft je Kreatur", () => {
    const kit = setup([creature("Oro", 2, 2, "At the beginning of combat on your turn, put X +1/+1 counters on each creature you control, where X is this creature's power.".replace("this creature", "Oro")), creature("Canopy", 3, 3, "At the beginning of combat on your turn, put a number of +1/+1 counters on each other creature you control equal to that creature's toughness."), BEAR]);
    const oro = kit.put("u0", "Oro");
    toCombat(kit);
    kit.settle();
    expect(kit.power(oro)).toBe(4);
    const second = setup([creature("Canopy", 3, 3, "At the beginning of combat on your turn, put a number of +1/+1 counters on each other creature you control equal to that creature's toughness."), BEAR, GIANT]);
    const [canopy, bear, giant] = ["Canopy", "Bear", "Giant"].map(name => second.put("u0", name));
    toCombat(second);
    second.settle();
    expect([canopy, bear, giant].map(id => second.power(id))).toEqual([3, 4, 10]);
  });
});

describe("Ziele: ein anderes, des betroffenen Spielers, nach Eigenschaften", () => {
  it("„another target“ schließt die Quelle aus, „If you do“ gilt nur mit Ziel", () => {
    const kit = setup([creature("Nurturer", 1, 1, "When Nurturer enters, return up to one other target permanent you control to its owner's hand. If you do, put a +1/+1 counter on Nurturer."), BEAR]);
    const bear = kit.put("u0", "Bear");
    const id = cast(kit, "Nurturer", {}, [[bear]]);
    expect([count(kit, "u0", "Bear", "hand"), kit.card(id).counters["+1/+1"]]).toEqual([1, 1]);
    const mage = parse("When ~ enters, return another target nonland permanent to its owner's hand.");
    expect(mage.triggers[0].specs[0]).toMatchObject({ another: true });
  });

  it("nur Karten des getroffenen Spielers", () => {
    const kit = setup([creature("Predator", 2, 2, "Whenever Predator deals combat damage to a player, destroy target creature that player controls."), BEAR, GIANT], { players: 3 });
    const attacker = kit.put("u0", "Predator");
    const bear = kit.put("u1", "Bear");
    kit.card(bear).tapped = true;
    kit.put("u2", "Giant");
    let options = null;
    swing(kit, [attacker], [choice => { options = [...choice.options]; return first(choice); }]);
    if (options) expect(options).toEqual([bear]);
    expect([count(kit, "u1", "Bear"), count(kit, "u2", "Giant")]).toEqual([0, 1]);
  });

  it("je Gegner bleibt offen statt falsch", () => {
    expect(parse("When ~ enters, for each opponent, ~ deals 3 damage to up to one target creature that player controls.").triggers[0].unparsed).toHaveLength(1);
  });

  it("Summe aus Stärke und Widerstandskraft, ein- und mehrfarbig", () => {
    const kit = setup([spell("Cut", "Destroy target creature with total power and toughness 5 or less."), spell("Price", "Destroy target monocolored creature."), BEAR, GIANT, creature("Gold", 1, 1, "", { cost: "{G}{W}" })]);
    const bear = kit.put("u1", "Bear");
    const giant = kit.put("u1", "Giant");
    const gold = kit.put("u1", "Gold");
    const cut = kit.put("u0", "Cut", "hand");
    expect(kit.act("u0", { type: "cast", id: cut, targets: [giant] }).ok).toBe(false);
    kit.cast(cut, { targets: [bear] });
    const price = kit.put("u0", "Price", "hand");
    expect(kit.act("u0", { type: "cast", id: price, targets: [gold] }).ok).toBe(false);
    kit.cast(price, { targets: [giant] });
    expect(names(kit, "u1")).toEqual(["Gold"]);
  });

  it("wer dir Schaden zufügt, wird zerstört; verletzte Träger ebenso", () => {
    const kit = setup([permanent("Mercy", "Whenever a creature deals damage to you, destroy it."), BEAR, spell("Shock", "Shock deals 1 damage to target creature.", "{G}", "Instant"), { name: "Soup", type: "Artifact — Equipment", cost: "{1}", text: "Whenever equipped creature is dealt damage, destroy it.\nEquip {1}" }, GIANT]);
    kit.put("u1", "Mercy");
    const bear = kit.put("u0", "Bear");
    swing(kit, [bear]);
    expect(count(kit, "u0", "Bear")).toBe(0);
    const giant = kit.put("u0", "Giant");
    const soup = kit.put("u0", "Soup");
    kit.card(soup).attachedTo = giant;
    cast(kit, "Shock", { targets: [giant] });
    expect([count(kit, "u0", "Giant"), count(kit, "u0", "Soup")]).toEqual([0, 1]);
  });

  it("Schutz vor Farblos", () => {
    const kit = setup([creature("Giver", 1, 2, "{T}: Another target creature you control gains protection from colorless or from the color of your choice until end of turn."), BEAR, { name: "Ray", type: "Artifact", cost: "{1}", text: "{0}: Ray deals 3 damage to target creature." }]);
    const giver = kit.put("u0", "Giver");
    const bear = kit.put("u0", "Bear");
    const ray = kit.put("u0", "Ray");
    expect(activate(kit, "u0", giver, { targets: [bear] }, [["color:C"]])).toMatchObject({ ok: true });
    expect(activate(kit, "u0", ray, { targets: [bear] }).ok).toBe(false);
  });
});

describe("Rückblende, Stapel und Spielen von der Bibliothek", () => {
  const DRAW = spell("Peek", "Draw a card.", "{G}", "Instant");
  it("Snapcaster: normal bezahlt, danach ins Exil", () => {
    const kit = setup([creature("Snap", 2, 1, "Flash\nWhen Snap enters, target instant or sorcery card in your graveyard gains flashback until end of turn. The flashback cost is equal to its mana cost."), DRAW]);
    const peek = kit.put("u0", "Peek", "graveyard");
    cast(kit, "Snap", {}, [[peek]]);
    kit.cast(peek);
    expect([count(kit, "u0", "Peek", "exile"), count(kit, "u0", "Peek", "graveyard")]).toEqual([1, 0]);
  });

  it("Past in Flames: alle Spontanzauber und Hexereien im Friedhof, nur in diesem Zug", () => {
    const kit = setup([spell("Past", "Each instant and sorcery card in your graveyard gains flashback until end of turn. The flashback cost is equal to its mana cost."), DRAW, BEAR]);
    const peek = kit.put("u0", "Peek", "graveyard");
    const bear = kit.put("u0", "Bear", "graveyard");
    cast(kit, "Past");
    expect(kit.act("u0", { type: "cast", id: bear }).ok).toBe(false);
    kit.cast(peek);
    expect(count(kit, "u0", "Peek", "exile")).toBe(1);
  });

  it("Fact or Fiction: der Gegner teilt, du wählst", () => {
    const kit = setup([spell("Fact", "Reveal the top five cards of your library. An opponent separates those cards into two piles. Put one pile into your hand and the other into your graveyard."), BEAR, GIANT, ROCK]);
    const cards = ["Bear", "Giant", "Rock", "Bear", "Rock"].map(name => top(kit, "u0", name));
    const asked = [];
    cast(kit, "Fact", {}, [choice => { asked.push(choice.userId); return [cards[1]]; }, choice => { asked.push(choice.userId); return ["one"]; }]);
    expect(asked).toEqual(["u1", "u0"]);
    expect(names(kit, "u0", "hand")).toContain("Giant");
    expect(cards.filter(id => kit.me.graveyard.includes(id))).toHaveLength(4);
    expect(cards.some(id => kit.me.library.includes(id))).toBe(false);
  });

  it("Approach: erst an die siebte Stelle, beim zweiten Mal gewonnen", () => {
    const text = "If this spell was cast from your hand and you've cast another spell named Approach this game, you win the game. Otherwise, put Approach into its owner's library seventh from the top and you gain 7 life.";
    const kit = setup([spell("Approach", text), BEAR]);
    const life = kit.me.life;
    const id = cast(kit, "Approach");
    expect([kit.me.library.at(-7), kit.me.life - life, kit.me.graveyard.includes(id)]).toEqual([id, 7, false]);
    cast(kit, "Approach");
    expect(kit.game.phase).not.toBe("playing");
  });

  it("Bolas's Citadel: Leben statt Mana, Länder umsonst", () => {
    const kit = setup([{ name: "Citadel", type: "Artifact", cost: "{1}", text: "You may look at the top card of your library any time.\nYou may play lands and cast spells from the top of your library. If you cast a spell this way, pay life equal to its mana value rather than pay its mana cost." }, { ...GIANT, cost: "{B}{B}{B}{B}{B}", mv: 5 }]);
    kit.put("u0", "Citadel");
    const giant = top(kit, "u0", "Giant");
    const life = kit.me.life;
    kit.cast(giant);
    expect([count(kit, "u0", "Giant"), kit.me.life]).toEqual([1, life - 5]);
    const again = top(kit, "u0", "Giant");
    kit.me.life = 3;
    expect(kit.act("u0", { type: "cast", id: again }).ok).toBe(false);
  });

  it("Filter: nur Nichtkreaturen und nur ab Manawert 4", () => {
    const kit = setup([permanent("Elsha", "You may cast noncreature spells from the top of your library. If you cast a spell this way, you may cast it as though it had flash."), ROCK, BEAR]);
    kit.put("u0", "Elsha");
    kit.put("u0", "Bear");
    const bear = top(kit, "u0", "Bear");
    expect(kit.act("u0", { type: "cast", id: bear }).ok).toBe(false);
    const rock = top(kit, "u0", "Rock");
    toCombat(kit);
    kit.me.library.push(kit.me.library.splice(kit.me.library.indexOf(rock), 1)[0]);
    expect(kit.act("u0", { type: "cast", id: rock })).toMatchObject({ ok: true }); // im Kampf, also wie mit Aufblitzen
    expect(parse("You may play lands and cast spells with mana value 4 or greater from the top of your library.").topPlay).toMatchObject({ lands: true, cast: { filter: { mvMin: 4 } } });
  });
});

describe("Zusatzauslöser, Kämpfe, Länder und Lebensverlust", () => {
  it("Betreten verdoppelt nur für den richtigen Kartentyp", () => {
    const kit = setup([permanent("Dean", "If a Wizard you control entering causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time."), creature("Wizard", 1, 1, "When Wizard enters, you gain 1 life."), creature("Cleric", 1, 1, "When Cleric enters, you gain 1 life.")]);
    kit.put("u0", "Dean");
    const life = kit.me.life;
    cast(kit, "Wizard");
    expect(kit.me.life).toBe(life + 2);
    cast(kit, "Cleric");
    expect(kit.me.life).toBe(life + 3);
  });

  it("Veyran: eigene Spontanzauber und Hexereien", () => {
    const kit = setup([creature("Veyran", 2, 2, "Magecraft — Whenever you cast or copy an instant or sorcery spell, Veyran gets +1/+1 until end of turn.\nIf you casting or copying an instant or sorcery spell causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time."), spell("Nap", "You gain 1 life.")]);
    const id = kit.put("u0", "Veyran");
    cast(kit, "Nap");
    expect(kit.power(id)).toBe(4);
  });

  it("zwei zusätzliche Kämpfe mit Enttappen", () => {
    const kit = setup([spell("Throttle", "After this main phase, there are two additional combat phases.\nAt the beginning of each combat this turn, untap all creatures that attacked this turn."), BEAR]);
    const bear = kit.put("u0", "Bear");
    cast(kit, "Throttle");
    const life = kit.game.players.u1.life;
    const turn = kit.game.turn.number;
    for (let i = 0; i < 3; i += 1) {
      kit.until(game => game.turn.phase === "attackers" && game.stack.length === 0);
      expect(kit.act("u0", { type: "declareAttackers", attackers: [{ id: bear, target: "u1" }] })).toMatchObject({ ok: true });
      kit.until(game => game.turn.phase !== "attackers" && game.turn.phase !== "blockers" && game.turn.phase !== "damage" || (game.turn.phase === "attackers" && !game.combat?.attackers?.length));
    }
    expect([kit.game.players.u1.life, kit.game.turn.number]).toEqual([life - 6, turn]);
  });

  it("jeder darf ein zusätzliches Land spielen", () => {
    const kit = setup([permanent("Rites", "Each player may play an additional land on each of their turns."), { name: "Wood", type: "Basic Land — Forest", text: "" }]);
    kit.put("u1", "Rites");
    const lands = [1, 2, 3].map(() => kit.put("u0", "Wood", "hand"));
    expect(lands.map(id => kit.act("u0", { type: "playLand", id }).ok)).toEqual([true, true, false]);
  });

  it("der Lebensverlust des Zuges wiederholt sich", () => {
    const kit = setup([permanent("Wound", "At the beginning of each end step, each opponent loses life equal to the life they lost this turn."), spell("Drain", "Target player loses 4 life.")]);
    kit.put("u0", "Wound");
    const life = kit.game.players.u1.life;
    cast(kit, "Drain", { targets: ["u1"] });
    kit.until(game => game.turn.active === "u1");
    expect(kit.game.players.u1.life).toBe(life - 8);
  });

  it("halbes Leben als Schaden für alle", () => {
    const kit = setup([spell("Half", "Half deals damage to each player equal to half that player's life total, rounded down.")]);
    kit.me.life = 15;
    kit.game.players.u1.life = 20;
    cast(kit, "Half");
    expect([kit.me.life, kit.game.players.u1.life]).toEqual([8, 10]);
  });
});

describe("Beschränktes Mana und Verwandlungen", () => {
  const source = (name, text) => ({ name, type: "Artifact", cost: "{1}", text });
  const only = (cards, options) => newGame(cards, options);
  it("nur für die genannten Zauber", () => {
    const kit = only([source("Tablet", "{T}: Add {R}{R}. Spend this mana only to cast instant and sorcery spells."), spell("Bolt", "Bolt deals 3 damage to any target.", "{R}{R}", "Instant"), creature("Goblin", 2, 2, "", { cost: "{R}{R}" })]);
    kit.put("u0", "Tablet");
    const goblin = kit.put("u0", "Goblin", "hand");
    expect(kit.act("u0", { type: "cast", id: goblin }).ok).toBe(false);
    const bolt = kit.put("u0", "Bolt", "hand");
    expect(kit.act("u0", { type: "cast", id: bolt, targets: ["u1"] })).toMatchObject({ ok: true });
  });

  it("nur für Kosten mit {X} und nur aus dem Exil", () => {
    const kit = only([source("Rosheen", "{T}: Add {C}{C}{C}{C}. Spend this mana only on costs that contain {X}."), source("Tower", "{X}: You gain X life."), source("Mill", "{4}: You gain 1 life.")]);
    kit.put("u0", "Rosheen");
    const mill = kit.put("u0", "Mill");
    const tower = kit.put("u0", "Tower");
    expect(activate(kit, "u0", mill).ok).toBe(false);
    const life = kit.me.life;
    expect(activate(kit, "u0", tower, { x: 4 })).toMatchObject({ ok: true });
    expect(kit.me.life).toBe(life + 4);
    expect(parse("{T}: Add {R}{R}. Spend this mana only to cast spells from exile.").manaAbilities[0].spend).toEqual({ cast: { from: "exile" } });
  });

  it("Manländer mit Farbe, Untertyp und allen Kreaturentypen", () => {
    const kit = setup([{ name: "Vault", type: "Land", text: "{1}: Vault becomes a 2/2 creature with all creature types until end of turn. It's still a land." }, { name: "Grove", type: "Land", text: "{1}: Grove becomes a 3/3 blue Elemental creature with flying until end of turn. It's still a land." }, permanent("King", "Elves you control get +1/+1.")]);
    kit.put("u0", "King");
    const vault = kit.put("u0", "Vault");
    const grove = kit.put("u0", "Grove");
    expect(activate(kit, "u0", vault)).toMatchObject({ ok: true });
    expect(activate(kit, "u0", grove)).toMatchObject({ ok: true });
    expect([kit.power(vault), kit.power(grove)]).toEqual([3, 3]);
    expect(kit.def(grove).types).toMatchObject({ land: true, creature: true });
    expect(kit.def(grove).typeLine).toMatch(/Elemental/);
  });

  it("unbekannte Zusätze werden nie still weggelassen", () => {
    expect(parse("Other creatures you control get +1/+1 and have banana.").notes).toEqual(["Other creatures you control have banana."]);
    expect(parse("Creatures you control have myriad.").shaping).toHaveLength(1);
  });
});
