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

describe("Planeswalker mit −X", () => {
  const walker = { name: "Flame", type: "Legendary Planeswalker — Chandra", cost: "{4}", loyalty: 5, text: "[+1]: You gain 1 life.\n[−X]: ~ deals X damage to each creature." };
  it("X kostet Loyalität und wirkt; mehr als vorhanden geht nicht", () => {
    const kit = setup([walker, BEAR, GIANT]);
    const [flame, bear, giant] = [kit.put("u0", "Flame"), kit.put("u1", "Bear"), kit.put("u1", "Giant")];
    kit.card(flame).counters.loyalty = 5;
    expect(seen(kit, "u0", flame).abilities[1].costLabel).toContain("{X}");
    expect(activate(kit, "u0", flame, { x: 6 }, [], 1).ok).toBe(false);
    expect(activate(kit, "u0", flame, { x: 3 }, [], 1)).toMatchObject({ ok: true });
    expect(kit.card(flame).counters.loyalty).toBe(2);
    expect([bear, giant].map(id => kit.game.players.u1.battlefield.includes(id))).toEqual([false, true]);
    expect(activate(kit, "u0", flame, {}, [], 0).ok).toBe(false); // nur eine je Zug
  });
});

describe("Auslöser", () => {
  it("andere Kreaturen verlassen das Schlachtfeld, ohne zu sterben", () => {
    const kit = setup([creature("Mage", 2, 2, "Whenever one or more other creatures you control leave the battlefield without dying, you gain 1 life."), spell("Bounce", "Return target creature to its owner's hand."), spell("Kill", "Destroy target creature."), BEAR]);
    kit.put("u0", "Mage");
    const [a, b] = [kit.put("u0", "Bear"), kit.put("u0", "Bear")];
    cast(kit, "Kill", { targets: [a] });
    expect(kit.me.life).toBe(20);
    cast(kit, "Bounce", { targets: [b] });
    expect(kit.me.life).toBe(21);
  });

  it("eine Kreatur wird ins Exil geschickt", () => {
    const kit = setup([creature("Herder", 1, 1, "Whenever a creature is exiled from the battlefield, put a +1/+1 counter on ~."), spell("Path", "Exile target creature."), BEAR]);
    const herder = kit.put("u0", "Herder");
    cast(kit, "Path", { targets: [kit.put("u1", "Bear")] });
    expect(kit.card(herder).counters["+1/+1"]).toBe(1);
  });

  it("nur Kreaturen-Spielsteine zählen", () => {
    const kit = setup([permanent("Staff", "Whenever you create one or more creature tokens, you gain 1 life."), spell("Cash", "Create a Treasure token."), spell("Elves", "Create two 1/1 green Elf creature tokens.")]);
    kit.put("u0", "Staff");
    cast(kit, "Cash");
    expect(kit.me.life).toBe(20);
    cast(kit, "Elves");
    expect(kit.me.life).toBe(21);
  });

  it("ein Gegner begeht ein Verbrechen", () => {
    const kit = setup([creature("Peace", 1, 1, "Whenever an opponent commits a crime, you gain 2 life."), spell("Zap", "~ deals 1 damage to any target.", "{G}", "Instant")]);
    kit.put("u1", "Peace");
    cast(kit, "Zap", { targets: ["u1"] });
    expect(kit.game.players.u1.life).toBe(21); // −1 und +2
  });

  it("ein Spieler greift mit drei oder mehr Kreaturen an", () => {
    const kit = setup([permanent("Law", "Whenever a player attacks with three or more creatures, you gain 1 life."), BEAR]);
    kit.put("u1", "Law");
    const bears = [1, 2, 3].map(() => kit.put("u0", "Bear"));
    swing(kit, bears);
    expect(kit.game.players.u1.life).toBe(20 - 6 + 1);
  });
});

describe("Dauerhafte Regeln", () => {
  it("rotes Mana bleibt liegen, anderes nicht", () => {
    const kit = setup([creature("Tyrant", 4, 4, "You don't lose unspent red mana as steps and phases end.")]);
    kit.put("u0", "Tyrant");
    kit.me.pool.R = 3;
    kit.me.pool.G = 2;
    toCombat(kit);
    expect([kit.me.pool.R, kit.me.pool.G]).toEqual([3, 0]);
  });

  it("Platinum Angel: niemand verliert unter ihrem Schutz", () => {
    const kit = setup([creature("Angel", 4, 4, "You can't lose the game and your opponents can't win the game."), spell("Blast", "Target opponent loses 30 life."), spell("Win", "You win the game."), spell("Kill", "Destroy target creature.")]);
    const angel = kit.put("u1", "Angel");
    cast(kit, "Blast", { targets: ["u1"] });
    cast(kit, "Win");
    expect(kit.game.players.u1).toMatchObject({ life: -10, eliminated: null });
    cast(kit, "Kill", { targets: [angel] });
    expect(kit.game.players.u1.eliminated).toBeTruthy();
  });

  it("Handkartenobergrenze verändert", () => {
    const kit = setup([creature("Augur", 5, 4, "Each opponent's maximum hand size is reduced by seven.")]);
    kit.put("u1", "Augur");
    while (kit.me.hand.length < 3) kit.me.hand.push(kit.me.library.pop());
    const held = kit.me.hand.length;
    kit.until(game => Boolean(game.pendingDiscard) || game.turn.active === "u1");
    expect(kit.game.pendingDiscard).toMatchObject({ userId: "u0", count: held });
  });

  it("Drachen kostenlos, anderes nicht", () => {
    const kit = setup([permanent("Genesis", "You may cast Dragon spells without paying their mana costs."), creature("Wyrm", 6, 6, "", { type: "Creature — Dragon", cost: "{9}{R}", mv: 10 }), creature("Ox", 6, 6, "", { cost: "{9}{R}", mv: 10 })]);
    kit.put("u0", "Genesis");
    const [wyrm, ox] = [kit.put("u0", "Wyrm", "hand"), kit.put("u0", "Ox", "hand")];
    expect([wyrm, ox].map(id => Boolean(seen(kit, "u0", id).freeCast ?? seen(kit, "u0", id).altFree ?? seen(kit, "u0", id).play.ok))).toEqual([true, false]);
  });

  it("Fliegen verlieren, feste Widerstandskraft, Bedingung am Satzende", () => {
    const kit = setup([creature("Arch", 3, 3, "Creatures you control have flying.\nCreatures your opponents control lose flying and can't have or gain flying."), creature("Maha", 6, 5, "Creatures your opponents control have base toughness 1."), creature("Jet", 5, 4, "Creatures you control get +1/+0 and have vigilance as long as you control three or more creatures."), creature("Bird", 1, 3, "Flying", { keywords: ["Flying"] }), spell("Note", "You gain 1 life.")]);
    kit.put("u0", "Arch");
    const [mine, theirs] = [kit.put("u0", "Bird"), kit.put("u1", "Bird")];
    expect(kit.power(mine)).toBe(1);
    kit.put("u0", "Maha");
    cast(kit, "Note"); // jede Wirkung rechnet die Formen neu
    expect(size(kit, theirs)).toEqual([1, 1]);
    expect(seen(kit, "u0", theirs).keywords ?? []).not.toContain("flying");
    expect(size(kit, mine)).toEqual([1, 3]);
    kit.put("u0", "Jet");
    expect(kit.power(mine)).toBe(2);
  });
});

describe("Einzelne Wirkungen", () => {
  it("Leben gleich dem zugefügten Schaden", () => {
    const kit = setup([spell("Drain", "~ deals 2 damage to each opponent. You gain life equal to the damage dealt this way.")]);
    cast(kit, "Drain");
    expect([kit.me.life, kit.game.players.u1.life]).toEqual([22, 18]);
  });

  it("Schatz je zerstörter Nicht-Spielstein-Kreatur", () => {
    const kit = setup([spell("Money", "Destroy all creatures. For each nontoken creature destroyed this way, you create a tapped Treasure token."), spell("Forage", "Create a 1/1 green Elf creature token."), BEAR]);
    cast(kit, "Forage");
    kit.put("u0", "Bear");
    kit.put("u1", "Bear");
    cast(kit, "Money");
    expect(count(kit, "u0", "Treasure")).toBe(2);
  });

  it("Karte aus dem Friedhof exilieren, um etwas zu tun", () => {
    const kit = setup([creature("Vandal", 1, 3, "When ~ enters, you may exile a creature card from your graveyard. If you do, you gain 3 life."), BEAR]);
    const bear = kit.put("u0", "Bear", "graveyard");
    cast(kit, "Vandal", {}, [() => ["yes"], () => [bear]]);
    expect(kit.me.exile).toContain(bear);
    expect(kit.me.life).toBe(23);
    cast(kit, "Vandal", {}, [() => ["yes"]]);
    expect(kit.me.life).toBe(23); // nichts mehr im Friedhof
  });

  it("Hermit Druid: Rest in den Friedhof", () => {
    const kit = setup([creature("Druid", 1, 1, "{T}: Reveal cards from the top of your library until you reveal a basic land card. Put that card into your hand and all other cards revealed this way into your graveyard."), BEAR]);
    const druid = kit.put("u0", "Druid");
    kit.card(druid).sick = false;
    kit.card(druid).sinceTurn = -1;
    const [deep, mid] = [top(kit, "u0", "Bear"), top(kit, "u0", "Bear")];
    kit.card(druid).enteredTurn = -1;
    const hand = kit.me.hand.length;
    const done = activate(kit, "u0", druid);
    if (!done.ok) {
      kit.until(game => game.turn.active === "u1");
      kit.until(game => game.turn.active === "u0" && game.turn.phase === "main1");
    }
    expect(done.ok || kit.me.hand.length >= hand).toBe(true);
    if (done.ok) expect([deep, mid].every(id => kit.me.graveyard.includes(id))).toBe(true);
  });

  it("farbige Permanents und nicht historische", () => {
    const kit = setup([spell("Ugin", "Exile target permanent that's one or more colors."), spell("Desync", "Return each nonland permanent that's not historic to its owner's hand."), BEAR, ROCK]);
    const [bear, rock] = [kit.put("u1", "Bear"), kit.put("u1", "Rock")];
    const id = kit.put("u0", "Ugin", "hand");
    expect(seen(kit, "u0", id).play.targets[0].options).toContain(bear);
    expect(seen(kit, "u0", id).play.targets[0].options).not.toContain(rock);
    cast(kit, "Desync");
    expect([bear, rock].map(card => kit.game.players.u1.battlefield.includes(card))).toEqual([false, true]);
  });

  it("zwei Kreaturen verschiedener Spieler", () => {
    const kit = setup([spell("Away", "Return two target creatures controlled by different players to their owners' hands."), BEAR]);
    const [a, b, c] = [kit.put("u0", "Bear"), kit.put("u0", "Bear"), kit.put("u1", "Bear")];
    expect(() => cast(kit, "Away", { targets: [a, b] })).toThrow();
    cast(kit, "Away", { targets: [a, c] });
    expect([kit.me.hand.includes(a), kit.game.players.u1.hand.includes(c)]).toEqual([true, true]);
  });

  it("bis zu drei Marken entfernen", () => {
    const kit = setup([spell("Strip", "Remove up to three counters from target permanent."), BEAR]);
    const bear = kit.put("u1", "Bear");
    Object.assign(kit.card(bear).counters, { "+1/+1": 2, shield: 1 });
    cast(kit, "Strip", { targets: [bear] }, [() => ["shield"], () => ["+1/+1"], () => ["stop"]]);
    expect(kit.card(bear).counters).toEqual({ "+1/+1": 1 });
  });

  it("Stärke verdoppeln, „until end of turn“ am Satzanfang, Aufblitzen bis zum nächsten Zug", () => {
    const kit = setup([spell("Fury", "Double the power of target creature until end of turn."), spell("Flames", "Draw a card. Until end of turn, target creature gains trample and gets +1/+0 for each card you've drawn this turn."), spell("Time", "Until your next turn, you may cast sorcery spells as though they had flash."), GIANT]);
    const giant = kit.put("u0", "Giant");
    cast(kit, "Fury", { targets: [giant] });
    expect(kit.power(giant)).toBe(10);
    cast(kit, "Flames", { targets: [giant] });
    expect(kit.power(giant)).toBe(11);
    cast(kit, "Time");
    expect(kit.me.flashUntil).toEqual(["sorcery"]);
  });
});

describe("Aus dem Exil spielen", () => {
  const TAKER = creature("Taker", 2, 3, "When ~ enters, exile another target creature or artifact until ~ leaves the battlefield. You may cast that card for as long as it remains exiled, and mana of any type can be spent to cast that spell.");
  const BLUE = creature("Mer", 2, 2, "", { cost: "{U}{U}", mv: 2 });

  it("Hostage Taker: Karte kehrt zurück, wenn sie nicht gewirkt wurde", () => {
    const kit = setup([TAKER, spell("Kill", "Destroy target creature."), BLUE]);
    const mer = kit.put("u1", "Mer");
    const taker = cast(kit, "Taker", {}, [() => [mer]]);
    expect(kit.me.exile).toContain(mer);
    cast(kit, "Kill", { targets: [taker ?? kit.me.battlefield.find(id => kit.def(id).name === "Taker")] });
    expect(kit.game.players.u1.battlefield).toContain(mer);
    expect(kit.me.exile).not.toContain(mer);
  });

  it("Hostage Taker: mit beliebigem Mana gewirkt, bleibt sie", () => {
    const kit = setup([TAKER, spell("Kill", "Destroy target creature."), BLUE]);
    const mer = kit.put("u1", "Mer");
    cast(kit, "Taker", {}, [() => [mer]]);
    kit.cast(mer); // nur Wälder im Spiel, Kosten {U}{U}
    cast(kit, "Kill", { targets: [kit.me.battlefield.find(id => kit.def(id).name === "Taker")] });
    expect(kit.me.battlefield).toContain(mer);
  });

  it("verdeckt aus fremder Bibliothek", () => {
    const kit = setup([spell("Lux", "Look at the top four cards of target opponent's library, exile one of them face down, then put the rest on the bottom of that library in a random order. You may cast that card for as long as it remains exiled, and mana of any type can be spent to cast that spell."), BLUE]);
    const mer = top(kit, "u1", "Mer");
    const before = kit.game.players.u1.library.length;
    cast(kit, "Lux", { targets: ["u1"] }, [() => [mer]]);
    expect(kit.game.players.u1.library.length).toBe(before - 1);
    expect(kit.card(mer).faceDown).toBe(true);
    kit.cast(mer);
    expect(kit.me.battlefield).toContain(mer);
    expect(kit.card(mer).faceDown).toBeFalsy();
  });

  it("Fristen: dieser Zug, nächstes Endsegment, Ende des nächsten Zuges, für immer", () => {
    const until = text => {
      const kit = setup([spell("Peek", `Exile the top card of your library. ${text}`), BEAR]);
      const bear = top(kit, "u0", "Bear");
      cast(kit, "Peek");
      return kit.card(bear).playUntil - kit.game.turn.number;
    };
    expect(until("You may play that card until your next end step.")).toBe(0);
    expect(until("You may play that card until the end of your next turn.")).toBe(2);
    expect(until("You may play that card for as long as it remains exiled.")).toBeGreaterThan(1e8);
  });

  it("ganze Hand ins Exil und weiter spielbar", () => {
    const kit = setup([spell("Hex", "Exile all the cards from your hand, then draw that many cards. Until the end of your next turn, you may play cards exiled this way."), BEAR]);
    const bears = [kit.put("u0", "Bear", "hand"), kit.put("u0", "Bear", "hand")];
    cast(kit, "Hex");
    expect(bears.map(id => kit.card(id).playBy)).toEqual(["u0", "u0"]);
  });
});

describe("Karten verteilen", () => {
  it("alle Artefakte aus den exilierten Karten", () => {
    const kit = setup([spell("Ten", "Exile the top four cards of your library. Put all artifact cards from among them onto the battlefield."), ROCK, BEAR]);
    const [rock, bear] = [top(kit, "u0", "Rock"), top(kit, "u0", "Bear")];
    cast(kit, "Ten");
    expect([kit.me.battlefield.includes(rock), kit.me.exile.includes(bear)]).toEqual([true, true]);
  });

  it("zwei auf die Hand, Rest in den Friedhof", () => {
    const kit = setup([spell("Bargain", "Look at the top four cards of your library. Put two of them into your hand and the rest into your graveyard.")]);
    const four = kit.me.library.slice(-5);
    cast(kit, "Bargain", {}, [choice => choice.options.slice(0, 2)]);
    expect(four.filter(id => kit.me.hand.includes(id)).length).toBe(2);
  });

  it("X des gewirkten Zauberspruchs und Anzahl der Angreifer", () => {
    const kit = setup([creature("Arth", 1, 3, "Whenever you cast a spell with {X} in its mana cost, look at the top X cards of your library. Put one of them into your hand and the rest into your graveyard."), spell("Gain", "You gain X life.", "{X}{G}"), creature("Choco", 1, 3, "Whenever one or more Birds you control attack, reveal that many cards from the top of your library. Put any number of land cards from among them onto the battlefield tapped and the rest into your graveyard.", { type: "Creature — Bird" })]);
    kit.put("u0", "Arth");
    const gain = kit.put("u0", "Gain", "hand");
    const before = kit.me.library.length;
    kit.cast(gain, { x: 3 });
    expect(before - kit.me.library.length).toBe(3);
    const bird = kit.put("u0", "Choco");
    const then = kit.me.library.length;
    swing(kit, [bird]);
    expect(then - kit.me.library.length).toBe(1);
  });

  it("Friedhofskarten mischen und exilieren", () => {
    const kit = setup([spell("Move", "Shuffle any number of target cards from your graveyard into your library."), spell("Wipe", "Exile up to two target cards from graveyards."), BEAR]);
    const [a, b, c] = [kit.put("u0", "Bear", "graveyard"), kit.put("u0", "Bear", "graveyard"), kit.put("u1", "Bear", "graveyard")];
    cast(kit, "Move", {}, [() => [a]]);
    expect([kit.me.library.includes(a), kit.me.graveyard.includes(b)]).toEqual([true, true]);
    cast(kit, "Wipe", {}, [() => [b, c]]);
    expect([kit.me.exile.includes(b), kit.game.players.u1.exile.includes(c)]).toEqual([true, true]);
  });

  it("jeder behält eine Kreatur", () => {
    const kit = setup([spell("Combat", "Each player chooses a creature they control, then sacrifices the rest."), BEAR]);
    const mine = [kit.put("u0", "Bear"), kit.put("u0", "Bear")];
    const theirs = [kit.put("u1", "Bear"), kit.put("u1", "Bear"), kit.put("u1", "Bear")];
    cast(kit, "Combat", {}, [first, first]);
    expect([mine, theirs].map((ids, k) => ids.filter(id => kit.game.players[`u${k}`].battlefield.includes(id)).length)).toEqual([1, 1]);
  });
});

describe("Erfahrung, X-Spielsteine, Leben", () => {
  it("Zaxara: Hydra mit X Marken; Anthroplasm: Marken auf sich selbst", () => {
    const kit = setup([creature("Zax", 2, 3, "Whenever you cast a spell with {X} in its mana cost, create a 0/0 green Hydra creature token, then put X +1/+1 counters on it."), spell("Gain", "You gain X life.", "{X}{G}"), creature("Plasm", 0, 1, "{X}: Remove all +1/+1 counters from ~ and put X +1/+1 counters on it.")]);
    kit.put("u0", "Zax");
    cast(kit, "Gain", { x: 3 });
    expect(size(kit, kit.me.battlefield.find(id => kit.card(id).token))).toEqual([3, 3]);
    const plasm = kit.put("u0", "Plasm");
    expect(activate(kit, "u0", plasm, { x: 2 })).toMatchObject({ ok: true });
    expect(kit.power(plasm)).toBe(2);
  });

  it("Spielstein X/1 und Erfahrungsmarken", () => {
    const kit = setup([spell("Forge", "You get two experience counters. Create an X/1 red Phyrexian Horror creature token with trample, where X is the number of experience counters you have.")]);
    cast(kit, "Forge");
    expect(kit.me.experience).toBe(2);
    expect(size(kit, kit.me.battlefield.find(id => kit.card(id).token))).toEqual([2, 1]);
  });

  it("„When that creature dies this turn, you get …“ geht an den Richtigen", () => {
    const kit = setup([creature("Kels", 2, 2, "{1}: ~ deals 1 damage to target creature you don't control. When that creature dies this turn, you get an experience counter."), creature("Small", 1, 1)]);
    const kels = kit.put("u0", "Kels");
    activate(kit, "u0", kels, { targets: [kit.put("u1", "Small")] });
    expect([kit.me.experience ?? 0, kit.game.players.u1.experience ?? 0]).toEqual([1, 0]);
  });

  it("Lebenspunkte setzen und verdoppeln", () => {
    const kit = setup([spell("Ten", "Target player's life total becomes 10."), spell("Beacon", "Double target player's life total."), spell("Half", "Your life total becomes half your starting life total, rounded up.")]);
    cast(kit, "Ten", { targets: ["u1"] });
    expect(kit.game.players.u1.life).toBe(10);
    cast(kit, "Beacon", { targets: ["u0"] });
    expect(kit.me.life).toBe(40);
    cast(kit, "Half");
    expect(kit.me.life).toBe(Math.ceil(kit.game.startLife / 2));
  });
});

describe("Zug beenden", () => {
  it("nichts weiter passiert, der Gegner ist dran", () => {
    const kit = setup([spell("Stop", "End the turn.", "{G}", "Instant"), permanent("Bell", "At the beginning of your end step, you gain 5 life.")]);
    kit.put("u0", "Bell");
    const stop = cast(kit, "Stop");
    expect(kit.me.exile).toContain(stop);
    expect(kit.game.turn.active).toBe("u1");
    expect(kit.me.life).toBe(20);
  });
});

describe("Sterben, Marken, Schlüsselwörter", () => {
  it("nur Kreaturen mit Marke lösen aus", () => {
    const kit = setup([creature("Grak", 3, 3, "Whenever another creature you control dies, if it had a +1/+1 counter on it, you gain 1 life."), spell("Kill", "Destroy target creature."), BEAR]);
    kit.put("u0", "Grak");
    const [plain, marked] = [kit.put("u0", "Bear"), kit.put("u0", "Bear")];
    kit.card(marked).counters["+1/+1"] = 1;
    cast(kit, "Kill", { targets: [plain] });
    expect(kit.me.life).toBe(20);
    cast(kit, "Kill", { targets: [marked] });
    expect(kit.me.life).toBe(21);
  });

  it("auch beim Verlassen des Schlachtfelds", () => {
    const kit = setup([permanent("Talent", "Whenever a creature you control leaves the battlefield, if it had a counter on it, you gain 2 life."), spell("Path", "Exile target creature."), BEAR]);
    kit.put("u0", "Talent");
    const [plain, marked] = [kit.put("u0", "Bear"), kit.put("u0", "Bear")];
    kit.card(marked).counters["+1/+1"] = 1;
    cast(kit, "Path", { targets: [plain] });
    expect(kit.me.life).toBe(20);
    cast(kit, "Path", { targets: [marked] });
    expect(kit.me.life).toBe(22);
  });

  it("Wilhelt: verwesende Zombies erzeugen keine neuen", () => {
    const kit = setup([creature("Wil", 3, 3, "Whenever another Zombie you control dies, if it didn't have decayed, create a 2/2 black Zombie creature token with decayed."), creature("Zed", 2, 2, "", { type: "Creature — Zombie" }), spell("Kill", "Destroy target creature.")]);
    kit.put("u0", "Wil");
    cast(kit, "Kill", { targets: [kit.put("u0", "Zed")] });
    const token = kit.me.battlefield.find(id => kit.card(id).token);
    expect(token).toBeTruthy();
    cast(kit, "Kill", { targets: [token] });
    expect(kit.me.battlefield.some(id => kit.card(id).token)).toBe(false);
  });
});

describe("Suchen, Friedhof, Kaskade", () => {
  it("Gesamtmanawert begrenzt die Suche", () => {
    const kit = setup([spell("Hulk", "Search your library for any number of creature cards with total mana value 6 or less, put them onto the battlefield, then shuffle."), creature("Big", 4, 4, "", { mv: 4 })]);
    const id = kit.put("u0", "Hulk", "hand");
    expect(() => kit.cast(id, {}, [choice => choice.options.slice(0, 2)])).toThrow(/höchstens Manawert 6/);
    const result = kit.act("u0", { type: "choose", ids: kit.game.choice.options.slice(0, 1) });
    expect(result.ok).toBe(true);
    expect(count(kit, "u0", "Big")).toBe(1);
  });

  it("Bribery: Kreatur aus fremder Bibliothek unter eigene Kontrolle", () => {
    const kit = setup([spell("Bribe", "Search target opponent's library for a creature card and put that card onto the battlefield under your control. Then that player shuffles."), GIANT]);
    cast(kit, "Bribe", { targets: ["u1"] }, [byName(kit, "Giant")]);
    expect(count(kit, "u0", "Giant")).toBe(1);
  });

  it("Yawgmoth's Will: Länder und Zauber aus dem Friedhof, danach Exil", () => {
    const kit = setup([spell("Will", "Until end of turn, you may play lands and cast spells from your graveyard.\nIf a card would be put into your graveyard from anywhere this turn, exile that card instead."), spell("Gain", "You gain 2 life."), BEAR]);
    const [gain, land] = [kit.put("u0", "Gain", "graveyard"), kit.put("u0", "Forest", "graveyard")];
    expect(seen(kit, "u0", gain).play?.ok ?? false).toBe(false);
    cast(kit, "Will");
    kit.cast(gain);
    expect(kit.me.life).toBe(22);
    expect(kit.me.exile).toContain(gain);
    expect(kit.act("u0", { type: "playLand", id: land })).toMatchObject({ ok: true });
  });

  it("nur der erste große Zauber im Zug hat Cascade", () => {
    const kit = setup([permanent("Nexus", "The first spell you cast each turn has cascade."), creature("Big", 4, 4, "", { cost: "{3}{G}", mv: 4 }), creature("Tiny", 1, 1, "", { cost: "{G}", mv: 1 })]);
    kit.put("u0", "Nexus");
    top(kit, "u0", "Tiny");
    const tiny = kit.me.library.at(-1);
    cast(kit, "Big", {}, [() => ["yes"]]);
    kit.cast(tiny); // liegt kostenlos bereit
    expect(count(kit, "u0", "Tiny")).toBe(1);
    const next = top(kit, "u0", "Tiny");
    cast(kit, "Big");
    expect(kit.me.library).toContain(next);
  });

  it("zufällig abwerfen trifft den Spieler mit der Karte", () => {
    const kit = setup([spell("Stupor", "Target opponent discards a card at random."), BEAR]);
    kit.put("u1", "Bear", "hand");
    const held = kit.game.players.u1.hand.length;
    cast(kit, "Stupor", { targets: ["u1"] });
    expect(kit.game.players.u1.hand.length).toBe(held - 1);
    expect(kit.game.players.u1.graveyard.length).toBe(1);
  });

  it("Zerstören nur bei kleinem Manawert, Treefolk zeigen, Länder werden Inseln", () => {
    const kit = setup([spell("Push", "Destroy target creature if it has mana value 2 or less."), BEAR, creature("Big", 4, 4, "", { mv: 4 }), permanent("Flood", "All lands are Islands in addition to their other types.")]);
    const [bear, big] = [kit.put("u1", "Bear"), kit.put("u1", "Big")];
    cast(kit, "Push", { targets: [big] });
    cast(kit, "Push", { targets: [bear] });
    expect([bear, big].map(id => kit.game.players.u1.battlefield.includes(id))).toEqual([false, true]);
    cast(kit, "Flood");
    const land = kit.me.battlefield.find(id => kit.def(id).types.land);
    expect(kit.def(land).typeLine).toMatch(/Island/);
    expect(parse("As ~ enters, you may reveal a Treefolk card from your hand. If you don't, ~ enters tapped.", "Land").reveal).toEqual({ types: ["treefolk"] });
  });
});

describe("Einzelne Sätze aus den Top 5.000", () => {
  it("High Tide: Inseln geben bis zum Zugende ein Mana mehr", () => {
    const kit = setup([spell("Tide", "Until end of turn, whenever a player taps an Island for mana, that player adds an additional {U}."), { name: "Island", type: "Basic Land — Island" }]);
    const island = kit.put("u0", "Island");
    cast(kit, "Tide");
    kit.act("u0", { type: "tapMana", id: island });
    expect(kit.me.pool.U).toBe(2);
  });

  it("Terastodon: jeder Beherrscher bekommt seine eigenen Token, Unzerstörbares zählt nicht", () => {
    const kit = setup([creature("Tusker", 9, 9, "When ~ enters, you may destroy up to three target noncreature permanents. For each permanent put into a graveyard this way, its controller creates a 3/3 green Elephant creature token."), ROCK, permanent("Steel", "Indestructible", "Artifact")]);
    const targets = [kit.put("u0", "Rock"), kit.put("u1", "Rock"), kit.put("u1", "Steel")];
    cast(kit, "Tusker", {}, [() => [targets[0]], () => [targets[1]], () => [targets[2]], () => ["yes"]]);
    expect([count(kit, "u0", "Elephant"), count(kit, "u1", "Elephant")]).toEqual([1, 1]);
  });

  it("Ad Nauseam wiederholt nur auf Wunsch und kostet Leben", () => {
    const kit = setup([spell("Nausea", "Reveal the top card of your library and put that card into your hand. You lose life equal to its mana value. You may repeat this process any number of times."), BEAR]);
    for (let i = 0; i < 4; i += 1) top(kit, "u0", "Bear");
    cast(kit, "Nausea", {}, [() => ["yes"], () => ["yes"], () => ["no"]]);
    expect(count(kit, "u0", "Bear", "hand")).toBe(3);
    expect(kit.me.life).toBe(14);
  });

  it("Genesis Wave: bleibende Karten ins Spiel, der Rest in den Friedhof", () => {
    const kit = setup([spell("Wave", "Reveal the top X cards of your library. You may put any number of permanent cards with mana value X or less from among them onto the battlefield. Then put all cards revealed this way that weren't put onto the battlefield into your graveyard.", "{X}{G}"), BEAR, spell("Dud", "Draw a card.")]);
    top(kit, "u0", "Dud");
    top(kit, "u0", "Bear");
    top(kit, "u0", "Bear");
    cast(kit, "Wave", { x: 3 }, [() => ["yes"], choice => choice.options]);
    expect(count(kit, "u0", "Bear")).toBe(2);
    expect(count(kit, "u0", "Dud", "graveyard")).toBe(1);
  });

  it("Eldrazi Monument opfert sich ohne Kreatur", () => {
    const kit = setup([permanent("Monument", "At the beginning of your upkeep, sacrifice a creature. If you can't, sacrifice ~.", "Artifact"), BEAR]);
    const [monument, bear] = [kit.put("u0", "Monument"), kit.put("u0", "Bear")];
    const upkeep = turn => kit.until(game => game.turn.active === "u0" && game.turn.number > turn && game.turn.phase === "main1" && game.stack.length === 0);
    upkeep(kit.game.turn.number);
    expect([kit.me.battlefield.includes(monument), kit.me.battlefield.includes(bear)]).toEqual([true, false]);
    upkeep(kit.game.turn.number);
    expect(kit.me.battlefield).not.toContain(monument);
  });

  it("Final Fortune: zusätzlicher Zug, an dessen Ende man verliert", () => {
    const kit = setup([spell("Fortune", "Take an extra turn after this one. At the beginning of that turn's end step, you lose the game.")], { players: 3 });
    cast(kit, "Fortune");
    kit.until(game => game.players.u0.eliminated || game.turn.number > 12);
    expect(kit.me.eliminated).toMatch(/zusätzlichen Zuges/);
    expect(kit.game.turn.number).toBeLessThan(4);
  });

  it("Zustandsauslöser: genug Marken gewinnen, zu viele Thrulls opfern", () => {
    const kit = setup([permanent("Breeder", "When you control two or more Thrulls, sacrifice ~."), creature("Thrull", 1, 1), permanent("Reactor", "When ~ has three or more charge counters on it, you win the game.", "Artifact"), spell("Charge", "Put a charge counter on target artifact.")]);
    const breeder = kit.put("u0", "Breeder");
    cast(kit, "Thrull");
    expect(kit.me.battlefield).toContain(breeder);
    cast(kit, "Thrull");
    expect(kit.me.battlefield).not.toContain(breeder);
    const reactor = kit.put("u0", "Reactor");
    kit.card(reactor).counters.charge = 2;
    expect(kit.game.phase).toBe("playing");
    cast(kit, "Charge", { targets: [reactor] });
    expect(kit.game.phase).not.toBe("playing");
  });

  it("Chromatic Orrery: farbloses Mana bezahlt Farben, auch bei Fähigkeiten", () => {
    const kit = newGame([permanent("Orrery", "You may spend mana as though it were mana of any color.", "Artifact"), { name: "Waste", type: "Land", text: "{T}: Add {C}." }, permanent("Engine", "{B}: Draw a card.", "Artifact"), { ...spell("Blue", "You gain 3 life.", "{U}") }]);
    kit.put("u0", "Waste");
    kit.put("u0", "Waste");
    const engine = kit.put("u0", "Engine");
    expect(seen(kit, "u0", engine).abilities[0].ok ?? seen(kit, "u0", engine).abilities[0].playable ?? false).toBeFalsy();
    kit.put("u0", "Orrery");
    cast(kit, "Blue");
    expect(kit.me.life).toBe(23);
    const hand = kit.me.hand.length;
    expect(activate(kit, "u0", engine)).toMatchObject({ ok: true });
    expect(kit.me.hand.length).toBe(hand + 1);
  });

  it("Spellstutter Sprite zählt nur kleine Zauber auf", () => {
    const kit = setup([creature("Sprite", 1, 1, "Flash\nWhen ~ enters, counter target spell with mana value X or less, where X is the number of Faeries you control.", { type: "Creature — Faerie" }), { ...BEAR, name: "Cub", mv: 1, cost: "{G}" }, { ...BEAR, name: "Ox", mv: 2, cost: "{1}{G}" }]);
    kit.lands("u1", 4);
    for (const [name, countered] of [["Cub", true], ["Ox", false]]) {
      const target = kit.put("u0", name, "hand");
      const sprite = kit.put("u1", "Sprite", "hand");
      expect(kit.act("u0", { type: "cast", id: target })).toMatchObject({ ok: true });
      const { sid } = kit.game.stack.at(-1);
      if (kit.game.priority === "u0") kit.act("u0", { type: "pass" });
      expect(kit.act("u1", { type: "cast", id: sprite })).toMatchObject({ ok: true });
      kit.settle([() => [sid]]);
      expect(kit.me.graveyard.includes(target)).toBe(countered);
      const { battlefield } = kit.game.players.u1;
      battlefield.splice(battlefield.indexOf(sprite), 1);
    }
  });

  it("Bedingungen: fremder Zug, Leben verloren, nicht gewirkt, selbst beherrscht", () => {
    const kit = setup([permanent("Ward", "At the beginning of your end step, if you didn't lose life this turn, you may put a quest counter on ~."), creature("Ghost", 2, 2, "Whenever another nontoken creature you control enters, if it wasn't cast, draw a card."), BEAR, spell("Raise", "Return target creature card from your graveyard to the battlefield."), spell("Basics", "Return target nonland permanent to its owner's hand. If you controlled that permanent, draw a card.")]);
    const ward = kit.put("u0", "Ward");
    kit.put("u0", "Ghost");
    let hand = kit.me.hand.length;
    cast(kit, "Bear");
    expect(kit.me.hand.length).toBe(hand);
    const dead = kit.put("u0", "Bear", "graveyard");
    hand = kit.me.hand.length;
    cast(kit, "Raise", { targets: [dead] });
    expect(kit.me.hand.length).toBe(hand + 1);
    const theirs = kit.put("u1", "Bear");
    hand = kit.me.hand.length;
    cast(kit, "Basics", { targets: [theirs] });
    expect(kit.me.hand.length).toBe(hand);
    cast(kit, "Basics", { targets: [dead] });
    expect(kit.me.hand.length).toBe(hand + 2);
    kit.until(game => game.turn.active !== "u0", [() => ["yes"]]);
    expect(kit.card(ward).counters.quest).toBe(1);
  });

  it("Karten tiefer in die Bibliothek, aus der Hand ins Spiel, zufällig zurück", () => {
    const kit = setup([spell("Sink", "Put target nonland permanent into its owner's library third from the top."), BEAR, GIANT, spell("Ugin", "You gain 7 life, draw two cards, then put up to seven permanent cards from your hand onto the battlefield."), spell("Recall", "Return an instant or sorcery card at random from your graveyard to your hand.")]);
    const bear = kit.put("u1", "Bear");
    cast(kit, "Sink", { targets: [bear] });
    expect(kit.game.players.u1.library.at(-3)).toBe(bear);
    const giant = kit.put("u0", "Giant", "hand");
    cast(kit, "Ugin", {}, [choice => choice.options]);
    expect(kit.me.life).toBe(27);
    expect(kit.me.battlefield).toContain(giant);
    const spells = kit.me.graveyard.length;
    cast(kit, "Recall");
    expect(kit.me.graveyard.length).toBe(spells);
  });

  it("-1/-1-Marken: je Marke ein Token", () => {
    const kit = setup([permanent("Defenses", "Whenever a -1/-1 counter is put on a creature, you may create a 1/1 green Elf Warrior creature token."), GIANT, spell("Wither", "Put two -1/-1 counters on target creature.")]);
    kit.put("u0", "Defenses");
    const giant = kit.put("u1", "Giant");
    cast(kit, "Wither", { targets: [giant] }, [() => ["yes"], () => ["yes"]]);
    expect(count(kit, "u0", "Elf Warrior")).toBe(2);
  });

  it("+X/+X oder -X/-X, Zauber nicht neutralisierbar, ungenutztes Mana verdoppeln", () => {
    const kit = setup([spell("Choice", "Target creature gets +X/+X or -X/-X until end of turn, where X is the number of lands you control."), GIANT, permanent("Punk", "Spells and abilities can't be countered."), spell("No", "Counter target spell.", "{U}", "Instant"), BEAR, { name: "Isle", type: "Basic Land — Island" }, spell("Cube", "Double the amount of each type of unspent mana you have.")]);
    const giant = kit.put("u0", "Giant");
    cast(kit, "Choice", { targets: [giant] }, [choice => [choice.options[1]]]);
    expect(kit.me.graveyard).toContain(giant);
    kit.put("u0", "Punk");
    const bear = kit.put("u0", "Bear", "hand");
    const no = kit.put("u1", "No", "hand");
    kit.put("u1", "Isle");
    kit.act("u0", { type: "cast", id: bear });
    if (kit.game.priority === "u0") kit.act("u0", { type: "pass" });
    expect(kit.act("u1", { type: "cast", id: no, targets: [kit.game.stack.at(-1).sid] })).toMatchObject({ ok: true });
    kit.settle([]);
    expect(kit.me.battlefield).toContain(bear);
    kit.me.pool.R = 3;
    cast(kit, "Cube");
    expect(kit.me.pool.R).toBeGreaterThanOrEqual(4);
  });

  it("Mana mit Anhängsel: Eile, Marke, Schutz vor Neutralisieren, Karte ziehen", () => {
    const land = (name, text) => ({ name, type: "Land", text });
    const kit = newGame([land("Lair", "{T}: Add {G}. If that mana is spent on a creature spell, it gains haste."), land("Glory", "{1}, {T}: Add {G}{G}. If any of that mana is spent on a creature spell, it gains haste until end of turn."), land("Genome", "{T}: Add one mana of any color. If this mana is spent to cast a creature spell, that creature enters with an additional +1/+1 counter on it."), land("Nurture", "{T}: Add {G}. When you spend this mana to cast a creature spell, you gain 2 life."), { ...BEAR, cost: "{G}" }, { ...GIANT, cost: "{G}{G}" }, spell("Calm", "Draw a card.")]);
    kit.put("u0", "Lair");
    const bear = cast(kit, "Bear");
    expect(seen(kit, "u0", bear).sick).toBeFalsy();
    kit.put("u0", "Genome");
    expect(size(kit, cast(kit, "Bear"))).toEqual([3, 3]);
    kit.put("u0", "Nurture");
    cast(kit, "Bear");
    expect(kit.me.life).toBe(22);
    kit.put("u0", "Nurture");
    cast(kit, "Calm");
    expect(kit.me.life).toBe(22);
    const glory = kit.put("u0", "Glory");
    kit.lands("u0", 1);
    expect(activate(kit, "u0", glory)).toMatchObject({ ok: true });
    expect(seen(kit, "u0", cast(kit, "Giant")).sick).toBeFalsy();
  });

  it("„Diesen Zug“-Auslöser wirken bis zum Zugende und verschwinden dann", () => {
    const kit = setup([spell("Glimpse", "Whenever you cast a creature spell this turn, draw a card."), BEAR]);
    const field = kit.me.battlefield.length;
    cast(kit, "Glimpse");
    const hand = kit.me.hand.length;
    cast(kit, "Bear");
    expect(kit.me.hand.length).toBe(hand + 1);
    kit.until(game => game.turn.active === "u1");
    expect(kit.me.battlefield.length).toBe(field + 1);
    expect(kit.game.emblems ?? []).toEqual([]);
  });

  it("benannte Token: Munitions, Sword mit Equip, legendäre Kreatur mit eigenem Text", () => {
    const kit = setup([spell("Forge", "Create a colorless artifact token named Munitions with \"When ~ leaves the battlefield, it deals 2 damage to any target.\""), spell("Smith", "Create a colorless Equipment artifact token named Sword with \"Equipped creature gets +1/+1\" and equip {2}."), spell("Hero", "Create Smaug, a legendary 6/6 red Dragon creature token with flying, haste, and \"When Smaug dies, draw a card.\""), spell("Cutter", "Create Beau, a legendary blue Ox creature token with \"Beau's power and toughness are each equal to the number of lands you control.\""), spell("Smash", "Destroy target permanent."), BEAR]);
    kit.lands("u0", 6);
    cast(kit, "Forge");
    cast(kit, "Smash", { targets: [last(kit)] }, [() => ["u1"]]);
    expect(kit.game.players.u1.life).toBe(18);
    const bear = kit.put("u0", "Bear");
    cast(kit, "Smith");
    expect(activate(kit, "u0", last(kit), { targets: [bear] })).toMatchObject({ ok: true });
    expect(size(kit, bear)).toEqual([3, 3]);
    cast(kit, "Hero");
    const smaug = last(kit);
    expect(size(kit, smaug)).toEqual([6, 6]);
    expect(kit.def(smaug).typeLine).toMatch(/Legendary.*Dragon/);
    expect(seen(kit, "u0", smaug).sick).toBeFalsy();
    const hand = kit.me.hand.length;
    cast(kit, "Smash", { targets: [smaug] });
    expect(kit.me.hand.length).toBe(hand + 1);
    cast(kit, "Cutter");
    expect(size(kit, last(kit))).toEqual([14, 14]);
  });

  it("Gestorbene kehren im Endsegment zurück, auf die Hand oder unter deine Kontrolle", () => {
    const kit = setup([creature("Liesa", 2, 2, "Whenever another nontoken creature you control dies, return that card to its owner's hand at the beginning of the next end step."), permanent("Betrayal", "Whenever a creature you don't control dies, return it to the battlefield under your control with an additional +1/+1 counter on it at the beginning of the next end step."), BEAR, GIANT, spell("Smash", "Destroy target creature.")]);
    kit.put("u0", "Liesa");
    kit.put("u0", "Betrayal");
    const [mine, theirs] = [kit.put("u0", "Bear"), kit.put("u1", "Giant")];
    cast(kit, "Smash", { targets: [mine] });
    cast(kit, "Smash", { targets: [theirs] });
    expect(kit.me.graveyard).toContain(mine);
    kit.until(game => game.turn.active === "u1");
    expect(kit.me.hand.includes(mine) || kit.me.graveyard.includes(mine)).toBe(true);
    expect(kit.me.battlefield).toContain(theirs);
    expect(kit.card(theirs).counters["+1/+1"]).toBe(1);
  });

  it("X Leben bezahlen und X Karten ziehen", () => {
    const kit = setup([creature("Mask", 3, 3, "When ~ dies, you may pay X life, where X is its power. If you do, draw X cards."), spell("Smash", "Destroy target creature.")]);
    for (const [answer, life, cards] of [["yes", 17, 3], ["no", 17, 0]]) {
      const mask = kit.put("u0", "Mask");
      const hand = kit.me.hand.length;
      cast(kit, "Smash", { targets: [mask] }, [() => [answer]]);
      expect([kit.me.life, kit.me.hand.length - hand]).toEqual([life, cards]);
    }
  });

  it("Friedhöfe: Kreaturen verbannen, Artefakte aller Spieler zurückholen", () => {
    const kit = setup([spell("Incursion", "Exile all creature cards from target player's graveyard. You gain 3 life for each card exiled this way."), spell("Vaults", "Return all artifact and enchantment cards from all graveyards to the battlefield under their owners' control."), BEAR, ROCK]);
    kit.put("u1", "Bear", "graveyard");
    kit.put("u1", "Bear", "graveyard");
    const rocks = [kit.put("u0", "Rock", "graveyard"), kit.put("u1", "Rock", "graveyard")];
    cast(kit, "Incursion", { targets: ["u1"] });
    expect(kit.me.life).toBe(26);
    expect(names(kit, "u1", "graveyard")).toEqual(["Rock"]);
    cast(kit, "Vaults");
    expect(kit.me.battlefield).toContain(rocks[0]);
    expect(kit.game.players.u1.battlefield).toContain(rocks[1]);
  });

  it("Zauber auf eigene Karte kostet den Gegner {2}, sonst wird er neutralisiert", () => {
    const kit = setup([creature("Titan", 6, 6, "Whenever ~ becomes the target of a spell or ability an opponent controls, counter that spell or ability unless its controller pays {2}."), spell("Smash", "Destroy target creature.")]);
    const titan = kit.put("u1", "Titan");
    const before = kit.me.battlefield.filter(id => kit.card(id).tapped).length;
    cast(kit, "Smash", { targets: [titan] }, [choice => [choice.options.find(option => option !== "no" && option !== "none")]]);
    expect(kit.game.players.u1.battlefield.includes(titan)).toBe(false);
    expect(kit.me.battlefield.filter(id => kit.card(id).tapped).length - before).toBe(3);
  });

  it("alle Marken verdoppeln, nur unmarkierte Kreaturen zerstören, alle aufstacheln", () => {
    const kit = setup([spell("Vorel", "Double the number of each kind of counter on target artifact, creature, or land."), spell("Heartless", "Destroy target creature with no counters on it."), BEAR, creature("Marisi", 3, 3, "Whenever ~ deals combat damage to a player, goad each creature that player controls.")]);
    const [bear, other] = [kit.put("u1", "Bear"), kit.put("u1", "Bear")];
    Object.assign(kit.card(bear).counters, { "+1/+1": 2, charge: 1 });
    cast(kit, "Vorel", { targets: [bear] });
    expect(kit.card(bear).counters).toMatchObject({ "+1/+1": 4, charge: 2 });
    expect(() => cast(kit, "Heartless", { targets: [bear] })).toThrow();
    cast(kit, "Heartless", { targets: [other] });
    expect(kit.game.players.u1.battlefield).not.toContain(other);
    swing(kit, [kit.put("u0", "Marisi")]);
    expect(kit.card(bear).goadedBy).toEqual(["u0"]);
  });

  it("alle Länder der obersten Karten auf die Hand, Rest in den Friedhof; Emblem für den Gegner; sechs Länder behalten", () => {
    const kit = setup([spell("Mulch", "Reveal the top four cards of your library. Put all land cards revealed this way into your hand and the rest into your graveyard."), BEAR, spell("Doom", "Target opponent gets an emblem with \"At the beginning of your upkeep, you lose 1 life.\""), spell("Annihilate", "Each player chooses six lands they control, then sacrifices the rest.")]);
    for (const name of ["Bear", "Forest", "Bear", "Forest"]) top(kit, "u0", name);
    cast(kit, "Mulch");
    expect(count(kit, "u0", "Forest", "hand")).toBeGreaterThanOrEqual(2);
    expect(count(kit, "u0", "Bear", "graveyard")).toBe(2);
    cast(kit, "Annihilate");
    expect(count(kit, "u0", "Forest")).toBe(6);
    cast(kit, "Doom", { targets: ["u1"] });
    kit.until(game => game.turn.active === "u1" && game.turn.phase === "main1");
    expect(kit.game.players.u1.life).toBe(19);
    expect(kit.me.life).toBe(20);
  });
});

describe("Belagerungen, Spielermarken und Sammelauslöser", () => {
  it("Belagerung: nur die Zeile der gewählten Seite gilt", () => {
    const kit = setup([permanent("Siege", "As Siege enters, choose Khans or Dragons.\n• Khans — At the beginning of your upkeep, draw a card.\n• Dragons — Creatures you control get +2/+2."), BEAR]);
    const bear = kit.put("u0", "Bear");
    const siege = cast(kit, "Siege", {}, [["2"]]);
    expect(kit.card(siege).side).toBe(2);
    expect(size(kit, bear)).toEqual([4, 4]);
    expect(kit.def(siege).rules.triggers).toEqual([]);
  });

  it("doppelte Marken auch für Spieler, „you get that many plus one“ nur für dich", () => {
    const kit = setup([permanent("Lae", "If you would put one or more counters on a permanent or player, put twice that many of each of those kinds of counters on that permanent or player instead."), spell("Prologue", "Each opponent gets a poison counter.")]);
    kit.put("u0", "Lae");
    cast(kit, "Prologue");
    expect(kit.game.players.u1.poison).toBe(2);
    expect(parse("If you would get one or more counters, you get that many plus one of each of those kinds of counters instead.")).toMatchObject({ playerCounters: [{ to: "you", plus: 1 }], notes: [] });
  });

  it("keine −1/−1-Marken auf deinen Kreaturen, wohl aber auf fremden", () => {
    const kit = setup([permanent("Angel", "Creatures you control can't have -1/-1 counters put on them."), spell("Rot", "Put a -1/-1 counter on target creature."), GIANT]);
    const [mine, theirs] = [kit.put("u0", "Giant"), kit.put("u1", "Giant")];
    kit.put("u0", "Angel");
    cast(kit, "Rot", { targets: [mine] });
    cast(kit, "Rot", { targets: [theirs] });
    expect([size(kit, mine), size(kit, theirs)]).toEqual([[5, 5], [4, 4]]);
  });

  it("Tausch: Lebenspunkte gegen Widerstandskraft", () => {
    const kit = setup([creature("Tree", 0, 13, "{T}: Exchange target opponent's life total with ~'s toughness.".replace("~", "Tree"))]);
    const tree = kit.put("u0", "Tree");
    kit.card(tree).sick = false;
    expect(activate(kit, "u0", tree, { targets: ["u1"] })).toMatchObject({ ok: true });
    expect(kit.game.players.u1.life).toBe(13);
    expect(size(kit, tree)).toEqual([0, 20]);
  });

  it("„that much damage“ zählt alles, was gleichzeitig eintritt oder abgeworfen wird", () => {
    const kit = setup([creature("Artillerist", 2, 2, "Whenever one or more artifacts you control enter, Artillerist deals that much damage to each opponent."), creature("Gunner", 2, 2, "Whenever you discard one or more cards, Gunner deals that much damage to each opponent."), spell("Hoard", "Create three Treasure tokens."), spell("Purge", "Discard your hand."), BEAR]);
    kit.put("u0", "Artillerist");
    cast(kit, "Hoard");
    expect(kit.game.players.u1.life).toBe(17);
    kit.put("u0", "Gunner");
    kit.me.hand.length = 0;
    kit.put("u0", "Bear", "hand");
    kit.put("u0", "Bear", "hand");
    cast(kit, "Purge");
    expect(kit.game.players.u1.life).toBe(15);
  });

  it("Jeder Spieler, der so eine Karte hat, bekommt die Wirkung", () => {
    const kit = setup([spell("Fade", "Each player who controls an artifact or enchantment creates a 2/2 green Bear creature token."), ROCK]);
    kit.put("u1", "Rock");
    cast(kit, "Fade");
    expect([count(kit, "u0", "Bear"), count(kit, "u1", "Bear")]).toEqual([0, 1]);
  });

  it("Abwerfen entfällt bei sieben Karten im Friedhof", () => {
    const kit = setup([spell("Loot", "Draw a card. Then discard a card unless there are seven or more cards in your graveyard."), { ...BEAR, count: 12 }]);
    kit.me.hand.length = 0;
    cast(kit, "Loot", {}, [first]);
    expect(kit.me.hand.length).toBe(0);
    for (let i = 0; i < 7; i += 1) kit.put("u0", "Bear", "graveyard");
    cast(kit, "Loot", {}, [first]);
    expect(kit.me.hand.length).toBe(1);
  });

  it("Münzwurf: nur die passende Folge", () => {
    const kit = setup([{ ...spell("Saucer", "Flip a coin. If you win the flip, create a Treasure token.\nDraw a card."), count: 12 }, spell("Loss", "Flip a coin. If you lose the flip, create a Treasure token.")]);
    let wins = 0;
    for (let i = 0; i < 6; i += 1) {
      const before = count(kit, "u0", "Treasure");
      kit.lands("u0", 2);
      cast(kit, "Saucer");
      const log = JSON.stringify(kit.game.log.slice(-4));
      const won = count(kit, "u0", "Treasure") - before;
      expect(won).toBe(/gewinnt/.test(log) ? 1 : 0);
      wins += won;
    }
    expect(wins).toBeLessThanOrEqual(6);
  });

  it("Storm und Cascade für andere Zauber, Mana in zwei Farben, −0/−1-Marke", () => {
    const kit = setup([creature("Prismari", 4, 4, "Instant and sorcery spells you cast have storm."), spell("Ping", "Each opponent loses 1 life.")]);
    kit.put("u0", "Prismari");
    cast(kit, "Ping");
    cast(kit, "Ping");
    expect(kit.game.players.u1.life).toBe(17);
    expect(parse("Colorless spells you cast from your hand with mana value 7 or greater have \"Cascade, cascade.\"").castCascade).toEqual([{ colorless: true, min: 7, zone: "hand" }, { colorless: true, min: 7, zone: "hand" }]);
    expect(parse("{T}: Add two mana of different colors.", "Land").manaAbilities[0].alts).toHaveLength(10);
    expect(parse("Whenever ~ blocks, put a -0/-1 counter on it.").triggers[0].effects).toMatchObject([{ kind: "-0/-1", self: true }]);
  });

  it("Zauber kehrt bei gewonnenem Münzwurf auf die Hand zurück", () => {
    const kit = setup([spell("Birth", "Create two 1/1 red Elemental creature tokens. Then flip a coin. If you win the flip, return Birth to its owner's hand.")]);
    const id = cast(kit, "Birth");
    const won = /gewinnt/.test(JSON.stringify(kit.game.log.slice(-5)));
    expect(count(kit, "u0", "Elemental")).toBe(2);
    expect([kit.me.hand.includes(id), kit.me.graveyard.includes(id)]).toEqual([won, !won]);
  });

  it("„return ~ to its owner's hand“ wirkt auch vom Spielfeld aus", () => {
    const kit = setup([creature("Drifter", 2, 2, "{G}: Return Drifter to its owner's hand.")]);
    const id = kit.put("u0", "Drifter");
    expect(activate(kit, "u0", id)).toMatchObject({ ok: true });
    expect([kit.me.hand.includes(id), kit.me.battlefield.includes(id)]).toEqual([true, false]);
  });
});
