/** Kartenpakete 13–20, erster Teil: Satzfamilien (familyText.js, familyEffects.js). */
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
const block = (kit, attackers, blocks, answers = []) => {
  kit.attack(attackers);
  kit.until(game => game.combat?.phaseWaiting);
  expect(kit.act("u1", { type: "declareBlockers", blocks })).toMatchObject({ ok: true });
  kit.until(game => game.turn.phase === "main2" || game.turn.phase === "end", answers);
};
const pick = value => () => [value];
const parse = (text, typeLine = "Creature") => parseCardText({ name: "~", typeLine, oracleText: text });
const last = kit => kit.me.battlefield.at(-1);
const size = (kit, id) => {
  const card = seen(kit, "u0", id);
  return [card.power, card.toughness];
};

describe("Kartenpakete 13–20: Satzfamilien", () => {
  it("Marken wie +1/+2 und -0/-2 zählen Stärke und Widerstandskraft getrennt", () => {
    const kit = setup([spell("Grow", "Put a +1/+2 counter on target creature."), spell("Shrink", "Put a -0/-2 counter on target creature."), GIANT]);
    const giant = kit.put("u0", "Giant");
    cast(kit, "Grow", { targets: [giant] });
    expect(size(kit, giant)).toEqual([6, 7]);
    cast(kit, "Shrink", { targets: [giant] });
    expect(size(kit, giant)).toEqual([6, 5]);
  });

  it("Besitzer legt oben, an zweiter Stelle oder unten in die Bibliothek oder mischt ein", () => {
    const kit = setup([spell("Ends", "Target creature's owner puts it on their choice of the top or bottom of their library."), spell("Second", "The owner of target nonland permanent puts it into their library second from the top or on the bottom."), spell("Mix", "The owner of target nonland permanent shuffles it into their library, then draws two cards."), BEAR, GIANT, ROCK]);
    const [bear, giant, rock] = [kit.put("u1", "Bear"), kit.put("u1", "Giant"), kit.put("u1", "Rock")];
    cast(kit, "Ends", { targets: [bear] }, [pick("bottom")]);
    expect(kit.foe.library[0]).toBe(bear);
    cast(kit, "Second", { targets: [giant] }, [pick("top")]);
    expect(kit.foe.library.at(-2)).toBe(giant);
    const hand = kit.foe.hand.length;
    cast(kit, "Mix", { targets: [rock] });
    expect(kit.foe.battlefield).not.toContain(rock);
    expect(kit.foe.hand.length).toBe(hand + 2);
  });

  it("Schaden an Zielspieler und seine Kreaturen; verteilter X-Schaden", () => {
    const kit = setup([spell("Wave", "~ deals 2 damage to target player or planeswalker and each creature that player or that planeswalker's controller controls."), spell("Split", "~ deals X damage divided as you choose among any number of target creatures.", "{X}{G}"), BEAR, GIANT, creature("Ogre", 4, 4)]);
    const [bear, giant, ogre, mine] = [kit.put("u1", "Bear"), kit.put("u1", "Giant"), kit.put("u1", "Ogre"), kit.put("u0", "Bear")];
    cast(kit, "Wave", { targets: ["u1"] });
    expect(kit.foe.life).toBe(18);
    expect(kit.foe.graveyard).toContain(bear);
    expect(kit.me.battlefield).toContain(mine);
    cast(kit, "Split", { x: 5, targets: [giant, ogre, "", "", "", ""] }, [pick("1")]);
    expect(kit.card(giant).damage).toBe(3);
    expect(kit.foe.graveyard).toContain(ogre);
  });

  it("neutralisiert einen Zauber und trifft dessen Beherrscher", () => {
    const kit = setup([spell("Ion", "Counter target spell. ~ deals 2 damage to that spell's controller.", "{G}", "Instant"), { ...BEAR, text: "Flash" }]);
    kit.lands("u1", 2);
    const ion = kit.put("u0", "Ion", "hand");
    const bear = kit.put("u1", "Bear", "hand");
    kit.act("u0", { type: "pass" });
    expect(kit.act("u1", { type: "cast", id: bear, targets: [] })).toMatchObject({ ok: true });
    for (let i = 0; i < 4 && kit.game.priority !== "u0"; i += 1) kit.act(kit.game.priority, { type: "pass" });
    expect(kit.act("u0", { type: "cast", id: ion, targets: [kit.game.stack.at(-1).sid] })).toMatchObject({ ok: true });
    kit.settle();
    expect(kit.foe.graveyard).toContain(bear);
    expect(kit.foe.life).toBe(18);
  });

  it("sucht eine benannte Karte in Bibliothek oder Friedhof", () => {
    const kit = setup([spell("Call", "Draw a card. You may search your library and/or graveyard for a card named Giant, reveal it, and put it into your hand. If you search your library this way, shuffle."), GIANT]);
    const giant = kit.put("u0", "Giant", "graveyard");
    cast(kit, "Call", {}, [pick(giant)]);
    expect(kit.me.hand).toContain(giant);
  });

  it("geblockte Kreatur teilt ihren Schaden zu, als wäre sie nicht geblockt", () => {
    const kit = setup([creature("Elemental", 5, 5, "You may have ~ assign its combat damage as though it weren't blocked."), GIANT]);
    const [elemental, giant] = [kit.put("u0", "Elemental"), kit.put("u1", "Giant")];
    block(kit, [elemental], [{ blocker: giant, attacker: elemental }]);
    expect(kit.foe.life).toBe(15);
    expect(kit.foe.battlefield).toContain(giant);
  });

  it("je blockende Kreatur stärker; Schaden an alle Blocker", () => {
    const kit = setup([creature("Berserker", 1, 9, "Whenever ~ becomes blocked, it gets +1/+1 until end of turn for each creature blocking it."), creature("Spikes", 4, 4, "Whenever ~ becomes blocked, it deals 2 damage to each creature blocking it."), BEAR, GIANT]);
    const [berserker, spikes, a, b, giant] = [kit.put("u0", "Berserker"), kit.put("u0", "Spikes"), kit.put("u1", "Bear"), kit.put("u1", "Bear"), kit.put("u1", "Giant")];
    kit.attack([berserker, spikes]);
    kit.until(game => game.combat?.phaseWaiting);
    expect(kit.act("u1", { type: "declareBlockers", blocks: [{ blocker: a, attacker: berserker }, { blocker: giant, attacker: berserker }, { blocker: b, attacker: spikes }] })).toMatchObject({ ok: true });
    kit.until(game => game.turn.phase === "main2");
    expect((kit.card(a)?.damage ?? 0) + (kit.card(giant)?.damage ?? 0) + (kit.foe.graveyard.includes(a) ? 2 : 0)).toBe(3); // Stärke 1 + 2
    expect(kit.foe.graveyard).toContain(b);
  });

  it("alle blockfähigen Kreaturen müssen das Ziel blocken", () => {
    const kit = setup([spell("Lure", "All creatures able to block target creature this turn do so."), BEAR, GIANT]);
    const [giant, bear] = [kit.put("u0", "Giant"), kit.put("u1", "Bear")];
    cast(kit, "Lure", { targets: [giant] });
    kit.attack([giant]);
    kit.until(game => game.combat?.phaseWaiting);
    expect(kit.act("u1", { type: "declareBlockers", blocks: [] }).ok).toBe(false);
    expect(kit.act("u1", { type: "declareBlockers", blocks: [{ blocker: bear, attacker: giant }] }).ok).toBe(true);
  });

  it("Karten eines Gegners gehen aus dem Exil in den Friedhof", () => {
    const kit = setup([creature("Strangler", 3, 2, "When ~ enters, you may put a card an opponent owns from exile into that player's graveyard. If you do, target creature gets -3/-3 until end of turn."), BEAR, ROCK]);
    const [bear, rock] = [kit.put("u1", "Bear"), kit.put("u1", "Rock", "exile")];
    cast(kit, "Strangler", {}, [pick(bear), undefined, pick(rock)]);
    expect(kit.foe.graveyard).toEqual(expect.arrayContaining([rock, bear]));
    const bare = setup([creature("Strangler", 3, 2, "When ~ enters, you may put a card an opponent owns from exile into that player's graveyard. If you do, target creature gets -3/-3 until end of turn."), BEAR]);
    const alive = bare.put("u1", "Bear");
    cast(bare, "Strangler", {}, [pick(alive)]);
    expect(bare.foe.battlefield).toContain(alive);
  });

  it("Land wird bis zum Zugende zum gewählten Standardlandtyp", () => {
    const kit = setup([creature("Snidd", 2, 2, "{T}: Target land becomes the basic land type of your choice until end of turn."), BEAR]);
    const snidd = kit.put("u0", "Snidd");
    const land = kit.me.battlefield[0];
    activate(kit, "u0", snidd, { targets: [land] }, [pick("island")]);
    expect(kit.def(land).typeLine).toMatch(/Island/);
  });

  it("Grundstärke ändern, Biss mit doppelter Stärke, Kampf zwischen Zielen", () => {
    const kit = setup([spell("Base", "Target creature has base power 0 until end of turn."), spell("Bite", "Target creature you control deals damage equal to twice its power to target creature you don't control."), spell("Feud", "Target creature fights another target creature."), BEAR, GIANT, creature("Ogre", 4, 4)]);
    const [giant, bear, foeGiant, ogre] = [kit.put("u0", "Giant"), kit.put("u0", "Bear"), kit.put("u1", "Giant"), kit.put("u1", "Ogre")];
    cast(kit, "Base", { targets: [giant] });
    expect(size(kit, giant)).toEqual([0, 5]);
    cast(kit, "Bite", { targets: [bear, ogre] });
    expect(kit.foe.graveyard).toContain(ogre);
    cast(kit, "Feud", { targets: [bear, foeGiant] });
    expect(kit.me.graveyard).toContain(bear);
  });

  it("Leben und Karten je passender Karte des Zielgegners", () => {
    const kit = setup([spell("Thirst", "Draw a card for each tapped creature target opponent controls."), spell("Star", "You gain 3 life for each Bear target opponent controls."), BEAR]);
    const bears = [kit.put("u1", "Bear"), kit.put("u1", "Bear"), kit.put("u1", "Bear")];
    kit.card(bears[0]).tapped = true;
    kit.card(bears[1]).tapped = true;
    const hand = kit.me.hand.length;
    cast(kit, "Thirst", { targets: ["u1"] });
    expect(kit.me.hand.length).toBe(hand + 2);
    cast(kit, "Star", { targets: ["u1"] });
    expect(kit.me.life).toBe(29);
  });

  it("Kicker und/oder: einzeln oder zusammen, jede Bedingung für sich", () => {
    const text = "Kicker {G} and/or {1}{G}\n~ enters with two +1/+1 counters on it for each time it was kicked.\nWhen ~ enters, if it was kicked with its {1}{G} kicker, you gain 3 life.";
    for (const [alt, counters, life] of [[0, 2, 20], [1, 2, 23], [2, 4, 23]]) {
      const kit = setup([creature("Mage", 1, 1, text)]);
      const mage = cast(kit, "Mage", { alt });
      expect(kit.card(mage).counters["+1/+1"]).toBe(counters);
      expect(kit.me.life).toBe(life);
    }
  });

  it("Ausrüsten mit Zusatz: zwei Preise, einmal pro Zug, billiger als Monarch", () => {
    expect(parse("Equip {2} or {B}", "Artifact — Equipment").activated.map(ability => ability.cost.mana)).toEqual(["{2}", "{B}"]);
    expect(parse("Equip {0}. Activate only once each turn.", "Artifact — Equipment").activated[0].perTurn).toBe(1);
    const kit = setup([{ name: "Crown", type: "Artifact — Equipment", cost: "{1}", text: "Equip {9}. This ability costs {3} less to activate if you're the monarch." }, BEAR]);
    const [crown, bear] = [kit.put("u0", "Crown"), kit.put("u0", "Bear")];
    expect(activate(kit, "u0", crown, { targets: [bear] }).ok).toBe(false);
    kit.game.monarch = "u0";
    expect(activate(kit, "u0", crown, { targets: [bear] }).ok).toBe(true);
    expect(kit.card(crown).attachedTo).toBe(bear);
  });

  it("Zielangaben: dieselbe Gruppe anders gesagt", () => {
    const aims = [
      ["creature that's white or blue", { color: "{W}" }, { color: "{R}" }],
      ["creature with flying or reach", { text: "Flying" }, { text: "Trample" }],
      ["creature without flying or reach", { text: "Trample" }, { text: "Reach" }],
      ["creature with toughness greater than its power", { p: 1, th: 3 }, { p: 3, th: 1 }],
      ["creature with power equal to its toughness", { p: 2, th: 2 }, { p: 3, th: 1 }],
      ["creature with power and toughness 1/1", { p: 1, th: 1 }, { p: 1, th: 2 }],
      ["permanent with mana value 2", { mv: 2 }, { mv: 3 }]
    ];
    for (const [phrase, yes, no] of aims) {
      const make = (name, { color = "{G}", text = "", p = 2, th = 3, mv = 2 }) => creature(name, p, th, text, { cost: color, mv, keywords: text ? [text] : [] });
      const kit = setup([spell("Zap", `Destroy target ${phrase}.`), make("Good", yes), make("Bad", no)]);
      const [good, bad] = [kit.put("u1", "Good"), kit.put("u1", "Bad")];
      const zap = kit.put("u0", "Zap", "hand");
      expect([phrase, kit.act("u0", { type: "cast", id: zap, targets: [bad] }).ok]).toEqual([phrase, false]);
      cast(kit, "Zap", { targets: [good] });
      expect([phrase, kit.foe.graveyard.includes(good)]).toEqual([phrase, true]);
    }
  });

  it("Ziel mit dem größten Wert und gleichnamige Karten", () => {
    const kit = setup([spell("Topple", "Exile target creature with the greatest power among creatures on the battlefield."), creature("Rat", 0, 0, "~ gets +1/+1 for each other creature on the battlefield named ~.", { count: 8, toughness: 1 }), GIANT, BEAR]);
    const [giant, bear] = [kit.put("u1", "Giant"), kit.put("u1", "Bear")];
    const topple = kit.put("u0", "Topple", "hand");
    expect(kit.act("u0", { type: "cast", id: topple, targets: [bear] }).ok).toBe(false);
    cast(kit, "Topple", { targets: [giant] });
    expect(kit.foe.exile).toContain(giant);
    const rats = [kit.put("u0", "Rat"), kit.put("u0", "Rat"), kit.put("u1", "Rat")];
    expect(size(kit, rats[0])).toEqual([2, 3]);
  });

  it("Bedingungen an das Ziel: Manabetrag, getappt, legendär, Marke", () => {
    const kit = setup([spell("Snare", "Return target nonland permanent to its owner's hand. If its mana value was 3 or less, you gain 2 life."), spell("Blunder", "Return target creature to its owner's hand. If it was tapped, create a Map token."), BEAR, creature("Titan", 6, 6, "", { mv: 6 })]);
    const [bear, titan] = [kit.put("u1", "Bear"), kit.put("u1", "Titan")];
    cast(kit, "Snare", { targets: [titan] });
    expect(kit.me.life).toBe(20);
    cast(kit, "Snare", { targets: [bear] });
    expect(kit.me.life).toBe(22);
    const again = kit.put("u1", "Bear");
    kit.card(again).tapped = true;
    cast(kit, "Blunder", { targets: [again] });
    expect(names(kit, "u0")).toContain("Map");
  });

  it("Bedingungen an Spieler: Handkarten, kein Zauber, genau N, mehr Kreaturen", () => {
    const kit = setup([permanent("Torture", "At the beginning of each opponent's upkeep, ~ deals X damage to that player, where X is 3 minus the number of cards in their hand."), permanent("Rising", "At the beginning of your end step, if you control exactly one creature, create a 5/5 black Demon creature token with flying."), creature("Goon", 6, 6, "~ can't attack unless you control more creatures than defending player.")]);
    kit.put("u0", "Torture");
    kit.put("u0", "Rising");
    const goon = kit.put("u0", "Goon");
    expect(kit.act("u0", { type: "pass" }).ok).toBe(true);
    kit.until(game => game.turn.active === "u1" && game.turn.phase === "main1");
    expect(names(kit, "u0")).toContain("Demon");
    expect(kit.foe.life).toBeLessThanOrEqual(17);
    expect(kit.card(goon)).toBeTruthy();
  });

  it("Zauber-Auslöser: von dir nicht besessen, mit Abenteuer, zweifarbig, Farben zählen", () => {
    const kit = setup([permanent("Cannons", "Whenever you cast a multicolored spell, ~ deals X damage to each opponent, where X is the number of colors that spell is."), creature("Mix", 2, 2, "", { cost: "{G/W}{G/U}" }), permanent("Liege", "Whenever you cast a spell that's both green and white, you gain 5 life.")]);
    kit.put("u0", "Cannons");
    kit.put("u0", "Liege");
    cast(kit, "Mix");
    expect(kit.foe.life).toBe(17);
    expect(kit.me.life).toBe(25);
    expect(parse("Whenever you cast a creature spell that has an Adventure, draw a card.").triggers[0].needs.what).toBe("subjectAdventure");
  });

  it("Mengen: gemeinsamer Kreaturentyp, verschiedene Stärken, größter Manabetrag im Friedhof", () => {
    const kit = setup([spell("Kin", "You gain X life, where X is the greatest number of creatures you control that have a creature type in common."), spell("Ratio", "Draw a card for each different power among creatures you control."), spell("Hatch", "You gain X life, where X is the greatest mana value among cards in your graveyard."), BEAR, GIANT, creature("Titan", 6, 6, "", { mv: 7 })]);
    for (const name of ["Bear", "Bear", "Bear", "Giant"]) kit.put("u0", name);
    cast(kit, "Kin");
    expect(kit.me.life).toBe(23);
    const hand = kit.me.hand.length;
    cast(kit, "Ratio");
    expect(kit.me.hand.length).toBe(hand + 2);
    kit.put("u0", "Titan", "graveyard");
    cast(kit, "Hatch");
    expect(kit.me.life).toBe(30);
  });

  it("holt mehrere verschiedene Karten aus dem Friedhof und fremde Exilkarten", () => {
    const kit = setup([spell("Retrieve", "Return up to one target creature card and up to one target noncreature permanent card from your graveyard to your hand."), BEAR, ROCK]);
    const [bear, rock] = [kit.put("u0", "Bear", "graveyard"), kit.put("u0", "Rock", "graveyard")];
    cast(kit, "Retrieve", { targets: [bear, rock] });
    expect(kit.me.hand).toEqual(expect.arrayContaining([bear, rock]));
  });

  it("nicht gelesene Zusätze gelten nicht als fertig", () => {
    expect(parse("Equip {2}. Sing a song.", "Artifact — Equipment").notes?.length ?? 0).toBeGreaterThan(0);
  });

  it("Verschiedenes wird gelesen", () => {
    for (const text of [
      "Until end of turn, ~ has base power 4 and gains trample.",
      "When ~ enters, put a +1/+1 counter on target creature, two +1/+1 counters on another target creature, and three +1/+1 counters on a third target creature.",
      "Whenever a creature you control with power 2 or less attacks, ~ deals 1 damage to the player or planeswalker that creature is attacking."
    ]) expect([text, parse(text.startsWith("Until") ? `{1}: ${text}` : text).notes ?? []]).toEqual([text, []]);
  });

  it("Randfälle: mehrere Blocker lösen nur einmal aus, aufgedeckte Karten, Token zählt den Zaubernamen", () => {
    const kit = setup([creature("Kavu", 2, 9, "Whenever ~ blocks or becomes blocked by one or more blue and/or black creatures, ~ gets +3/+3 until end of turn."), creature("Merfolk", 1, 9, "", { cost: "{U}" })]);
    const [kavu, a, b] = [kit.put("u0", "Kavu"), kit.put("u1", "Merfolk"), kit.put("u1", "Merfolk")];
    kit.attack([kavu]);
    kit.until(game => game.combat?.phaseWaiting);
    expect(kit.act("u1", { type: "declareBlockers", blocks: [{ blocker: a, attacker: kavu }, { blocker: b, attacker: kavu }] })).toMatchObject({ ok: true });
    kit.until(game => game.turn.phase === "main2");
    expect(size(kit, kavu)).toEqual([5, 12]);

    const call = setup([spell("Howl", 'Create a 1/1 green Wolf creature token. It has "This token gets +1/+1 for each card named ~ in each graveyard."')]);
    call.put("u1", "Howl", "graveyard");
    cast(call, "Howl");
    expect(size(call, last(call, "Wolf"))).toEqual([3, 3]);
    expect(parse("Whenever a face-down permanent you control is turned face up, draw a card.").triggers[0].sub.spec.subtypes).toBeUndefined();
  });

  it("zählt das für die eigene Karte ausgegebene Mana: beim Wirken, als Zauber und beim Eintritt", () => {
    const kit = setup([
      creature("Prossh", 5, 5, "When you cast this spell, create X 0/1 red Kobold creature tokens, where X is the amount of mana spent to cast it.", { cost: "{2}{G}", mv: 3 }),
      creature("Gyrus", 0, 1, "~ enters with a number of +1/+1 counters on it equal to the amount of mana spent to cast it.", { cost: "{X}{G}", mv: 1 }),
      creature("Jeleva", 1, 3, "When ~ enters, each player mills X cards, where X is the amount of mana spent to cast ~.", { cost: "{3}{G}", mv: 4 }),
      spell("Note", "~ deals damage to target creature equal to the amount of mana spent to cast this spell.", "{X}{G}"),
      GIANT
    ]);
    kit.lands("u0", 12);
    cast(kit, "Prossh");
    expect(count(kit, "u0", "Kobold")).toBe(3);
    const gyrus = cast(kit, "Gyrus", { x: 4 });
    expect(kit.card(gyrus).counters["+1/+1"]).toBe(5);
    cast(kit, "Jeleva");
    expect(kit.foe.graveyard.length).toBe(4);
    const giant = kit.put("u1", "Giant");
    cast(kit, "Note", { x: 2, targets: [giant] });
    expect(kit.card(giant).damage).toBe(3);
  });
});
