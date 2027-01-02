/** Kartenpakete 13–20, zweiter Teil: Wahl, gleichnamige Karten, Zugprotokoll, Zusatzkosten mit X (waveText.js, waveEffects.js). */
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


const label = text => choice => [Object.entries(choice.labels ?? {}).find(([, name]) => name === text)[0]];
const handOf = (kit, ...list) => list.map(name => kit.put("u0", name, "hand"));

describe("Kartenpakete 13–20: Wahl, gleichnamige Karten und Zugprotokoll", () => {
  it("„your choice of“ gibt genau die gewählte Fähigkeit", () => {
    const kit = setup([creature("Initiate", 2, 2, "{1}: ~ gains your choice of flying, deathtouch, or lifelink until end of turn.")]);
    const id = kit.put("u0", "Initiate");
    expect(activate(kit, "u0", id, {}, [label("Deathtouch")])).toMatchObject({ ok: true });
    expect(seen(kit, "u0", id).keywords).toContain("deathtouch");
    expect(seen(kit, "u0", id).keywords).not.toContain("flying");
  });

  it("Farbwahl: Permanents einer Farbe zurück, mehrere Farben auf einmal", () => {
    const kit = setup([spell("Wash", "Return all permanents of the color of your choice to their owners' hands."), spell("Paint", "Target creature becomes the color or colors of your choice until end of turn."), BEAR, creature("Imp", 1, 1, "", { cost: "{B}" })]);
    const [bear, imp] = [kit.put("u1", "Bear"), kit.put("u1", "Imp")];
    cast(kit, "Paint", { targets: [imp] }, [label("Blau + Grün")]);
    cast(kit, "Wash", {}, [label("Schwarz")]);
    expect(kit.foe.battlefield).toEqual(expect.arrayContaining([bear, imp]));
    cast(kit, "Wash", {}, [label("Blau")]);
    expect(kit.foe.battlefield).toContain(bear);
    expect(kit.foe.battlefield).not.toContain(imp);
  });

  it("Kreaturentyp der Wahl: Gestaltwandler und Massenentfernung", () => {
    const kit = setup([creature("Mistform", 2, 2, "{1}: ~ becomes the creature type of your choice until end of turn."), spell("Extinct", "Destroy all creatures of the creature type of your choice."), spell("Shrink", "Creatures of the creature type of your choice get -3/-3 until end of turn."), BEAR, GIANT]);
    const [form, bear, giant] = [kit.put("u0", "Mistform"), kit.put("u1", "Bear"), kit.put("u1", "Giant")];
    activate(kit, "u0", form, {}, [pick("type:Giant")]);
    cast(kit, "Shrink", {}, [pick("type:Giant")]);
    expect(kit.me.graveyard).toContain(form);
    expect(size(kit, giant)).toEqual([2, 2]);
    cast(kit, "Extinct", {}, [pick("type:Bear")]);
    expect(kit.foe.graveyard).toContain(bear);
    expect(kit.foe.battlefield).toContain(giant);
  });

  it("Verzauberte Kreatur bekommt den gewählten Typ", () => {
    const kit = setup([permanent("Mask", "Enchant creature\n{1}: Enchanted creature becomes the creature type of your choice until end of turn.", "Enchantment — Aura"), BEAR, GIANT]);
    const bear = kit.put("u0", "Bear");
    kit.put("u0", "Giant");
    const mask = cast(kit, "Mask", { targets: [bear] });
    activate(kit, "u0", mask, {}, [pick("type:Giant")]);
    expect(seen(kit, "u0", bear).typeLine).toMatch(/Giant/);
  });

  it("Gleichnamige: Echoing-Zauber treffen alle mit demselben Namen", () => {
    const kit = setup([spell("Decay", "Target creature and all other creatures with the same name as that creature get -2/-2 until end of turn."), spell("Ruin", "Destroy target artifact and all other artifacts with the same name as that artifact."), BEAR, GIANT, ROCK]);
    const bears = [kit.put("u1", "Bear"), kit.put("u1", "Bear"), kit.put("u0", "Bear")];
    const giant = kit.put("u1", "Giant");
    cast(kit, "Decay", { targets: [bears[0]] });
    expect(count(kit, "u1", "Bear")).toBe(0);
    expect(count(kit, "u0", "Bear")).toBe(0);
    expect(size(kit, giant)).toEqual([5, 5]);
    const rocks = [kit.put("u1", "Rock"), kit.put("u1", "Rock")];
    cast(kit, "Ruin", { targets: [rocks[1]] });
    expect(count(kit, "u1", "Rock")).toBe(0);
  });

  it("Gleichnamige aus Friedhof, Hand und Bibliothek ins Exil", () => {
    const kit = setup([spell("Splinter", "Exile target artifact. Search its controller's graveyard, hand, and library for all cards with the same name as that artifact and exile them. Then that player shuffles."), ROCK, BEAR]);
    const rock = kit.put("u1", "Rock");
    for (const zone of ["hand", "graveyard", "library"]) kit.put("u1", "Rock", zone);
    kit.put("u1", "Bear", "hand");
    cast(kit, "Splinter", { targets: [rock] });
    for (const zone of ["hand", "graveyard", "library", "battlefield"]) expect(count(kit, "u1", "Rock", zone)).toBe(0);
    expect(count(kit, "u1", "Bear", "hand")).toBe(1);
  });

  it("Ausrüstung legt sich an den frisch erzeugten Spielstein an", () => {
    const kit = setup([permanent("Blade", "When ~ enters, create a 1/1 white Soldier creature token, then attach ~ to it.\nEquipped creature gets +1/+1.\nEquip {1}", "Artifact — Equipment")]);
    const blade = cast(kit, "Blade");
    const host = kit.card(blade).attachedTo;
    expect(kit.def(host).name).toBe("Soldier");
    expect(size(kit, host)).toEqual([2, 2]);
  });

  it("Beliebig viele Marken als Kosten: X Mana, alle Marken: X Schaden", () => {
    const kit = setup([permanent("Silos", "{T}, Remove any number of storage counters from ~: Add {U} for each storage counter removed this way.", "Land"), permanent("Battery", "{T}, Remove any number of charge counters from ~: Add {B}, then add an additional {B} for each charge counter removed this way.", "Artifact"), permanent("Chamber", "{1}, {T}, Remove all pain counters from ~: It deals damage to target creature equal to the number of pain counters removed this way.", "Artifact"), GIANT]);
    const [silos, battery, chamber, giant] = [kit.put("u0", "Silos"), kit.put("u0", "Battery"), kit.put("u0", "Chamber"), kit.put("u1", "Giant")];
    kit.card(silos).counters.storage = 4;
    kit.card(battery).counters.charge = 2;
    kit.card(chamber).counters.pain = 3;
    expect(activate(kit, "u0", silos, { x: 5 })).toMatchObject({ ok: false });
    expect(activate(kit, "u0", silos, { x: 3 })).toMatchObject({ ok: true });
    expect(kit.me.pool.U).toBe(3);
    expect(kit.card(silos).counters.storage).toBe(1);
    activate(kit, "u0", battery, { x: 2 });
    expect(kit.me.pool.B).toBe(3);
    expect(activate(kit, "u0", chamber, { targets: [giant] })).toMatchObject({ ok: true });
    expect(kit.card(giant).damage).toBe(3);
    expect(kit.card(chamber).counters.pain ?? 0).toBe(0);
  });

  it("Zusatzkosten mit X: X Karten abwerfen, X Kreaturen opfern, zufällig abwerfen", () => {
    const kit = setup([spell("Dreams", "As an additional cost to cast ~, discard X cards.\n~ deals X damage to each creature."), spell("Bargain", "As an additional cost to cast ~, sacrifice X creatures.\nDestroy X target nonland permanents."), spell("Seizure", "As an additional cost to cast ~, discard a card at random.\n~ deals 3 damage to any target."), BEAR, GIANT, ROCK]);
    const giant = kit.put("u1", "Giant");
    const held = handOf(kit, "Bear", "Bear", "Bear");
    cast(kit, "Dreams", { x: 2, pay: held.slice(0, 2) });
    expect(kit.card(giant).damage).toBe(2);
    expect(kit.me.graveyard).toEqual(expect.arrayContaining(held.slice(0, 2)));
    const [bear, rock] = [kit.put("u0", "Bear"), kit.put("u1", "Rock")];
    cast(kit, "Bargain", { x: 1, pay: [bear], targets: [rock, "", "", "", ""] });
    expect(kit.foe.graveyard).toContain(rock);
    expect(kit.me.graveyard).toContain(bear);
    const hand = kit.me.hand.length;
    cast(kit, "Seizure", { targets: ["u1"] });
    expect(kit.me.hand.length).toBe(hand - 1);
  });

  it("Andere Kosten statt Mana: Karten abwerfen, Gegner Leben geben, Friedhof", () => {
    const FOREST = { name: "Forest", type: "Basic Land — Forest" };
    const kit = setup([spell("Foil", "You may discard an Island card and another card rather than pay this spell's mana cost.\nDraw a card.", "{9}{U}"), spell("Invigorate", "If you control a Forest, rather than pay this spell's mana cost, you may have an opponent gain 3 life.\nDraw a card.", "{9}{G}"), { name: "Island", type: "Basic Land — Island" }, FOREST, BEAR, ROCK, { name: "Valkyrie", type: "Creature — Angel", cost: "{9}{W}", power: 4, toughness: 4, text: "You may pay {1} and exile a creature card from your graveyard rather than pay this spell's mana cost." }]);
    const foil = kit.put("u0", "Foil", "hand");
    const [island, rock] = handOf(kit, "Island", "Rock");
    expect(kit.act("u0", { type: "cast", id: foil, alt: 0, pay: [island, island] })).toMatchObject({ ok: false });
    expect(kit.act("u0", { type: "cast", id: foil, alt: 0, pay: [rock, island] })).toMatchObject({ ok: false });
    kit.cast(foil, { alt: 0, pay: [island, rock] });
    expect(kit.me.graveyard).toEqual(expect.arrayContaining([foil, island, rock]));
    kit.put("u0", "Forest");
    const before = kit.foe.life;
    cast(kit, "Invigorate", { alt: 0 });
    expect(kit.foe.life).toBe(before + 3);
    const bear = kit.put("u0", "Bear", "graveyard");
    const valkyrie = cast(kit, "Valkyrie", { alt: 0, pay: [bear] });
    expect(kit.me.battlefield).toContain(valkyrie);
    expect(kit.me.exile).toContain(bear);
  });

  it("Fallen sind nur nach dem passenden Ereignis billiger", () => {
    const kit = setup([spell("Trap", "If an opponent had two or more creatures enter the battlefield under their control this turn, you may pay {0} rather than pay this spell's mana cost.\nDraw a card.", "{9}{U}", "Instant"), { ...BEAR, text: "" }]);
    const trap = kit.put("u0", "Trap", "hand");
    expect(kit.act("u0", { type: "cast", id: trap, alt: 0, pay: [] })).toMatchObject({ ok: false });
    kit.until(game => game.turn.active === "u1" && game.turn.phase === "main1" && game.stack.length === 0);
    kit.lands("u1", 6);
    for (let i = 0; i < 2; i += 1) {
      const bear = kit.put("u1", "Bear", "hand");
      expect(kit.act("u1", { type: "cast", id: bear })).toMatchObject({ ok: true });
      kit.settle();
    }
    kit.act("u1", { type: "pass" });
    expect(kit.act("u0", { type: "cast", id: trap, alt: 0, pay: [] })).toMatchObject({ ok: true });
  });

  it("„return ~ to its owner's hand“ als Kosten, auch von einer Aura", () => {
    const kit = setup([permanent("Attune", "Return ~ to its owner's hand: Draw three cards, then discard four cards."), permanent("Incubate", "Enchant creature\n{1}, Return ~ to its owner's hand: Put two +1/+1 counters on enchanted creature.", "Enchantment — Aura"), BEAR]);
    const bear = kit.put("u0", "Bear");
    const aura = cast(kit, "Incubate", { targets: [bear] });
    expect(activate(kit, "u0", aura)).toMatchObject({ ok: true });
    expect(size(kit, bear)).toEqual([4, 4]);
    expect(kit.me.hand).toContain(aura);
    const attune = kit.put("u0", "Attune");
    const hand = kit.me.hand.length;
    activate(kit, "u0", attune, {}, [choice => choice.options.slice(0, 4)]);
    expect(kit.me.hand.length).toBe(hand);
  });

  it("In diesem Zug unter deiner Kontrolle ins Spiel gekommen", () => {
    const kit = setup([creature("Lord", 2, 2, "{T}: ~ deals damage equal to the number of Goblins that entered the battlefield under your control this turn to any target."), creature("Goblin", 1, 1), spell("Muster", "Create two 1/1 red Goblin creature tokens."), spell("Zap", "Destroy target creature.")]);
    kit.put("u0", "Goblin"); // schon vorher da
    const lord = kit.put("u0", "Lord");
    cast(kit, "Muster");
    cast(kit, "Zap", { targets: [last(kit)] });
    const before = kit.foe.life;
    expect(activate(kit, "u0", lord, { targets: ["u1"] })).toMatchObject({ ok: true });
    expect(kit.foe.life).toBe(before - 2);
  });

  it("Void: etwas hat in diesem Zug das Schlachtfeld verlassen", () => {
    const kit = setup([spell("Bolt", "~ deals 2 damage to any target.\nVoid — ~ deals 3 damage instead if a nonland permanent left the battlefield this turn or a spell was warped this turn."), spell("Zap", "Destroy target creature."), BEAR]);
    const start = kit.foe.life;
    cast(kit, "Bolt", { targets: ["u1"] });
    expect(kit.foe.life).toBe(start - 2);
    cast(kit, "Zap", { targets: [kit.put("u1", "Bear")] });
    cast(kit, "Bolt", { targets: ["u1"] });
    expect(kit.foe.life).toBe(start - 5);
  });

  it("In diesem Zug vom Schlachtfeld in den Friedhof gelegte Karten", () => {
    const kit = setup([spell("Reward", "Return to the battlefield all permanent cards in your graveyard that were put there from the battlefield this turn."), spell("Brought", "Choose up to two target permanent cards in your graveyard that were put there from the battlefield this turn. Return them to the battlefield tapped."), spell("Zap", "Destroy target creature."), BEAR, GIANT, ROCK]);
    const old = kit.put("u0", "Rock", "graveyard");
    const [bear, giant] = [kit.put("u0", "Bear"), kit.put("u0", "Giant")];
    cast(kit, "Zap", { targets: [bear] });
    cast(kit, "Zap", { targets: [giant] });
    cast(kit, "Brought", { targets: [bear, ""] });
    expect(kit.card(bear).tapped).toBe(true);
    expect(kit.me.graveyard).toContain(giant);
    cast(kit, "Reward");
    expect(kit.me.battlefield).toContain(giant);
    expect(kit.me.graveyard).toContain(old);
  });

  it("Auslöser nur im eigenen oder im gegnerischen Zug", () => {
    const kit = setup([permanent("Witness", "Whenever you gain or lose life during your turn, draw a card."), permanent("Watcher", "Whenever you draw a card during an opponent's turn, create a 1/1 blue Tentacle creature token."), spell("Sip", "You gain 2 life.", "{G}", "Instant"), spell("Read", "Draw a card.", "{G}", "Instant")]);
    kit.put("u0", "Witness");
    kit.put("u0", "Watcher");
    const hand = kit.me.hand.length;
    cast(kit, "Sip");
    expect(kit.me.hand.length).toBe(hand + 1);
    expect(count(kit, "u0", "Tentacle")).toBe(0);
    kit.until(game => game.turn.active === "u1" && game.turn.phase === "main1" && game.stack.length === 0);
    const [sip, read] = handOf(kit, "Sip", "Read");
    kit.act("u1", { type: "pass" });
    kit.cast(sip);
    expect(kit.me.hand).toEqual(expect.arrayContaining([read]));
    const later = kit.me.hand.length;
    expect(count(kit, "u0", "Tentacle")).toBe(0);
    if (kit.game.priority !== "u0") kit.act("u1", { type: "pass" });
    kit.cast(read);
    expect(kit.me.hand.length).toBe(later);
    expect(count(kit, "u0", "Tentacle")).toBe(1);
  });

  it("Kinship: nur bei gemeinsamem Kreaturentyp", () => {
    const kit = setup([creature("Schemer", 2, 2, "At the beginning of your upkeep, you may look at the top card of your library. If it shares a creature type with ~, you may reveal it. If you do, each opponent loses 2 life.", { type: "Creature — Goblin Wizard" }), creature("Goblin", 1, 1), ROCK]);
    kit.put("u0", "Schemer");
    const upkeep = () => {
      kit.until(game => game.turn.active === "u1");
      return top => {
        const id = kit.put("u0", top, "library");
        kit.me.library.splice(kit.me.library.indexOf(id), 1);
        kit.me.library.push(id);
        const before = kit.foe.life;
        kit.until(game => game.turn.active === "u0" && game.turn.phase === "main1" && game.stack.length === 0 && !game.choice, [pick("yes"), pick("yes")]);
        return before - kit.foe.life;
      };
    };
    expect(upkeep()("Rock")).toBe(0);
    expect(upkeep()("Goblin")).toBe(2);
  });

  it("Pack tactics: Gesamtstärke 6 im Angriff", () => {
    const text = "Whenever ~ attacks, if you attacked with creatures with total power 6 or greater this combat, draw a card.";
    for (const [mate, drawn] of [["Giant", 1], ["Bear", 0]]) {
      const kit = setup([creature("Leader", 1, 1, text), BEAR, GIANT]);
      const ids = [kit.put("u0", "Leader"), kit.put("u0", mate)];
      const hand = kit.me.hand.length;
      swing(kit, ids);
      expect(kit.me.hand.length).toBe(hand + drawn);
    }
  });

  it("Artefakte werden zu Kreaturen mit Stärke nach Manabetrag; Verteidiger dürfen angreifen", () => {
    const kit = setup([spell("Touch", "Target noncreature artifact becomes an artifact creature with power and toughness each equal to its mana value until end of turn."), { name: "Statue", type: "Artifact", cost: "{4}", mv: 4 }, creature("Fort", 0, 6, "Defender\n{1}: ~ gets +3/-1 until end of turn and can attack this turn as though it didn't have defender.")]);
    const statue = kit.put("u0", "Statue");
    cast(kit, "Touch", { targets: [statue] });
    expect(size(kit, statue)).toEqual([4, 4]);
    const fort = kit.put("u0", "Fort");
    activate(kit, "u0", fort);
    const before = kit.foe.life;
    swing(kit, [fort]);
    expect(kit.foe.life).toBe(before - 3);
  });

  it("Verborgene Verzauberungen werden zu Kreaturen", () => {
    const kit = setup([permanent("Hidden", "When an opponent casts a creature spell, if ~ is an enchantment, it becomes a 4/4 Ape creature with trample."), BEAR]);
    const id = kit.put("u0", "Hidden");
    kit.until(game => game.turn.active === "u1" && game.turn.phase === "main1" && game.stack.length === 0);
    kit.lands("u1", 4);
    kit.act("u1", { type: "cast", id: kit.put("u1", "Bear", "hand") });
    kit.settle();
    expect(size(kit, id)).toEqual([4, 4]);
    expect(seen(kit, "u0", id).typeLine).not.toMatch(/Enchantment/);
  });

  it("Ältere Fehler: Typlisten beim Nachsehen, Landkreaturen als Spielsteine, „it“ bei Ausrüstung", () => {
    const look = "Look at the top three cards of your library. You may reveal a Knight, Aura, or legendary artifact card from among them and put it into your hand. Put the rest on the bottom of your library in any order.";
    const kit = setup([spell("Seek", look), creature("Knight", 2, 2), BEAR, ROCK, spell("Woods", "Create two 1/1 green Forest Dryad land creature tokens."), permanent("Chopper", "Whenever equipped creature deals combat damage to a player, you may sacrifice it. If you do, draw cards equal to its power.\nEquip {1}", "Artifact — Equipment"), GIANT]);
    for (const name of ["Bear", "Rock", "Knight"]) {
      const id = kit.put("u0", name, "library");
      kit.me.library.splice(kit.me.library.indexOf(id), 1);
      kit.me.library.push(id);
    }
    let offered = null;
    cast(kit, "Seek", {}, [choice => {
      offered = choice.options.map(id => kit.def(id).name);
      return choice.options;
    }]);
    expect(offered).toEqual(["Knight"]);
    cast(kit, "Woods");
    expect(kit.def(last(kit)).types).toMatchObject({ land: true, creature: true });
    const [chopper, giant] = [kit.put("u0", "Chopper"), kit.put("u0", "Giant")];
    activate(kit, "u0", chopper, { targets: [giant] });
    const hand = kit.me.hand.length;
    swing(kit, [giant], [pick("yes")]);
    expect(kit.me.graveyard).toContain(giant);
    expect(kit.me.battlefield).toContain(chopper);
    expect(kit.me.hand.length).toBe(hand + 5);
  });

  it("Reichweite nach Wahl, Marke auf der ausgerüsteten Kreatur, Rückkehr aus dem Friedhof, fremde Opfer", () => {
    const kit = setup([
      creature("Ceratops", 5, 4, "{G}: ~ gains your choice of reach, trample, or haste until end of turn."),
      permanent("Armor", "At the beginning of your upkeep, you may pay {E}. If you do, untap equipped creature, then put your choice of a menace, trample, or lifelink counter on it.\nEquip {1}", "Artifact — Equipment"),
      creature("Vanguard", 3, 3, "Whenever a Spirit you control enters, you may pay {1}. If you do, return ~ from your graveyard to the battlefield."),
      creature("Spirit", 1, 1),
      permanent("Motion", "Enchant creature\nAt the beginning of the upkeep of enchanted creature's controller, that player sacrifices that creature unless they pay {2}.", "Enchantment — Aura"),
      BEAR
    ]);
    const ceratops = kit.put("u0", "Ceratops");
    activate(kit, "u0", ceratops, {}, [label("Reach")]);
    expect(seen(kit, "u0", ceratops).keywords).toContain("reach");
    const vanguard = kit.put("u0", "Vanguard", "graveyard");
    cast(kit, "Spirit", {}, [pick("yes")]);
    expect(kit.me.battlefield).toContain(vanguard);
    const armor = kit.put("u0", "Armor");
    activate(kit, "u0", armor, { targets: [ceratops] });
    kit.me.energy = 1;
    const bear = kit.put("u1", "Bear");
    cast(kit, "Motion", { targets: [bear] });
    kit.until(game => game.turn.active === "u1" && game.turn.phase === "main1" && game.stack.length === 0 && !game.choice);
    expect(kit.foe.graveyard).toContain(bear);
    kit.until(game => game.turn.active === "u0" && game.turn.phase === "main1" && game.stack.length === 0 && !game.choice, [pick("yes"), label("Trample")]);
    expect(kit.card(ceratops).counters.trample).toBe(1);
    expect(kit.card(armor).counters.trample ?? 0).toBe(0);
    expect(kit.me.energy).toBe(0);
    // ohne Energie wird nicht gefragt und nichts getan
    kit.until(game => game.turn.active === "u1");
    kit.until(game => game.turn.active === "u0" && game.turn.phase === "main1" && game.stack.length === 0 && !game.choice);
    expect(kit.card(ceratops).counters).toEqual({ trample: 1 });
  });

  it("Auslöser aus dem Friedhof: Rückkehr bei Land, Versorgung, Zaubern und Toden", () => {
    const kit = setup([
      creature("Ghast", 2, 1, "Whenever a land you control enters, you may return ~ from your graveyard to the battlefield."),
      creature("Squee", 1, 1, "At the beginning of your upkeep, you may return ~ from your graveyard to your hand."),
      creature("Genesis", 4, 4, "At the beginning of your upkeep, if ~ is in your graveyard, you may pay {1}. If you do, return it to your hand."),
      creature("Traitor", 1, 1, "Whenever another creature is put into your graveyard from the battlefield, you may pay {1}. If you do, return ~ from your graveyard to the battlefield."),
      creature("Admirer", 3, 2, "Whenever you cast a creature spell, you may pay {1}. If you do, return ~ from your graveyard to your hand."),
      permanent("Bridge", "Whenever a nontoken creature is put into your graveyard from the battlefield, if ~ is in your graveyard, create a 2/2 black Zombie creature token."),
      spell("Zap", "Destroy target creature."), BEAR
    ]);
    const grave = Object.fromEntries(["Ghast", "Squee", "Genesis", "Traitor", "Admirer", "Bridge"].map(name => [name, kit.put("u0", name, "graveyard")]));
    expect(kit.act("u0", { type: "playLand", id: kit.put("u0", "Forest", "hand") })).toMatchObject({ ok: true });
    kit.settle([pick("yes")]);
    expect(kit.me.battlefield).toContain(grave.Ghast);
    const bear = cast(kit, "Bear", {}, [pick("yes")]);
    expect(kit.me.hand).toContain(grave.Admirer);
    cast(kit, "Zap", { targets: [bear] }, [pick("yes"), pick("yes")]);
    expect(kit.me.battlefield).toContain(grave.Traitor);
    expect(count(kit, "u0", "Zombie")).toBe(1);
    // auf dem Schlachtfeld wirkt der Auslöser nicht
    const bridge = kit.put("u0", "Bridge");
    kit.me.graveyard.splice(kit.me.graveyard.indexOf(grave.Bridge), 1);
    kit.me.exile.push(grave.Bridge);
    cast(kit, "Zap", { targets: [grave.Ghast] });
    expect(kit.me.battlefield).toContain(bridge);
    expect(count(kit, "u0", "Zombie")).toBe(1);
    expect(kit.me.graveyard).toEqual(expect.arrayContaining([grave.Squee, grave.Genesis]));
    kit.until(game => game.turn.active === "u1");
    kit.until(game => game.turn.active === "u0" && game.turn.phase === "main1" && game.stack.length === 0 && !game.choice, Array(4).fill(pick("yes")));
    expect(kit.me.hand).toEqual(expect.arrayContaining([grave.Squee, grave.Genesis]));
  });

  it("Lagerland: bleibt getappt und sammelt eine Marke je Versorgungssegment", () => {
    const kit = setup([permanent("Hold", "You may choose not to untap ~ during your untap step.\nAt the beginning of your upkeep, if ~ is tapped, put a storage counter on it.\n{T}, Remove any number of storage counters from ~: Add {R} for each storage counter removed this way.", "Land")]);
    const hold = kit.put("u0", "Hold");
    kit.card(hold).tapped = true;
    const next = () => {
      kit.until(game => game.turn.active === "u1");
      kit.until(game => game.turn.active === "u0" && game.turn.phase === "main1" && game.stack.length === 0 && !game.choice, Array(3).fill(choice => (choice.options.includes("no") ? ["no"] : choice.options.slice(0, choice.min))));
    };
    next();
    expect(kit.card(hold).tapped).toBe(true);
    expect(kit.card(hold).counters.storage).toBe(1);
    next();
    expect(kit.card(hold).counters.storage).toBe(2);
  });

  it("Unklares bleibt offen", () => {
    expect(parse("When ~ enters, target creature gains your choice of flying or banding until end of turn.").triggers[0].unparsed.length).toBeGreaterThan(0);
    expect(parse("If an opponent searched their library this turn, you may pay {0} rather than pay this spell's mana cost.\nDraw a card.", "Instant").spell.unparsed.length).toBeGreaterThan(0);
    expect(parse("Look at the top five cards of your library. You may reveal a land or double-faced card from among them and put that card into your hand.", "Sorcery").spell.unparsed.length).toBeGreaterThan(0);
  });
});
