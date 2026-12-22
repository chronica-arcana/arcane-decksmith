import { describe, expect, it } from "vitest";
import { gapsOf } from "./automationGaps.js";
import { cannotBlockReason, gameView } from "./gameLogic.js";
import { newGame } from "./testkit.js";

const BEAR = { name: "Bär", type: "Creature — Bear", cost: "{1}{G}", power: 2, toughness: 2 };
const GIANT = { name: "Riese", type: "Creature — Giant", cost: "{4}", mv: 4, power: 5, toughness: 5 };
const BIRD = { name: "Vogel", type: "Creature — Bird", cost: "{1}", mv: 1, power: 1, toughness: 1, text: "Flying" };
const ROBOT = { name: "Roboter", type: "Artifact Creature — Robot", cost: "{2}", power: 2, toughness: 2 };
const creature = (text, extra = {}) => ({ name: "Zeta", type: "Creature — Elf", cost: "", mv: 0, power: 2, toughness: 2, text, ...extra });
const spell = (text, extra = {}) => ({ name: "Zauber", type: "Sorcery", cost: "", mv: 0, text, ...extra });
const aura = (text, extra = {}) => ({ name: "Aura", type: "Enchantment — Aura", cost: "", mv: 0, text: `Enchant creature\n${text}`, ...extra });
const counters = (kit, id, kind = "+1/+1") => kit.card(id)?.counters[kind] ?? 0;
const tokens = (kit, name, uid = "u0") => kit.game.players[uid].battlefield.filter(id => kit.card(id).token && kit.def(id).name === name);
const blocks = (kit, pairs) => {
  const result = kit.act("u1", { type: "declareBlockers", blocks: pairs.map(([blocker, attacker]) => ({ blocker, attacker })) });
  if (result.ok) kit.settle();
  return result;
};
const activate = (kit, id, extra = {}, answers = []) => {
  const result = kit.act("u0", { type: "activate", id, index: 0, targets: [], ...extra });
  if (!result.ok) throw new Error(result.error);
  kit.settle(answers);
};
const main1 = turn => game => game.turn.number === turn && game.turn.phase === "main1" && game.stack.length === 0 && !game.choice;
/** Nächste eigene Versorgung abwarten (Zug 3) und dabei Fragen beantworten. */
const myNextTurn = (kit, answers = []) => kit.until(main1(kit.game.turn.number + 2), answers);

describe("Kampf-Schlüsselwörter", () => {
  it("Exalted: nur wer allein angreift, bekommt je Exalted +1/+1", () => {
    const kit = newGame([BEAR, creature("Exalted")]);
    const [bear, a, b] = [kit.put("u0", "Bär"), kit.put("u0", "Zeta"), kit.put("u0", "Zeta")];
    kit.attack([bear]);
    kit.settle();
    expect(kit.power(bear)).toBe(4);
    const second = newGame([BEAR, creature("Exalted")]);
    const pair = [second.put("u0", "Bär"), second.put("u0", "Zeta")];
    second.attack(pair);
    second.settle();
    expect(pair.map(second.power)).toEqual([2, 2]);
    expect([a, b].map(kit.power)).toEqual([2, 2]);
  });

  it("Bushido und Rampage: einmal je Kampf, auch bei mehreren Blockern", () => {
    const kit = newGame([BEAR, creature("Bushido 2"), creature("Rampage 2", { name: "Rho" })]);
    const [zeta, rho] = [kit.put("u0", "Zeta"), kit.put("u0", "Rho")];
    const foes = Array.from({ length: 4 }, () => kit.put("u1", "Bär"));
    kit.attack([zeta, rho]);
    expect(blocks(kit, [[foes[0], zeta], [foes[1], zeta], [foes[2], rho], [foes[3], rho]]).ok).toBe(true);
    expect([zeta, rho].map(kit.power)).toEqual([4, 4]); // Rampage zählt nur den zweiten Blocker
  });

  it("Flanking: der Blocker ohne Flanking erhält -1/-1", () => {
    const kit = newGame([BEAR, creature("Flanking")]);
    const zeta = kit.put("u0", "Zeta");
    const [bear, other] = [kit.put("u1", "Bär"), kit.put("u1", "Zeta")];
    kit.attack([zeta]);
    blocks(kit, [[bear, zeta], [other, zeta]]);
    expect([kit.power(bear), kit.power(other)]).toEqual([1, 2]);
  });

  it("Mentor und Training vergleichen die Stärke der Angreifer", () => {
    const kit = newGame([BIRD, GIANT, creature("Mentor"), creature("Training", { name: "Rho" })]);
    const [zeta, rho, bird, giant] = ["Zeta", "Rho", "Vogel", "Riese"].map(name => kit.put("u0", name));
    kit.attack([zeta, rho, bird, giant]);
    expect(kit.game.choice.options).toEqual([bird]);
    kit.settle();
    expect([bird, rho, giant].map(id => counters(kit, id))).toEqual([1, 1, 0]);
  });

  it("Renown wirkt nur einmal; „Whenever ~ deals damage“ zählt den ganzen Schaden", () => {
    const kit = newGame([creature("Renown 2\nWhenever Zeta deals damage, you gain that much life.")]);
    const zeta = kit.put("u0", "Zeta");
    kit.attack([zeta]);
    kit.until(game => game.turn.phase === "main2");
    kit.settle();
    expect([counters(kit, zeta), kit.me.life]).toEqual([2, 22]);
    myNextTurn(kit);
    kit.attack([zeta]);
    kit.until(game => game.turn.phase === "main2");
    kit.settle();
    expect([counters(kit, zeta), kit.me.life]).toEqual([2, 26]);
  });

  it("Schatten, Reitkunst und Blockverbote", () => {
    const kit = newGame([BEAR, BIRD, GIANT, ROBOT, creature("Shadow"), creature("Horsemanship", { name: "Rho" }), creature("Zeta can block only creatures with flying.", { name: "Netz", text: "Netz can block only creatures with flying." }), creature("Tau can't be blocked except by artifact creatures or creatures with flying.", { name: "Tau" }), creature("Phi can't be blocked by creatures with flying.", { name: "Phi" })]);
    const mine = Object.fromEntries(["Zeta", "Rho", "Tau", "Phi", "Bär", "Vogel"].map(name => [name, kit.card(kit.put("u0", name))]));
    const foe = Object.fromEntries(["Zeta", "Bär", "Vogel", "Netz", "Roboter"].map(name => [name, kit.card(kit.put("u1", name))]));
    const can = (attacker, blocker) => cannotBlockReason(kit.game, mine[attacker], foe[blocker]) === null;
    expect([can("Zeta", "Bär"), can("Zeta", "Zeta"), can("Bär", "Zeta")]).toEqual([false, true, false]);
    expect(can("Rho", "Bär")).toBe(false);
    expect([can("Bär", "Netz"), can("Vogel", "Netz")]).toEqual([false, false]); // Netz selbst fliegt nicht und hat keine Reichweite
    expect([can("Tau", "Bär"), can("Tau", "Vogel"), can("Tau", "Roboter")]).toEqual([false, true, true]);
    expect([can("Phi", "Bär"), can("Phi", "Vogel")]).toEqual([true, false]);
  });

  it("höchstens ein Blocker; Angriff nur, wenn der Verteidiger eine Insel hat", () => {
    const kit = newGame([BEAR, { name: "Island", type: "Basic Land — Island" }, creature("Zeta can't be blocked by more than one creature.\nZeta can't attack unless defending player controls an Island.")]);
    const zeta = kit.put("u0", "Zeta");
    kit.put("u0", "Bär");
    const foes = [kit.put("u1", "Bär"), kit.put("u1", "Bär")];
    kit.until(game => game.turn.phase === "attackers");
    expect(kit.act("u0", { type: "declareAttackers", attackers: [{ id: zeta, target: "u1" }] }).ok).toBe(false);
    kit.put("u1", "Island");
    kit.attack([zeta]);
    expect(blocks(kit, foes.map(id => [id, zeta])).ok).toBe(false);
    expect(blocks(kit, [[foes[0], zeta]]).ok).toBe(true);
  });
});

describe("Versorgung und Marker", () => {
  it("Echo: nur einmal, ohne Bezahlung geopfert", () => {
    const kit = newGame([creature("Echo {1}")]);
    kit.lands("u0", 1);
    const [paid, refused] = [kit.put("u0", "Zeta"), null];
    myNextTurn(kit, [["yes"]]);
    expect(kit.me.battlefield).toContain(paid);
    kit.until(game => game.turn.number === 5 && game.turn.phase === "main1");
    expect(kit.card(paid).echoPaid).toBe(true);
    expect(refused).toBe(null);
    const poor = newGame([creature("Echo {1}")]);
    const zeta = poor.put("u0", "Zeta");
    myNextTurn(poor);
    expect(poor.me.graveyard).toContain(zeta);
  });

  it("Kumulative Versorgung: Kosten steigen mit den Altersmarkern", () => {
    const kit = newGame([creature("Cumulative upkeep {1}")]);
    kit.lands("u0", 1);
    const zeta = kit.put("u0", "Zeta");
    myNextTurn(kit, [["yes"]]);
    expect(counters(kit, zeta, "age")).toBe(1);
    myNextTurn(kit); // {1}{1} mit nur einem Land nicht bezahlbar
    expect(kit.me.graveyard).toContain(zeta);
  });

  it("Fading 1 überlebt eine Versorgung länger als Vanishing 1", () => {
    const kit = newGame([creature("Fading 1"), creature("Vanishing 1", { name: "Rho" })]);
    const [fading, vanishing] = ["Zeta", "Rho"].map(name => kit.put("u0", name, "hand"));
    kit.cast(fading);
    kit.cast(vanishing);
    expect([counters(kit, fading, "fade"), counters(kit, vanishing, "time")]).toEqual([1, 1]);
    myNextTurn(kit);
    expect([kit.me.battlefield.includes(fading), kit.me.battlefield.includes(vanishing)]).toEqual([true, false]);
    myNextTurn(kit);
    expect(kit.me.battlefield).not.toContain(fading);
  });

  it("Modular: Marker wandern beim Tod auf eine Artefaktkreatur", () => {
    const kit = newGame([ROBOT, creature("Modular 3", { type: "Artifact Creature — Golem", power: 0, toughness: 0 }), spell("Destroy target creature.")]);
    const robot = kit.put("u0", "Roboter");
    const zeta = kit.put("u0", "Zeta", "hand");
    kit.cast(zeta);
    expect(kit.power(zeta)).toBe(3);
    kit.cast(kit.put("u0", "Zauber", "hand"), { targets: [zeta] });
    expect(counters(kit, robot)).toBe(3);
  });

  it("Riot, Unleash, Bloodthirst, Fabricate und „was kicked“", () => {
    const kit = newGame([
      creature("Riot"), creature("Unleash", { name: "Rho" }), creature("Bloodthirst 2", { name: "Tau" }), creature("Fabricate 2", { name: "Phi" }),
      creature("Kicker {1}\nIf Psi was kicked, it enters with three +1/+1 counters on it.", { name: "Psi" }), spell("Zauber deals 1 damage to target player."), BEAR
    ]);
    const hand = name => kit.put("u0", name, "hand");
    const cast = (name, extra, answers) => {
      const id = hand(name);
      kit.cast(id, extra, answers);
      return id;
    };
    expect(counters(kit, cast("Zeta", {}, [["0"]]))).toBe(1);
    const hasty = cast("Zeta", {}, [["1"]]);
    kit.lands("u0", 1);
    const unleashed = cast("Rho", {}, [["yes"]]);
    expect(counters(kit, unleashed)).toBe(1);
    const view = gameView(kit.game, "u0").players[0].battlefield;
    expect(view.find(card => card.id === unleashed).keywords).toContain("cant-block");
    expect(view.find(card => card.id === hasty).keywords).toContain("haste");
    expect(counters(kit, cast("Tau"))).toBe(0);
    cast("Zauber", { targets: ["u1"] });
    expect(counters(kit, cast("Tau"))).toBe(2);
    cast("Phi", {}, [["1"]]);
    expect(tokens(kit, "Servo")).toHaveLength(2);
    expect(counters(kit, cast("Psi"))).toBe(0);
    expect(counters(kit, cast("Psi", { kicked: true }))).toBe(3);
  });

  it("Amass, Populate und Bolster", () => {
    const kit = newGame([BEAR, GIANT, spell("Amass Orcs 2."), spell("Populate.", { name: "Kopie" }), spell("Bolster 3.", { name: "Stärkung" })]);
    const [bear, giant] = [kit.put("u0", "Bär"), kit.put("u0", "Riese")];
    kit.cast(kit.put("u0", "Stärkung", "hand"));
    expect([bear, giant].map(id => counters(kit, id))).toEqual([3, 0]);
    kit.cast(kit.put("u0", "Zauber", "hand"));
    kit.cast(kit.put("u0", "Zauber", "hand"));
    const [army] = tokens(kit, "Orc Army");
    expect(tokens(kit, "Orc Army")).toHaveLength(1);
    expect(counters(kit, army)).toBe(4);
    const birds = newGame([spell('Create a 1/1 white Bird creature token with flying.'), spell("Populate.", { name: "Kopie" })]);
    birds.cast(birds.put("u0", "Zauber", "hand"));
    birds.cast(birds.put("u0", "Kopie", "hand"));
    expect(tokens(birds, "Bird")).toHaveLength(2);
  });
});

describe("Zauber und Auslöser", () => {
  it("Cascade: nächste billigere Nichtland-Karte, abgelehnt kommt sie unter die Bibliothek", () => {
    const kit = newGame([BEAR, GIANT, creature("Cascade", { mv: 4 })]);
    kit.me.library = kit.me.library.filter(id => ["Zeta", "Forest"].includes(kit.def(id).name) || (kit.me.graveyard.push(id), false));
    const [bear, giant] = ["Bär", "Riese"].map(name => kit.me.graveyard.find(id => kit.def(id).name === name));
    kit.me.graveyard = kit.me.graveyard.filter(id => ![bear, giant].includes(id));
    const zeta = kit.put("u0", "Zeta", "hand");
    kit.me.library.push(bear, giant); // Riese (Manawert 4) liegt oben und ist nicht billiger
    kit.cast(zeta, {}, [["yes"]]);
    expect(kit.me.exile).toContain(bear);
    expect(kit.card(bear).freeCast).toBeTruthy();
    expect(kit.me.library[0]).toBe(giant);
    const second = newGame([BEAR, creature("Cascade", { mv: 4 })]);
    const other = second.put("u0", "Zeta", "hand");
    const top = second.me.library.splice(second.me.library.findIndex(id => second.def(id).name === "Bär"), 1)[0];
    second.me.library.push(top);
    second.cast(other, {}, [["no"]]);
    expect(second.me.library[0]).toBe(top);
  });

  it("Neutralisieren mit Exil und „Its controller loses“", () => {
    const kit = newGame([BEAR, spell("Counter target spell. If that spell is countered this way, exile it instead of putting it into its owner's graveyard. Its controller loses 3 life.", { type: "Instant" })]);
    kit.lands("u0", 2);
    const [bear, no] = [kit.put("u0", "Bär", "hand"), kit.put("u1", "Zauber", "hand")];
    expect(kit.act("u0", { type: "cast", id: bear, targets: [] }).ok).toBe(true);
    kit.act("u0", { type: "pass" });
    expect(kit.act("u1", { type: "cast", id: no, targets: [kit.game.stack[0].sid] }).ok).toBe(true);
    kit.settle();
    expect(kit.me.exile).toContain(bear);
    expect(kit.me.life).toBe(17);
  });

  it("„would die this turn, exile it instead“ für Ziel und Gruppe", () => {
    const kit = newGame([BEAR, GIANT, BIRD, spell("Zauber deals 2 damage to each creature without flying. If a creature dealt damage this way would die this turn, exile it instead."), spell("Destroy target creature that was dealt damage this turn.", { name: "Ende" })]);
    const [bear, giant, bird] = ["Bär", "Riese", "Vogel"].map(name => kit.put("u1", name));
    kit.cast(kit.put("u0", "Zauber", "hand"));
    expect(kit.foe.exile).toEqual([bear]);
    expect(kit.foe.battlefield).toEqual(expect.arrayContaining([giant, bird]));
    const end = kit.put("u0", "Ende", "hand");
    expect(kit.act("u0", { type: "cast", id: end, targets: [bird] }).ok).toBe(false);
    kit.cast(end, { targets: [giant] });
    expect(kit.foe.exile).toContain(giant);
  });

  it("wird anvisiert: Opfern bei jedem Ziel, Heroic nur bei eigenen Zaubern", () => {
    const kit = newGame([creature("When Zeta becomes the target of a spell or ability, sacrifice it."), creature("Heroic — Whenever you cast a spell that targets Rho, put a +1/+1 counter on it.", { name: "Rho" }), spell("Target creature gets +1/+0 until end of turn."), { name: "Stab", type: "Artifact", cost: "", mv: 0, text: "{T}: Target creature gets +0/+1 until end of turn." }]);
    const [zeta, rho, staff] = ["Zeta", "Rho", "Stab"].map(name => kit.put("u0", name));
    activate(kit, staff, { targets: [rho] });
    expect(counters(kit, rho)).toBe(0);
    kit.cast(kit.put("u0", "Zauber", "hand"), { targets: [rho] });
    expect(counters(kit, rho)).toBe(1);
    kit.cast(kit.put("u0", "Zauber", "hand"), { targets: [zeta] });
    expect(kit.me.graveyard).toContain(zeta);
  });

  it("Stärke und Widerstandskraft tauschen bis zum Zugende; eigene Pumpfähigkeit mit Schlüsselwort", () => {
    const kit = newGame([creature("{0}: Zeta gets +1/+0 and gains trample until end of turn.", { power: 1, toughness: 4 }), spell("Switch target creature's power and toughness until end of turn.")]);
    const zeta = kit.put("u0", "Zeta");
    kit.cast(kit.put("u0", "Zauber", "hand"), { targets: [zeta] });
    expect(kit.power(zeta)).toBe(4);
    activate(kit, zeta);
    expect(gameView(kit.game, "u0").players[0].battlefield.find(card => card.id === zeta)).toMatchObject({ power: 4, toughness: 2 });
    kit.until(main1(2));
    expect(kit.power(zeta)).toBe(1);
  });

  it("Eldrazi Spawn: opfern für {C}", () => {
    const kit = newGame([ROBOT, spell('Create two 0/1 colorless Eldrazi Spawn creature tokens. They have "Sacrifice this token: Add {C}."')]);
    kit.cast(kit.put("u0", "Zauber", "hand"));
    const spawn = tokens(kit, "Eldrazi Spawn");
    expect(spawn).toHaveLength(2);
    const robot = kit.put("u0", "Roboter", "hand");
    // Kreaturen opfert die automatische Bezahlung nie von selbst; der Spieler entscheidet
    expect(kit.act("u0", { type: "cast", id: robot, targets: [] }).ok).toBe(false);
    for (const id of spawn) activate(kit, id);
    kit.cast(robot);
    expect(kit.me.battlefield).toContain(robot);
    expect(tokens(kit, "Eldrazi Spawn")).toHaveLength(0);
  });

  it("Friedhof in die Bibliothek mischen und Ziel „Gegner oder Planeswalker“", () => {
    const kit = newGame([BEAR, spell("Target player shuffles their graveyard into their library."), spell("Zauber deals 2 damage to target opponent or planeswalker.", { name: "Blitz", text: "Blitz deals 2 damage to target opponent or planeswalker." })]);
    const bear = kit.put("u1", "Bär", "graveyard");
    kit.cast(kit.put("u0", "Zauber", "hand"), { targets: ["u1"] });
    expect(kit.foe.library).toContain(bear);
    const bolt = kit.put("u0", "Blitz", "hand");
    expect(kit.act("u0", { type: "cast", id: bolt, targets: ["u0"] }).ok).toBe(false);
    kit.cast(bolt, { targets: ["u1"] });
    expect(kit.foe.life).toBe(18);
  });
});

describe("Auren, Enttappen und bedingte Dauereffekte", () => {
  it("Kontrolle über die verzauberte Kreatur endet mit der Aura", () => {
    const kit = newGame([GIANT, aura("You control enchanted creature."), spell("Destroy target enchantment.")]);
    const giant = kit.put("u1", "Riese");
    const control = kit.put("u0", "Aura", "hand");
    kit.cast(control, { targets: [giant] });
    expect(kit.me.battlefield).toContain(giant);
    kit.until(main1(3)); // bleibt über Zugwechsel bestehen
    expect(kit.me.battlefield).toContain(giant);
    kit.cast(kit.put("u0", "Zauber", "hand"), { targets: [control] });
    expect(kit.foe.battlefield).toContain(giant);
  });

  it("zwei Kontroll-Auren: die spätere gewinnt, danach wieder die frühere", () => {
    const kit = newGame([GIANT, aura("You control enchanted creature."), spell("Destroy target enchantment.")]);
    const giant = kit.put("u1", "Riese");
    kit.cast(kit.put("u0", "Aura", "hand"), { targets: [giant] });
    const second = kit.put("u1", "Aura");
    kit.card(second).attachedTo = giant;
    kit.card(second).sinceSeq = kit.game.seq + 5;
    const destroy = kit.put("u0", "Zauber", "hand");
    kit.until(main1(2));
    expect(kit.foe.battlefield).toContain(giant);
    kit.until(main1(3));
    kit.cast(destroy, { targets: [second] });
    expect(kit.me.battlefield).toContain(giant);
  });

  it("Effekte auf die verzauberte Kreatur und dauerhaft getappt", () => {
    const kit = newGame([GIANT, aura("When Aura enters, tap enchanted creature.\nEnchanted creature doesn't untap during its controller's untap step.\n{0}: Enchanted creature gets -1/-1 until end of turn.")]);
    const giant = kit.put("u1", "Riese");
    const chain = kit.put("u0", "Aura", "hand");
    kit.cast(chain, { targets: [giant] });
    expect(kit.card(giant).tapped).toBe(true);
    activate(kit, chain);
    expect(kit.power(giant)).toBe(4);
    kit.until(main1(3));
    expect(kit.card(giant).tapped).toBe(true);
  });

  it("enttappt nicht im eigenen Schritt, aber andere in fremden Enttappschritten", () => {
    const kit = newGame([BEAR, creature("Zeta doesn't untap during your untap step."), creature("Untap all creatures you control during each other player's untap step.", { name: "Rho" })]);
    const [zeta, bear] = [kit.put("u0", "Zeta"), kit.put("u0", "Bär")];
    for (const id of [zeta, bear]) kit.card(id).tapped = true;
    kit.until(main1(3));
    expect([zeta, bear].map(id => kit.card(id).tapped)).toEqual([true, false]);
    kit.put("u0", "Rho");
    kit.until(main1(4));
    expect(kit.card(zeta).tapped).toBe(false);
  });

  it("Bedingte Werte: Schwelle, Metalcraft-Muster und Götter ohne genug Hingabe", () => {
    const kit = newGame([
      BEAR, ROBOT, creature("Threshold — Zeta gets +3/+3 and has trample as long as there are seven or more cards in your graveyard."),
      creature("As long as you control an artifact, other creatures you control get +1/+1.", { name: "Rho" }),
      { name: "Gott", type: "Legendary Enchantment Creature — God", cost: "{3}{G}", mv: 4, power: 6, toughness: 6, text: "Indestructible\nAs long as your devotion to green is less than three, Gott isn't a creature." }
    ]);
    const [zeta, rho, god] = ["Zeta", "Rho", "Gott"].map(name => kit.put("u0", name));
    expect([kit.power(zeta), kit.def(god).types.creature]).toEqual([2, false]);
    kit.put("u0", "Roboter");
    expect([kit.power(zeta), kit.power(rho)]).toEqual([3, 2]);
    for (let i = 0; i < 7; i += 1) kit.me.graveyard.push(kit.me.library.pop());
    expect(kit.power(zeta)).toBe(6);
    kit.put("u0", "Bär");
    kit.put("u0", "Bär");
    expect(kit.def(god).types.creature).toBe(true);
  });

  it("was noch fehlt, bleibt eine Lücke", () => {
    const gaps = (text, extra = {}) => gapsOf({ name: "Zeta", type: "Creature — Elf", text, ...extra }).length;
    expect(gaps("{S}: Zeta gets +1/+0 until end of turn.")).toBe(1);
    expect(gaps("Protection from the chosen player")).toBe(1);
    expect(gaps("Zeta can block an additional creature each combat.")).toBe(1);
    expect(gaps("Zeta can't be blocked by creatures of the chosen color.")).toBe(1);
    expect(gaps("Exalted\nEcho {2}{R}\nCascade\nFading 3")).toBe(0);
  });
});
