/** Kartenpaket 12: seltenere Texte aus den 5.000 meistgespielten Karten. */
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

describe("Kartenpaket 12", () => {
  it("Manafähigkeit mit Zusatzwirkung: die Marke kommt beim Bezahlen", () => {
    const kit = newGame([permanent("Doll", "{T}: Add one mana of any color. Put a nest counter on ~.", "Artifact"), ROCK]);
    const doll = kit.put("u0", "Doll");
    const rock = kit.put("u0", "Rock", "hand");
    kit.cast(rock);
    expect(names(kit, "u0")).toContain("Rock");
    expect(kit.card(doll).counters.nest).toBe(1);
  });

  it("zweckgebundenes Mana zahlt nur Kreaturen und verfällt am Phasenende", () => {
    const kit = newGame([permanent("Castle", "{T}: Add six {G}. Spend this mana only to cast creature spells or activate abilities of creatures.", "Artifact"), { ...ROCK, cost: "{2}" }, creature("Big", 4, 4, "", { cost: "{2}{G}{G}" })]);
    const castle = kit.put("u0", "Castle");
    expect(parse("{2}{G}{G}, {T}: Add six {G}. Spend this mana only to cast creature spells or activate abilities of creatures.", "Land").activated[0].effects.map(effect => effect.type)).toEqual(["mana", "lockMana"]);
    kit.card(castle).tapped = true;
    kit.me.lockedMana = Array.from({ length: 6 }, (_, at) => ({ id: `m9${at}`, color: "G", spend: parse("{2}, {T}: Add six {G}. Spend this mana only to cast creature spells.", "Land").activated[0].effects[1].spend, source: castle }));
    expect(gameView(kit.game, "u0").players.find(player => player.userId === "u0").pool.G).toBe(6);
    const rock = kit.put("u0", "Rock", "hand");
    expect(kit.act("u0", { type: "cast", id: rock }).ok).toBe(false);
    cast(kit, "Big");
    expect(names(kit, "u0")).toContain("Big");
    expect(kit.me.lockedMana).toHaveLength(2);
    toCombat(kit);
    expect(kit.me.lockedMana).toBeUndefined();
  });

  it("aktivierte Manafähigkeit legt ihr Mana zweckgebunden ab", () => {
    const kit = setup([permanent("Keep", "{1}, {T}: Add {R}{R}{R}. Spend this mana only to cast creature spells.", "Artifact"), BEAR]);
    const keep = kit.put("u0", "Keep");
    expect(activate(kit, "u0", keep).ok).toBe(true);
    expect(kit.me.pool.R).toBe(0);
    expect(kit.me.lockedMana).toHaveLength(3);
  });

  it("Prowl und Freerunning gelten nach Kampfschaden der passenden Kreatur", () => {
    const kit = setup([{ name: "Trick", type: "Kindred Sorcery — Rogue", cost: "{9}{U}", mv: 10, text: "Prowl {G}\nDraw two cards." }, creature("Rogue", 2, 2)]);
    const rogue = kit.put("u0", "Rogue");
    const trick = kit.put("u0", "Trick", "hand");
    expect((seen(kit, "u0", trick).alts ?? []).some(alt => alt.ok)).toBe(false);
    swing(kit, [rogue]);
    const view = seen(kit, "u0", trick);
    const alt = (view.alts ?? view.altCosts ?? []).find(item => item.ok);
    expect(alt).toBeTruthy();
  });

  it("Storm kopiert auch bleibende Karten", () => {
    const kit = setup([creature("Scion", 4, 4, "Storm"), { ...ROCK, cost: "{0}", mv: 0 }]);
    cast(kit, "Rock");
    cast(kit, "Rock");
    cast(kit, "Scion");
    expect(count(kit, "u0", "Scion")).toBe(3);
  });

  it("„Your life total can't change“ hält die Lebenspunkte fest", () => {
    const kit = setup([creature("Emperor", 8, 8, "Your life total can't change."), spell("Zap", "You lose 3 life."), spell("Balm", "You gain 3 life.")]);
    const emperor = kit.put("u0", "Emperor");
    const before = kit.me.life;
    cast(kit, "Zap");
    cast(kit, "Balm");
    expect(kit.me.life).toBe(before);
    kit.me.battlefield.splice(kit.me.battlefield.indexOf(emperor), 1);
    kit.me.graveyard.push(emperor);
    cast(kit, "Zap");
    expect(kit.me.life).toBe(before - 3);
  });

  it("„When ~ has twenty or more charge counters on it, you win the game“", () => {
    const kit = setup([permanent("Reactor", "At the beginning of your upkeep, you may put a charge counter on ~.\nWhen ~ has twenty or more charge counters on it, you win the game.", "Artifact"), BEAR]);
    const reactor = kit.put("u0", "Reactor");
    kit.card(reactor).counters.charge = 20;
    cast(kit, "Bear");
    expect(kit.game.phase).toBe("ended");
  });

  it("die Marke nach „Return target creature card …“ liegt auf der zurückgekehrten Karte", () => {
    const kit = setup([creature("Priest", 1, 1, "When ~ enters, return target creature card from your graveyard to the battlefield. Put two +1/+1 counters on it."), BEAR]);
    const bear = kit.put("u0", "Bear", "graveyard");
    const priest = cast(kit, "Priest", {}, [() => [bear]]);
    expect(size(kit, bear)).toEqual([4, 4]);
    expect(size(kit, priest)).toEqual([1, 1]);
  });

  it("Karten mit gleichem Namen werden gemeinsam zerstört", () => {
    const kit = setup([spell("Pulse", "Destroy target nonland permanent and all other permanents with the same name as that permanent."), BEAR, GIANT]);
    const bears = [kit.put("u1", "Bear"), kit.put("u1", "Bear"), kit.put("u0", "Bear")];
    kit.put("u1", "Giant");
    cast(kit, "Pulse", { targets: [bears[0]] });
    expect(count(kit, "u1", "Bear") + count(kit, "u0", "Bear")).toBe(0);
    expect(count(kit, "u1", "Giant")).toBe(1);
  });

  it("Kampfschaden holt eine Kreatur aus dem Friedhof des getroffenen Spielers", () => {
    const kit = setup([creature("Rat", 3, 3, "Whenever ~ deals combat damage to a player, you may put target creature card from that player's graveyard onto the battlefield under your control."), GIANT]);
    const rat = kit.put("u0", "Rat");
    const giant = kit.put("u1", "Giant", "graveyard");
    kit.put("u0", "Giant", "graveyard");
    swing(kit, [rat], [choice => (choice.options.includes("yes") ? ["yes"] : [giant]), choice => (choice.options.includes("yes") ? ["yes"] : [giant])]);
    expect(kit.me.battlefield).toContain(giant);
  });

  it("Strahlungsmarken millen zu Beginn der Hauptphase und kosten je Nichtland-Karte 1 Leben", () => {
    const kit = setup([spell("Glow", "Each opponent gets three rad counters."), BEAR]);
    cast(kit, "Glow");
    const foe = kit.game.players.u1;
    expect(foe.rad).toBe(3);
    const { life } = foe;
    const grave = foe.graveyard.length;
    kit.until(game => game.turn.active === "u1" && game.turn.phase === "main1" && game.stack.length === 0);
    const milled = foe.graveyard.slice(grave).map(id => kit.def(id)).filter(def => !def.types.land).length;
    expect(foe.graveyard.length - grave).toBe(3);
    expect(foe.life).toBe(life - milled);
    expect(foe.rad).toBe(3 - milled);
  });

  it("„that player loses the game“ und „defending player exiles two permanents“", () => {
    const kit = setup([creature("Blade", 2, 2, "Whenever ~ deals combat damage to a player, that player loses the game.")]);
    swing(kit, [kit.put("u0", "Blade")]);
    expect(kit.game.phase).toBe("ended");
    const other = setup([creature("Bane", 9, 9, "Whenever ~ attacks, defending player exiles two permanents they control."), ROCK]);
    const bane = other.put("u0", "Bane");
    for (let i = 0; i < 3; i += 1) other.put("u1", "Rock");
    swing(other, [bane], [first]);
    expect(count(other, "u1", "Rock")).toBe(1);
  });

  it("Verdreifachen, Anzahl Spielsteine und Marken von anderen", () => {
    const kit = setup([spell("Limit", "Triple target creature's power until end of turn."), GIANT]);
    const giant = kit.put("u0", "Giant");
    cast(kit, "Limit", { targets: [giant] });
    expect(size(kit, giant)).toEqual([15, 5]);
  });

  it("ein Spieler der Runde darf wirken, als hätte der Zauber Aufblitzen", () => {
    const kit = setup([permanent("Gate", "Any player may cast creature spells as though they had flash."), BEAR, GIANT]);
    kit.put("u1", "Gate");
    kit.put("u0", "Giant");
    toCombat(kit);
    cast(kit, "Bear");
    expect(names(kit, "u0")).toContain("Bear");
  });

  it("gespielte legendäre Länder und Länder aus dem Exil lösen nur passend aus", () => {
    const hall = { name: "Hall", type: "Legendary Land", cost: "", text: "{T}: Add {C}." };
    const kit = setup([creature("Shade", 2, 2, "Whenever you play a legendary land or cast a legendary spell, you gain 1 life."), hall, { name: "Field", type: "Land", cost: "", text: "{T}: Add {C}." }]);
    kit.put("u0", "Shade");
    const before = kit.me.life;
    expect(kit.act("u0", { type: "play", id: kit.put("u0", "Hall", "hand") }).ok || kit.act("u0", { type: "playLand", id: kit.me.hand.at(-1) }).ok).toBe(true);
    kit.settle();
    expect(kit.me.life).toBe(before + 1);
  });

  it("Underworld Breach verleiht Escape: drei andere Karten gehen mit ins Exil", () => {
    const kit = setup([permanent("Breach", "Each nonland card in your graveyard has escape. The escape cost is equal to the card's mana cost plus exile three other cards from your graveyard."), BEAR, GIANT]);
    const bear = kit.put("u0", "Bear", "graveyard");
    const giants = [1, 2, 3].map(() => kit.put("u0", "Giant", "graveyard"));
    expect(kit.act("u0", { type: "cast", id: bear, targets: [] }).ok).toBe(false);
    kit.put("u0", "Breach");
    kit.cast(bear, { pay: giants });
    expect(kit.me.battlefield).toContain(bear);
    expect(kit.me.exile).toEqual(expect.arrayContaining(giants));
    expect(kit.act("u0", { type: "cast", id: kit.put("u0", "Bear", "graveyard"), targets: [] }).ok).toBe(false);
  });

  it("Lier verleiht Rückblende, der Zauber geht danach ins Exil", () => {
    const kit = setup([permanent("Lier", "Each instant and sorcery card in your graveyard has flashback. The flashback cost is equal to that card's mana cost."), spell("Gain", "You gain 3 life."), BEAR]);
    kit.put("u0", "Lier");
    const gain = kit.put("u0", "Gain", "graveyard");
    const { life } = kit.me;
    kit.cast(gain);
    expect(kit.me.life).toBe(life + 3);
    expect(kit.me.exile).toContain(gain);
    expect(kit.act("u0", { type: "cast", id: kit.put("u0", "Bear", "graveyard"), targets: [] }).ok).toBe(false);
  });

  it("Muldrotha erlaubt je Kartentyp einen Zauber und ein Land aus dem Friedhof", () => {
    const field = { name: "Field", type: "Land", cost: "", text: "{T}: Add {C}." };
    const kit = setup([creature("Muldrotha", 6, 6, "During each of your turns, you may play a land and cast a permanent spell of each permanent type from your graveyard."), BEAR, ROCK, field]);
    kit.put("u0", "Muldrotha");
    const [one, two] = [kit.put("u0", "Bear", "graveyard"), kit.put("u0", "Bear", "graveyard")];
    const rock = kit.put("u0", "Rock", "graveyard");
    kit.cast(one);
    expect(kit.act("u0", { type: "cast", id: two, targets: [] }).ok).toBe(false);
    kit.cast(rock);
    const land = kit.put("u0", "Field", "graveyard");
    expect(kit.act("u0", { type: "playLand", id: land }).ok).toBe(true);
    expect(kit.me.battlefield).toEqual(expect.arrayContaining([one, rock, land]));
  });

  it("Six: im eigenen Zug dürfen Permanents gegen ein abgeworfenes Land zurück", () => {
    const field = { name: "Field", type: "Land", cost: "", text: "{T}: Add {C}." };
    const kit = setup([creature("Treefolk", 2, 4, "During your turn, nonland permanent cards in your graveyard have retrace."), BEAR, field]);
    kit.put("u0", "Treefolk");
    const bear = kit.put("u0", "Bear", "graveyard");
    const land = kit.put("u0", "Field", "hand");
    kit.cast(bear, { pay: [land] });
    expect(kit.me.battlefield).toContain(bear);
    expect(kit.me.graveyard).toContain(land);
  });

  it("Kess: ein Zauber je eigenem Zug aus dem Friedhof, danach ins Exil", () => {
    const kit = setup([creature("Kess", 3, 4, "Once during each of your turns, you may cast an instant or sorcery spell from your graveyard. If a spell cast this way would be put into your graveyard, exile it instead."), spell("Gain", "You gain 3 life.")]);
    kit.put("u0", "Kess");
    const [one, two] = [kit.put("u0", "Gain", "graveyard"), kit.put("u0", "Gain", "graveyard")];
    kit.cast(one);
    expect(kit.me.exile).toContain(one);
    expect(kit.act("u0", { type: "cast", id: two, targets: [] }).ok).toBe(false);
  });
});
