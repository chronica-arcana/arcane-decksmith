/** Kartenpaket 7: Kontrollwechsel, Kopien, Ersatzeffekte. */
import { describe, expect, it } from "vitest";
import { gameView } from "./gameLogic.js";
import { newGame } from "./testkit.js";

const BEAR = { name: "Bear", type: "Creature — Bear", cost: "{G}", power: 2, toughness: 2, mv: 2 };
const GIANT = { name: "Giant", type: "Legendary Creature — Giant", cost: "{G}", power: 5, toughness: 5, mv: 5 };
const ROCK = { name: "Rock", type: "Artifact", cost: "{1}", mv: 1 };
const spell = (name, text, cost = "{G}", type = "Sorcery") => ({ name, type, cost, text });
const mine = (kit, id) => ["hand", "battlefield", "graveyard", "exile"].flatMap(zone => gameView(kit.game, "u0").players[0][zone]).find(card => card?.id === id);
const activate = (kit, id, extra = {}, answers = []) => {
  const [ability] = mine(kit, id).abilities;
  expect(kit.act("u0", { type: "activate", id, index: ability.index, ...extra })).toMatchObject({ ok: true });
  kit.settle(answers);
};
const nextTurn = kit => {
  const { number } = kit.game.turn;
  kit.until(game => game.turn.number > number && game.stack.length === 0 && !game.choice);
};
const cast = (kit, name, extra, answers) => kit.cast(kit.put("u0", name, "hand"), extra, answers);
const setup = (cards, options) => {
  const kit = newGame(cards, options);
  kit.lands("u0", 8);
  return kit;
};
const tokens = (kit, uid = "u0") => kit.game.players[uid].battlefield.filter(id => kit.card(id).token);

describe("Kontrollwechsel", () => {
  it("bis zum Zugende: enttappt, kommt zurück", () => {
    const kit = setup([BEAR, spell("Threaten", "Untap target creature and gain control of it until end of turn. It gains haste until end of turn.")]);
    const bear = kit.put("u1", "Bear");
    kit.card(bear).tapped = true;
    cast(kit, "Threaten", { targets: [bear] });
    expect(kit.me.battlefield).toContain(bear);
    expect(kit.card(bear).tapped).toBe(false);
    nextTurn(kit);
    expect(kit.foe.battlefield).toContain(bear);
  });
  it("„for as long as you control ~“: endet, wenn die Quelle geht oder den Beherrscher wechselt", () => {
    const kit = setup([BEAR, { name: "Thief", type: "Creature — Rogue", cost: "{G}", power: 1, toughness: 1, text: "When Thief enters, gain control of target creature for as long as you control Thief." }, spell("Boom", "Destroy target creature.")]);
    const bear = kit.put("u1", "Bear");
    const thief = kit.put("u0", "Thief", "hand");
    kit.cast(thief, {}, [() => [bear]]);
    expect(kit.card(bear).owner).toBe("u0");
    nextTurn(kit);
    expect(kit.card(bear).owner).toBe("u0");
    kit.until(game => game.turn.active === "u0" && game.turn.phase === "main1");
    cast(kit, "Boom", { targets: [thief] });
    expect(kit.card(bear).owner).toBe("u1");
  });
  it("„until the end of your next turn“ hält über den Gegnerzug", () => {
    const kit = setup([BEAR, spell("Borrow", "Gain control of target creature until the end of your next turn.")]);
    const bear = kit.put("u1", "Bear");
    cast(kit, "Borrow", { targets: [bear] });
    nextTurn(kit);
    nextTurn(kit);
    expect(kit.game.turn.active).toBe("u0");
    expect(kit.card(bear).owner).toBe("u0");
    nextTurn(kit);
    expect(kit.card(bear).owner).toBe("u1");
  });
  it("Tausch: ganz oder gar nicht, ohne Rückgabe am Zugende", () => {
    const kit = setup([BEAR, GIANT, spell("Swap", "Exchange control of two target creatures.")]);
    const [bear, giant] = [kit.put("u0", "Bear"), kit.put("u1", "Giant")];
    cast(kit, "Swap", { targets: [bear, giant] });
    expect([kit.card(bear).owner, kit.card(giant).owner]).toEqual(["u1", "u0"]);
    nextTurn(kit);
    expect([kit.card(bear).owner, kit.card(giant).owner]).toEqual(["u1", "u0"]);
    const own = kit.put("u0", "Bear");
    kit.until(game => game.turn.active === "u0" && game.turn.phase === "main1");
    cast(kit, "Swap", { targets: [own, giant] });
    expect([kit.card(own).owner, kit.card(giant).owner]).toEqual(["u0", "u0"]);
  });
  it("Zurück an die Besitzer; Gegner bekommt die Karte selbst", () => {
    const kit = setup([BEAR, spell("Homeward", "Each player gains control of all creatures they own."), { name: "Gift Horse", type: "Artifact Creature — Horse", cost: "{G}", power: 4, toughness: 4, text: "When Gift Horse enters, target opponent gains control of it." }]);
    const horse = kit.put("u0", "Gift Horse", "hand");
    kit.cast(horse);
    expect(kit.card(horse).owner).toBe("u1");
    cast(kit, "Homeward");
    expect(kit.card(horse).owner).toBe("u0");
  });
  it("„mana value X or less“: X begrenzt die Ziele", () => {
    const kit = setup([BEAR, GIANT, spell("Entice", "Gain control of target creature with mana value X or less.", "{X}{G}")]);
    const [bear, giant] = [kit.put("u1", "Bear"), kit.put("u1", "Giant")];
    expect(kit.act("u0", { type: "cast", id: kit.put("u0", "Entice", "hand"), targets: [giant], x: 2 }).ok).toBe(false);
    cast(kit, "Entice", { targets: [bear], x: 2 });
    expect(kit.card(bear).owner).toBe("u0");
  });
});

describe("Kopien", () => {
  it("Spielstein-Kopie mit Ausnahmen: nicht legendär, Typen und Farbe dazu, eigene Fähigkeit", () => {
    const kit = setup([GIANT, spell("Mirror", "Create a token that's a copy of target creature you control, except it isn't legendary, it's a 1/1 red Spirit creature in addition to its other colors and types, and it has haste and \"When ~ dies, you gain 3 life.\""), spell("Boom", "Destroy target creature.")]);
    const giant = kit.put("u0", "Giant");
    cast(kit, "Mirror", { targets: [giant] });
    const [token] = tokens(kit);
    expect(kit.def(token)).toMatchObject({ name: "Giant", power: 1, toughness: 1, paint: ["G", "R"], keywords: ["haste"] });
    expect(kit.def(token).types.legendary).toBe(false);
    expect(kit.def(token).typeLine).toContain("Giant Spirit");
    expect(kit.me.battlefield).toContain(giant);
    cast(kit, "Boom", { targets: [token] });
    expect(kit.me.life).toBe(23);
  });
  it("Kopie eines Kreaturenzaubers wird zum Spielstein", () => {
    const kit = setup([BEAR, spell("Double", "Copy target creature spell you control.", "{G}", "Instant")]);
    const double = kit.put("u0", "Double", "hand"); // liegt bereit, damit der Stapel nicht von selbst weiterläuft
    expect(kit.act("u0", { type: "cast", id: kit.put("u0", "Bear", "hand"), targets: [] }).ok).toBe(true);
    kit.cast(double, { targets: [kit.game.stack[0].sid] });
    expect(tokens(kit)).toHaveLength(1);
    expect(kit.def(tokens(kit)[0]).name).toBe("Bear");
    expect(kit.me.battlefield.filter(id => kit.def(id).name === "Bear")).toHaveLength(2);
  });
  it("kopiert eine aktivierte Fähigkeit, aber keine ausgelöste", () => {
    const kit = setup([{ name: "Fountain", type: "Artifact", cost: "{1}", text: "{T}: You gain 2 life." }, spell("Echo", "Copy target activated ability you control.", "{G}", "Instant")]);
    const [fountain, echo] = [kit.put("u0", "Fountain"), kit.put("u0", "Echo", "hand")];
    expect(kit.act("u0", { type: "activate", id: fountain, index: 0 }).ok).toBe(true);
    kit.cast(echo, { targets: [kit.game.stack[0].sid] });
    expect(kit.me.life).toBe(24);
  });
  it("„Whenever you activate an ability …, copy that ability“", () => {
    const kit = setup([{ name: "Fountain", type: "Artifact", cost: "{1}", text: "{T}: You gain 2 life." }, { name: "Rings", type: "Artifact", cost: "{1}", text: "Whenever you activate an ability that isn't a mana ability, copy that ability. You may choose new targets for the copy." }]);
    kit.put("u0", "Rings");
    activate(kit, kit.put("u0", "Fountain"));
    expect(kit.me.life).toBe(24);
  });
  it("„You may choose new targets for the copy“ fragt nach dem neuen Ziel", () => {
    const kit = setup([BEAR, spell("Fork", "Copy target instant or sorcery spell. You may choose new targets for the copy.", "{G}", "Instant"), spell("Zap", "Destroy target creature.", "{G}", "Instant")]);
    const [first, second] = [kit.put("u1", "Bear"), kit.put("u1", "Bear")];
    const fork = kit.put("u0", "Fork", "hand");
    expect(kit.act("u0", { type: "cast", id: kit.put("u0", "Zap", "hand"), targets: [first] }).ok).toBe(true);
    kit.cast(fork, { targets: [kit.game.stack[0].sid] }, [() => [second]]);
    expect(kit.foe.graveyard).toEqual(expect.arrayContaining([first, second]));
  });
  it("„When you cast ~, copy it“ auf einer Hexerei", () => {
    const kit = setup([spell("Fury", "When you cast Fury, copy it for each creature you control.\nYou gain 1 life."), BEAR]);
    kit.put("u0", "Bear");
    kit.put("u0", "Bear");
    cast(kit, "Fury");
    expect(kit.me.life).toBe(23);
  });
  it("andere Karten werden bis zum Zugende bzw. bis zum nächsten eigenen Zug zur Kopie", () => {
    const kit = setup([BEAR, GIANT, ROCK, spell("Mass", "Target artifact you control becomes a copy of target creature until end of turn."), spell("Long", "Target artifact you control becomes a copy of target creature until your next turn.")]);
    const [rock, other, bear] = [kit.put("u0", "Rock"), kit.put("u0", "Rock"), kit.put("u1", "Bear")];
    cast(kit, "Mass", { targets: [rock, bear] });
    cast(kit, "Long", { targets: [other, bear] });
    expect([kit.def(rock).name, kit.def(other).name]).toEqual(["Bear", "Bear"]);
    nextTurn(kit);
    expect([kit.def(rock).name, kit.def(other).name]).toEqual(["Rock", "Bear"]);
    nextTurn(kit);
    expect(kit.def(other).name).toBe("Rock");
  });
  it("Klon mit Bedingungen: Marker je nach Art, Manabetrag begrenzt", () => {
    const kit = setup([BEAR, GIANT, { name: "Spark", type: "Creature — Illusion", cost: "{G}", power: 0, toughness: 0, text: "You may have Spark enter as a copy of a creature or planeswalker you control, except it enters with an additional +1/+1 counter on it if it's a creature, it enters with an additional loyalty counter on it if it's a planeswalker, and it isn't legendary." },
      { name: "Mockbird", type: "Creature — Bird", cost: "{X}{G}", power: 1, toughness: 1, text: "Flying\nYou may have Mockbird enter as a copy of any creature on the battlefield with mana value less than or equal to the amount of mana spent to cast Mockbird, except it's a Bird in addition to its other types and it has flying." }]);
    const giant = kit.put("u0", "Giant");
    const bear = kit.put("u1", "Bear");
    const spark = kit.put("u0", "Spark", "hand");
    kit.cast(spark, {}, [choice => (expect(choice.options).toEqual([giant]), [giant])]);
    expect(kit.def(spark).types.legendary).toBe(false);
    expect(kit.power(spark)).toBe(6);
    const bird = kit.put("u0", "Mockbird", "hand");
    kit.cast(bird, { x: 1 }, [choice => (expect(choice.options).toEqual([bear]), [bear])]);
    expect(kit.def(bird)).toMatchObject({ name: "Bear", keywords: ["flying"] });
  });
});

describe("Ersatzeffekte", () => {
  const rule = (name, text, type = "Enchantment") => ({ name, type, cost: "{1}", text });
  const ZAP = spell("Zap", "Zap deals 3 damage to any target.", "{G}", "Instant");
  const BOLTLAND = { name: "Forge", type: "Artifact", cost: "{1}", text: "{T}: Forge deals 1 damage to any target." };

  it("Schaden: doppelt nur an Gegner; Zuschlag nur für eigene Quellen", () => {
    const kit = setup([BOLTLAND, rule("Duo", "If a source would deal damage to an opponent, it deals double that damage to that player instead."), rule("Plus", "If another source you control would deal damage to a permanent or player, it deals that much damage plus 1 to that permanent or player instead.")]);
    kit.put("u0", "Duo");
    activate(kit, kit.put("u0", "Forge"), { targets: ["u1"] });
    expect(kit.foe.life).toBe(18);
    activate(kit, kit.put("u0", "Forge"), { targets: ["u0"] });
    expect(kit.me.life).toBe(19);
    kit.put("u0", "Plus");
    activate(kit, kit.put("u0", "Forge"), { targets: ["u0"] });
    expect(kit.me.life).toBe(17);
  });
  it("„damage … reduces it to 1 instead“ nur mit Kreatur", () => {
    const kit = setup([BEAR, BOLTLAND, rule("Worship", "If you control a creature, damage that would reduce your life total to less than 1 reduces it to 1 instead.")]);
    kit.put("u0", "Worship");
    kit.put("u0", "Bear");
    kit.me.life = 1;
    activate(kit, kit.put("u0", "Forge"), { targets: ["u0"] });
    expect(kit.me.life).toBe(1);
    expect(kit.me.eliminated).toBeFalsy();
  });
  it("Kreaturen des Gegners gehen ins Exil statt zu sterben (ohne „dies“), mit Folge", () => {
    const kit = setup([{ ...BEAR, text: "When Bear dies, you gain 5 life." }, spell("Boom", "Destroy target creature."), rule("Kalit", "If a nontoken creature an opponent controls would die, exile it instead. When you do, create a 1/1 green Saproling creature token.")]);
    kit.put("u0", "Kalit");
    const [theirs, own] = [kit.put("u1", "Bear"), kit.put("u0", "Bear")];
    cast(kit, "Boom", { targets: [theirs] });
    expect(kit.foe.exile).toContain(theirs);
    expect(kit.foe.life).toBe(20);
    expect(tokens(kit)).toHaveLength(1);
    cast(kit, "Boom", { targets: [own] });
    expect(kit.me.graveyard).toContain(own);
    expect(kit.me.life).toBe(25);
  });
  it("Friedhof des Gegners: neue Karten ins Exil, alte bleiben liegen", () => {
    const kit = setup([BEAR, spell("Grind", "Target player mills two cards."), rule("Void", "If a card would be put into an opponent's graveyard from anywhere, exile it instead.")]);
    const old = kit.put("u1", "Bear", "graveyard");
    cast(kit, "Grind", { targets: ["u1"] });
    expect(kit.foe.graveyard).toHaveLength(3);
    kit.cast(kit.put("u0", "Void", "hand"));
    cast(kit, "Grind", { targets: ["u1"] });
    expect(kit.foe.graveyard).toHaveLength(3);
    expect(kit.foe.graveyard).toContain(old);
    expect(kit.foe.exile).toHaveLength(2);
    expect(kit.me.exile).toHaveLength(0);
  });
  it("Karte mischt sich in die Bibliothek statt in den Friedhof", () => {
    const kit = setup([spell("Boom", "Destroy target creature."), { name: "Colossus", type: "Artifact Creature — Golem", cost: "{1}", power: 11, toughness: 11, text: "If Colossus would be put into a graveyard from anywhere, reveal Colossus and shuffle it into its owner's library instead." }]);
    const colossus = kit.put("u1", "Colossus");
    cast(kit, "Boom", { targets: [colossus] });
    expect(kit.foe.library).toContain(colossus);
    expect(kit.foe.graveyard).toHaveLength(0);
  });
  it("Ziehen, Millen, Lebensgewinn und Lebensverlust", () => {
    const kit = setup([spell("Study", "Draw a card."), spell("Grind", "Target player mills two cards."), spell("Balm", "Target player gains 4 life."), spell("Drain", "Target player loses 2 life."),
      rule("Verb", "If you would draw a card, draw two cards instead."), rule("Bruv", "If an opponent would mill one or more cards, they mill twice that many cards instead."),
      rule("Taint", "If an opponent would gain life, that player loses that much life instead."), rule("Blood", "If an opponent would lose life during your turn, they lose twice that much life instead.")]);
    for (const name of ["Verb", "Bruv", "Taint"]) kit.put("u0", name);
    cast(kit, "Study");
    expect(kit.me.hand).toHaveLength(2);
    cast(kit, "Grind", { targets: ["u1"] });
    expect(kit.foe.graveyard).toHaveLength(4);
    cast(kit, "Balm", { targets: ["u1"] });
    expect(kit.foe.life).toBe(16);
    kit.put("u0", "Blood");
    cast(kit, "Drain", { targets: ["u1"] });
    expect(kit.foe.life).toBe(12);
    cast(kit, "Drain", { targets: ["u0"] });
    expect(kit.me.life).toBe(18);
  });
  it("Marker: einer mehr auf dieser Karte, einer weniger bei -1/-1", () => {
    const kit = setup([BEAR, spell("Grow", "Put two +1/+1 counters on target creature."), spell("Rot", "Put two -1/-1 counters on target creature."),
      { name: "Mowu", type: "Creature — Dog", cost: "{G}", power: 3, toughness: 3, text: "If one or more +1/+1 counters would be put on Mowu, that many plus one +1/+1 counters are put on it instead." },
      rule("Remedy", "If one or more -1/-1 counters would be put on a creature you control, that many -1/-1 counters minus one are put on it instead.")]);
    const [mowu, bear] = [kit.put("u0", "Mowu"), kit.put("u0", "Bear")];
    cast(kit, "Grow", { targets: [mowu] });
    cast(kit, "Grow", { targets: [bear] });
    expect([kit.power(mowu), kit.power(bear)]).toEqual([6, 4]);
    kit.put("u0", "Remedy");
    cast(kit, "Rot", { targets: [bear] });
    expect(kit.power(bear)).toBe(3);
  });
  it("zusätzlicher Spielstein einmal je Wirkung", () => {
    const kit = setup([spell("March", "Create three 1/1 white Soldier creature tokens."), rule("Pere", "If one or more tokens would be created under your control, those tokens plus an additional Food token are created instead.")]);
    kit.put("u0", "Pere");
    cast(kit, "March");
    expect(tokens(kit).map(id => kit.def(id).name).sort()).toEqual(["Food", "Soldier", "Soldier", "Soldier"]);
  });
  it("„instead“ bezieht sich auf den vorigen Satz; „this turn“ endet mit dem Zug", () => {
    const kit = setup([{ ...BEAR, toughness: 3 }, spell("Burst", "Burst deals 2 damage to any target. If you control a creature, it deals 4 damage instead."), spell("Boom", "Destroy target creature."), spell("Mal", "If a creature would die this turn, exile it instead.")]);
    cast(kit, "Burst", { targets: ["u1"] });
    expect(kit.foe.life).toBe(18);
    kit.put("u0", "Bear");
    cast(kit, "Burst", { targets: ["u1"] });
    expect(kit.foe.life).toBe(14);
    const [first, second] = [kit.put("u1", "Bear"), kit.put("u1", "Bear")];
    cast(kit, "Mal");
    cast(kit, "Boom", { targets: [first] });
    expect(kit.foe.exile).toContain(first);
    nextTurn(kit);
    nextTurn(kit);
    kit.until(game => game.turn.active === "u0" && game.turn.phase === "main1");
    cast(kit, "Boom", { targets: [second] });
    expect(kit.foe.graveyard).toContain(second);
  });
  it("„for each creature you control, create a token that's a copy“ kopiert jede einzeln", () => {
    const kit = setup([BEAR, BOLTLAND, { name: "Ogre", type: "Creature — Ogre", cost: "{G}", power: 4, toughness: 4 }, spell("Twin", "For each creature you control, create a token that's a copy of that creature.")]);
    for (const name of ["Bear", "Ogre", "Forge"]) kit.put("u0", name);
    kit.put("u1", "Ogre");
    cast(kit, "Twin");
    expect(tokens(kit).map(id => kit.def(id).name).sort()).toEqual(["Bear", "Ogre"]);
  });
  it("neutralisierter Zauber kommt unter die Bibliothek", () => {
    const kit = setup([ZAP, spell("Crumple", "Counter target spell. If that spell is countered this way, put it on the bottom of its owner's library instead of into that player's graveyard.", "{G}", "Instant")]);
    kit.lands("u1", 3);
    const zap = kit.put("u1", "Zap", "hand");
    kit.put("u0", "Crumple", "hand");
    kit.until(game => game.turn.active === "u1" && game.turn.phase === "main1");
    expect(kit.act("u1", { type: "cast", id: zap, targets: ["u0"] })).toMatchObject({ ok: true });
    const crumple = kit.me.hand.find(id => kit.def(id).name === "Crumple");
    const item = kit.game.stack.at(-1);
    if (kit.game.priority === "u1") kit.act("u1", { type: "pass" });
    expect(kit.act("u0", { type: "cast", id: crumple, targets: [item.sid] }).ok).toBe(true);
    kit.settle();
    expect(kit.foe.library[0]).toBe(zap);
    expect(kit.me.life).toBe(20);
  });
  it("bedingtes Mana", () => {
    const kit = setup([BEAR, { name: "Druid", type: "Creature — Elf", cost: "{G}", power: 1, toughness: 1, text: "{T}: Add {G}. If you control a creature with power 4 or greater, add {G}{G} instead." }, { name: "Ogre", type: "Creature — Ogre", cost: "{G}", power: 4, toughness: 4 }]);
    const druid = kit.put("u0", "Druid");
    const sum = () => Object.values(kit.me.pool).reduce((total, n) => total + (Number(n) || 0), 0);
    kit.put("u0", "Ogre");
    expect(kit.act("u0", { type: "tapMana", id: druid }).ok).toBe(true);
    expect(sum()).toBe(2);
  });
  it("Eintritt gegen Preis: Opfer, Abwurf, sonst in den Friedhof ohne Landung", () => {
    const vale = { name: "Vale", type: "Land", text: "If Vale would enter, sacrifice two untapped lands instead. If you do, put Vale onto the battlefield. If you don't, put it into its owner's graveyard.\n{T}: Add three mana of any one color." };
    const mox = { name: "Mox", type: "Artifact", cost: "{0}", text: "If Mox would enter, you may discard a land card instead. If you do, put Mox onto the battlefield. If you don't, put it into its owner's graveyard.\n{T}: Add one mana of any color." };
    const kit = setup([vale, mox, rule("Fall", "Landfall — Whenever a land you control enters, you gain 1 life.")]);
    kit.put("u0", "Fall");
    const lands = kit.me.battlefield.filter(id => kit.def(id).types.land);
    for (const id of lands.slice(1)) kit.card(id).tapped = true;
    const first = kit.put("u0", "Vale", "hand");
    kit.act("u0", { type: "playLand", id: first });
    kit.settle();
    expect(kit.me.graveyard).toContain(first);
    expect(kit.me.life).toBe(20);
    for (const id of lands) kit.card(id).tapped = false;
    kit.me.landsPlayed = 0;
    nextTurn(kit);
    nextTurn(kit);
    kit.until(game => game.turn.active === "u0" && game.turn.phase === "main1");
    const second = kit.put("u0", "Vale", "hand");
    expect(kit.act("u0", { type: "playLand", id: second })).toMatchObject({ ok: true });
    kit.settle([() => lands.slice(0, 2)]);
    expect(kit.me.battlefield).toContain(second);
    expect(kit.me.graveyard).toEqual(expect.arrayContaining(lands.slice(0, 2)));
    expect(kit.me.life).toBe(21);
    const spare = kit.put("u0", "Vale", "hand");
    cast(kit, "Mox", {}, [() => [spare]]);
    expect(kit.me.graveyard).toContain(spare);
    expect(kit.me.battlefield.some(id => kit.def(id).name === "Mox")).toBe(true);
    const empty = kit.put("u0", "Mox", "hand");
    kit.me.hand.filter(id => kit.def(id).types.land).forEach(id => kit.me.hand.splice(kit.me.hand.indexOf(id), 1) && kit.me.library.push(id));
    kit.cast(empty);
    expect(kit.me.graveyard).toContain(empty);
  });
  it("Cosmic Intervention bringt die Karten am Zugende zurück; „If you do“ gilt auch für den Ersatz", () => {
    const kit = setup([BEAR, spell("Boom", "Destroy target creature."), spell("Cosmic", "If a permanent you control would be put into a graveyard from the battlefield this turn, exile it instead. Return it to the battlefield under its owner's control at the beginning of the next end step.", "{G}", "Instant")]);
    const bear = kit.put("u0", "Bear");
    cast(kit, "Cosmic");
    cast(kit, "Boom", { targets: [bear] });
    expect(kit.me.exile).toContain(bear);
    nextTurn(kit);
    expect(kit.me.battlefield).toContain(bear);
    const own = setup([BEAR, { name: "Emi", type: "Creature — Unicorn", cost: "{G}", power: 1, toughness: 1, text: "Whenever another creature you control enters, you may pay {G}. If you do, put a +1/+1 counter on it. If it's a Unicorn, put two +1/+1 counters on it instead." }, { name: "Uni", type: "Creature — Unicorn", cost: "{G}", power: 1, toughness: 1 }]);
    own.put("u0", "Emi");
    const [paid, unpaid, plain] = [own.put("u0", "Uni", "hand"), own.put("u0", "Uni", "hand"), own.put("u0", "Bear", "hand")];
    own.cast(paid, {}, [["yes"]]);
    own.cast(unpaid, {}, [["no"]]);
    own.cast(plain, {}, [["yes"]]);
    expect([paid, unpaid, plain].map(own.power)).toEqual([3, 1, 3]);
  });
  it("Emblem: Schaden senkt nur auf 1", () => {
    const kit = setup([BEAR, BOLTLAND, { name: "Sera", type: "Legendary Planeswalker — Sera", cost: "{G}", loyalty: 6, text: "[−6]: You get an emblem with \"If you control a creature, damage that would reduce your life total to less than 1 reduces it to 1 instead.\"" }]);
    kit.put("u0", "Bear");
    const sera = kit.put("u0", "Sera");
    kit.card(sera).counters.loyalty = 6;
    activate(kit, sera);
    kit.me.life = 1;
    activate(kit, kit.put("u0", "Forge"), { targets: ["u0"] });
    expect(kit.me.life).toBe(1);
  });
  it("gekickter Ersatz hat eigene Ziele; nur die passenden werden verlangt", () => {
    const kit = setup([BEAR, GIANT, { ...spell("Thirst", "Kicker {2}\nDestroy target creature with mana value 2 or less. If Thirst was kicked, instead destroy target creature.") }]);
    const giant = kit.put("u1", "Giant");
    const first = kit.put("u0", "Thirst", "hand");
    const view = mine(kit, first);
    expect(view.play.targets.map(target => target.options.length)).toEqual([0, 0]);
    expect(view.kicker.targets[1].options).toEqual([giant]);
    expect(kit.act("u0", { type: "cast", id: first, targets: [giant, giant] }).ok).toBe(false);
    kit.cast(first, { kicked: true, targets: ["", giant] });
    expect(kit.foe.graveyard).toContain(giant);
    const bear = kit.put("u1", "Bear");
    cast(kit, "Thirst", { targets: [bear, ""] });
    expect(kit.foe.graveyard).toContain(bear);
  });
  it("„instead E1 and E2“ und „that creature“ im Ersatzsatz", () => {
    const kit = setup([BEAR, spell("Tally", "Draw a card. If you control a creature, instead draw two cards and you lose 1 life."), spell("Mark", "Put a +1/+1 counter on target creature. If that creature is a Bear, put two +1/+1 counters on it instead."), GIANT]);
    cast(kit, "Tally");
    expect([kit.me.hand.length, kit.me.life]).toEqual([1, 20]);
    const bear = kit.put("u0", "Bear");
    const giant = kit.put("u0", "Giant");
    cast(kit, "Tally");
    expect([kit.me.hand.length, kit.me.life]).toEqual([3, 19]);
    cast(kit, "Mark", { targets: [bear] });
    cast(kit, "Mark", { targets: [giant] });
    expect([kit.power(bear), kit.power(giant)]).toEqual([4, 6]);
  });
  it("je Gegner eine Kopie; „creature token“; Zombies; Ascend auf Zaubern", () => {
    const kit = setup([BEAR, GIANT, spell("Sim", "For each opponent, you create a token that's a copy of up to one target creature that player controls."), { name: "Zed", type: "Creature — Zombie", cost: "{G}", power: 1, toughness: 1 }, rule("Horde", "Zombies you control have vigilance."), spell("Gold", "Ascend\nDraw two cards. If you have the city's blessing, draw three cards instead.")]);
    const bear = kit.put("u1", "Bear");
    const spec = kit.def(kit.put("u0", "Sim", "hand")).rules.spell.effects.map(effect => effect.from.t);
    expect(spec).toEqual([0, 1, 2, 3, 4]);
    cast(kit, "Sim", { targets: [bear, "", "", "", ""] });
    expect(tokens(kit)).toHaveLength(1);
    const zed = kit.put("u0", "Zed");
    kit.put("u0", "Horde");
    expect(mine(kit, zed).keywords).toContain("vigilance");
    const before = kit.me.hand.length;
    cast(kit, "Gold");
    expect(kit.me.blessing).toBe(true);
    expect(kit.me.hand.length).toBe(before + 3);
  });
  it("Notion Thief stiehlt Karten außer der ersten im Ziehsegment; Alms Collector teilt", () => {
    const kit = setup([spell("Gift", "Target player draws three cards."), rule("Thief", "If an opponent would draw a card except the first one they draw in each of their draw steps, instead that player skips that draw and you draw a card.")]);
    const start = kit.foe.hand.length;
    kit.put("u0", "Thief");
    cast(kit, "Gift", { targets: ["u1"] });
    expect([kit.me.hand.length, kit.foe.hand.length]).toEqual([3, start]);
    nextTurn(kit);
    kit.until(game => game.turn.active === "u1" && game.turn.phase === "main1");
    expect([kit.me.hand.length, kit.foe.hand.length]).toEqual([3, start + 1]);
    const both = setup([spell("Gift", "Target player draws three cards."), rule("Alms", "If an opponent would draw two or more cards, instead you and that player each draw a card.")]);
    both.put("u0", "Alms");
    cast(both, "Gift", { targets: ["u1"] });
    expect([both.me.hand.length, both.foe.hand.length]).toEqual([1, 1]);
  });
  it("nicht gewirkte Kreaturen ins Exil; gewirkte und Spielsteine nicht; Marker statt Schaden; überschüssiger Schaden", () => {
    const kit = setup([BEAR, BOLTLAND, rule("Priest", "If a nontoken creature would enter and it wasn't cast, exile it instead."), rule("Soul", "If a source you control would deal noncombat damage to a creature an opponent controls, put that many -1/-1 counters on that creature instead."),
      spell("Raise", "Return target creature card from your graveyard to the battlefield."), spell("March", "Create a 1/1 white Soldier creature token."), spell("Stomp", "Stomp deals 5 damage to target creature. Excess damage is dealt to that creature's controller instead.")]);
    const victim = kit.put("u1", "Bear");
    cast(kit, "Stomp", { targets: [victim] });
    expect([kit.foe.graveyard.includes(victim), kit.foe.life]).toEqual([true, 17]);
    kit.put("u0", "Priest");
    const dead = kit.put("u0", "Bear", "graveyard");
    cast(kit, "Raise", { targets: [dead] });
    expect(kit.me.exile).toContain(dead);
    const cast2 = kit.put("u0", "Bear", "hand");
    kit.cast(cast2);
    cast(kit, "March");
    expect(kit.me.battlefield).toContain(cast2);
    expect(tokens(kit)).toHaveLength(1);
    kit.put("u0", "Soul");
    const target = kit.put("u1", "Bear");
    activate(kit, kit.put("u0", "Forge"), { targets: [target] });
    expect(kit.card(target).counters["-1/-1"]).toBe(1);
  });
  it("„would leave the battlefield, exile it“, Doppler für alle, Fluch, bedingte Rückkehr", () => {
    const kit = setup([BEAR, BOLTLAND, spell("Whip", "Return target creature card from your graveyard to the battlefield. If it would leave the battlefield, exile it instead of putting it anywhere else."), spell("Boom", "Destroy target creature."), spell("March", "Create a 1/1 white Soldier creature token."),
      rule("Vigor", "If one or more tokens would be created, twice that many of those tokens are created instead."), spell("Recall", "Return target creature card from your graveyard to your hand. If you control an artifact, return that card to the battlefield instead."), rule("Hex", "Enchant player\nIf a source would deal damage to enchanted player, it deals double that damage to that player instead.", "Enchantment — Aura Curse")]);
    const bear = kit.put("u0", "Bear", "graveyard");
    cast(kit, "Whip", { targets: [bear] });
    cast(kit, "Boom", { targets: [bear] });
    expect(kit.me.exile).toContain(bear);
    kit.put("u1", "Vigor");
    cast(kit, "March");
    expect(tokens(kit)).toHaveLength(2);
    const [one, two] = [kit.put("u0", "Bear", "graveyard"), kit.put("u0", "Bear", "graveyard")];
    cast(kit, "Recall", { targets: [one] });
    expect(kit.me.hand).toContain(one);
    const forge = kit.put("u0", "Forge");
    cast(kit, "Recall", { targets: [two] });
    expect(kit.me.battlefield).toContain(two);
    cast(kit, "Hex", { targets: ["u1"] });
    activate(kit, forge, { targets: ["u1"] });
    expect(kit.foe.life).toBe(18);
  });
});
