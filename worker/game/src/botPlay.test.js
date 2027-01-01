/** Spielstärke der Bots: einzelne Lagen, in denen es eine klar richtige Entscheidung gibt. */
import { describe, expect, it } from "vitest";
import { actAsBot, nextBotAction } from "./bot.js";
import { newGame } from "./testkit.js";

const body = (name, power, toughness, mv, extra = {}) => ({ name, type: "Creature — Beast", cost: `{${mv - 1}}{G}`, mv, power, toughness, text: "", ...extra });
const CARDS = [
  body("Zwerg", 1, 1, 1), body("Bär", 2, 2, 2), body("Wolf", 3, 3, 3), body("Riese", 5, 5, 5), body("Koloss", 8, 8, 8), body("Mauer", 0, 7, 3, { keywords: ["Defender"] }),
  body("Natter", 1, 1, 2, { keywords: ["Deathtouch"] }), body("Falke", 2, 2, 2, { keywords: ["Flying"] }),
  { name: "Mord", type: "Instant", cost: "{1}{G}", text: "Destroy target creature." },
  { name: "Konter", type: "Instant", cost: "{G}{G}", text: "Counter target spell." },
  { name: "Feuerball", type: "Sorcery", cost: "{X}{G}", mv: 1, text: "Feuerball deals X damage to any target." },
  { name: "Räumung", type: "Sorcery", cost: "{2}{G}{G}", mv: 4, text: "Destroy all creatures." },
  { name: "Opferritual", type: "Sorcery", cost: "{G}", mv: 1, text: "As an additional cost to cast this spell, sacrifice a creature.\nDraw two cards." },
  { name: "Unverwüstlich", type: "Instant", cost: "{G}", mv: 1, text: "Target creature you control gains indestructible until end of turn." },
  { name: "Steuerfalle", type: "Enchantment", cost: "{2}", text: "Creatures can't attack you unless their controller pays {2} for each creature they control that's attacking you." }
];
const table = (options = {}) => newGame(CARDS, options);
const phase = (kit, active, name) => kit.until(g => g.turn.active === active && g.turn.phase === name);
/** Kampf, in dem u1 angreift und u0 blocken muss. */
function attacked(mine, theirs, life = 20) {
  const kit = table();
  const own = mine.map(name => kit.put("u0", name));
  const foes = theirs.map(name => kit.put("u1", name));
  kit.me.life = life;
  phase(kit, "u1", "attackers");
  expect(kit.act("u1", { type: "declareAttackers", attackers: foes.map(id => ({ id, target: "u0" })) }).error).toBeUndefined();
  for (let i = 0; i < 5 && !kit.game.combat?.phaseWaiting; i += 1) kit.act(kit.game.priority, { type: "pass" });
  return { kit, own, foes, action: nextBotAction(kit.game, "u0") };
}
/** Was greift u0 mit diesen Kreaturen an? */
function attacks(mine, theirs, change = () => undefined) {
  const kit = table();
  const own = mine.map(name => kit.put("u0", name));
  theirs.forEach(name => kit.put("u1", name));
  change(kit);
  phase(kit, "u0", "attackers");
  const action = nextBotAction(kit.game, "u0");
  return action.type === "declareAttackers" ? action.attackers.map(entry => mine[own.indexOf(entry.id)]).sort() : [];
}

describe("Bots: Zauber zur richtigen Zeit", () => {
  it("hebt Removal für etwas Wichtiges auf und nutzt es auch im Zug des Gegners", () => {
    const small = table();
    small.lands("u0", 3);
    small.put("u0", "Mord", "hand");
    small.put("u1", "Bär");
    expect(nextBotAction(small.game, "u0").type).toBe("pass");
    const kit = table();
    kit.lands("u0", 3);
    const kill = kit.put("u0", "Mord", "hand");
    const giant = kit.put("u1", "Riese");
    phase(kit, "u1", "end");
    for (let i = 0; i < 3 && kit.game.priority !== "u0"; i += 1) kit.act(kit.game.priority, { type: "pass" });
    expect(kit.game.turn.phase).toBe("end");
    expect(nextBotAction(kit.game, "u0")).toMatchObject({ type: "cast", id: kill, targets: [giant] });
  });

  it("kontert Wichtiges, aber keinen Kleinkram", () => {
    for (const [name, answer] of [["Zwerg", "pass"], ["Koloss", "cast"]]) {
      const kit = table();
      kit.lands("u0", 8);
      kit.lands("u1", 2);
      kit.put("u1", "Konter", "hand");
      const spell = kit.put("u0", name, "hand");
      expect(kit.act("u0", { type: "cast", id: spell, targets: [] }).error).toBeUndefined();
      for (let i = 0; i < 2 && kit.game.priority !== "u1" && kit.game.stack.length > 0; i += 1) kit.act("u0", { type: "pass" });
      expect(nextBotAction(kit.game, "u1").type, name).toBe(answer);
    }
  });

  it("spielt X-Zauber mit vollem X und Zauber mit Zusatzkosten", () => {
    const kit = table();
    kit.lands("u0", 7);
    const ball = kit.put("u0", "Feuerball", "hand");
    const giant = kit.put("u1", "Riese");
    expect(nextBotAction(kit.game, "u0")).toMatchObject({ type: "cast", id: ball, x: 6, targets: [giant] });
    const other = table();
    other.lands("u0", 1);
    const ritual = other.put("u0", "Opferritual", "hand");
    const dwarf = other.put("u0", "Zwerg");
    other.put("u0", "Riese");
    const action = nextBotAction(other.game, "u0");
    expect(action).toMatchObject({ type: "cast", id: ritual });
    expect(JSON.stringify(action.pay)).toContain(dwarf);
    expect(other.act("u0", action).error).toBeUndefined();
  });

  it("räumt das Feld nur ab, wenn es die Gegner mehr kostet", () => {
    for (const [mine, theirs, expected] of [[["Riese", "Koloss"], ["Zwerg"], "pass"], [["Zwerg"], ["Riese", "Koloss"], "cast"]]) {
      const kit = table();
      kit.lands("u0", 4);
      kit.put("u0", "Räumung", "hand");
      mine.forEach(name => kit.put("u0", name));
      theirs.forEach(name => kit.put("u1", name));
      expect(nextBotAction(kit.game, "u0").type).toBe(expected);
    }
  });

  it("schützt eine wertvolle Kreatur vor Removal", () => {
    const kit = table();
    kit.lands("u0", 2);
    kit.lands("u1", 1);
    const kill = kit.put("u0", "Mord", "hand");
    const shield = kit.put("u1", "Unverwüstlich", "hand");
    const giant = kit.put("u1", "Koloss");
    expect(kit.act("u0", { type: "cast", id: kill, targets: [giant] }).error).toBeUndefined();
    for (let i = 0; i < 2 && kit.game.priority !== "u1"; i += 1) kit.act("u0", { type: "pass" });
    expect(nextBotAction(kit.game, "u1")).toMatchObject({ type: "cast", id: shield, targets: [giant] });
  });
});

describe("Bots: Kampf", () => {
  it("blockt einen großen Angreifer zu zweit", () => {
    const { own, foes, action } = attacked(["Wolf", "Wolf"], ["Riese"]);
    expect(action.type).toBe("declareBlockers");
    expect(action.blocks).toEqual(expect.arrayContaining(own.map(blocker => ({ blocker, attacker: foes[0] }))));
  });

  it("hält mit einer Kreatur dagegen, die den Angriff übersteht", () => {
    const { own, foes, action } = attacked(["Mauer"], ["Riese"]);
    expect(action.blocks).toEqual([{ blocker: own[0], attacker: foes[0] }]);
  });

  it("opfert Blocker erst, wenn es ums Überleben geht", () => {
    expect(attacked(["Zwerg"], ["Riese"]).action.blocks).toEqual([]);
    expect(attacked(["Zwerg"], ["Riese"], 5).action.blocks).toHaveLength(1);
  });

  it("greift an, wenn kein Blocker den Angriff lohnend aufhält", () => {
    expect(attacks(["Falke"], ["Riese"])).toEqual(["Falke"]);
    expect(attacks(["Koloss"], ["Bär", "Bär"])).toEqual(["Koloss"]);
    expect(attacks(["Bär"], ["Riese"])).toEqual([]);
    expect(attacks(["Koloss"], ["Natter"])).toEqual([]); // Todesberührung tauscht eine Schlange gegen den Koloss
  });

  it("geht mit deutlicher Übermacht auch in gleich große Blocker", () => {
    expect(attacks(["Wolf", "Wolf", "Wolf", "Wolf"], ["Wolf"]).length).toBeGreaterThanOrEqual(2);
  });

  it("nimmt den tödlichen Angriff und lässt sich nicht für ein paar Schadenspunkte selbst töten", () => {
    expect(attacks(["Bär", "Bär", "Bär"], ["Koloss"], kit => { kit.foe.life = 4; })).toHaveLength(3);
    expect(attacks(["Wolf", "Wolf"], ["Koloss", "Riese"], kit => { kit.me.life = 6; })).toEqual([]);
  });
});

describe("Bots: abgelehnte Aktionen", () => {
  const broken = reject => {
    const tried = [];
    return { tried, attempt: action => { tried.push(action); return !reject(action, tried.length); } };
  };

  it("versucht nach einer Ablehnung etwas anderes und passt zuletzt", () => {
    const kit = table();
    kit.lands("u0", 5);
    const giant = kit.put("u0", "Riese", "hand");
    const wolf = kit.put("u0", "Wolf", "hand");
    const one = broken(action => action.id === giant);
    expect(actAsBot(() => kit.game, "u0", one.attempt)).toMatchObject({ type: "cast", id: wolf });
    const all = broken(action => action.type !== "pass");
    expect(actAsBot(() => kit.game, "u0", all.attempt)).toEqual({ type: "pass" });
    expect(all.tried.length).toBeLessThanOrEqual(5);
  });

  it("halbiert einen Angriff, dessen Steuer es nicht bezahlen kann", () => {
    const kit = table();
    kit.lands("u0", 2);
    for (let i = 0; i < 4; i += 1) kit.put("u0", "Koloss");
    kit.put("u1", "Steuerfalle");
    phase(kit, "u0", "attackers");
    const done = actAsBot(() => kit.game, "u0", action => kit.act("u0", action).ok);
    expect(done.type).toBe("declareAttackers");
    expect(done.attackers).toHaveLength(1);
  });
});

describe("Spielkern: Lagen aus den Bot-Partien", () => {
  it("verkraftet Kreaturen, deren Boni gegenseitig von ihrer Stärke abhängen", () => {
    const lord = name => ({ name, type: "Creature — Bear", cost: "{G}", power: 2, toughness: 2, text: "As long as you control a creature with power 4 or greater, other creatures you control get +1/+1." });
    const kit = newGame([lord("Erster"), lord("Zweiter"), body("Riese", 5, 5, 5)]);
    const first = kit.put("u0", "Erster");
    kit.put("u0", "Zweiter");
    expect(kit.power(first)).toBe(2);
    kit.put("u0", "Riese");
    expect(kit.power(first)).toBeGreaterThanOrEqual(3);
  });

  it("ignoriert Angreifer, die vor dem Blocken verschwunden sind", () => {
    const { kit, own, foes } = attacked(["Mauer"], ["Riese", "Wolf"]);
    kit.foe.battlefield = kit.foe.battlefield.filter(id => id !== foes[0]);
    delete kit.game.cards[foes[0]];
    expect(kit.act("u0", { type: "declareBlockers", blocks: [{ blocker: own[0], attacker: foes[1] }] }).error).toBeUndefined();
    expect(nextBotAction(kit.game, kit.game.priority ?? "u0")).toBeTruthy();
  });
});
