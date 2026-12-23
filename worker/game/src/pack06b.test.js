/** Kartenpaket 6: Verwandeln, Tag und Nacht, Disturb, Craft, Schlachten, Prepare, Flip und die neuen Satzformen. */
import { describe, expect, it } from "vitest";
import { gameView } from "./gameLogic.js";
import { buildDef } from "./cardFacts.js";
import { buildFaces, gapsOfFaces } from "./faces.js";
import { newGame } from "./testkit.js";

const BEAR = { name: "Bear", type: "Creature — Bear", cost: "{G}", power: 2, toughness: 2 };
const two = (layout, front, back) => ({ layout, faces: [front, back] });
const mine = (kit, id) => ["hand", "battlefield", "graveyard", "exile"].flatMap(zone => gameView(kit.game, "u0").players[0][zone]).find(card => card?.id === id);
const activate = (kit, id, text, extra = {}, answers = []) => {
  const ability = mine(kit, id).abilities.find(item => !text || item.text.includes(text));
  expect(kit.act("u0", { type: "activate", id, index: ability.index, ...extra })).toMatchObject({ ok: true });
  kit.settle(answers);
};
const nextTurn = kit => {
  const { number } = kit.game.turn;
  kit.until(game => game.turn.number > number && game.stack.length === 0 && !game.choice);
};

describe("Verwandeln", () => {
  const WOLF = two("transform", { name: "Kid", type: "Creature — Human Werewolf", cost: "{G}", power: 1, toughness: 1, text: "At the beginning of each upkeep, if no spells were cast last turn, transform Kid." },
    { name: "Beast", type: "Creature — Werewolf", power: 3, toughness: 3, colors: ["G"], text: "Whenever this creature transforms into Beast, you gain 2 life.\nAt the beginning of each upkeep, if a player cast two or more spells last turn, transform Beast." });
  it("behält Marker und Tapzustand; Auslöser „transforms into“", () => {
    const kit = newGame([WOLF]);
    const id = kit.put("u0", "Kid");
    kit.card(id).counters["+1/+1"] = 1;
    nextTurn(kit);
    kit.until(game => kit.def(id).name === "Beast" && game.stack.length === 0);
    expect(kit.power(id)).toBe(4);
    expect(kit.me.life).toBe(22);
    expect(kit.def(id).paint).toEqual(["G"]);
  });
  it("zwei Zauber im letzten Zug drehen ihn zurück", () => {
    const kit = newGame([WOLF, BEAR]);
    const id = kit.put("u0", "Kid");
    kit.card(id).face = "b";
    kit.lands("u0", 2);
    for (let i = 0; i < 2; i += 1) kit.cast(kit.put("u0", "Bear", "hand"));
    nextTurn(kit);
    kit.until(() => kit.def(id).name === "Kid");
    expect(kit.def(id).name).toBe("Kid");
  });
  it("ins Exil und verwandelt zurück; ein Planeswalker bekommt seine Loyalität", () => {
    const kit = newGame([two("transform", { name: "Mage", type: "Legendary Creature — Human", cost: "{G}", power: 1, toughness: 1, text: "{G}: Exile Mage, then return her to the battlefield transformed under her owner's control." },
      { name: "Mage Unbound", type: "Legendary Planeswalker — Mage", loyalty: "4", colors: ["U"], text: "+1: Draw a card." })]);
    kit.lands("u0", 1);
    const id = kit.put("u0", "Mage");
    activate(kit, id, "");
    expect(kit.def(id).types).toMatchObject({ planeswalker: true, creature: false });
    expect(kit.card(id).counters.loyalty).toBe(4);
  });
  it("Marken sammeln, entfernen und verwandeln", () => {
    const kit = newGame([two("transform", { name: "Old Map", type: "Artifact", cost: "{2}", text: "{T}: Put a landmark counter on Old Map. Then if there are two or more landmark counters on it, remove those counters, transform Old Map, and create a Treasure token." }, { name: "Cove", type: "Land", text: "{T}: Add one mana of any color." })]);
    const id = kit.put("u0", "Old Map");
    activate(kit, id, "landmark");
    expect(kit.def(id).name).toBe("Old Map");
    kit.card(id).tapped = false;
    activate(kit, id, "landmark");
    expect(kit.def(id).name).toBe("Cove");
    expect(kit.card(id).counters.landmark).toBeUndefined();
    expect(kit.me.battlefield).toHaveLength(2);
  });
  it("eine Karte ohne passende Rückseite verwandelt sich nicht; beim Verlassen gilt wieder die Vorderseite", () => {
    const kit = newGame([WOLF, BEAR, { name: "Doom", type: "Instant", cost: "{G}", text: "Destroy target creature." }]);
    kit.lands("u0", 1);
    const id = kit.put("u0", "Kid");
    kit.card(id).face = "b";
    kit.cast(kit.put("u0", "Doom", "hand"), { targets: [id] });
    expect(kit.me.graveyard).toContain(id);
    expect(kit.def(id).name).toBe("Kid");
  });
  it("Disturb: aus dem Friedhof die Rückseite, danach ins Exil", () => {
    const kit = newGame([two("transform", { name: "Guard", type: "Creature — Human", cost: "{1}{G}", power: 1, toughness: 1, text: "Disturb {G}" },
      { name: "Ghost Guard", type: "Creature — Spirit", power: 2, toughness: 2, colors: ["W"], text: "Flying\nIf Ghost Guard would be put into a graveyard from anywhere, exile it instead." }),
      { name: "Doom", type: "Instant", cost: "{G}", text: "Destroy target creature." }]);
    kit.lands("u0", 2);
    const id = kit.put("u0", "Guard", "graveyard");
    kit.cast(id, { face: "b" });
    expect(kit.me.battlefield).toContain(id);
    expect(kit.def(id)).toMatchObject({ name: "Ghost Guard", manaValue: 2 });
    kit.cast(kit.put("u0", "Doom", "hand"), { targets: [id] });
    expect(kit.me.exile).toContain(id);
  });
  it("More Than Meets the Eye und Living metal", () => {
    const kit = newGame([two("transform", { name: "Bot", type: "Legendary Artifact Creature — Robot", cost: "{4}{G}", power: 4, toughness: 4, text: "More Than Meets the Eye {G}\nWhenever Bot attacks, convert it." }, { name: "Bot Car", type: "Legendary Artifact — Vehicle", power: 3, toughness: 3, colors: ["R"], text: "Living metal\nTrample" })]);
    kit.lands("u0", 1);
    const id = kit.put("u0", "Bot", "hand");
    kit.cast(id, { face: "b" });
    expect(kit.def(id)).toMatchObject({ name: "Bot Car", types: { creature: true } });
    kit.game.turn.active = "u1";
    expect(kit.def(id).types.creature).toBe(false);
  });
  it("Craft exiliert Material und kehrt verwandelt zurück", () => {
    const kit = newGame([two("transform", { name: "Seedstone", type: "Artifact", cost: "{G}", text: "Craft with creature {1}{G}" }, { name: "Jade Golem", type: "Artifact Creature — Golem", power: 5, toughness: 5 }), BEAR]);
    kit.lands("u0", 2);
    const [id, bear] = [kit.put("u0", "Seedstone"), kit.put("u0", "Bear", "graveyard")];
    activate(kit, id, "Craft", { pay: [bear] });
    expect(kit.power(id)).toBe(5);
    expect(kit.me.exile).toContain(bear);
    expect(kit.me.exile).not.toContain(id);
  });
});

describe("Tag und Nacht", () => {
  const PUP = two("transform", { name: "Pup", type: "Creature — Human Werewolf", cost: "{G}", power: 1, toughness: 1, text: "Daybound" }, { name: "Pack Pup", type: "Creature — Werewolf", power: 4, toughness: 4, text: "Nightbound" });
  it("wird mit der ersten Karte Tag, ohne Zauber Nacht und nach zwei Zaubern wieder Tag", () => {
    const kit = newGame([PUP, BEAR]);
    const id = kit.put("u0", "Pup");
    kit.act("u0", { type: "pass" });
    expect(kit.game.dayNight).toBe("day");
    nextTurn(kit);
    expect(kit.game.dayNight).toBe("night");
    expect(kit.power(id)).toBe(4);
    kit.until(game => game.turn.active === "u0" && game.turn.phase === "main1");
    kit.lands("u0", 3);
    const late = kit.put("u0", "Pup", "hand");
    kit.cast(late);
    expect(kit.def(late).name).toBe("Pack Pup");
    kit.cast(kit.put("u0", "Bear", "hand"));
    nextTurn(kit);
    expect(kit.game.dayNight).toBe("day");
    expect(kit.def(id).name).toBe("Pup");
  });
});

describe("Schlachten (Sieges)", () => {
  const SIEGE = two("transform", { name: "Invasion of Oz", type: "Battle — Siege", cost: "{G}", defense: "3", text: "When this Siege enters, you gain 1 life." }, { name: "Oz Herald", type: "Creature — Bird", power: 2, toughness: 2, colors: ["G"], text: "Flying" });
  it("der Gegner beschützt sie; besiegt kommt die Rückseite kostenlos", () => {
    const kit = newGame([SIEGE, { name: "Zap", type: "Instant", cost: "{G}", text: "Zap deals 3 damage to any target." }]);
    kit.lands("u0", 2);
    const id = kit.put("u0", "Invasion of Oz", "hand");
    kit.cast(id);
    expect(kit.me.life).toBe(21);
    expect(kit.card(id)).toMatchObject({ protector: "u1", counters: { defense: 3 } });
    kit.cast(kit.put("u0", "Zap", "hand"), { targets: [id] });
    kit.settle();
    expect(kit.me.exile).toContain(id);
    expect(mine(kit, id).faces).toMatchObject([{ name: "Oz Herald", play: { ok: true } }]);
    expect(kit.act("u0", { type: "cast", id }).ok).toBe(false);
    kit.cast(id, { face: "b" });
    expect(kit.def(id).name).toBe("Oz Herald");
    expect(kit.me.battlefield).toContain(id);
  });
  it("eigene Kreaturen greifen sie an", () => {
    const kit = newGame([SIEGE, BEAR]);
    kit.lands("u0", 1);
    const bear = kit.put("u0", "Bear");
    const id = kit.put("u0", "Invasion of Oz", "hand");
    kit.cast(id);
    kit.until(game => game.turn.phase === "attackers" && game.priority === "u0");
    expect(kit.act("u0", { type: "declareAttackers", attackers: [{ id: bear, target: id }] })).toMatchObject({ ok: true });
    kit.until(game => game.turn.phase === "main2");
    expect(kit.card(id).counters.defense).toBe(1);
    expect(kit.foe.life).toBe(20);
  });
});

describe("Prepare und Flip", () => {
  const STUDENT = two("prepare", { name: "Student", type: "Creature — Bear Wizard", cost: "{G}", power: 1, toughness: 1, text: "Student enters prepared.\nWhenever Student attacks, it becomes prepared." }, { name: "Quick Growth", type: "Sorcery", cost: "{G}", text: "You gain 4 life." });
  it("der Zauber wird als Kopie gewirkt, danach ist sie unvorbereitet", () => {
    const kit = newGame([STUDENT]);
    kit.lands("u0", 2);
    const id = kit.put("u0", "Student", "hand");
    kit.cast(id);
    const [spell] = mine(kit, id).faces;
    expect(spell).toMatchObject({ name: "Quick Growth", play: { ok: true } });
    kit.cast(spell.id);
    expect(kit.me.life).toBe(24);
    expect(kit.card(spell.id)).toBeUndefined();
    expect(kit.card(id).prepared).toBeUndefined();
    expect(kit.me.battlefield).toContain(id);
    expect([...kit.me.graveyard, ...kit.me.exile]).toHaveLength(0);
  });
  it("verlässt die Kreatur das Spiel, verfällt die Kopie", () => {
    const kit = newGame([STUDENT, { name: "Doom", type: "Instant", cost: "{G}", text: "Destroy target creature." }]);
    kit.lands("u0", 2);
    const id = kit.put("u0", "Student", "hand");
    kit.cast(id);
    kit.cast(kit.put("u0", "Doom", "hand"), { targets: [id] });
    expect(kit.me.exile).toHaveLength(0);
    expect(kit.me.graveyard).toContain(id);
  });
  it("Flip ist einmalig", () => {
    const kit = newGame([two("flip", { name: "Monk", type: "Creature — Human Monk", cost: "{G}", power: 1, toughness: 1, text: "{G}: Flip Monk." }, { name: "Sensei", type: "Legendary Creature — Human Monk", power: 3, toughness: 4 })]);
    kit.lands("u0", 1);
    const id = kit.put("u0", "Monk");
    activate(kit, id, "");
    expect(kit.def(id).name).toBe("Sensei");
    expect(kit.power(id)).toBe(3);
  });
});

describe("Zustandsauslöser und Craft mit mehreren Karten", () => {
  it("„When you have 30 or more life, flip ~“", () => {
    const kit = newGame([two("flip", { name: "Fox", type: "Legendary Creature — Fox", cost: "{G}", power: 2, toughness: 2, text: "When you have 30 or more life, flip Fox." }, { name: "Fox Essence", type: "Legendary Enchantment", text: "Creatures you control get +1/+1." }), BEAR]);
    const [id, bear] = [kit.put("u0", "Fox"), kit.put("u0", "Bear")];
    kit.act("u0", { type: "pass" });
    expect(kit.def(id).name).toBe("Fox");
    kit.me.life = 31;
    kit.act(kit.game.priority, { type: "pass" });
    expect(kit.def(id).name).toBe("Fox Essence");
    expect(kit.power(bear)).toBe(3);
  });
  it("„Craft with two creatures“ verlangt zwei", () => {
    const kit = newGame([two("transform", { name: "Visage", type: "Artifact", cost: "{G}", text: "Craft with two creatures {G}" }, { name: "Dread", type: "Artifact Creature — Skeleton", power: 4, toughness: 4 }), BEAR]);
    kit.lands("u0", 1);
    const id = kit.put("u0", "Visage");
    const [a, b] = [kit.put("u0", "Bear", "graveyard"), kit.put("u0", "Bear")];
    expect(kit.act("u0", { type: "activate", id, index: 0, pay: [a] }).ok).toBe(false);
    activate(kit, id, "Craft", { pay: [a, b] });
    expect(kit.def(id).name).toBe("Dread");
    expect(kit.me.exile).toEqual(expect.arrayContaining([a, b]));
  });
});

describe("Satzformen", () => {
  const spell = (text, more = []) => {
    const kit = newGame([{ name: "Deed", type: "Sorcery", cost: "{G}", text }, BEAR, ...more]);
    kit.lands("u0", 1);
    return kit;
  };
  it("Leben je Kreatur", () => {
    const kit = spell("You gain 2 life for each creature you control.");
    kit.put("u0", "Bear");
    kit.put("u0", "Bear");
    kit.cast(kit.put("u0", "Deed", "hand"));
    expect(kit.me.life).toBe(24);
  });
  it("Rollen hängen an der Kreatur; je Spieler nur eine", () => {
    const kit = spell("Create a Monster Role token attached to target creature you control.");
    kit.lands("u0", 1);
    const bear = kit.put("u0", "Bear");
    kit.cast(kit.put("u0", "Deed", "hand"), { targets: [bear] });
    expect(kit.power(bear)).toBe(3);
    kit.cast(kit.put("u0", "Deed", "hand"), { targets: [bear] });
    expect(kit.power(bear)).toBe(3);
    expect(kit.me.battlefield.filter(id => kit.def(id).name === "Monster Role")).toHaveLength(1);
  });
  it("aus den gemahlenen Karten auf die Hand", () => {
    const kit = spell("Mill three cards, then put a creature card from among them into your hand.");
    const bears = kit.me.library.filter(id => kit.def(id).name === "Bear");
    kit.me.library = [...kit.me.library.filter(id => !bears.includes(id)), ...bears];
    kit.cast(kit.put("u0", "Deed", "hand"));
    expect(kit.me.hand).toHaveLength(1);
    expect(kit.def(kit.me.hand[0]).name).toBe("Bear");
    expect(kit.me.graveyard).toHaveLength(3);
  });
  it("Kreaturen mit kleiner Stärke zurück auf die Hand", () => {
    const kit = spell("Return all creature cards with power 2 or less from your graveyard to your hand.", [{ name: "Ogre", type: "Creature — Ogre", cost: "{G}", power: 3, toughness: 3 }]);
    const bear = kit.put("u0", "Bear", "graveyard");
    const ogre = kit.put("u0", "Ogre", "graveyard");
    kit.cast(kit.put("u0", "Deed", "hand"));
    expect(kit.me.hand).toEqual([bear]);
    expect(kit.me.graveyard).toContain(ogre);
  });
  it("„Creature spells you cast have convoke“", () => {
    const kit = newGame([{ name: "Choir", type: "Enchantment", cost: "{G}", text: "Creature spells you cast have convoke." }, BEAR, { name: "Ogre", type: "Creature — Ogre", cost: "{1}{G}", power: 3, toughness: 3 }]);
    kit.lands("u0", 1);
    kit.put("u0", "Choir");
    const bear = kit.put("u0", "Bear");
    kit.cast(kit.put("u0", "Ogre", "hand"));
    expect(kit.card(bear).tapped).toBe(true);
  });
  it("der Gegner erhält den Spielstein; Länder enttappen", () => {
    const kit = spell("Target opponent creates a 1/1 white Bird creature token with flying. Untap up to two lands you control.");
    kit.cast(kit.put("u0", "Deed", "hand"), { targets: ["u1"] });
    expect(kit.foe.battlefield).toHaveLength(1);
    expect(kit.me.battlefield.every(id => !kit.card(id).tapped)).toBe(true);
  });
});

describe("ehrliche Zählung", () => {
  it("eine unverstandene Rückseite hält die Karte offen", () => {
    const front = { name: "A", type: "Creature — Elf", text: "Flying", manaCost: "{G}" };
    expect(gapsOfFaces([front, { name: "B", type: "Instant", text: "Draw a card.", manaCost: "{G}" }], "modal_dfc")).toEqual([]);
    expect(gapsOfFaces([front, { name: "B", type: "Instant", text: "Do something entirely unknown.", manaCost: "{G}" }], "modal_dfc")).toHaveLength(1);
    expect(gapsOfFaces([front, front], "meld")).not.toEqual([]);
  });
});

describe("Seiten aus dem Deck-Schnappschuss (ohne Kartendaten von Scryfall)", () => {
  const record = (name, typeLine, manaCost, oracleText) => ({ id: "x", name, typeLine, manaCost, oracleText, manaValue: 1, imageUri: "front.jpg" });
  it("erkennt die Seitenart an Typzeilen und Text", () => {
    const layoutOf = card => buildFaces(card, undefined, buildDef)?.layout;
    expect(layoutOf(record("A // B", "Creature — Giant // Instant — Adventure", "{G} // {R}", "Trample\n//\nDraw a card."))).toBe("adventure");
    expect(layoutOf(record("A // B", "Instant // Land", "{G}", "Draw a card.\n//\n{T}: Add {G}."))).toBe("modal_dfc");
    expect(layoutOf(record("A // B", "Instant // Sorcery", "{G} // {R}", "Draw a card.\n//\nAftermath (Cast this spell only from your graveyard.)\nDraw a card."))).toBe("aftermath");
    expect(layoutOf(record("A // B", "Creature — Human // Creature — Werewolf", "{G}", "Daybound\n//\nNightbound"))).toBe("transform");
    expect(layoutOf(record("Fire", "Instant", "{R}", "Draw a card."))).toBeUndefined();
  });
  it("trennt Texte, Kosten und Farben beider Seiten", () => {
    const def = buildFaces(record("Hot // Cold", "Instant // Instant", "{R} // {1}{U}", "You gain 1 life.\n//\nDraw a card."), undefined, buildDef);
    expect(def).toMatchObject({ name: "Hot // Cold", manaValue: 3, paint: ["R", "U"], half: { name: "Hot", manaValue: 1 }, back: { name: "Cold", manaCost: "{1}{U}", manaValue: 2 } });
    expect(def.back.rules.spell.effects[0].type).toBe("draw");
  });
});
