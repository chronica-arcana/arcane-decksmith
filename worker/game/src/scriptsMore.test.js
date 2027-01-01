/** Einzelabläufe (Fortsetzung): Abläufe aus scriptsMore.js, je einmal durchgespielt. */
import { describe, expect, it } from "vitest";
import { newGame } from "./testkit.js";

const creature = (name, power, toughness, text = "", extra = {}) => ({ name, type: `Creature — ${name}`, cost: "{G}", power, toughness, mv: 2, text, ...extra });
const BEAR = creature("Bear", 2, 2);
const GIANT = creature("Giant", 5, 5, "", { mv: 5 });
const ROCK = { name: "Rock", type: "Artifact", cost: "{1}", mv: 1 };
const GEM = { name: "Gem", type: "Artifact", cost: "{4}", mv: 4 };
const FIELD = { name: "Field", type: "Basic Land — Forest", cost: "", text: "{T}: Add {G}." };
const spell = (name, text, cost = "{G}", type = "Sorcery") => ({ name, type, cost, text });
const setup = (cards, options) => {
  const kit = newGame(cards, options);
  kit.lands("u0", 8);
  return kit;
};
const cast = (kit, name, extra, answers) => {
  const id = kit.put("u0", name, "hand");
  kit.cast(id, extra, answers);
  return id;
};
const use = (kit, id, extra = {}, answers = []) => {
  const index = kit.def(id).rules.activated.find(ability => ability.effects.some(effect => effect.type === "script")).index;
  expect(kit.act("u0", { type: "activate", id, index, ...extra })).toMatchObject({ ok: true });
  kit.settle(answers);
};
const names = (kit, uid, zone = "battlefield") => kit.game.players[uid][zone].map(id => kit.def(id).name);
const count = (kit, uid, name, zone) => names(kit, uid, zone).filter(item => item === name).length;
const artifact = (name, text) => ({ name, type: "Artifact", cost: "{1}", mv: 1, text });
const swing = (kit, ids, answers = []) => {
  kit.until(game => game.turn.active === "u0" && game.turn.phase === "attackers" && game.stack.length === 0);
  expect(kit.act("u0", { type: "declareAttackers", attackers: ids.map(id => ({ id, target: "u1" })) })).toMatchObject({ ok: true });
  kit.until(game => game.turn.phase === "main2" || game.turn.phase === "end", answers);
};
/** Bibliothek gezielt belegen (letzte Karte = oben). */
const stack = (kit, uid, cards) => cards.map(name => {
  const id = kit.put(uid, name, "hand");
  const player = kit.game.players[uid];
  player.hand.splice(player.hand.indexOf(id), 1);
  player.library.push(id);
  return id;
});

const gy = (kit, uid, ...cards) => cards.map(name => kit.put(uid, name, "graveyard"));
const ENTERS = text => `When ~ enters, ${text}`;

describe("Einzelabläufe, Teil 2", () => {
  it("Starfall, Necromantic Selection und Deadly Tempest nach dem Rundumschlag", () => {
    const kit = setup([spell("Select", "Destroy all creatures, then return a creature card put into a graveyard this way to the battlefield under your control."), spell("Tempest", "Destroy all creatures. Each player loses life equal to the number of creatures they controlled that were destroyed this way."), BEAR, GIANT]);
    const [old] = gy(kit, "u1", "Giant");
    const giant = kit.put("u1", "Giant");
    kit.put("u0", "Bear");
    cast(kit, "Select", {}, [choice => {
      expect(choice.options).not.toContain(old);
      return [giant];
    }]);
    expect(kit.me.battlefield).toContain(giant);
    kit.put("u0", "Bear");
    kit.put("u1", "Bear");
    const before = [kit.me.life, kit.game.players.u1.life];
    cast(kit, "Tempest");
    expect([kit.me.life, kit.game.players.u1.life]).toEqual([before[0] - 2, before[1] - 1]);
  });

  it("Whelming Wave und Scourge of Fleets räumen auf die Hand", () => {
    const island = { name: "Isle", type: "Basic Land — Island", cost: "", text: "{T}: Add {U}." };
    const kit = setup([spell("Wave", "Return all creatures to their owners' hands except for Krakens, Leviathans, Octopuses, and Serpents."), creature("Kraken", 6, 6, ENTERS("return each creature your opponents control with toughness X or less to its owner's hand, where X is the number of Islands you control.")), BEAR, GIANT, creature("Octopus", 1, 1), island]);
    for (const name of ["Octopus", "Bear", "Giant"]) kit.put("u1", name);
    kit.put("u0", "Isle");
    kit.put("u0", "Isle");
    cast(kit, "Kraken");
    expect(names(kit, "u1").filter(name => name !== "Field")).toEqual(["Giant"]);
    kit.put("u1", "Octopus");
    cast(kit, "Wave");
    expect(names(kit, "u1").filter(name => name !== "Field")).toEqual(["Octopus"]);
    expect(count(kit, "u0", "Kraken")).toBe(1);
  });

  it("Berserk: verdoppelt die Stärke, der Angreifer fällt am Zugende", () => {
    const kit = setup([spell("Rage", "Target creature gains trample and gets +X/+0 until end of turn, where X is its power. At the beginning of the next end step, destroy that creature if it attacked this turn.", "{G}", "Instant"), BEAR]);
    const [one, two] = [kit.put("u0", "Bear"), kit.put("u0", "Bear")];
    cast(kit, "Rage", { targets: [one] });
    cast(kit, "Rage", { targets: [two] });
    expect(kit.power(one)).toBe(4);
    swing(kit, [one]);
    kit.until(game => game.turn.active === "u1");
    expect(kit.me.graveyard).toContain(one);
    expect(kit.me.battlefield).toContain(two);
  });

  it("Feral Ghoul verteilt Strahlung, Ramos zählt Farben", () => {
    const kit = setup([creature("Ghoul", 3, 3, "When ~ dies, each opponent gets a number of rad counters equal to its power."), creature("Ramos", 4, 4, "Whenever you cast a spell, put a +1/+1 counter on ~ for each of that spell's colors."), spell("Kill", "Destroy target creature."), ROCK]);
    const ghoul = kit.put("u0", "Ghoul");
    const ramos = kit.put("u0", "Ramos");
    cast(kit, "Kill", { targets: [ghoul] });
    expect(kit.game.players.u1.rad).toBe(3);
    cast(kit, "Rock");
    expect(kit.game.cards[ramos].counters["+1/+1"]).toBe(1);
  });

  it("High Perfect Morcant: der Gegner wählt selbst", () => {
    const kit = setup([creature("Elf", 4, 4, ENTERS("each opponent blights 1.")), BEAR, GIANT]);
    const giant = kit.put("u1", "Giant");
    kit.put("u1", "Bear");
    cast(kit, "Elf", {}, [choice => {
      expect(choice.userId).toBe("u1");
      return [giant];
    }]);
    expect(kit.game.cards[giant].counters["-1/-1"]).toBe(1);
  });

  it("Mathemagics und Thirst for Discovery", () => {
    const kit = setup([spell("Math", "Target player draws 2ˣ cards.", "{X}{G}"), spell("Thirst", "Draw three cards. Then discard two cards unless you discard a basic land card."), BEAR, FIELD]);
    const hand = kit.game.players.u1.hand.length;
    cast(kit, "Math", { x: 2, targets: ["u1"] });
    expect(kit.game.players.u1.hand.length).toBe(hand + 4);
    const land = kit.put("u0", "Field", "hand");
    cast(kit, "Thirst", {}, [[land]]);
    expect(names(kit, "u0", "graveyard").sort()).toEqual(["Field", "Math", "Thirst"]);
    const two = [kit.put("u0", "Bear", "hand"), kit.put("u0", "Bear", "hand")];
    cast(kit, "Thirst", {}, [[], two]);
    expect(kit.me.graveyard).toEqual(expect.arrayContaining(two));
  });

  it("Felothar zieht nach Widerstandskraft und wirft nach Stärke ab", () => {
    const kit = setup([creature("Felo", 0, 5, "{T}, Sacrifice another creature: Draw cards equal to the sacrificed creature's toughness, then discard cards equal to its power."), creature("Wall", 1, 4)]);
    const felo = kit.put("u0", "Felo");
    const wall = kit.put("u0", "Wall");
    const hand = kit.me.hand.length;
    use(kit, felo, { pay: [wall] }, [choice => {
      expect([choice.min, choice.max]).toEqual([1, 1]);
      return choice.options.slice(0, 1);
    }]);
    expect(kit.me.hand.length).toBe(hand + 3);
  });

  it("Suchen: Stonehewer Giant, Dina's Guidance und Long-Term Plans", () => {
    const blade = { name: "Blade", type: "Artifact — Equipment", cost: "{2}", mv: 2, text: "Equipped creature gets +2/+2.\nEquip {2}" };
    const kit = setup([creature("Smith", 4, 4, "{1}, {T}: Search your library for an Equipment card, put it onto the battlefield, attach it to a creature you control, then shuffle."), spell("Guide", "Search your library for a creature card, reveal it, put it into your hand or graveyard, then shuffle."), spell("Plan", "Search your library for a card, then shuffle and put that card third from the top."), blade, BEAR, GIANT]);
    const smith = kit.put("u0", "Smith");
    const [gear, bear, giant] = stack(kit, "u0", ["Blade", "Bear", "Giant"]);
    use(kit, smith, {}, [[gear], [smith]]);
    expect(kit.power(smith)).toBe(6);
    cast(kit, "Guide", {}, [[bear], ["graveyard"]]);
    expect(kit.me.graveyard).toContain(bear);
    expect(kit.me.library).not.toContain(bear);
    cast(kit, "Plan", {}, [[giant]]);
    expect(kit.me.library.at(-3)).toBe(giant);
  });

  it("Tasha's Hideous Laughter und Slaughter the Strong", () => {
    const kit = setup([spell("Laugh", "Each opponent exiles cards from the top of their library until that player has exiled cards with total mana value 9 or greater."), spell("Cull", "Each player chooses any number of creatures they control with total power 4 or less, then sacrifices all other creatures they control."), BEAR, GIANT]);
    stack(kit, "u1", ["Giant", "Giant", "Bear", "Giant"]);
    cast(kit, "Laugh");
    expect(names(kit, "u1", "exile")).toEqual(["Giant", "Bear", "Giant"]);
    const bears = [1, 2, 3].map(() => kit.put("u0", "Bear"));
    const giant = kit.put("u1", "Giant");
    cast(kit, "Cull", {}, [[bears[0]], [bears[1]]]);
    expect(kit.me.battlefield).toEqual(expect.arrayContaining(bears.slice(0, 2)));
    expect(kit.me.graveyard).toContain(bears[2]);
    expect(kit.game.players.u1.graveyard).toContain(giant);
  });

  it("Aetherspouts: der Besitzer wählt oben oder unten", () => {
    const kit = setup([spell("Spout", "For each attacking creature, its owner puts it on their choice of the top or bottom of their library.", "{G}", "Instant"), BEAR, GIANT]);
    const [bear, giant] = [kit.put("u0", "Bear"), kit.put("u0", "Giant")];
    const wind = kit.put("u0", "Spout", "hand");
    kit.until(game => game.turn.active === "u0" && game.turn.phase === "attackers" && game.stack.length === 0);
    kit.act("u0", { type: "declareAttackers", attackers: [bear, giant].map(id => ({ id, target: "u1" })) });
    kit.cast(wind, {}, [["top"], ["bottom"]]);
    expect(kit.me.library.at(-1)).toBe(bear);
    expect(kit.me.library[0]).toBe(giant);
  });

  it("Aufdecken: Atraxa und Muxus", () => {
    const kit = setup([creature("Atraxa", 7, 7, ENTERS("reveal the top ten cards of your library. For each card type, you may put a card of that type from among the revealed cards into your hand. Put the rest on the bottom of your library in a random order.")), creature("Goblin", 1, 1), creature("Muxus", 4, 4, ENTERS("reveal the top six cards of your library. Put all Goblin creature cards with mana value 5 or less from among them onto the battlefield and the rest on the bottom of your library in a random order.")), BEAR, ROCK, FIELD]);
    const top = stack(kit, "u0", ["Rock", "Rock", "Bear", "Bear", "Bear", "Field", "Goblin", "Goblin", "Goblin", "Goblin"]);
    const atraxa = kit.put("u0", "Atraxa", "hand");
    const size = kit.me.library.length;
    kit.cast(atraxa, {}, [[top[0]], [top[2]], [top[5]]]);
    expect(kit.me.hand).toEqual(expect.arrayContaining([top[0], top[2], top[5]]));
    expect(kit.me.library.length).toBe(size - 3);
    expect(kit.me.library.slice(0, 7)).toEqual(expect.arrayContaining([top[1], top[3], top[9]]));
    stack(kit, "u0", ["Goblin", "Bear", "Bear", "Goblin", "Goblin", "Bear", "Field"]);
    cast(kit, "Muxus");
    expect(count(kit, "u0", "Goblin")).toBe(2);
    expect(kit.def(kit.me.library.at(-1)).name).toBe("Goblin");
  });

  it("Lord of the Void und Gyruda stehlen Kreaturen", () => {
    const kit = setup([creature("Lord", 7, 7, "Whenever ~ deals combat damage to a player, exile the top seven cards of that player's library, then put a creature card from among them onto the battlefield under your control."), creature("Gyruda", 6, 6, ENTERS("each player mills four cards. Put a creature card with an even mana value from among the milled cards onto the battlefield under your control.")), BEAR, GIANT]);
    const [, bear] = stack(kit, "u1", ["Giant", "Bear", "Giant", "Giant"]);
    cast(kit, "Gyruda", {}, [choice => {
      expect(choice.options).toContain(bear);
      return [bear];
    }]);
    expect(kit.me.battlefield).toContain(bear);
    const lord = kit.put("u0", "Lord");
    const [giant] = stack(kit, "u1", ["Giant"]);
    swing(kit, [lord], [[giant]]);
    expect(kit.me.battlefield).toContain(giant);
  });

  it("Deadbridge Chant, Extract from Darkness und Skullwinder", () => {
    const kit = setup([spell("Chant", "Choose a card at random in your graveyard. If it's a creature card, put it onto the battlefield. Otherwise, put it into your hand."), spell("Extract", "Each player mills two cards. Then you put a creature card from a graveyard onto the battlefield under your control."), creature("Winder", 1, 3, ENTERS("return target card from your graveyard to your hand, then choose an opponent. That player returns a card from their graveyard to their hand.")), BEAR, GIANT]);
    const [bear] = gy(kit, "u0", "Bear");
    cast(kit, "Chant");
    expect(kit.me.battlefield).toContain(bear);
    const [theirs, other] = gy(kit, "u1", "Giant", "Bear");
    cast(kit, "Extract", {}, [[theirs]]);
    expect(kit.me.battlefield).toContain(theirs);
    const chant = kit.me.graveyard.find(id => kit.def(id).name === "Chant");
    cast(kit, "Winder", {}, [choice => (choice.options.includes(chant) ? [chant] : choice.options.slice(0, 1)), ["u1"], [other]]);
    expect(kit.me.hand).toContain(chant);
    expect(kit.game.players.u1.hand).toContain(other);
  });

  it("Molten Psyche und Alandra zählen Karten", () => {
    const kit = setup([spell("Psyche", "Each player shuffles the cards from their hand into their library, then draws that many cards.\nMetalcraft — If you control three or more artifacts, ~ deals damage to each opponent equal to the number of cards that player has drawn this turn."), creature("Alandra", 2, 4, ENTERS("~ and Drakes you control each get +X/+X until end of turn, where X is the number of cards in your hand.")), creature("Drake", 2, 2), BEAR, ROCK]);
    for (let i = 0; i < 3; i += 1) kit.put("u0", "Rock");
    const { u1 } = kit.game.players;
    const [life, hand] = [u1.life, u1.hand.length];
    cast(kit, "Psyche");
    expect(u1.life).toBe(life - hand);
    const [drake, bear] = [kit.put("u0", "Drake"), kit.put("u0", "Bear")];
    cast(kit, "Alandra");
    expect([kit.power(drake), kit.power(bear)]).toEqual([2 + kit.me.hand.length, 2]);
  });

  it("Amalia räumt nur bei genau der genannten Stärke ab", () => {
    const kit = setup([creature("Amalia", 2, 2, ENTERS("destroy all other creatures if its power is exactly 2.")), creature("Brute", 3, 3, ENTERS("destroy all other creatures if its power is exactly 2.")), BEAR]);
    const bear = kit.put("u1", "Bear");
    cast(kit, "Brute");
    expect(kit.game.players.u1.battlefield).toContain(bear);
    cast(kit, "Amalia");
    expect(kit.game.players.u1.graveyard).toContain(bear);
    expect([count(kit, "u0", "Amalia"), count(kit, "u0", "Brute")]).toEqual([1, 0]);
  });

  it("Neheb und Mana Echoes bringen Mana", () => {
    const kit = setup([spell("Neheb", "You may discard any number of cards. If you do, draw that many cards and add that much {R}. Until end of turn, you don't lose this mana as steps and phases end."), { name: "Echo", type: "Enchantment", cost: "{1}", text: "Whenever a creature enters, you may add an amount of {C} equal to the number of creatures you control that share a creature type with it." }, BEAR, { ...BEAR, name: "Cub" }]);
    const two = [kit.put("u0", "Bear", "hand"), kit.put("u0", "Bear", "hand")];
    const hand = kit.me.hand.length;
    cast(kit, "Neheb", {}, [two]);
    expect(kit.me.pool.R).toBe(2);
    expect(kit.me.hand.length).toBe(hand);
    kit.put("u0", "Echo");
    kit.put("u0", "Cub");
    cast(kit, "Cub", {}, [["yes"]]);
    expect(kit.me.pool.C).toBe(2);
  });

  it("Tymna zahlt je getroffenem Gegner", () => {
    const kit = setup([creature("Tymna", 2, 2, "At the beginning of each of your postcombat main phases, you may pay X life, where X is the number of opponents that were dealt combat damage this turn. If you do, draw X cards.")]);
    const tymna = kit.put("u0", "Tymna");
    kit.until(game => game.turn.active === "u0" && game.turn.phase === "attackers" && game.stack.length === 0);
    const [life, hand] = [kit.me.life, kit.me.hand.length];
    kit.act("u0", { type: "declareAttackers", attackers: [{ id: tymna, target: "u1" }] });
    kit.until(game => game.turn.phase === "main2" && game.stack.length === 0 && !game.choice, [["yes"]]);
    expect([kit.me.life, kit.me.hand.length]).toEqual([life - 1, hand + 1]);
  });

  it("Spielsteine: Dread Summons, Hare Apparent und The Goose Mother", () => {
    const kit = setup([spell("Summon", "Each player mills X cards. For each creature card put into a graveyard this way, you create a tapped 2/2 black Zombie creature token.", "{X}{G}"), creature("Hare", 2, 2, ENTERS("create a number of 1/1 white Rabbit creature tokens equal to the number of other creatures you control named ~.")), creature("Goose", 2, 2, `~ enters with X +1/+1 counters on it.\n${ENTERS("create half X Food tokens, rounded up.")}`, { cost: "{X}{G}" }), BEAR, ROCK]);
    stack(kit, "u0", ["Bear", "Bear"]);
    stack(kit, "u1", ["Rock", "Bear"]);
    cast(kit, "Summon", { x: 2 });
    const zombies = kit.me.battlefield.filter(id => kit.def(id).name.includes("Zombie"));
    expect(zombies).toHaveLength(3);
    expect(zombies.every(id => kit.game.cards[id].tapped)).toBe(true);
    kit.put("u0", "Hare");
    kit.put("u0", "Hare");
    cast(kit, "Hare");
    expect(names(kit, "u0").filter(name => name.includes("Rabbit"))).toHaveLength(2);
    cast(kit, "Goose", { x: 3 });
    expect(names(kit, "u0").filter(name => name.includes("Food"))).toHaveLength(2);
  });

  it("Worldsoul's Rage: Schaden und Länder aus Hand und Friedhof", () => {
    const kit = setup([spell("Soul", "~ deals X damage to any target. Put up to X land cards from your hand and/or graveyard onto the battlefield tapped.", "{X}{G}"), FIELD]);
    const lands = [kit.put("u0", "Field", "hand"), kit.put("u0", "Field", "graveyard")];
    const { life } = kit.game.players.u1;
    cast(kit, "Soul", { x: 2, targets: ["u1"] }, [lands]);
    expect(kit.game.players.u1.life).toBe(life - 2);
    expect(lands.every(id => kit.me.battlefield.includes(id) && kit.game.cards[id].tapped)).toBe(true);
  });

  it("Swarmyard Massacre und Phyresis Outbreak schrumpfen Kreaturen", () => {
    const kit = setup([spell("Swarm", "Create two 1/1 green Squirrel creature tokens. Then each creature that isn't an Insect, Rat, Spider, or Squirrel gets -1/-1 until end of turn for each creature you control that's an Insect, Rat, Spider, or Squirrel."), spell("Break", "Each opponent gets a poison counter. Then each creature your opponents control gets -1/-1 until end of turn for each poison counter its controller has."), BEAR, GIANT]);
    const [bear, giant] = [kit.put("u1", "Bear"), kit.put("u1", "Giant")];
    const mine = kit.put("u0", "Giant");
    cast(kit, "Swarm");
    expect(kit.game.players.u1.graveyard).toContain(bear);
    expect(kit.power(giant)).toBe(3);
    cast(kit, "Break");
    expect([kit.power(giant), kit.power(mine)]).toEqual([2, 3]);
  });

  it("Ghoulish Impetus kehrt im Endsegment an eine neue Kreatur zurück", () => {
    const kit = setup([{ name: "Impetus", type: "Enchantment — Aura", cost: "{G}", text: "Enchant creature\nEnchanted creature gets +1/+1.\nWhen enchanted creature dies, return ~ to the battlefield at the beginning of the next end step." }, spell("Kill", "Destroy target creature."), BEAR, GIANT]);
    const bear = kit.put("u0", "Bear");
    const giant = kit.put("u0", "Giant");
    const aura = cast(kit, "Impetus", { targets: [bear] });
    expect(kit.power(bear)).toBe(3);
    cast(kit, "Kill", { targets: [bear] });
    expect(kit.me.graveyard).toContain(aura);
    kit.until(game => game.turn.active === "u1", [[giant]]);
    expect(kit.me.battlefield).toContain(aura);
    expect(kit.power(giant)).toBe(6);
  });

  it("Victory Chimes, Urza's Bauble und Inspirit", () => {
    const kit = setup([artifact("Chimes", "{T}: A player of your choice adds {C}."), artifact("Bauble", "{T}, Sacrifice ~: Look at a card at random in target player's hand. You draw a card at the beginning of the next turn's upkeep."), artifact("Ship", ENTERS("put your choice of a +1/+1 counter or two charge counters on up to one other target artifact.")), ROCK]);
    const rock = kit.put("u0", "Rock");
    use(kit, kit.put("u0", "Chimes"), {}, [["u1"]]);
    expect(kit.game.players.u1.pool.C).toBe(1);
    const theirs = [...kit.game.players.u1.hand];
    use(kit, kit.put("u0", "Bauble"), { targets: ["u1"] }, [choice => {
      expect(theirs).toContain(choice.options[0]);
      return [];
    }]);
    cast(kit, "Ship", {}, [choice => (choice.options.includes(rock) ? [rock] : choice.options.slice(0, 1)), ["charge"]]);
    expect(kit.game.cards[rock].counters.charge).toBe(2);
  });
});
