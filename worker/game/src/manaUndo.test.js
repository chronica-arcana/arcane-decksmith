import { describe, expect, it } from "vitest";
import { gameView } from "./gameLogic.js";
import { newGame } from "./testkit.js";

const BEAR = { name: "Bear", type: "Creature — Bear", cost: "{1}{G}", power: 2, toughness: 2 };
const SWAMP = { name: "Swamp", type: "Basic Land — Swamp" };
const RITUAL = { name: "Dark Ritual", type: "Instant", cost: "{B}", text: "Add {B}{B}{B}.", mv: 1 };
const PAIN = { name: "Llanowar Wastes", type: "Land", text: "{T}: Add {C}.\n{T}: Add {B} or {G}. Llanowar Wastes deals 1 damage to you." };
const UNTAPPER = { name: "Aufwecken", type: "Instant", cost: "{0}", text: "Untap target land.", mv: 0 };

const undo = kit => gameView(kit.game, "u0").players.find(player => player.userId === "u0").manaUndo;
const tap = (kit, id, color) => kit.act("u0", { type: "tapMana", id, ...(color ? { color } : {}) });
const untap = (kit, id) => kit.act("u0", { type: "untapMana", id });

describe("Manaquellen zurücktappen", () => {
  it("nimmt ungenutztes Mana zurück und enttappt das Land", () => {
    const kit = newGame([BEAR]);
    const [a, b] = kit.lands("u0", 2);
    tap(kit, a);
    tap(kit, b);
    expect(undo(kit)).toEqual([a, b]);
    expect(untap(kit, a).ok).toBe(true);
    expect(kit.card(a).tapped).toBe(false);
    expect(kit.me.pool.G).toBe(1);
    expect(untap(kit, a).ok).toBe(false); // nicht doppelt
    expect(kit.me.pool.G).toBe(1);
  });

  it("nimmt mit „alle“ genau das übrige Mana zurück", () => {
    const kit = newGame([BEAR]);
    const lands = kit.lands("u0", 4);
    lands.forEach(id => tap(kit, id));
    kit.cast(kit.put("u0", "Bear", "hand"));
    expect(kit.me.pool.G).toBe(2);
    expect(kit.act("u0", { type: "untapMana", all: true }).ok).toBe(true);
    expect(kit.me.pool.G).toBe(0);
    expect(lands.filter(id => !kit.card(id).tapped)).toHaveLength(2);
    expect(undo(kit)).toEqual([]);
    expect(kit.act("u0", { type: "untapMana", all: true }).ok).toBe(false);
  });

  it("Mana aus einem Zauber enttappt kein Land, dessen Mana ausgegeben ist", () => {
    const kit = newGame([SWAMP, RITUAL]);
    const swamp = kit.put("u0", "Swamp");
    tap(kit, swamp);
    kit.cast(kit.put("u0", "Dark Ritual", "hand"));
    expect(kit.me.pool.B).toBe(3);
    expect(undo(kit)).toEqual([]);
    expect(untap(kit, swamp).ok).toBe(false);
    expect(kit.card(swamp).tapped).toBe(true);
  });

  it("geht nicht mehr, wenn das Tappen Schaden gekostet hat, wohl aber beim farblosen Mana", () => {
    const kit = newGame([PAIN]);
    const [a, b] = [kit.put("u0", "Llanowar Wastes"), kit.put("u0", "Llanowar Wastes")];
    expect(tap(kit, a, "B").ok).toBe(true);
    expect(kit.me.life).toBe(19);
    expect(untap(kit, a).ok).toBe(false);
    expect(tap(kit, b, "C").ok).toBe(true);
    expect(untap(kit, b).ok).toBe(true);
    expect(kit.me.pool).toMatchObject({ B: 1, C: 0 });
  });

  it("vergisst Länder, die ein Effekt enttappt hat", () => {
    const kit = newGame([UNTAPPER]);
    const [land] = kit.lands("u0", 1);
    tap(kit, land);
    kit.cast(kit.put("u0", "Aufwecken", "hand"), { targets: [land] });
    expect(kit.card(land).tapped).toBe(false);
    expect(kit.me.pool.G).toBe(1);
    expect(undo(kit)).toEqual([]);
    tap(kit, land);
    expect(kit.me.pool.G).toBe(2);
    expect(undo(kit)).toEqual([land]);
    untap(kit, land);
    expect(kit.me.pool.G).toBe(1);
  });

  it("endet mit dem Schritt und verrät dem Gegner nichts", () => {
    const kit = newGame([]);
    const [land] = kit.lands("u0", 1);
    tap(kit, land);
    expect(gameView(kit.game, "u1").players.find(player => player.userId === "u0").manaUndo).toBeUndefined();
    kit.until(game => game.turn.phase !== "main1");
    expect(undo(kit)).toEqual([]);
    expect(untap(kit, land).ok).toBe(false);
    expect(kit.act("u1", { type: "untapMana", id: land }).ok).toBe(false);
  });
});
