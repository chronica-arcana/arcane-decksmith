/** Kartenpaket 11: Lücken unter den 5.000 meistgespielten Karten. */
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
const size = (kit, id) => {
  const card = seen(kit, "u0", id);
  return [card.power, card.toughness];
};
const zombies = (kit, name, uid = "u0") => kit.game.players[uid].battlefield.filter(id => kit.def(id).name === name);
const top = (kit, uid, name) => {
  const id = kit.put(uid, name, "hand");
  kit.game.players[uid].hand.pop();
  kit.game.players[uid].library.push(id);
  return id;
};


describe("Spieler: Gift und Lebensgewinn", () => {
  it("Giftmarken für Gegner, Ziel und dich", () => {
    const kit = setup([spell("Prologue", "Each opponent gets a poison counter.\nDraw a card."), spell("Caress", "Target player draws three cards, loses 3 life, and gets three poison counters.")]);
    cast(kit, "Prologue");
    expect([kit.me.poison, kit.game.players.u1.poison]).toEqual([0, 1]);
    cast(kit, "Caress", { targets: ["u1"] });
    expect(kit.game.players.u1).toMatchObject({ poison: 4, life: 17 });
  });

  it("zehn Giftmarken beenden das Spiel für den Spieler", () => {
    const kit = setup([spell("Ooze", "Target opponent gets ten poison counters.")]);
    cast(kit, "Ooze", { targets: ["u1"] });
    expect(kit.game.players.u1.eliminated).toBeTruthy();
  });

  it("dauerhafte Sperre: alle, nur Gegner", () => {
    const kit = setup([permanent("Festival", "Players can't gain life."), permanent("Erebos", "Your opponents can't gain life."), spell("Heal", "Each player gains 5 life.")]);
    const erebos = kit.put("u0", "Erebos");
    cast(kit, "Heal");
    expect([kit.me.life, kit.game.players.u1.life]).toEqual([25, 20]);
    kit.put("u1", "Festival");
    cast(kit, "Heal");
    expect([kit.me.life, kit.game.players.u1.life]).toEqual([25, 20]);
    expect(kit.me.battlefield).toContain(erebos);
  });

  it("Sperre für einen Zug endet mit dem Zug", () => {
    const kit = setup([spell("Crack", "Players can't gain life this turn. Damage can't be prevented this turn. ~ deals 3 damage to target player."), spell("Heal", "You gain 5 life.")]);
    cast(kit, "Crack", { targets: ["u1"] });
    expect(kit.game.players.u1.life).toBe(17);
    cast(kit, "Heal");
    expect(kit.me.life).toBe(20);
    kit.until(game => game.turn.active === "u1" && game.turn.phase === "main1");
    expect(kit.game.turn.noGain).toBeUndefined();
  });

  it("zweimal X: verlieren und den Verlust dazugewinnen", () => {
    const kit = setup([spell("Debt", "Each opponent loses two times X life. You gain life equal to the life lost this way.", "{X}{G}"), spell("Mill", "Target player mills twice X cards.", "{X}{G}")]);
    cast(kit, "Debt", { x: 2 });
    expect([kit.me.life, kit.game.players.u1.life]).toEqual([24, 16]);
    const before = kit.game.players.u1.graveyard.length;
    cast(kit, "Mill", { x: 1, targets: ["u1"] });
    expect(kit.game.players.u1.graveyard.length - before).toBe(2);
  });

  it("niemand hat eine Handkartenobergrenze", () => {
    const kit = setup([permanent("Folio", "Players have no maximum hand size."), BEAR]);
    kit.put("u1", "Folio");
    kit.me.hand.push(...kit.me.library.splice(0, 9));
    kit.until(game => game.turn.active === "u1");
    expect(kit.me.hand.length).toBeGreaterThan(8);
  });
});

describe("Gruppen und Marken", () => {
  it("„put a stun counter on each of them“ trifft genau die getappten Ziele", () => {
    const kit = setup([spell("Cold", "Tap up to two target creatures and put a stun counter on each of them."), BEAR]);
    const ids = [1, 2, 3].map(() => kit.put("u1", "Bear"));
    cast(kit, "Cold", { targets: [ids[0], ids[2]] });
    expect(ids.map(id => [kit.card(id).tapped, kit.card(id).counters.stun ?? 0])).toEqual([[true, 1], [false, 0], [true, 1]]);
  });

  it("Marken auf gerade erzeugte Spielsteine und auf alle getappten Kreaturen", () => {
    const kit = setup([spell("Moot", "Create two 2/2 green Treefolk creature tokens. Put a reach counter on each of them."), spell("Flood", "Tap all creatures your opponents control, then put a stun counter on each of those creatures."), BEAR]);
    const mine = kit.put("u0", "Bear");
    const theirs = kit.put("u1", "Bear");
    cast(kit, "Moot");
    expect(zombies(kit, "Treefolk").map(id => kit.card(id).counters.reach)).toEqual([1, 1]);
    expect(kit.card(mine).counters.reach ?? 0).toBe(0);
    cast(kit, "Flood");
    expect([kit.card(theirs).counters.stun, kit.card(mine).counters.stun ?? 0]).toEqual([1, 0]);
  });

  it("ohne erkennbare Gruppe bleibt der Satz offen", () => {
    expect(parse("You gain 1 life. Put a stun counter on each of them.", "Sorcery").spell.unparsed).toHaveLength(1);
  });

  it("verschiedene Marken auf ein Ziel", () => {
    const kit = setup([spell("Gift", "Put a +1/+1 counter and a reach counter on target creature."), BEAR]);
    const bear = kit.put("u0", "Bear");
    cast(kit, "Gift", { targets: [bear] });
    expect(kit.card(bear).counters).toMatchObject({ "+1/+1": 1, reach: 1 });
  });

  it("zwei Ziele verschiedener Art", () => {
    const kit = setup([spell("Breach", "Destroy target artifact and target enchantment."), ROCK, permanent("Aura", "You have hexproof.")]);
    const [rock, aura] = [kit.put("u1", "Rock"), kit.put("u0", "Aura")];
    cast(kit, "Breach", { targets: [rock, aura] });
    expect([kit.game.players.u1.graveyard, kit.me.graveyard].map((zone, i) => zone.includes([rock, aura][i]))).toEqual([true, true]);
  });

  it("alle eigenen Kreaturen regenerieren", () => {
    const kit = setup([spell("Vigor", "Regenerate each creature you control."), spell("Doom", "Destroy all creatures."), BEAR]);
    const [mine, theirs] = [kit.put("u0", "Bear"), kit.put("u1", "Bear")];
    cast(kit, "Vigor");
    cast(kit, "Doom");
    expect([kit.me.battlefield.includes(mine), kit.game.players.u1.battlefield.includes(theirs)]).toEqual([true, false]);
  });

  it("Skeletons und andere Zombies zugleich", () => {
    const kit = setup([creature("Baron", 2, 2, "Skeletons you control and other Zombies you control get +1/+1 and have deathtouch.", { type: "Creature — Zombie" }), creature("Bones", 1, 1, "", { type: "Creature — Skeleton" }), creature("Corpse", 2, 2, "", { type: "Creature — Zombie" })]);
    const [baron, bones, corpse] = ["Baron", "Bones", "Corpse"].map(name => kit.put("u0", name));
    expect([baron, bones, corpse].map(id => size(kit, id))).toEqual([[2, 2], [2, 2], [3, 3]]);
  });

  it("Kreaturen, die nicht vom gewählten Typ sind", () => {
    const kit = setup([spell("Fear", "Choose a creature type. Creatures that aren't of the chosen type get -3/-3 until end of turn."), BEAR, GIANT]);
    const [bear, giant] = [kit.put("u1", "Bear"), kit.put("u0", "Giant")];
    cast(kit, "Fear", {}, [choice => [choice.options.find(option => /:bear$/i.test(option))]]);
    expect(size(kit, bear)).toEqual([2, 2]);
    expect(size(kit, giant)).toEqual([2, 2]);
  });
});

describe("Friedhof", () => {
  it("alle Instants und Sorceries auf die Hand", () => {
    const kit = setup([spell("Ages", "Return all instant and sorcery cards from your graveyard to your hand."), spell("Bolt", "You gain 1 life."), BEAR]);
    const [bolt, bear] = [kit.put("u0", "Bolt", "graveyard"), kit.put("u0", "Bear", "graveyard")];
    cast(kit, "Ages");
    expect(kit.me.hand).toContain(bolt);
    expect(kit.me.graveyard).toContain(bear);
  });

  it("alle mit Manawert höchstens X aufs Schlachtfeld", () => {
    const kit = setup([spell("Avernus", "Return all creature and planeswalker cards with mana value X or less from your graveyard to the battlefield. Exile ~.", "{X}{G}"), BEAR, creature("Titan", 6, 6, "", { mv: 6 })]);
    const [bear, titan] = [kit.put("u0", "Bear", "graveyard"), kit.put("u0", "Titan", "graveyard")];
    const id = cast(kit, "Avernus", { x: 2 });
    expect(kit.me.battlefield).toContain(bear);
    expect(kit.me.graveyard).toContain(titan);
    expect(kit.me.exile).toContain(id);
  });

  it("Gesamtmanawert und verschiedene Namen werden eingehalten", () => {
    const kit = setup([spell("Scout", "Return up to three target creature cards with total mana value 3 or less from your graveyard to the battlefield. Put a +1/+1 counter on each of them."), spell("Ultimatum", "Return any number of permanent cards with different names from your graveyard to the battlefield."), BEAR, creature("Mouse", 1, 1, "", { mv: 1 })]);
    const ids = ["Bear", "Bear", "Mouse"].map(name => kit.put("u0", name, "graveyard"));
    cast(kit, "Scout", {}, [() => ids]);
    expect(ids.map(id => kit.me.battlefield.includes(id))).toEqual([true, false, true]);
    expect(kit.card(ids[0]).counters["+1/+1"]).toBe(1);
    const more = kit.put("u0", "Bear", "graveyard");
    cast(kit, "Ultimatum", {}, [() => [ids[1], more]]);
    expect([ids[1], more].filter(id => kit.me.battlefield.includes(id))).toEqual([ids[1]]);
  });

  it("Elixir: Karte und Friedhof in die Bibliothek", () => {
    const kit = setup([{ name: "Elixir", type: "Artifact", cost: "{1}", text: "{2}, {T}: You gain 5 life. Shuffle ~ and your graveyard into their owner's library." }, BEAR]);
    const [elixir, bear] = [kit.put("u0", "Elixir"), kit.put("u0", "Bear", "graveyard")];
    expect(activate(kit, "u0", elixir)).toMatchObject({ ok: true });
    expect(kit.me.life).toBe(25);
    expect([elixir, bear].every(id => kit.me.library.includes(id))).toBe(true);
    expect(kit.me.graveyard).toHaveLength(0);
  });

  it("an die dritte Stelle der Bibliothek", () => {
    const kit = setup([creature("God", 3, 6, "When ~ dies or is put into exile from the battlefield, you may put it into its owner's library third from the top."), spell("Doom", "Destroy all creatures.")]);
    const god = kit.put("u0", "God");
    cast(kit, "Doom", {}, [() => ["yes"]]);
    expect(kit.me.library.at(-3)).toBe(god);
  });
});

describe("Bedingungen und Mengen", () => {
  it("abgeworfene Karte war kein Land", () => {
    for (const [name, damage] of [["Bear", 2], ["Forest", 0]]) {
      const kit = setup([spell("Grab", "As an additional cost to cast this spell, discard a card.\nDraw two cards. If the discarded card wasn't a land card, ~ deals 2 damage to each opponent."), BEAR]);
      const card = kit.put("u0", name, "hand");
      cast(kit, "Grab", { pay: [card] });
      expect(kit.me.graveyard).toContain(card);
      expect(kit.game.players.u1.life).toBe(20 - damage);
    }
  });

  it("jeder zählt seine eigenen Länder", () => {
    const kit = setup([spell("Soil", "~ deals damage to each player equal to the number of lands they control.")]);
    kit.lands("u1", 3);
    cast(kit, "Soil");
    expect([kit.me.life, kit.game.players.u1.life]).toEqual([20 - kit.me.battlefield.length, 17]);
  });

  it("höchstens drei Marken", () => {
    const kit = setup([creature("Kin", 1, 1, "Whenever you cast a sorcery spell, if ~ has fewer than two +1/+1 counters on it, put a +1/+1 counter on ~."), spell("Zap", "You gain 1 life.")]);
    const kin = kit.put("u0", "Kin");
    for (let i = 0; i < 3; i += 1) cast(kit, "Zap");
    expect(kit.card(kin).counters["+1/+1"]).toBe(2);
  });

  it("Widerstandskraft unter 1 beim Sterben", () => {
    const kit = setup([creature("Girl", 4, 4, "Whenever a creature an opponent controls dies, if its toughness was less than 1, draw a card."), spell("Shrink", "Target creature gets -2/-2 until end of turn."), spell("Kill", "Destroy target creature."), BEAR]);
    kit.put("u0", "Girl");
    const [a, b] = [kit.put("u1", "Bear"), kit.put("u1", "Bear")];
    const hand = kit.me.hand.length;
    cast(kit, "Kill", { targets: [a] });
    expect(kit.me.hand).toHaveLength(hand);
    cast(kit, "Shrink", { targets: [b] });
    expect(kit.me.hand).toHaveLength(hand + 1);
  });

  it("nicht als Spielstein: die Kopie kopiert sich nicht erneut", () => {
    const kit = setup([creature("Tyrant", 5, 5, "When ~ dies, if it's not a token, create a token that's a copy of it."), spell("Kill", "Destroy target creature.")]);
    const tyrant = kit.put("u0", "Tyrant");
    cast(kit, "Kill", { targets: [tyrant] });
    const [copy] = zombies(kit, "Tyrant");
    expect(kit.card(copy).token).toBeTruthy();
    cast(kit, "Kill", { targets: [copy] });
    expect(zombies(kit, "Tyrant")).toHaveLength(0);
  });

  it("Summen: 1 plus Kartentypen, Handkarten minus 4, Spielsteine dieses Zuges", () => {
    const kit = setup([creature("Scavenger", null, 3, "~'s power is equal to 1 plus the number of card types among cards in your opponents' graveyards."), spell("Tower", "You gain X life, where X is the number of cards in your hand minus 4."), spell("Choir", "Create two 1/1 white Spirit creature tokens. You gain X life, where X is the number of tokens you created this turn."), BEAR, ROCK]);
    const bird = kit.put("u0", "Scavenger");
    kit.put("u1", "Bear", "graveyard");
    kit.put("u1", "Rock", "graveyard");
    expect(size(kit, bird)).toEqual([3, 3]);
    const hand = kit.me.hand.length;
    cast(kit, "Tower");
    expect(kit.me.life).toBe(20 + Math.max(0, hand - 4));
    const life = kit.me.life;
    cast(kit, "Choir");
    expect(kit.me.life).toBe(life + 2);
  });
});

describe("Zwei Teilsätze", () => {
  it("„blue and black“ trennt den Satz nicht", () => {
    const kit = setup([spell("Bloom", "You lose 1 life and create a 1/1 blue and black Faerie creature token with flying.")]);
    cast(kit, "Bloom");
    expect(kit.me.life).toBe(19);
    expect(kit.def(zombies(kit, "Faerie")[0]).keywords).toContain("flying");
  });

  it("benannter Spielstein", () => {
    const kit = setup([spell("Keep", "Create a 0/1 red Kobold creature token named Kobolds of Kher Keep.")]);
    cast(kit, "Keep");
    expect(size(kit, last(kit))).toEqual([0, 1]);
  });
});
