/** Kartenpaket 6: mehrseitige Karten (modale Doppelseiten, Abenteuer, Split, Aftermath, Fuse, Räume). */
import { describe, expect, it } from "vitest";
import { gameView } from "./gameLogic.js";
import { newGame } from "./testkit.js";

const BEAR = { name: "Bear", type: "Creature — Bear", cost: "{G}", power: 2, toughness: 2 };
const OX = { name: "Ox", type: "Creature — Ox", cost: "{G}", power: 2, toughness: 4 };
const zoneOf = (player, id) => ["library", "hand", "battlefield", "graveyard", "exile"].find(zone => player[zone].includes(id));
const mine = (kit, id, uid = "u0") => {
  const me = gameView(kit.game, uid).players.find(player => player.userId === uid || player.id === uid);
  return ["hand", "battlefield", "graveyard", "exile", "command"].flatMap(zone => me[zone]).find(card => card?.id === id);
};

describe("modale Doppelseiten", () => {
  const LAND = { layout: "modal_dfc", faces: [{ name: "Quick Study", type: "Instant", cost: "{G}{G}", text: "Draw two cards." }, { name: "Study Grove", type: "Land", text: "Study Grove enters tapped.\n{T}: Add {G}." }] };
  it("die Rückseite wird als Land gespielt und ist nur im Spiel die Rückseite", () => {
    const kit = newGame([LAND]);
    const id = kit.put("u0", "Quick Study", "hand");
    expect(mine(kit, id).faces).toMatchObject([{ id: `${id}#b`, name: "Study Grove", play: { kind: "land", ok: true } }]);
    expect(kit.card(id).face).toBeUndefined();
    expect(kit.act("u0", { type: "playLand", id })).toMatchObject({ ok: false });
    expect(kit.card(id).face).toBeUndefined();
    expect(kit.act("u0", { type: "playLand", id: `${id}#b` })).toMatchObject({ ok: true });
    expect(kit.def(id).name).toBe("Study Grove");
    expect(kit.card(id).tapped).toBe(true);
    expect(mine(kit, id).otherSide).toMatchObject({ name: "Quick Study" });
  });
  it("die Vorderseite bleibt ein Zauber", () => {
    const kit = newGame([LAND]);
    kit.lands("u0", 2);
    const id = kit.put("u0", "Quick Study", "hand");
    kit.cast(id);
    expect(kit.me.hand).toHaveLength(2);
    expect(kit.me.graveyard).toContain(id);
  });
  it("beide Seiten können bleibende Karten sein; auf der Hand gilt wieder die Vorderseite", () => {
    const kit = newGame([{ layout: "modal_dfc", faces: [{ name: "Sun God", type: "Creature — God", cost: "{4}{G}", power: 5, toughness: 5 }, { name: "Sun Blade", type: "Artifact — Equipment", cost: "{G}", text: "When Sun Blade enters, draw a card." }] },
      { name: "Unsummon", type: "Instant", cost: "{G}", text: "Return target permanent to its owner's hand." }]);
    kit.lands("u0", 2);
    const id = kit.put("u0", "Sun God", "hand");
    kit.cast(id, { face: "b" });
    expect(kit.def(id)).toMatchObject({ name: "Sun Blade", types: { artifact: true, creature: false } });
    expect(kit.me.hand).toHaveLength(1);
    kit.cast(kit.put("u0", "Unsummon", "hand"), { targets: [id] });
    expect(kit.me.hand).toContain(id);
    expect(kit.def(id).name).toBe("Sun God");
  });
});

describe("Abenteuer", () => {
  const GIANT = { layout: "adventure", faces: [{ name: "Oak Giant", type: "Creature — Giant", cost: "{2}{G}", power: 4, toughness: 3 }, { name: "Stomp Down", type: "Instant — Adventure", cost: "{G}", text: "Stomp Down deals 2 damage to any target." }] };
  it("das Abenteuer geht ins Exil, danach wird nur noch die Kreatur gewirkt", () => {
    const kit = newGame([GIANT]);
    kit.lands("u0", 4);
    const id = kit.put("u0", "Oak Giant", "hand");
    kit.cast(id, { face: "b", targets: ["u1"] });
    expect(kit.foe.life).toBe(18);
    expect(kit.me.exile).toContain(id);
    expect(mine(kit, id).play).toMatchObject({ ok: true });
    expect(mine(kit, id).faces).toBeUndefined();
    expect(kit.act("u0", { type: "cast", id, face: "b", targets: ["u1"] }).ok).toBe(false);
    kit.cast(id);
    expect(kit.me.battlefield).toContain(id);
    expect(kit.power(id)).toBe(4);
    expect(kit.card(id).onAdventure).toBeUndefined();
  });
  it("direkt gewirkt ist sie eine gewöhnliche Kreatur", () => {
    const kit = newGame([GIANT]);
    kit.lands("u0", 3);
    const id = kit.put("u0", "Oak Giant", "hand");
    kit.cast(id);
    expect(kit.def(id).name).toBe("Oak Giant");
  });
  it("ein Omen wird in die Bibliothek gemischt", () => {
    const kit = newGame([{ layout: "adventure", faces: [{ name: "Old Drake", type: "Creature — Dragon", cost: "{5}{G}", power: 4, toughness: 4 }, { name: "Drake Sign", type: "Sorcery — Omen", cost: "{G}", text: "Draw a card." }] }]);
    kit.lands("u0", 1);
    const id = kit.put("u0", "Old Drake", "hand");
    kit.cast(id, { face: "b" });
    expect(kit.me.library).toContain(id);
    expect(kit.card(id).face).toBeUndefined();
  });
});

describe("Split, Fuse, Aftermath", () => {
  const SPLIT = { layout: "split", faces: [{ name: "Gain", type: "Instant", cost: "{G}", text: "You gain 3 life.\nFuse" }, { name: "Burn", type: "Instant", cost: "{1}{G}", text: "Burn deals 2 damage to target creature.\nFuse" }] };
  it("beide Hälften einzeln; in der Hand zählen beide zusammen", () => {
    const kit = newGame([SPLIT, BEAR]);
    kit.lands("u0", 3);
    const bear = kit.put("u1", "Bear");
    const [a, b] = [kit.put("u0", "Gain // Burn", "hand"), kit.put("u0", "Gain // Burn", "hand")];
    expect(kit.def(a).manaValue).toBe(3);
    kit.cast(a);
    expect(kit.me.life).toBe(23);
    kit.cast(b, { face: "b", targets: [bear] });
    expect(kit.foe.graveyard).toContain(bear);
    expect(kit.def(b).manaValue).toBe(3);
  });
  it("Fuse zahlt und wirkt beide Hälften", () => {
    const kit = newGame([SPLIT, BEAR]);
    kit.lands("u0", 3);
    const bear = kit.put("u1", "Bear");
    const id = kit.put("u0", "Gain // Burn", "hand");
    expect(mine(kit, id).faces.map(face => face.id)).toEqual([`${id}#b`, `${id}#ab`]);
    kit.cast(id, { face: "ab", targets: [bear] });
    expect(kit.me.life).toBe(23);
    expect(kit.foe.graveyard).toContain(bear);
    expect(kit.me.battlefield.filter(card => kit.card(card).tapped)).toHaveLength(3);
  });
  it("die linke Hexerei wird im gegnerischen Zug nicht angeboten, die rechte Spontanseite schon", () => {
    const kit = newGame([{ layout: "split", faces: [{ name: "Slow", type: "Sorcery", cost: "{G}", text: "Draw a card." }, { name: "Fast", type: "Instant", cost: "{G}", text: "You gain 1 life." }] }]);
    kit.lands("u0", 1);
    const id = kit.put("u0", "Slow // Fast", "hand");
    kit.game.turn.active = "u1";
    expect(mine(kit, id).play.ok).toBe(false);
    expect(mine(kit, id).faces[0].play.ok).toBe(true);
  });
  it("Aftermath nur aus dem Friedhof, danach ins Exil", () => {
    const kit = newGame([{ layout: "aftermath", faces: [{ name: "Start", type: "Sorcery", cost: "{G}", text: "You gain 2 life." }, { name: "Finish", type: "Sorcery", cost: "{G}", text: "Aftermath (Cast this spell only from your graveyard. Then exile it.)\nFinish deals 3 damage to target player." }] }]);
    kit.lands("u0", 2);
    const id = kit.put("u0", "Start // Finish", "hand");
    expect(kit.act("u0", { type: "cast", id, face: "b", targets: ["u1"] }).ok).toBe(false);
    kit.cast(id);
    expect(kit.me.graveyard).toContain(id);
    expect(mine(kit, id).faces).toMatchObject([{ name: "Finish", play: { ok: true } }]);
    expect(kit.act("u0", { type: "cast", id }).ok).toBe(false);
    kit.cast(id, { face: "b", targets: ["u1"] });
    expect(kit.foe.life).toBe(17);
    expect(kit.me.exile).toContain(id);
  });
});

describe("Räume", () => {
  const ROOM = { layout: "split", faces: [{ name: "Attic", type: "Enchantment — Room", cost: "{G}", text: "When you unlock this door, draw a card." }, { name: "Cellar", type: "Enchantment — Room", cost: "{1}{G}", text: "Creatures you control get +1/+1." }] };
  it("nur die offene Hälfte wirkt; die andere Tür kostet ihre Manakosten", () => {
    const kit = newGame([ROOM, BEAR]);
    kit.lands("u0", 3);
    const bear = kit.put("u0", "Bear");
    const id = kit.put("u0", "Attic // Cellar", "hand");
    kit.cast(id);
    expect(kit.me.hand).toHaveLength(1);
    expect(kit.def(id).name).toBe("Attic");
    expect(kit.power(bear)).toBe(2);
    const [door] = mine(kit, id).abilities;
    expect(door).toMatchObject({ text: "Tür öffnen: Cellar", ok: true });
    expect(kit.act("u0", { type: "activate", id, index: door.index })).toMatchObject({ ok: true });
    kit.settle();
    expect(kit.power(bear)).toBe(3);
    expect(kit.def(id).name).toBe("Attic // Cellar");
    expect(mine(kit, id).abilities ?? []).toHaveLength(0);
    expect(kit.me.hand).toHaveLength(1);
  });
  it("die rechte Tür zuerst: der Auslöser der linken folgt beim Öffnen", () => {
    const kit = newGame([ROOM, BEAR]);
    kit.lands("u0", 3);
    const bear = kit.put("u0", "Bear");
    const id = kit.put("u0", "Attic // Cellar", "hand");
    kit.cast(id, { face: "b" });
    expect(kit.power(bear)).toBe(3);
    expect(kit.me.hand).toHaveLength(0);
    kit.act("u0", { type: "activate", id, index: mine(kit, id).abilities[0].index });
    kit.settle();
    expect(kit.me.hand).toHaveLength(1);
  });
});

describe("Sicht", () => {
  it("Gegner sehen die Rückseite, aber keine Spieloptionen", () => {
    const kit = newGame([{ layout: "modal_dfc", faces: [{ name: "Pale King", type: "Creature — Elf", cost: "{G}", power: 1, toughness: 1 }, { name: "Pale Hall", type: "Land", text: "{T}: Add {G}." }] }, OX]);
    const id = kit.put("u0", "Pale King");
    const seen = gameView(kit.game, "u1").players.flatMap(player => player.battlefield).find(card => card.id === id);
    expect(seen.otherSide.name).toBe("Pale Hall");
    expect(seen.faces).toBeUndefined();
    expect(zoneOf(kit.me, id)).toBe("battlefield");
  });
});

describe("Partie zu dritt", () => {
  it("ein ausgeschiedener Spieler blockiert keine offene Auswahl", () => {
    const kit = newGame([BEAR, { name: "Herald", type: "Creature — Elf", cost: "{G}", power: 1, toughness: 1, text: "When Herald enters, destroy target creature." }], { players: 3 });
    kit.lands("u0", 1);
    kit.put("u1", "Bear");
    kit.put("u2", "Bear");
    kit.act("u0", { type: "cast", id: kit.put("u0", "Herald", "hand"), targets: [] });
    for (let i = 0; i < 6 && !kit.game.choice; i += 1) kit.act(kit.game.priority, { type: "pass" });
    expect(kit.game.choice.userId).toBe("u0");
    kit.act("u0", { type: "concede" });
    expect(kit.me.eliminated).toBeTruthy();
    expect(kit.game.choice).toBeNull();
    expect(kit.game.players[kit.game.priority].eliminated).toBeFalsy();
  });
});
