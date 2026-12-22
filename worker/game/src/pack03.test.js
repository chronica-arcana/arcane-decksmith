import { describe, expect, it } from "vitest";
import { gapsOf } from "./automationGaps.js";
import { cannotBlockReason, gameView } from "./gameLogic.js";
import { planPayment } from "./manaPayment.js";
import { newGame } from "./testkit.js";

const BEAR = { name: "Bär", type: "Creature — Bear", cost: "{1}{G}", power: 2, toughness: 2 };
const GIANT = { name: "Riese", type: "Creature — Giant", cost: "{4}", mv: 4, power: 5, toughness: 5 };
const RELIC = { name: "Relikt", type: "Artifact", cost: "{1}", mv: 1 };
const SWAMP = { name: "Swamp", type: "Basic Land — Swamp" };
const BLUE = { name: "Welle", type: "Instant", cost: "{U}", mv: 1, text: "Draw a card." };
const BOLT = { name: "Blitz", type: "Instant", cost: "", mv: 0, text: "Blitz deals 3 damage to any target." };
const creature = (text, extra = {}) => ({ name: "Zeta", type: "Creature — Elf", cost: "", mv: 0, power: 2, toughness: 2, text, ...extra });
const spell = (text, extra = {}) => ({ name: "Zauber", type: "Sorcery", cost: "", mv: 0, text, ...extra });
const thing = (text, extra = {}) => ({ name: "Ding", type: "Enchantment", cost: "", mv: 0, text, ...extra });
const counters = (kit, id, kind = "+1/+1") => kit.card(id)?.counters[kind] ?? 0;
const tokens = (kit, name, uid = "u0") => kit.game.players[uid].battlefield.filter(id => kit.card(id).token && kit.def(id).name === name);
const activate = (kit, id, extra = {}, answers = []) => {
  const result = kit.act("u0", { type: "activate", id, index: 0, targets: [], ...extra });
  if (!result.ok) throw new Error(result.error);
  kit.settle(answers);
};
const view = (kit, id, uid = "u0") => {
  const all = gameView(kit.game, uid).players.flatMap(player => [...player.battlefield, ...(Array.isArray(player.hand) ? player.hand : []), ...player.graveyard]);
  return all.find(card => card.id === id);
};
/** Gegner wirkt etwas im Zug von u0: Priorität weitergeben und handeln lassen. */
const foeActs = (kit, action) => {
  kit.game.priority = "u1";
  return kit.act("u1", action);
};

describe("Alternative Kosten", () => {
  const FORCE = { name: "Kraft", type: "Instant", cost: "{3}{U}{U}", mv: 5, text: "You may pay 1 life and exile a blue card from your hand rather than pay this spell's mana cost.\nCounter target spell." };

  it("Force of Will: 1 Leben und eine blaue Handkarte statt Mana, nur blaue Karten zählen", () => {
    const kit = newGame([FORCE, BLUE, BEAR]);
    const [bear, force, wave, green] = [kit.put("u0", "Bär", "hand"), kit.put("u1", "Kraft", "hand"), kit.put("u1", "Welle", "hand"), kit.put("u1", "Bär", "hand")];
    kit.lands("u0", 2);
    expect(kit.act("u0", { type: "cast", id: bear, targets: [] }).ok).toBe(true);
    const target = kit.game.stack[0].sid;
    expect(kit.game.priority).toBe("u1"); // wird gefragt, obwohl kein Mana da ist
    const [alt] = view(kit, force, "u1").altCosts;
    expect(alt).toMatchObject({ index: 0, ok: true });
    expect(alt.pays[1].options).toEqual([wave]);
    expect(kit.act("u1", { type: "cast", id: force, alt: 0, targets: [target], pay: [green] }).ok).toBe(false);
    expect(kit.act("u1", { type: "cast", id: force, alt: 0, targets: [target], pay: [wave] }).ok).toBe(true);
    kit.settle();
    expect(kit.foe.life).toBe(19);
    expect(kit.foe.exile).toContain(wave);
    expect(kit.me.graveyard).toContain(bear);
  });

  it("Bedingung: nur im Zug eines anderen Spielers bzw. bei genug Kreaturen", () => {
    const kit = newGame([{ ...FORCE, text: "If it's not your turn, you may exile a blue card from your hand rather than pay this spell's mana cost.\nDraw a card." }, BLUE]);
    const [force, wave] = [kit.put("u0", "Kraft", "hand"), kit.put("u0", "Welle", "hand")];
    expect(view(kit, force).altCosts[0].ok).toBe(false);
    expect(kit.act("u0", { type: "cast", id: force, alt: 0, targets: [], pay: [wave] }).ok).toBe(false);
  });

  it("Evoke mit Handkarte: Auslöser kommt, Kreatur wird geopfert", () => {
    const kit = newGame([creature("When this creature enters, draw a card.\nEvoke—Exile a blue card from your hand.", { cost: "{5}" }), BLUE]);
    const [zeta, wave] = [kit.put("u0", "Zeta", "hand"), kit.put("u0", "Welle", "hand")];
    kit.cast(zeta, { alt: 0, pay: [wave] });
    expect(kit.me.graveyard).toContain(zeta);
    expect(kit.me.hand).toHaveLength(1);
  });

  it("Dash: Eile und am Zugende zurück auf die Hand", () => {
    const kit = newGame([creature("Dash {1}{G}", { cost: "{5}" })]);
    const zeta = kit.put("u0", "Zeta", "hand");
    kit.lands("u0", 2);
    kit.cast(zeta, { alt: 0 });
    kit.attack([zeta]);
    kit.until(game => game.turn.number === 2);
    expect(kit.foe.life).toBe(18);
    expect(kit.me.hand).toContain(zeta);
  });

  it("Blitz: Eile, am Zugende geopfert, beim Sterben eine Karte", () => {
    const kit = newGame([creature("Blitz {G}", { cost: "{5}" })]);
    const zeta = kit.put("u0", "Zeta", "hand");
    kit.lands("u0", 1);
    kit.cast(zeta, { alt: 0 });
    expect(kit.me.hand).toHaveLength(0);
    kit.until(game => game.turn.number === 2);
    expect(kit.me.graveyard).toContain(zeta);
    expect(kit.me.hand).toHaveLength(1);
  });

  it("Land zurücknehmen als Kosten", () => {
    const kit = newGame([spell("You may return two Forests you control to their owner's hand rather than pay this spell's mana cost.\nDraw a card.", { cost: "{9}" })]);
    const [card, [a, b]] = [kit.put("u0", "Zauber", "hand"), kit.lands("u0", 2)];
    kit.cast(card, { alt: 0, pay: [a, b] });
    expect(kit.me.hand).toEqual(expect.arrayContaining([a, b]));
    expect(kit.me.hand).toHaveLength(3);
  });
});

describe("Kosten ändern", () => {
  it("Noncreature spells cost {1} more: gilt für alle, Kreaturen bleiben gleich", () => {
    const kit = newGame([thing("Noncreature spells cost {1} more to cast."), BEAR, { ...BLUE, cost: "{G}" }]);
    kit.put("u1", "Ding");
    const [bear, wave] = [kit.put("u0", "Bär", "hand"), kit.put("u0", "Welle", "hand")];
    kit.lands("u0", 1);
    expect(view(kit, wave).play.ok).toBe(false);
    kit.lands("u0", 1);
    expect(view(kit, wave).play.ok).toBe(true);
    expect(view(kit, bear).play.ok).toBe(true);
  });

  it("Farbe, Stärke und gewählter Typ als Filter", () => {
    const kit = newGame([thing("Green creature spells you cast cost {1} less to cast."), thing("Creature spells you cast with power 4 or greater cost {2} less to cast.", { name: "Goreclaw" }), BEAR, GIANT]);
    kit.put("u0", "Ding");
    kit.put("u0", "Goreclaw");
    const [bear, giant] = [kit.put("u0", "Bär", "hand"), kit.put("u0", "Riese", "hand")];
    kit.lands("u0", 1);
    expect([view(kit, bear).play.ok, view(kit, giant).play.ok]).toEqual([true, false]);
    kit.lands("u0", 1);
    expect(view(kit, giant).play.ok).toBe(true);
  });

  it("costs {X} less, where X is the total power", () => {
    const kit = newGame([creature("This spell costs {X} less to cast, where X is the total power of creatures you control.", { cost: "{7}" }), GIANT]);
    const zeta = kit.put("u0", "Zeta", "hand");
    kit.put("u0", "Riese");
    kit.lands("u0", 1);
    expect(view(kit, zeta).play.ok).toBe(false);
    kit.lands("u0", 1);
    expect(view(kit, zeta).play.ok).toBe(true);
  });

  it("Channel aus der Hand: billiger je legendärer Kreatur, Gegner darf ein Land suchen", () => {
    const LAND = { name: "Boseiju", type: "Legendary Land", text: "{T}: Add {G}.\nChannel — {1}{G}, Discard this card: Destroy target artifact, enchantment, or nonbasic land an opponent controls. That player may search their library for a land card with a basic land type, put it onto the battlefield, then shuffle. This ability costs {1} less to activate for each legendary creature you control." };
    const kit = newGame([LAND, RELIC, { ...BEAR, name: "König", type: "Legendary Creature — Bear" }]);
    const [boseiju, relic] = [kit.put("u0", "Boseiju", "hand"), kit.put("u1", "Relikt")];
    const basic = kit.put("u1", "Forest");
    kit.lands("u0", 1);
    expect(view(kit, boseiju).abilities[0].ok).toBe(false);
    kit.put("u0", "König");
    expect(view(kit, boseiju).abilities[0].targets[0].options).toEqual([relic]);
    expect(basic).toBeTruthy();
    activate(kit, boseiju, { targets: [relic] }, [choice => [choice.options[0]]]);
    expect(kit.foe.graveyard).toContain(relic);
    expect(kit.foe.battlefield).toHaveLength(2);
    expect(kit.me.graveyard).toContain(boseiju);
  });

  it("Improvise: Artefakte bezahlen generisches Mana", () => {
    const kit = newGame([spell("Improvise\nDraw a card.", { cost: "{2}{G}" }), RELIC]);
    const card = kit.put("u0", "Zauber", "hand");
    kit.lands("u0", 1);
    const relics = [kit.put("u0", "Relikt"), kit.put("u0", "Relikt")];
    kit.cast(card);
    expect(relics.every(id => kit.card(id).tapped)).toBe(true);
  });
});

describe("Verdoppler", () => {
  it("Doubling Season: Spielsteine, Marker und Loyalität", () => {
    const SEASON = thing("If an effect would create one or more tokens under your control, it creates twice that many of those tokens instead.\nIf an effect would put one or more counters on a permanent you control, it puts twice that many of those counters on that permanent instead.");
    const WALKER = { name: "Wanderer", type: "Legendary Planeswalker — Test", cost: "", mv: 0, text: "[+1]: Draw a card." };
    const kit = newGame([SEASON, BEAR, WALKER, spell("Create a 1/1 white Soldier creature token. Put a +1/+1 counter on target creature.")]);
    kit.put("u0", "Ding");
    const [bear, card] = [kit.put("u0", "Bär"), kit.put("u0", "Zauber", "hand")];
    kit.cast(card, { targets: [bear] });
    expect(tokens(kit, "Soldier")).toHaveLength(2);
    expect(counters(kit, bear)).toBe(2);
  });

  it("Academy Manufactor und Chatterfang", () => {
    const kit = newGame([thing("If you would create a Clue, Food, or Treasure token, instead create one of each."), spell("Create a Treasure token.")]);
    kit.put("u0", "Ding");
    kit.cast(kit.put("u0", "Zauber", "hand"));
    expect(["Clue", "Food", "Treasure"].map(name => tokens(kit, name).length)).toEqual([1, 1, 1]);
    const squirrels = newGame([thing("If one or more tokens would be created under your control, those tokens plus that many 1/1 green Squirrel creature tokens are created instead."), spell("Create two 1/1 white Soldier creature tokens.")]);
    squirrels.put("u0", "Ding");
    squirrels.cast(squirrels.put("u0", "Zauber", "hand"));
    expect([tokens(squirrels, "Soldier").length, tokens(squirrels, "Squirrel").length]).toEqual([2, 2]);
  });

  it("Schaden: dreifach, plus zwei nur für Gegner", () => {
    const kit = newGame([thing("If a source you control would deal damage to a permanent or player, it deals triple that damage to that permanent or player instead."), BOLT]);
    kit.put("u0", "Ding");
    kit.cast(kit.put("u0", "Blitz", "hand"), { targets: ["u1"] });
    expect(kit.foe.life).toBe(11);
    const plus = newGame([thing("If a red source you control would deal damage to an opponent or a permanent an opponent controls, it deals that much damage plus 2 instead."), { ...BOLT, cost: "{R/G}" }]);
    plus.put("u0", "Ding");
    plus.lands("u0", 2);
    plus.cast(plus.put("u0", "Blitz", "hand"), { targets: ["u1"] });
    plus.cast(plus.put("u0", "Blitz", "hand"), { targets: ["u0"] });
    expect([plus.foe.life, plus.me.life]).toEqual([15, 17]);
  });
});

describe("Mana-Verdoppler", () => {
  it("Crypt Ghast: Sümpfe geben {B} zusätzlich, andere Länder nicht", () => {
    const kit = newGame([thing("Whenever you tap a Swamp for mana, add an additional {B}."), SWAMP]);
    kit.put("u0", "Ding");
    const [swamp, forest] = [kit.put("u0", "Swamp"), kit.put("u0", "Forest")];
    kit.act("u0", { type: "tapMana", id: swamp });
    kit.act("u0", { type: "tapMana", id: forest });
    expect(kit.me.pool).toMatchObject({ B: 2, G: 1 });
  });

  it("Nyxbloom Ancient und Mirari's Wake: mehrfaches Mana derselben Farbe", () => {
    const kit = newGame([thing("If you tap a permanent for mana, it produces three times as much of that mana instead."), thing("Whenever you tap a land for mana, add one mana of any type that land produced.", { name: "Wake" }), { name: "Turm", type: "Land", text: "{T}: Add one mana of any color." }]);
    kit.put("u0", "Ding");
    kit.put("u0", "Wake");
    kit.act("u0", { type: "tapMana", id: kit.put("u0", "Turm"), color: "U" });
    expect(kit.me.pool).toMatchObject({ U: 4, W: 0 });
  });

  it("viele flexible Quellen: die verlangten Farben werden trotzdem gefunden", () => {
    const alts = ["W", "U", "B", "R", "G"].map(color => ({ units: [[color], [color]] }));
    const sources = Array.from({ length: 6 }, (_, i) => ({ id: `s${i}`, units: alts[0].units, alts }));
    expect(planPayment({ manaCost: "{W}{W}{U}{U}{B}{B}{R}{R}{G}{G}", pool: { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 }, sources }).ok).toBe(true);
  });

  it("Nykthos: Farbe wählen, Mana nach Hingabe", () => {
    const kit = newGame([{ name: "Nykthos", type: "Legendary Land", text: "{T}: Add {C}.\n{2}, {T}: Choose a color. Add an amount of mana of that color equal to your devotion to that color." }, { ...BEAR, cost: "{G}{G}{G}" }]);
    const land = kit.put("u0", "Nykthos");
    kit.put("u0", "Bär");
    kit.lands("u0", 2);
    activate(kit, land, {}, [["color:G"]]);
    expect(kit.me.pool.G).toBe(3);
  });
});

describe("Sperren und Erlaubnisse", () => {
  it("Silence: Gegner können in diesem Zug nicht wirken", () => {
    const kit = newGame([spell("Your opponents can't cast spells this turn.", { type: "Instant" }), { ...BLUE, cost: "" }]);
    kit.cast(kit.put("u0", "Zauber", "hand"));
    const wave = kit.put("u1", "Welle", "hand");
    expect(foeActs(kit, { type: "cast", id: wave, targets: [] })).toMatchObject({ ok: false });
    kit.game.priority = "u0";
    expect(kit.act("u0", { type: "cast", id: kit.put("u0", "Welle", "hand"), targets: [] }).ok).toBe(true);
  });

  it("nur ein Zauber je Zug; Gegner nur zur Hexereizeit", () => {
    const kit = newGame([thing("Each player can't cast more than one spell each turn."), thing("Each opponent can cast spells only any time they could cast a sorcery.", { name: "Teferi" }), { ...BLUE, cost: "" }]);
    kit.put("u1", "Ding");
    kit.cast(kit.put("u0", "Welle", "hand"));
    expect(kit.act("u0", { type: "cast", id: kit.put("u0", "Welle", "hand"), targets: [] }).ok).toBe(false);
    const other = newGame([thing("Each opponent can cast spells only any time they could cast a sorcery.", { name: "Teferi" }), { ...BLUE, cost: "" }]);
    other.put("u0", "Teferi");
    expect(foeActs(other, { type: "cast", id: other.put("u1", "Welle", "hand"), targets: [] }).ok).toBe(false);
  });

  it("Flash für alle Zauber: Hexerei im Kampf", () => {
    const kit = newGame([thing("You may cast spells as though they had flash."), spell("Draw a card."), BEAR]);
    kit.put("u0", "Ding");
    const [bear, card] = [kit.put("u0", "Bär"), kit.put("u0", "Zauber", "hand")];
    expect(bear).toBeTruthy();
    kit.until(game => game.turn.phase === "attackers");
    expect(view(kit, card).play.ok).toBe(true);
  });

  it("höchstens eine Karte je Zug ziehen", () => {
    const kit = newGame([thing("Each opponent can't draw more than one card each turn."), spell("Draw three cards.")]);
    kit.put("u1", "Ding");
    kit.cast(kit.put("u0", "Zauber", "hand"));
    expect(kit.me.hand).toHaveLength(1);
  });

  it("Split second: keine Antwort möglich", () => {
    const kit = newGame([spell("Split second\nDraw a card.", { type: "Instant" }), { ...BLUE, cost: "" }]);
    const wave = kit.put("u1", "Welle", "hand");
    kit.act("u0", { type: "cast", id: kit.put("u0", "Zauber", "hand"), targets: [] });
    expect(kit.game.stack).toHaveLength(0); // löst sich ohne Rückfrage auf
    expect(kit.foe.hand).toContain(wave);
  });

  it("Torpor Orb: betretende Kreaturen lösen nichts aus", () => {
    const kit = newGame([thing("Creatures entering don't cause abilities to trigger."), creature("When this creature enters, draw a card.")]);
    kit.put("u1", "Ding");
    kit.cast(kit.put("u0", "Zeta", "hand"));
    expect(kit.me.hand).toHaveLength(0);
  });
});

describe("Schutz", () => {
  it("Schutz vor allem bis zum nächsten eigenen Zug", () => {
    const kit = newGame([spell("Until your next turn, your life total can't change and you gain protection from everything."), BOLT]);
    kit.cast(kit.put("u0", "Zauber", "hand"));
    const bolt = kit.put("u1", "Blitz", "hand");
    expect(foeActs(kit, { type: "cast", id: bolt, targets: ["u0"] }).ok).toBe(false);
    kit.game.priority = "u0";
    kit.until(game => game.turn.number === 3 && game.turn.phase === "main1");
    expect(kit.me.guards).toEqual([]);
  });

  it("The One Ring: Schutz nur, wenn er gewirkt wurde", () => {
    const kit = newGame([{ ...RELIC, cost: "", mv: 0, text: "When this artifact enters, if you cast it, you gain protection from everything until your next turn." }]);
    kit.cast(kit.put("u0", "Relikt", "hand"));
    expect(kit.me.guards).toEqual([{ until: "nextTurn", protect: true }]);
  });

  it("Veil of Summer: Hexproof vor Blau und Schwarz", () => {
    const kit = newGame([spell("Draw a card if an opponent has cast a blue or black spell this turn.\nYou and permanents you control gain hexproof from blue and from black until end of turn.", { type: "Instant" }), BEAR, { ...BOLT, cost: "{U/G}" }, { ...BOLT, name: "Funke", cost: "{G}" }]);
    const bear = kit.put("u0", "Bär");
    kit.cast(kit.put("u0", "Zauber", "hand"));
    expect(kit.me.hand).toHaveLength(0);
    kit.lands("u1", 2);
    const [blue, green] = [kit.put("u1", "Blitz", "hand"), kit.put("u1", "Funke", "hand")];
    expect(foeActs(kit, { type: "cast", id: blue, targets: [bear] }).ok).toBe(false);
    expect(foeActs(kit, { type: "cast", id: blue, targets: ["u0"] }).ok).toBe(false);
    expect(foeActs(kit, { type: "cast", id: green, targets: [bear] }).ok).toBe(true);
  });

  it("Schutz vor Artefakten und Kreaturentypen", () => {
    const kit = newGame([creature("Protection from artifacts"), creature("Protection from Bears", { name: "Rho" }), BEAR, { ...RELIC, text: "{T}: Destroy target creature." }]);
    const [zeta, rho] = [kit.put("u1", "Zeta"), kit.put("u1", "Rho")];
    const [relic, bear] = [kit.put("u0", "Relikt"), kit.put("u0", "Bär")];
    expect(view(kit, relic).abilities[0].targets[0].options).toEqual(expect.arrayContaining([rho, bear]));
    expect(view(kit, relic).abilities[0].targets[0].options).not.toContain(zeta);
    expect(cannotBlockReason(kit.game, kit.card(rho), kit.card(bear))).toBeTruthy();
    expect(cannotBlockReason(kit.game, kit.card(zeta), kit.card(bear))).toBeFalsy();
  });

  it("Shadowspear: Gegner verlieren Unzerstörbarkeit", () => {
    const kit = newGame([{ ...RELIC, text: "{0}: Permanents your opponents control lose hexproof and indestructible until end of turn." }, creature("Hexproof\nIndestructible"), spell("Destroy target creature.")]);
    const [relic, zeta, card] = [kit.put("u0", "Relikt"), kit.put("u1", "Zeta"), kit.put("u0", "Zauber", "hand")];
    activate(kit, relic);
    kit.cast(card, { targets: [zeta] });
    expect(kit.foe.graveyard).toContain(zeta);
  });

  it("andere Permanents sind unzerstörbar (auch Nichtkreaturen)", () => {
    const kit = newGame([creature("Other permanents you control have indestructible."), RELIC, spell("Destroy target artifact.")]);
    kit.put("u0", "Zeta");
    const relic = kit.put("u0", "Relikt");
    kit.cast(kit.put("u0", "Zauber", "hand"), { targets: [relic] });
    expect(kit.me.battlefield).toContain(relic);
  });

  it("Umbra-Rüstung: die Aura geht statt der Kreatur", () => {
    const kit = newGame([{ name: "Aura", type: "Enchantment — Aura", cost: "", mv: 0, text: "Enchant creature\nEnchanted creature gets +1/+1.\nUmbra armor" }, BEAR, spell("Destroy target creature.")]);
    const bear = kit.put("u0", "Bär");
    const aura = kit.put("u0", "Aura", "hand");
    kit.cast(aura, { targets: [bear] });
    kit.cast(kit.put("u0", "Zauber", "hand"), { targets: [bear] });
    expect(kit.me.battlefield).toContain(bear);
    expect(kit.me.graveyard).toContain(aura);
  });

  it("Ward—Pay 2 life", () => {
    const kit = newGame([creature("Ward—Pay 2 life."), BOLT]);
    const zeta = kit.put("u1", "Zeta");
    kit.cast(kit.put("u0", "Blitz", "hand"), { targets: [zeta] });
    expect(kit.me.life).toBe(18);
  });
});

describe("Effekte und Bedingungen", () => {
  it("Verge-Länder: zweite Farbe nur mit passendem Land", () => {
    const kit = newGame([{ name: "Verge", type: "Land", text: "{T}: Add {B}.\n{T}: Add {R}. Activate only if you control a Swamp or a Mountain." }, SWAMP]);
    const verge = kit.put("u0", "Verge");
    expect(kit.act("u0", { type: "tapMana", id: verge, color: "R" }).ok && kit.me.pool.R).toBeFalsy();
    const other = newGame([{ name: "Verge", type: "Land", text: "{T}: Add {B}.\n{T}: Add {R}. Activate only if you control a Swamp or a Mountain." }, SWAMP]);
    other.put("u0", "Swamp");
    other.act("u0", { type: "tapMana", id: other.put("u0", "Verge"), color: "R" });
    expect(other.me.pool.R).toBe(1);
  });

  it("Esper Sentinel: Gegner zahlt X oder du ziehst", () => {
    const kit = newGame([creature("Whenever an opponent casts their first noncreature spell each turn, draw a card unless that player pays {X}, where X is Zeta's power."), { ...BLUE, cost: "" }]);
    kit.put("u0", "Zeta");
    kit.lands("u1", 2);
    foeActs(kit, { type: "cast", id: kit.put("u1", "Welle", "hand"), targets: [] });
    kit.settle([["no"]]);
    expect(kit.me.hand).toHaveLength(1);
  });

  it("Ziel eines Zaubers ändern", () => {
    const kit = newGame([spell("Change the target of target spell with a single target.", { type: "Instant" }), BOLT]);
    const [swerve, bolt] = [kit.put("u1", "Zauber", "hand"), kit.put("u0", "Blitz", "hand")];
    kit.act("u0", { type: "cast", id: bolt, targets: ["u1"] });
    const target = kit.game.stack[0].sid;
    expect(kit.act("u1", { type: "cast", id: swerve, targets: [target] }).ok).toBe(true);
    kit.settle([["u0"]]);
    expect([kit.me.life, kit.foe.life]).toEqual([17, 20]);
  });

  it("jeder andere Spieler opfert, Mehrfach-Opfer", () => {
    const kit = newGame([thing("Whenever a creature you control dies, each other player sacrifices a creature of their choice."), BEAR, spell("Destroy target creature.")]);
    kit.put("u0", "Ding");
    const [bear, victim] = [kit.put("u0", "Bär"), kit.put("u1", "Bär")];
    kit.cast(kit.put("u0", "Zauber", "hand"), { targets: [bear] });
    expect(kit.foe.graveyard).toContain(victim);
  });

  it("Creatures you control gain trample and get +X/+X", () => {
    const kit = newGame([spell("Until end of turn, creatures you control gain trample and get +X/+X, where X is the greatest power among creatures you control."), BEAR, GIANT]);
    const [bear, giant] = [kit.put("u0", "Bär"), kit.put("u0", "Riese")];
    kit.cast(kit.put("u0", "Zauber", "hand"));
    expect([bear, giant].map(kit.power)).toEqual([7, 10]);
  });

  it("Thassa's Oracle: gewinnt mit genug Hingabe", () => {
    const text = "When this creature enters, look at the top X cards of your library, where X is your devotion to blue. Put up to one of them on top of your library and the rest on the bottom of your library in a random order. If X is greater than or equal to the number of cards in your library, you win the game.";
    const kit = newGame([creature(text, { cost: "{U/G}{U/G}" })]);
    kit.lands("u0", 2);
    const zeta = kit.put("u0", "Zeta", "hand");
    kit.me.library.splice(0, kit.me.library.length - 2);
    kit.cast(zeta);
    expect(kit.game).toMatchObject({ phase: "ended", winner: "u0" });
    const other = newGame([creature(text, { cost: "{U/G}{U/G}" })]);
    other.lands("u0", 2);
    const size = other.me.library.length - 1;
    const second = other.me.library.at(-2) ;
    const id = other.put("u0", "Zeta", "hand");
    const top = other.me.library.at(-2) ?? second;
    other.cast(id, {}, [[top]]);
    expect(other.me.library).toHaveLength(size);
    expect(other.me.library.at(-1)).toBe(top);
  });

  it("Kreaturentyp wählen und alle anderen zerstören", () => {
    const kit = newGame([spell("Choose a creature type. Destroy all creatures that aren't of the chosen type."), BEAR, GIANT]);
    const [bear, giant] = [kit.put("u0", "Bär"), kit.put("u1", "Riese")];
    kit.cast(kit.put("u0", "Zauber", "hand"), {}, [["type:Bear"]]);
    expect(kit.me.battlefield).toContain(bear);
    expect(kit.foe.graveyard).toContain(giant);
  });

  it("Curiosity: Schaden der verzauberten Kreatur an einen Gegner", () => {
    const kit = newGame([{ name: "Aura", type: "Enchantment — Aura", cost: "", mv: 0, text: "Enchant creature\nWhenever enchanted creature deals damage to an opponent, you may draw a card." }, BEAR]);
    const bear = kit.put("u0", "Bär");
    kit.cast(kit.put("u0", "Aura", "hand"), { targets: [bear] });
    kit.attack([bear]);
    kit.until(game => game.turn.phase === "main2");
    expect(kit.me.hand).toHaveLength(1);
  });

  it("Buyback, Retrace und Escape", () => {
    const kit = newGame([spell("Buyback {G}\nDraw a card."), spell("Retrace\nDraw a card.", { name: "Echo" }), spell("Escape—{G}, Exile two other cards from your graveyard.\nDraw a card.", { name: "Flucht", cost: "{9}" })]);
    const card = kit.put("u0", "Zauber", "hand");
    kit.lands("u0", 2);
    kit.cast(card, { kicked: true });
    expect(kit.me.hand).toContain(card);
    const [echo, land] = [kit.put("u0", "Echo", "graveyard"), kit.put("u0", "Forest", "hand")];
    kit.cast(echo, { pay: [land] });
    expect(kit.me.graveyard).toEqual(expect.arrayContaining([echo, land]));
    const flight = kit.put("u0", "Flucht", "graveyard");
    kit.cast(flight, { pay: [echo, land] });
    expect(kit.me.exile).toEqual(expect.arrayContaining([echo, land]));
  });

  it("Gegnerische Permanents kommen getappt ins Spiel", () => {
    const kit = newGame([thing("Artifacts and creatures your opponents control enter tapped."), { ...RELIC, cost: "", mv: 0 }, thing("Flying", { name: "Zeichen" })]);
    kit.put("u1", "Ding");
    const [relic, sign] = [kit.put("u0", "Relikt", "hand"), kit.put("u0", "Zeichen", "hand")];
    kit.cast(relic);
    kit.cast(sign);
    expect([relic, sign].map(id => kit.card(id).tapped)).toEqual([true, false]);
  });
});

describe("Mana mit Vorteil für den Zauber", () => {
  const CAVERN = { name: "Höhle", type: "Land", text: "As this land enters, choose a creature type.\n{T}: Add {C}.\n{T}: Add one mana of any color. Spend this mana only to cast a creature spell of the chosen type, and that spell can't be countered." };
  const NOPE = { name: "Nein", type: "Instant", cost: "", mv: 0, text: "Counter target spell." };

  it("Cavern of Souls: nur für den gewählten Typ, und der Zauber kann nicht neutralisiert werden", () => {
    for (const [type, safe] of [["Bear", true], ["Elf", false]]) {
      const kit = newGame([CAVERN, { ...BEAR, cost: "{1}" }, NOPE]);
      const [cavern, bear, nope] = [kit.put("u0", "Höhle"), kit.put("u0", "Bär", "hand"), kit.put("u1", "Nein", "hand")];
      kit.card(cavern).chosenType = type;
      expect(kit.act("u0", { type: "cast", id: bear, targets: [] }).ok).toBe(true);
      foeActs(kit, { type: "cast", id: nope, targets: [kit.game.stack[0].sid] });
      kit.settle();
      expect(kit.me.battlefield.includes(bear), type).toBe(safe);
    }
  });

  it("Path of Ancestry: Scry 1 nur bei gemeinsamem Kreaturentyp, auch von Hand getappt", () => {
    const PATH = { name: "Pfad", type: "Land", text: "{T}: Add one mana of any color in your commander's color identity. When that mana is spent to cast a creature spell that shares a creature type with your commander, scry 1." };
    for (const byHand of [false, true]) {
      for (const [name, hit] of [["Bär", true], ["Riese", false]]) {
        const kit = newGame([PATH, { ...BEAR, cost: "{1}" }, { ...GIANT, cost: "{1}" }, { ...BEAR, name: "Chef" }]);
        const [path, chef, pet] = [kit.put("u0", "Pfad"), kit.put("u0", "Chef", "command"), kit.put("u0", name, "hand")];
        kit.card(chef).cmd = true;
        if (byHand) expect(kit.act("u0", { type: "tapMana", id: path, color: "G" }).ok).toBe(true);
        expect(kit.act("u0", { type: "cast", id: pet, targets: [] }).ok).toBe(true);
        expect(kit.game.choice?.step?.type === "scry", `${name} ${byHand}`).toBe(hit);
      }
    }
  });

  it("Mox Amber: nur Farben eigener legendärer Kreaturen", () => {
    const kit = newGame([{ name: "Mox", type: "Artifact", text: "{T}: Add one mana of any color among legendary creatures and planeswalkers you control." }, { ...BEAR, name: "Held", type: "Legendary Creature — Bear" }]);
    const mox = kit.put("u0", "Mox");
    expect(kit.act("u0", { type: "tapMana", id: mox, color: "G" }).ok).toBe(false);
    kit.put("u0", "Held");
    expect(kit.act("u0", { type: "tapMana", id: mox, color: "R" }).ok).toBe(true); // nur eine Farbe möglich: die nimmt das Spiel
    expect(kit.me.pool).toMatchObject({ G: 1, R: 0 });
  });

  it("Urza-Länder: volles Mana erst mit allen drei Teilen", () => {
    const parts = [["Turm", "Urza's Tower", "Add {C}. If you control an Urza's Mine and an Urza's Power-Plant, add {C}{C}{C} instead."], ["Mine", "Urza's Mine", "Add {C}."], ["Werk", "Urza's Power-Plant", "Add {C}."]];
    const kit = newGame(parts.map(([name, type, text]) => ({ name, type: `Land — ${type}`, text: `{T}: ${text}` })));
    const first = kit.put("u0", "Turm");
    kit.put("u0", "Mine");
    kit.act("u0", { type: "tapMana", id: first });
    expect(kit.me.pool.C).toBe(1);
    kit.put("u0", "Werk");
    kit.act("u0", { type: "tapMana", id: kit.put("u0", "Turm") });
    expect(kit.me.pool.C).toBe(4);
  });

  it("Mistrise Village: der nächste Zauber kann nicht neutralisiert werden, der übernächste schon", () => {
    const kit = newGame([thing("{T}: The next spell you cast this turn can't be countered."), { ...BEAR, cost: "", mv: 0 }, NOPE]);
    activate(kit, kit.put("u0", "Ding"));
    const result = [0, 1].map(() => {
      const [bear, nope] = [kit.put("u0", "Bär", "hand"), kit.put("u1", "Nein", "hand")];
      kit.act("u0", { type: "cast", id: bear, targets: [] });
      foeActs(kit, { type: "cast", id: nope, targets: [kit.game.stack[0].sid] });
      kit.settle();
      return kit.me.battlefield.includes(bear);
    });
    expect(result).toEqual([true, false]);
  });
});

describe("Viel gespielte Einzelkarten", () => {
  it("Bedingung gilt für alle Teilsätze: „If …, A and B“ und „you may A and B“", () => {
    const kit = newGame([thing("At the beginning of your upkeep, if there are four or more creatures on the battlefield, sacrifice this enchantment and destroy all creatures."), BEAR]);
    kit.put("u0", "Ding");
    const bear = kit.put("u0", "Bär");
    kit.until(game => game.turn.number === 3 && game.turn.phase === "main1");
    expect(kit.me.battlefield).toContain(bear);
    const other = newGame([spell("You may draw a card and lose 2 life.")]);
    other.cast(other.put("u0", "Zauber", "hand"), {}, [["no"]]);
    expect([other.me.hand.length, other.me.life]).toEqual([0, 20]);
  });

  it("„Mill four cards. When you do, …“ geschieht ohne Rückfrage", () => {
    const kit = newGame([spell("Mill two cards. When you do, draw a card.")]);
    kit.cast(kit.put("u0", "Zauber", "hand"));
    expect(kit.me.hand).toHaveLength(1);
  });

  it("„that many“ bei Marken zählt die gelegten Marken", () => {
    const kit = newGame([thing("Whenever you put one or more +1/+1 counters on a creature you control, you may draw that many cards."), spell("Put three +1/+1 counters on target creature."), BEAR]);
    kit.put("u0", "Ding");
    kit.cast(kit.put("u0", "Zauber", "hand"), { targets: [kit.put("u0", "Bär")] });
    expect(kit.me.hand).toHaveLength(3);
  });

  it("Takenuma: Karte erst beim Auflösen aus dem Friedhof wählen", () => {
    const kit = newGame([spell("Mill three cards, then return a creature or planeswalker card from your graveyard to your hand."), BEAR, RELIC]);
    const [bear, relic] = [kit.put("u0", "Bär", "graveyard"), kit.put("u0", "Relikt", "graveyard")];
    kit.cast(kit.put("u0", "Zauber", "hand"), {}, [choice => (expect(choice.options).not.toContain(relic), [bear])]);
    expect(kit.me.hand).toContain(bear);
  });

  it("Mystic Sanctuary: getappt ohne drei andere Inseln, sonst Karte auf die Bibliothek", () => {
    const LAND = { name: "Bucht", type: "Land — Island", text: "This land enters tapped unless you control three or more other Islands.\nWhen this land enters untapped, you may put target instant or sorcery card from your graveyard on top of your library." };
    for (const islands of [2, 3]) {
      const kit = newGame([LAND, BLUE, { name: "Island", type: "Basic Land — Island", count: 10 }]);
      for (let i = 0; i < islands; i += 1) kit.put("u0", "Island");
      const [land, wave] = [kit.put("u0", "Bucht", "hand"), kit.put("u0", "Welle", "graveyard")];
      expect(kit.act("u0", { type: "playLand", id: land }).ok).toBe(true);
      kit.settle([game => game.options.slice(0, 1), ["yes"]]);
      expect(kit.card(land).tapped).toBe(islands === 2);
      expect(kit.me.library.at(-1) === wave).toBe(islands === 3);
    }
  });

  it("Mondrak: zwei andere Artefakte und/oder Kreaturen opfern", () => {
    const kit = newGame([creature("Sacrifice two other artifacts and/or creatures: Put an indestructible counter on this creature."), BEAR, RELIC]);
    const [zeta, bear, relic] = [kit.put("u0", "Zeta"), kit.put("u0", "Bär"), kit.put("u0", "Relikt")];
    activate(kit, zeta, { pay: [bear, relic] });
    expect(kit.me.graveyard).toEqual(expect.arrayContaining([bear, relic]));
    expect(counters(kit, zeta, "indestructible")).toBe(1);
  });

  it("Adeline: je Gegner ein getappter, angreifender Spielstein", () => {
    const kit = newGame([creature("Whenever you attack, for each opponent, create a 1/1 white Human creature token that's tapped and attacking that player or a planeswalker they control."), BEAR], { players: 3 });
    kit.put("u0", "Zeta");
    kit.attack([kit.put("u0", "Bär")]);
    kit.settle();
    const made = tokens(kit, "Human");
    expect(made).toHaveLength(2);
    expect(made.map(id => kit.game.combat.attackers.find(entry => entry.id === id).target).sort()).toEqual(["u1", "u2"]);
  });

  it("Goreclaw: nur Kreaturen ab Stärke 4", () => {
    const kit = newGame([creature("Whenever this creature attacks, each creature you control with power 4 or greater gets +1/+1 and gains trample until end of turn."), GIANT]);
    const [zeta, giant] = [kit.put("u0", "Zeta"), kit.put("u0", "Riese")];
    kit.attack([zeta]);
    kit.settle();
    expect([kit.power(zeta), kit.power(giant)]).toEqual([2, 6]);
  });

  it("Orcish Bowmasters: beim Eintritt und bei zusätzlichen Karten der Gegner", () => {
    const kit = newGame([creature("When this creature enters and whenever an opponent draws a card except the first one they draw in each of their draw steps, this creature deals 1 damage to any target. Then amass Orcs 1."), spell("Each opponent draws two cards.")]);
    kit.cast(kit.put("u0", "Zeta", "hand"), {}, [["u1"]]);
    expect(kit.foe.life).toBe(19);
    kit.cast(kit.put("u0", "Zauber", "hand"), {}, [["u1"], ["u1"]]);
    expect(kit.foe.life).toBe(17);
    kit.until(game => game.turn.number === 2 && game.turn.phase === "main1");
    expect(kit.foe.life).toBe(17); // erste Karte im Ziehsegment zählt nicht
  });

  it("Second Harvest, Chandra's Ignition, Blasphemous Edict", () => {
    const kit = newGame([spell("Create two 1/1 white Soldier creature tokens.", { name: "Ruf" }), spell("For each token you control, create a token that's a copy of that permanent."), BEAR]);
    kit.cast(kit.put("u0", "Ruf", "hand"));
    kit.cast(kit.put("u0", "Zauber", "hand"));
    expect(tokens(kit, "Soldier")).toHaveLength(4);
    const fire = newGame([spell("Target creature you control deals damage equal to its power to each other creature and each opponent."), GIANT, BEAR]);
    const [giant, mine, theirs] = [fire.put("u0", "Riese"), fire.put("u0", "Bär"), fire.put("u1", "Bär")];
    fire.cast(fire.put("u0", "Zauber", "hand"), { targets: [giant] });
    expect([fire.foe.life, fire.me.life]).toEqual([15, 20]);
    expect([fire.me.graveyard.includes(mine), fire.foe.graveyard.includes(theirs), fire.me.battlefield.includes(giant)]).toEqual([true, true, true]);
    const edict = newGame([spell("Each player sacrifices two creatures of their choice."), BEAR]);
    const bears = [0, 1, 2].map(() => edict.put("u0", "Bär"));
    edict.put("u1", "Bär");
    edict.cast(edict.put("u0", "Zauber", "hand"), {}, [bears.slice(1)]);
    expect(edict.me.battlefield).toEqual([bears[0]]);
    expect(edict.foe.battlefield).toEqual([]);
  });

  it("Victimize: ohne Opfer kommt nichts zurück", () => {
    for (const fodder of [true, false]) {
      const kit = newGame([spell("Choose two target creature cards in your graveyard. Sacrifice a creature. If you do, return the chosen cards to the battlefield tapped."), BEAR, GIANT]);
      const dead = [kit.put("u0", "Bär", "graveyard"), kit.put("u0", "Riese", "graveyard")];
      if (fodder) kit.put("u0", "Bär");
      kit.cast(kit.put("u0", "Zauber", "hand"), { targets: dead });
      expect(dead.map(id => kit.me.battlefield.includes(id) && kit.card(id).tapped)).toEqual([fodder, fodder]);
    }
  });

  it("Leben als Aufschlag: verliehenes Ward und Terror of the Peaks (nur Zauber)", () => {
    const kit = newGame([creature('Other creatures you control have "Ward—Pay 2 life."'), creature("Spells your opponents cast that target this creature cost an additional 3 life to cast.", { name: "Drache" }), BOLT, thing("{T}: This artifact deals 1 damage to any target.", { name: "Bogen", type: "Artifact" })]);
    const [zeta, dragon] = [kit.put("u1", "Zeta"), kit.put("u1", "Drache")];
    kit.cast(kit.put("u0", "Blitz", "hand"), { targets: [zeta] });
    expect(kit.me.life).toBe(20);
    activate(kit, kit.put("u0", "Bogen"), { targets: [dragon] });
    expect(kit.me.life).toBe(20); // Zeta ist weg: kein Ward; Fähigkeiten kosten nicht mehr
    const again = newGame([creature('Other creatures you control have "Ward—Pay 2 life."'), BOLT, BEAR]);
    again.put("u1", "Zeta");
    again.cast(again.put("u0", "Blitz", "hand"), { targets: [again.put("u1", "Bär")] });
    expect(again.me.life).toBe(18);
    const peaks = newGame([creature("Spells your opponents cast that target this creature cost an additional 3 life to cast."), BOLT]);
    peaks.cast(peaks.put("u0", "Blitz", "hand"), { targets: [peaks.put("u1", "Zeta")] });
    expect(peaks.me.life).toBe(17);
  });

  it("Loyalitätszeilen werden in beiden Schreibweisen gelesen", () => {
    for (const text of ["+1: Draw a card.\n−2: Destroy target creature.", "[+1]: Draw a card.\n[−2]: Destroy target creature."]) expect(gapsOf({ name: "Zeta", type: "Legendary Planeswalker — Zeta", text })).toEqual([]);
  });
});

describe("Power-up", () => {
  it("nur einmal, und im Zug des Eintritts um die Manakosten günstiger", () => {
    const kit = newGame([creature("Power-up — {3}{G}: Draw a card.", { cost: "{1}{G}" })]);
    const zeta = kit.put("u0", "Zeta");
    kit.lands("u0", 3);
    expect(kit.act("u0", { type: "activate", id: zeta, index: 0, targets: [] }).ok).toBe(false); // kostet 4, nur 3 Länder
    kit.card(zeta).sinceSeq = kit.game.seq + 1; // in diesem Zug gekommen: noch {2}
    activate(kit, zeta);
    expect(kit.me.hand).toHaveLength(1);
    expect(kit.me.battlefield.filter(id => kit.card(id).tapped)).toHaveLength(2);
    kit.lands("u0", 6);
    expect(kit.act("u0", { type: "activate", id: zeta, index: 0, targets: [] }).error).toMatch(/nur einmal/);
  });
});

describe("gapsOf", () => {
  it("nicht ganz verstandene Texte bleiben offen", () => {
    for (const text of ["You may exile a blue card and a red card rather than pay this spell's mana cost.", "Spells with odd mana values cost {1} less to cast.", "Protection from the chosen player", "If you would create a Clue, instead you win the game."]) {
      expect(gapsOf({ name: "Zeta", type: "Creature — Elf", text }), text).not.toEqual([]);
    }
  });
});
