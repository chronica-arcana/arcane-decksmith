import { describe, expect, it } from "vitest";
import { parseCardText } from "./cardText.js";

const spell = (name, typeLine, oracleText) => parseCardText({ name, typeLine, oracleText }).spell;

describe("cardText: Zauber", () => {
  it("Lightning Bolt: Schaden auf ein beliebiges Ziel", () => {
    const parsed = spell("Lightning Bolt", "Instant", "Lightning Bolt deals 3 damage to any target.");
    expect(parsed).toEqual({ effects: [{ type: "damage", n: 3, to: { k: "target", t: 0 } }], specs: [{ kind: "any" }], unparsed: [], summary: "3 Schaden an das Ziel. Ziel: Beliebiges Ziel (Spieler, Kreatur oder Planeswalker)." });
  });

  it("Divination, Giant Growth, Counterspell, Murder", () => {
    expect(spell("Divination", "Sorcery", "Draw two cards.").effects).toEqual([{ type: "draw", who: { k: "you" }, n: 2 }]);
    expect(spell("Giant Growth", "Instant", "Target creature gets +3/+3 until end of turn.")).toMatchObject({
      effects: [{ type: "pump", p: 3, th: 3, t: 0 }], specs: [{ kind: "creature" }]
    });
    expect(spell("Counterspell", "Instant", "Counter target spell.").effects).toEqual([{ type: "counterSpell", t: 0 }]);
    expect(spell("Murder", "Instant", "Destroy target creature.").effects).toEqual([{ type: "destroy", t: 0 }]);
    expect(spell("Hero's Downfall", "Instant", "Destroy target creature or planeswalker.").specs).toEqual([{ kind: "creatureOrPlaneswalker" }]);
  });

  it("zusammengesetzte Sätze: Lightning Helix, Preordain-artig", () => {
    const helix = spell("Lightning Helix", "Instant", "Lightning Helix deals 3 damage to any target and you gain 3 life.");
    expect(helix.effects).toEqual([{ type: "damage", n: 3, to: { k: "target", t: 0 } }, { type: "life", who: { k: "you" }, n: 3 }]);
    const pre = spell("Preordain", "Sorcery", "Scry 2, then draw a card.");
    expect(pre.effects).toEqual([{ type: "scry", n: 2 }, { type: "draw", who: { k: "you" }, n: 1 }]);
  });

  it("Suchen, Zurückholen, Mana, Spielsteine", () => {
    expect(spell("Rampant Growth", "Sorcery", "Search your library for a basic land card, put that card onto the battlefield tapped, then shuffle.").effects)
      .toEqual([{ type: "search", what: "basic land", to: "battlefield", tapped: true, count: 1, upTo: false }]);
    expect(spell("Raise Dead", "Sorcery", "Return target creature card from your graveyard to your hand.").effects)
      .toEqual([{ type: "reanimate", t: 0, to: "hand", counters: 0 }]);
    expect(spell("Dark Ritual", "Instant", "Add {B}{B}{B}.").effects).toEqual([{ type: "mana", symbols: ["B", "B", "B"] }]);
    expect(spell("Raise the Alarm", "Instant", "Create two 1/1 white Soldier creature tokens.").effects)
      .toEqual([{ type: "token", n: 2, p: 1, th: 1, name: "Soldier" }]);
  });

  it("alles Unverstandene bleibt unausgeführt und wird gemeldet", () => {
    expect(spell("Doom Blade", "Instant", "Destroy target creature that lost its hat this turn.")).toMatchObject({ effects: [], unparsed: ["Destroy target creature that lost its hat this turn"] });
    expect(spell("Wahl", "Instant", "Choose one or both —\n• Counter target spell.\n• Draw a card.")).toMatchObject({ unparsed: [], modeCount: { min: 1, max: 2 } });
    const mixed = spell("Mix", "Sorcery", "Draw a card. Exile all cards from each graveyard.");
    expect(mixed.effects).toHaveLength(1);
    expect(mixed.unparsed).toEqual(["Exile all cards from each graveyard"]);
  });
});

describe("cardText: Permanents", () => {
  it("Einfach-Auslöser beim Betreten", () => {
    const parsed = parseCardText({ name: "Elvish Visionary", typeLine: "Creature — Elf Shaman", oracleText: "When Elvish Visionary enters the battlefield, draw a card." });
    expect(parsed.triggers).toEqual([
      { event: "etb", text: "When ~ enters the battlefield, draw a card.", effects: [{ type: "draw", who: { k: "you" }, n: 1 }], specs: [], unparsed: [], summary: "Du ziehst 1 Karte." }
    ]);
  });

  it("Auslöser mit Ziel, Sterbe- und Angriffsauslöser", () => {
    const shock = parseCardText({ name: "Flametongue Kavu", typeLine: "Creature — Kavu", oracleText: "When Flametongue Kavu enters the battlefield, it deals 4 damage to target creature." });
    expect(shock.triggers[0]).toMatchObject({ event: "etb", effects: [{ type: "damage", n: 4, to: { k: "target", t: 0 } }], specs: [{ kind: "creature" }] });
    const dies = parseCardText({ name: "Blood Artist", typeLine: "Creature", oracleText: "When ~ dies, target player loses 1 life and you gain 1 life." });
    expect(dies.triggers[0]).toMatchObject({ event: "dies", specs: [{ kind: "player" }] });
    const attacks = parseCardText({ name: "Rager", typeLine: "Creature", oracleText: "Whenever Rager attacks, draw a card." });
    expect(attacks.triggers[0].event).toBe("attacks");
  });

  it("aktivierte Fähigkeiten (Tappen, Mana) und Loyalität; Manaquellen und Schlüsselwörter werden übersprungen", () => {
    const tapper = parseCardText({ name: "Prodigal Sorcerer", typeLine: "Creature — Human Wizard", oracleText: "{T}: Prodigal Sorcerer deals 1 damage to any target." });
    expect(tapper.activated).toHaveLength(1);
    expect(tapper.activated[0]).toMatchObject({ cost: { tap: true, mana: "" }, effects: [{ type: "damage", n: 1 }] });
    const elves = parseCardText({ name: "Llanowar Elves", typeLine: "Creature", oracleText: "{T}: Add {G}." });
    expect(elves.activated).toEqual([]);
    const flier = parseCardText({ name: "Hawk", typeLine: "Creature", oracleText: "Flying, vigilance" });
    expect(flier).toEqual({ spell: null, triggers: [], activated: [], notes: [], statics: [], flashback: null, cycling: null, entersTapped: false, entersTappedUnless: null, shock: null, reveal: null });
    const pw = parseCardText({ name: "Jace", typeLine: "Legendary Planeswalker — Jace", oracleText: "+1: Draw a card.\n−3: Return target creature to its owner's hand." });
    expect(pw.activated.map(a => a.cost.loyalty)).toEqual([1, -3]);
    expect(pw.activated[1].effects[0]).toMatchObject({ type: "bounce" });
  });

  it("Dauereffekte und Sonderkosten werden als Hinweis geführt", () => {
    const odd = parseCardText({ name: "Seltsam", typeLine: "Enchantment", oracleText: "Whenever a creature hums a tune, draw a card." });
    expect(odd.notes).toEqual(["Whenever a creature hums a tune, draw a card."]);
    expect(parseCardText({ name: "Tapper", typeLine: "Enchantment", oracleText: "Whenever a creature becomes tapped, draw a card." })).toMatchObject({ notes: [], triggers: [{ event: "w:tapped", sub: { spec: { kind: "creature" } } }] });
    const discardCost = parseCardText({ name: "Opfer", typeLine: "Creature", oracleText: "Exile a card from an opponent's graveyard: Draw a card." });
    expect(discardCost.activated).toEqual([]);
    expect(discardCost.notes).toHaveLength(1);
    const extra = parseCardText({ name: "Opfer", typeLine: "Creature", oracleText: "Discard a card: Draw a card." });
    expect(extra.activated[0].cost.extra).toEqual([{ kind: "discard", n: 1 }]);
  });
});

describe("cardText: Dauereffekte, Auslöser, Rückblende", () => {
  it("Boni für Kreaturen werden als Dauereffekt erkannt", () => {
    const anthem = parseCardText({ name: "Glorious Anthem", typeLine: "Enchantment", oracleText: "Creatures you control get +1/+1." });
    expect(anthem.statics).toEqual([{ scope: "you", p: 1, th: 1, grants: [] }]);
    expect(anthem.notes).toEqual([]);
    const lord = parseCardText({ name: "Lord", typeLine: "Creature", oracleText: "Other creatures you control get +1/+1 and have flying." });
    expect(lord.statics).toEqual([{ scope: "youOther", p: 1, th: 1, grants: ["flying"] }]);
    expect(parseCardText({ name: "Fluch", typeLine: "Enchantment", oracleText: "Creatures your opponents control get -1/-1." }).statics[0].scope).toBe("opp");
  });

  it("weitere Auslöser", () => {
    const events = text => parseCardText({ name: "X", typeLine: "Creature", oracleText: text }).triggers.map(t => [t.event, t.scope]);
    expect(events("Whenever a creature an opponent controls dies, put a +1/+1 counter on ~.")).toEqual([["creatureDies", { owner: "opp", another: false }]]);
    expect(events("Whenever another creature you control dies, draw a card.")).toEqual([["creatureDies", { owner: "you", another: true }]]);
    expect(events("Whenever a land enters the battlefield under your control, you gain 1 life.")).toEqual([["landEnters", { owner: "you", another: false }]]);
    expect(events("At the beginning of your upkeep, draw a card.")).toEqual([["upkeep", { owner: "you", another: false }]]);
    expect(events("At the beginning of your end step, you gain 1 life.")).toEqual([["endStep", { owner: "you", another: false }]]);
  });

  it("Wühlen/Surveil, Gegner schwächen, Rückblende", () => {
    expect(spell("Dreams", "Instant", "Surveil 1, then draw a card.\nFlashback {3}{U}{U}").effects).toEqual([{ type: "surveil", n: 1 }, { type: "draw", who: { k: "you" }, n: 1 }]);
    expect(parseCardText({ name: "Dreams", typeLine: "Instant", oracleText: "Surveil 1, then draw a card.\nFlashback {3}{U}{U}" }).flashback).toBe("{3}{U}{U}");
    const sephiroth = parseCardText({ name: "Sephiroth", typeLine: "Creature", oracleText: "When Sephiroth enters, creatures your opponents control get -2/-2 until end of turn." });
    expect(sephiroth.triggers[0].effects).toEqual([{ type: "pumpAll", scope: "opp", p: -2, th: -2 }]);
  });
});

describe("cardText: Opferkosten, getappt ins Spiel, Zusammenfassung", () => {
  it("Evolving Wilds: {T}, Opfere diese Karte: Basic Land suchen", () => {
    const wilds = parseCardText({ name: "Evolving Wilds", typeLine: "Land", oracleText: "{T}, Sacrifice Evolving Wilds: Search your library for a basic land card, put it onto the battlefield tapped, then shuffle." });
    expect(wilds.activated).toHaveLength(1);
    expect(wilds.activated[0].cost).toEqual({ tap: true, sacrifice: true, mana: "" });
    expect(wilds.activated[0].effects).toEqual([{ type: "search", what: "basic land", to: "battlefield", tapped: true, count: 1, upTo: false }]);
    expect(wilds.notes).toEqual([]);
  });

  it("kommt getappt ins Spiel", () => {
    const cliffs = parseCardText({ name: "Swiftwater Cliffs", typeLine: "Land", oracleText: "Swiftwater Cliffs enters tapped.\nWhen Swiftwater Cliffs enters, you gain 1 life.\n{T}: Add {U} or {R}." });
    expect(cliffs.entersTapped).toBe(true);
    expect(cliffs.triggers[0]).toMatchObject({ event: "etb", summary: "Du erhältst 1 Leben." });
    expect(cliffs.notes).toEqual([]);
  });

  it("fasst Effekte auf Deutsch zusammen und lässt Unverstandenes im Original", () => {
    const parsed = spell("X", "Sorcery", "Draw two cards. Exile all cards from each graveyard.");
    expect(parsed.summary).toBe("Du ziehst 2 Karten. Exile all cards from each graveyard.");
  });
});

describe("cardText: Länder, die unter Bedingungen getappt ins Spiel kommen", () => {
  const land = text => parseCardText({ name: "Land", typeLine: "Land", oracleText: text });

  it("Zähl-Bedingungen (Slow-, Fast- und Battle-Länder)", () => {
    expect(land("Land enters tapped unless you control two or more other lands.").entersTappedUnless).toEqual({ kind: "lands", n: 2, op: "gte", basic: false });
    expect(land("Land enters the battlefield tapped unless you control two or fewer other lands.").entersTappedUnless).toEqual({ kind: "lands", n: 2, op: "lte", basic: false });
    expect(land("Land enters the battlefield tapped unless you control two or more basic lands.").entersTappedUnless).toMatchObject({ basic: true, op: "gte" });
  });

  it("Landtyp-Bedingung (Check-Länder) und Lebens-Bedingung", () => {
    expect(land("Land enters tapped unless you control a Plains or an Island.").entersTappedUnless).toEqual({ kind: "types", types: ["plains", "island"] });
    expect(land("Land enters the battlefield tapped unless a player has 13 or less life.").entersTappedUnless).toEqual({ kind: "lowLife", n: 13 });
    expect(land("Land enters tapped unless you control a legendary creature.").entersTappedUnless).toEqual({ kind: "controls", legendary: true, type: "creature" });
    expect(land("Land enters tapped unless you control a Gate.").entersTappedUnless).toEqual({ kind: "controls", legendary: false, type: "gate" });
    expect(land("Land enters tapped unless you control three or more tokens.").entersTappedUnless).toMatchObject({ kind: "cond", cond: { spec: { token: true } } });
    expect(land("Land enters tapped unless the moon is full.").entersTappedUnless).toBeNull();
    expect(land("Land enters tapped unless the moon is full.").notes).toHaveLength(1);
    expect(land("Land enters tapped unless it's your first, second, or third turn of the game.").entersTappedUnless).toEqual({ kind: "turn", n: 3 });
  });

  it("Shock-Länder und „Karte zeigen“-Länder", () => {
    expect(land("As Land enters the battlefield, you may pay 2 life. If you don't, it enters the battlefield tapped.").shock).toEqual({ life: 2 });
    expect(land("As Land enters the battlefield, you may reveal a Forest or Island card from your hand. If you don't, it enters the battlefield tapped.").reveal).toEqual({ types: ["forest", "island"] });
  });

  it("Bounce-Länder: eigenes Land zurück auf die Hand", () => {
    const karoo = land("Land enters the battlefield tapped.\nWhen Land enters the battlefield, return a land you control to its owner's hand.\n{T}: Add {R}{G}.");
    expect(karoo.entersTapped).toBe(true);
    expect(karoo.triggers[0].effects).toEqual([{ type: "bounceOwnLand" }]);
  });
});

describe("cardText: Modi, X-Werte, Cycling", () => {
  it("Modale Zauber: ein Modus pro Aufzählungspunkt", () => {
    const parsed = spell("Cryptic", "Instant", "Choose one —\n• Counter target spell.\n• Draw a card.");
    expect(parsed.modes).toHaveLength(2);
    expect(parsed.modes[0]).toMatchObject({ label: "Counter target spell.", effects: [{ type: "counterSpell", t: 0 }], specs: [{ kind: "spell" }] });
    expect(parsed.modes[1].effects).toEqual([{ type: "draw", who: { k: "you" }, n: 1 }]);
  });

  it("X als Menge", () => {
    expect(spell("Flut", "Sorcery", "Draw X cards.").effects).toEqual([{ type: "draw", who: { k: "you" }, n: "X" }]);
    expect(spell("Feuer", "Sorcery", "Feuer deals X damage to each opponent.").effects).toEqual([{ type: "damage", n: "X", to: { k: "eachOpp" } }]);
    expect(spell("Drain", "Sorcery", "Target opponent loses X life.").effects[0]).toMatchObject({ n: "X", negate: true });
    expect(spell("Flut", "Sorcery", "Draw X cards.").summary).toBe("Du ziehst X Karten.");
  });

  it("Cycling und Landcycling", () => {
    expect(parseCardText({ name: "Karte", typeLine: "Creature", oracleText: "Flying\nCycling {2}" }).cycling).toEqual({ cost: "{2}", search: null });
    expect(parseCardText({ name: "Karte", typeLine: "Creature", oracleText: "Basic landcycling {1}" }).cycling).toEqual({ cost: "{1}", search: "basic land" });
    expect(parseCardText({ name: "Karte", typeLine: "Instant", oracleText: "Draw a card.\nCycling {1}" }).spell.effects).toHaveLength(1);
  });
});

describe("cardText: neue Mechaniken (Station, Encore, allgemeine Auslöser)", () => {
  const parse = (typeLine, oracleText) => parseCardText({ name: "Karte", typeLine, oracleText });

  it("Station: Fähigkeit, Schwelle als Kreatur und Stufen", () => {
    const parsed = parse("Artifact — Spacecraft", "Station (Tap another creature you control: Put charge counters equal to its power on this Spacecraft. Station only as a sorcery. It's an artifact creature at 8+.)\n1+ | Whenever you draw a card, you gain 1 life.\n8+ | Flying\nOther artifacts you control have hexproof.");
    expect(parsed.station).toEqual({ at: 8 });
    expect(parsed.activated[0]).toMatchObject({ sorcery: true, effects: [{ type: "station" }] });
    expect(parsed.tiers).toEqual([{ n: 8, kws: ["flying"] }]);
    expect(parsed.triggers[0]).toMatchObject({ event: "youDraw", minCharge: 1 });
  });

  it("Encore/Eternalize/Embalm sind Fähigkeiten aus dem Friedhof", () => {
    for (const word of ["Encore", "Eternalize", "Embalm"]) {
      const parsed = parse("Creature — Spirit", `${word} {2}{B}`);
      expect(parsed.activated[0]).toMatchObject({ zone: "graveyard", sorcery: true, cost: { mana: "{2}{B}", exileSelf: true }, effects: [{ type: "copyToken", mode: word.toLowerCase() }] });
    }
  });

  it("Auslöser nach Zauberart, Nichtspielstein, zweiter Karte und mehreren Kreaturen", () => {
    const events = text => parse("Creature — X", text).triggers.map(trigger => trigger.event);
    expect(events("Whenever you cast an instant or sorcery spell, draw a card.")).toEqual(["castKind"]);
    expect(events("Whenever a nontoken creature you control dies, draw a card.")).toEqual(["creatureDies"]);
    expect(events("Whenever you draw your second card each turn, draw a card.")).toEqual(["youDrawSecond"]);
    expect(events("Whenever one or more creatures you control deal combat damage to a player, draw a card.")).toEqual(["creaturesDealDamage"]);
    expect(events("Whenever a land you control enters, proliferate.")).toEqual(["landEnters"]);
  });

  it("Erkunden, Einfrieren, Marker verdoppeln, Gratis-Zauber, Partner", () => {
    const parsed = parse("Creature — X", "Whenever a creature you control enters, it explores.\nWhenever ~ attacks, double the number of each kind of counter on target creature.");
    expect(parsed.triggers[0].effects).toEqual([{ type: "explore", who: "subject" }]);
    expect(parsed.triggers[1].effects).toEqual([{ type: "doubleKinds", t: 0 }]);
    expect(parse("Sorcery", "If you control a commander, you may cast ~ without paying its mana cost.\nDraw a card.").freeWithCommander).toBe(true);
    expect(parse("Legendary Creature — X", "Partner—Character select").notes).toEqual([]);
  });
});

describe("cardText: Mutate", () => {
  it("Mutate-Kosten und „whenever this creature mutates“", () => {
    const parsed = parseCardText({ name: "Biest", typeLine: "Creature — Beast", oracleText: "Mutate {3}{U} (If you cast this spell for its mutate cost, put it over or under target non-Human creature you own.)\nFlying\nWhenever this creature mutates, draw a card." });
    expect(parsed.mutate).toBe("{3}{U}");
    expect(parsed.triggers[0]).toMatchObject({ event: "mutates", effects: [{ type: "draw" }] });
    expect(parsed.notes).toEqual([]);
  });
});

describe("cardText: weitere Lücken (Kopieren, Skulk, Stufen, Einzelzeilen)", () => {
  const parse = (typeLine, oracleText) => parseCardText({ name: "Karte", typeLine, oracleText });

  it("Zauber kopieren und „choose new targets“", () => {
    const parsed = parse("Creature — X", "Whenever you cast an instant or sorcery spell, you may copy that spell. You may choose new targets for the copy.");
    expect(parsed.triggers[0]).toMatchObject({ event: "castKind", unparsed: [] });
    expect(parse("Creature — X", "When ~ enters, copy target instant or sorcery spell.").triggers[0].effects[0]).toMatchObject({ type: "copySpell", n: 1 });
  });

  it("Delve/Convoke bei Kreaturen, Skulk-Text, Marker-Dauereffekt, Ausrüstung je Artefakt, Stärke aus Friedhof", () => {
    const parsed = parse("Creature — X", "Delve\n~ can't be blocked by creatures with greater power.\nEach creature you control with a +1/+1 counter on it has trample.\n~'s power is equal to the number of land cards in your graveyard.");
    expect(parsed.delve).toBe(true);
    expect(parsed.selfGrants).toContain("skulk");
    expect(parsed.statics[0]).toMatchObject({ counter: "+1/+1", grants: ["trample"] });
    expect(parsed.dynamicPT).toMatchObject({ powerOnly: true });
    expect(parse("Artifact — Equipment", "Equipped creature gets +1/+1 for each artifact you control.").attachPer).toEqual({ p: 1, th: 1, per: "artifact you control" });
  });

  it("Auslöser: „~ or another creature you control dies“, zweiter Zauber, am Ausgerüsteten", () => {
    expect(parse("Creature — X", "Whenever ~ or another creature you control dies, draw a card.").triggers[0]).toMatchObject({ event: "creatureDies", scope: { owner: "you", another: false } });
    expect(parse("Creature — X", "Whenever you cast your second spell each turn, draw a card.").triggers[0].event).toBe("castSecond");
    expect(parse("Artifact — Equipment", "Whenever equipped creature attacks, you scry 2.").triggers[0]).toMatchObject({ event: "attachedAttacks", effects: [{ type: "scry", n: 2 }] });
  });

  it("Filter wie Zielangaben: Marker, „without“, „that entered this turn“; allgemeine Auslöser und Marker auf „each …“", () => {
    expect(parse("Enchantment", "Whenever a creature you control with a +1/+1 counter on it dies, draw a card.").triggers[0]).toMatchObject({ event: "creatureDies", scope: { owner: "you", spec: { kind: "creature", counter: "+1/+1" } } });
    expect(parse("Enchantment", "Whenever a creature you control without flying dies, draw a card.").triggers[0].scope.spec).toMatchObject({ noKeyword: "flying" });
    expect(parse("Enchantment", "Whenever a green creature you control enters, draw a card.").triggers[0]).toMatchObject({ event: "creatureEnters", scope: { owner: "you", spec: { colors: ["G"] } } });
    expect(parse("Enchantment", "Whenever an artifact creature an opponent controls attacks, draw a card.").triggers[0]).toMatchObject({ event: "creatureAttacks", scope: { owner: "opp" } });
    expect(parse("Enchantment", "Whenever an artifact you control attacks, draw a card.").triggers[0]).toMatchObject({ event: "w:attacks", sub: { spec: { kind: "artifact", ctrl: "you" } } });
    expect(parse("Sorcery", "Put a +1/+1 counter on each artifact creature you control.").spell.effects[0]).toMatchObject({ type: "countersEach", spec: { types: ["artifact"], ctrl: "you" } });
    expect(parse("Creature — Elf", "~ gets +1/+0 for each artifact you control.").statics[0]).toMatchObject({ scope: "self", perQ: { p: 1, th: 0 } });
  });

  it("Allgemeine Dauereffekte mit Filter, „up to N target …“ und „tap all …“", () => {
    expect(parse("Enchantment", "Creatures you control with +1/+1 counters on them have reach and trample.").statics[0]).toMatchObject({ scope: "you", spec: { counter: "+1/+1" }, grants: ["reach", "trample"] });
    expect(parse("Enchantment", "Other green creatures you control get +1/+1.").statics[0]).toMatchObject({ scope: "youOther", spec: { colors: ["G"] }, p: 1, th: 1 });
    expect(parse("Enchantment", "Tapped creatures you control have hexproof.").statics[0]).toMatchObject({ spec: { tapped: true }, grants: ["hexproof"] });
    expect(parse("Enchantment", "Creatures your opponents control with flying get -1/-0.").statics[0]).toMatchObject({ scope: "opp", spec: { keyword: "flying" }, p: -1 });
    expect(parse("Enchantment", "Elves you control get +1/+1.").statics[0]).toMatchObject({ subtype: "elves" }); // Kreaturtypen bleiben beim alten Weg
    const seven = parse("Instant", "Up to seven target attacking creatures gain flying until end of turn.").spell;
    expect(seven.effects).toHaveLength(7);
    expect(seven.specs.every(spec => spec.optional && spec.attacking)).toBe(true);
    expect(parse("Instant", "Destroy up to two target artifacts.").spell.effects).toEqual([{ type: "destroy", t: 0 }, { type: "destroy", t: 1 }]);
    expect(parse("Instant", "Tap all creatures your opponents control.").spell.effects[0]).toMatchObject({ type: "tapEach", spec: { kind: "creature", ctrl: "opp" } });
    expect(parse("Instant", "Untap all lands you control.").spell.effects[0]).toMatchObject({ type: "tapEach", untap: true, spec: { kind: "land", ctrl: "you" } });
    expect(parse("Instant", "Tap all creatures target player controls.").spell).toMatchObject({ effects: [{ type: "tapEach", ofTarget: 0 }], specs: [{ kind: "player" }] });
  });

  it("Gruppen bis Zugende, Spielstein-Filter, Wirk-Auslöser mit Filter, „up to two target … cards“", () => {
    expect(parse("Instant", "Creature tokens you control gain double strike until end of turn.").spell.effects[0]).toMatchObject({ type: "pumpAll", scope: "you", kws: ["double strike"], spec: { token: true } });
    expect(parse("Instant", "Other creatures you control with flying get +1/+1 until end of turn.").spell.effects[0]).toMatchObject({ p: 1, th: 1, spec: { keyword: "flying", another: true } });
    expect(parse("Enchantment", "Creature tokens you control have deathtouch.").statics[0]).toMatchObject({ spec: { token: true }, grants: ["deathtouch"] });
    expect(parse("Instant", "Destroy target nontoken creature.").spell.specs[0]).toMatchObject({ kind: "creature", token: false });
    expect(parse("Enchantment", "Whenever you cast a noncreature spell with mana value 3 or greater, draw a card.").triggers[0]).toMatchObject({ event: "castSpell", castFilter: { nonTypes: ["creature"], mvMin: 3 } });
    expect(parse("Enchantment", "Whenever you cast a spell with {X} in its mana cost, draw a card.").triggers[0].castFilter).toEqual({ hasX: true });
    expect(parse("Enchantment", "Whenever a player casts a blue spell, draw a card.").triggers[0]).toMatchObject({ event: "castSpell", castFilter: { colors: ["U"] }, scope: { owner: "any" } });
    expect(parse("Sorcery", "Return up to two target creature cards from your graveyard to the battlefield.").spell.effects).toHaveLength(2);
  });

  it("Phasen-Auslöser und „one or more <Filter> you control attack“", () => {
    expect(parse("Enchantment", "At the beginning of your second main phase, you gain 1 life.").triggers[0]).toMatchObject({ event: "mainPhase", mainWhich: "main2", scope: { owner: "you" } });
    expect(parse("Enchantment", "At the beginning of each of your main phases, add {G}{G}.").triggers[0]).toMatchObject({ event: "mainPhase", mainWhich: "each" });
    expect(parse("Enchantment", "At the beginning of combat on each opponent's turn, draw a card.").triggers[0]).toMatchObject({ event: "beginCombat", scope: { owner: "opp" } });
    expect(parse("Enchantment", "At the beginning of each opponent's end step, draw a card.").triggers[0]).toMatchObject({ event: "endStep", scope: { owner: "opp" } });
    expect(parse("Enchantment", "At the beginning of each player's upkeep, that player draws a card.").triggers[0]).toMatchObject({ event: "upkeep", scope: { owner: "any" } });
    expect(parse("Enchantment", "Whenever one or more nontoken Vampires you control attack, draw a card.").triggers[0]).toMatchObject({ event: "youAttack", attackerSpec: { subtypes: ["vampire"], token: false } });
    expect(parse("Instant", "Destroy target legendary Dragon.").spell.specs[0]).toMatchObject({ kind: "creature", subtypes: ["dragon"], legendary: true });
  });

  it("Zusatzkosten „pay N/X life“, Tap-Kosten mit Filter, Karte mit Manawert-Grenze aus der Hand ins Spiel, angreifende Spielsteine", () => {
    expect(parse("Sorcery", "As an additional cost to cast this spell, pay 3 life.\nDraw two cards.").additionalCost).toEqual([{ kind: "life", n: 3 }]);
    expect(parse("Sorcery", "As an additional cost to cast this spell, pay X life.\nAll creatures get -X/-X until end of turn.").additionalCost).toEqual([{ kind: "life", n: "X" }]);
    expect(parse("Artifact", "Tap an untapped legendary creature you control: Add one mana of any color.").activated[0].cost.extra[0]).toMatchObject({ kind: "tap", spec: { kind: "creature", legendary: true } });
    expect(parse("Creature — X", "When ~ enters, you may put a creature card with mana value 3 or less from your hand onto the battlefield.").triggers[0].effects[0].effects[0]).toEqual({ type: "handToField", what: "creature", tapped: false, mvMax: 3 });
    expect(parse("Sorcery", "Create a tapped and attacking 2/1 red Klingon Warrior creature token with haste.").spell.effects[0]).toMatchObject({ type: "token", tapped: true, attacking: true, keywords: ["haste"] });
    expect(parse("Sorcery", "For each opponent, create a 1/1 white Soldier creature token.").spell.effects[0]).toMatchObject({ perQ: { kind: "opponents" } });
    expect(parse("Creature — X", "Whenever ~ deals combat damage to an opponent, it deals that much damage to each other opponent.").triggers[0].effects[0]).toMatchObject({ nFromDamage: true, to: { k: "eachOtherOpp" } });
  });

  it("Ersetzungseffekte (Marker, Leben, Spielsteine, Schaden)", () => {
    expect(parse("Enchantment", "If one or more +1/+1 counters would be put on a creature you control, twice that many +1/+1 counters are put on that creature instead.").counterMods).toEqual([{ kind: "+1/+1", spec: { kind: "creature", ctrl: "you" }, mult: 2 }]);
    expect(parse("Artifact", "If one or more charge counters would be put on an artifact you control, that many plus one charge counters are put on it instead.").counterMods[0]).toMatchObject({ kind: "charge", plus: 1, spec: { kind: "artifact" } });
    expect(parse("Artifact", "If you would gain life, you gain twice that much life instead.").lifeDouble).toBe(true);
    expect(parse("Enchantment", "If one or more tokens would be created under your control, twice that many of those tokens are created instead.").tokenDouble).toBe(true);
    expect(parse("Enchantment", "Double all damage that creatures you control with counters on them would deal.").damageDouble).toEqual({ spec: { kind: "creature", counter: "any" } });
  });

  it("„up to X target …, where X is …“ und „each of up to X“; Friedhof verlassen", () => {
    const goad = parse("Creature — X", "When ~ enters, goad up to X target creatures, where X is the number of opponents you attacked this turn.").triggers[0];
    expect(goad.specs).toHaveLength(5);
    expect(goad.specs[0]).toMatchObject({ optional: true, limitGroup: 0, limitQ: { kind: "oppAttacked" } });
    expect(parse("Creature — X", "When ~ enters, put a +1/+1 counter on each of up to X target creatures you control, where X is the number of opponents you attacked this turn.").triggers[0].effects).toHaveLength(5);
    expect(parse("Creature — X", "Whenever one or more creature cards leave your graveyard, draw a card.").triggers[0]).toMatchObject({ event: "gyLeave", creatureOnly: true });
  });

  it("„For each opponent, … up to one target … that player controls“ und „enters with X counters, where X is …“", () => {
    const wave = parse("Sorcery", "For each opponent, destroy up to one target artifact or enchantment that player controls.").spell;
    expect(wave.specs.map(spec => spec.oppIndex)).toEqual([0, 1, 2, 3, 4]);
    expect(wave.specs.every(spec => spec.optional && spec.ctrl === "opp")).toBe(true);
    expect(parse("Creature — X", "~ enters with a number of +1/+1 counters on it equal to the number of land cards in your graveyard.").entersWithCounters).toEqual({ n: "Q", kind: "+1/+1", q: { kind: "zone", zone: "graveyard", type: "land" } });
  });

  it("„Activate only if“, „Mill a card“ als Kosten, Kostenreduktion je Menge, „where X is“ mitten im Satz", () => {
    expect(parse("Land", "{T}, Pay 1 life: Add one mana of any color. Activate only if you control an artifact.").activated[0]).toMatchObject({ activateIf: { kind: "controls" }, effects: [{ type: "manaAny", n: 1 }], unparsed: [] });
    expect(parse("Artifact", "{T}, Mill a card: Add {C}.").activated[0].cost).toMatchObject({ tap: true, mill: 1 });
    expect(parse("Creature — X", "This spell costs {1} less to cast for each creature card in your graveyard.").costReductionQ).toEqual({ amount: 1, q: { kind: "zone", zone: "graveyard", type: "creature" } });
    expect(parse("Sorcery", "Search your library for up to X basic land cards, where X is the number of opponents you have, put them onto the battlefield, then shuffle.").spell.effects[0]).toMatchObject({ type: "search", count: "X", xRef: { kind: "opponents" } });
  });

  it("Kombinierte Auslöser, Fähigkeitswort vor „If“, „that creature“ nach einem Ziel, „target instant card“", () => {
    const both = parse("Creature — X", "When ~ enters and whenever you cast a noncreature spell, target creature gets +1/+0 until end of turn.").triggers;
    expect(both.map(trigger => trigger.event)).toEqual(["etb", "castNoncreature"]);
    expect(parse("Creature — X", "When ~ enters and at the beginning of your upkeep, you gain 1 life.").triggers.map(trigger => trigger.event)).toEqual(["etb", "upkeep"]);
    const dispatch = parse("Instant", "Tap target creature. Metalcraft — If you control three or more artifacts, exile that creature.").spell;
    expect(dispatch.unparsed).toEqual([]);
    expect(dispatch.effects[1]).toMatchObject({ type: "ifCond", cond: { kind: "controls", n: 3 }, effects: [{ type: "exile", t: 0 }] });
    expect(parse("Sorcery", "You may cast target instant card from your graveyard without paying its mana cost.").spell.specs[0]).toMatchObject({ kind: "gyFilter", zone: "you", filter: { anyTypes: ["instant"] } });
  });

  it("Overload nur bei genau einem Ziel; Auslöser anderer Spieler", () => {
    expect(parse("Sorcery", "Destroy target artifact you don't control.\nOverload {4}{R}").overload).toBe("{4}{R}");
    const modal = parse("Sorcery", "Tap target creature. Destroy target artifact.\nOverload {4}{R}"); // zwei Ziele: nicht automatisiert
    expect(modal.overload).toBeUndefined();
    expect(modal.notes).toContain("Overload {4}{R}");
    expect(parse("Enchantment", "Whenever a player sacrifices another permanent, draw a card.").triggers[0]).toMatchObject({ event: "youSacrifice", scope: { owner: "any", another: true } });
    expect(parse("Enchantment", "Whenever an opponent cycles a card, draw a card.").triggers[0]).toMatchObject({ event: "youCycle", scope: { owner: "opp" } });
  });

  it("Flash-Erlaubnis für Typen und Wirken aus dem Friedhof mit Bedingung", () => {
    expect(parse("Creature — Merfolk", "You may cast Merfolk spells as though they had flash.").flashFor).toEqual({ words: ["merfolk"] });
    expect(parse("Creature — Dragon", "You may cast sorcery spells and Dragon spells as though they had flash.").flashFor).toEqual({ words: ["sorcery", "dragon"] });
    expect(parse("Creature — Zombie", "You may cast ~ from your graveyard as long as you control a Zombie.").gyCast.cond).toMatchObject({ kind: "controls", spec: { subtypes: ["zombie"] } });
    expect(parse("Creature — Vampire", "You may cast ~ from your graveyard if you gained life this turn.").gyCast).toEqual({ cond: { kind: "gainedLife", n: 1 } });
  });

  it("Zufallsmodi, Opfern „nontoken … of their choice“, Menge „colors among permanents you control“", () => {
    expect(parse("Sorcery", "Choose one at random —\n• Draw a card.\n• You gain 3 life.").spell).toMatchObject({ randomMode: true, unparsed: [] });
    expect(parse("Sorcery", "Choose one at random —\n• Destroy target creature.\n• You gain 3 life.").spell.unparsed).toHaveLength(1); // Ziele nach Zufall: (noch) nicht
    expect(parse("Creature — X", "When ~ enters, choose one at random —\n• Draw a card.\n• You gain 3 life.").triggers[0]).toMatchObject({ random: true });
    expect(parse("Sorcery", "Each opponent sacrifices a nontoken creature of their choice.").spell.effects[0]).toMatchObject({ type: "sacrifice", nontoken: true });
    expect(parse("Creature — X", "~ gets +1/+1 for each color among permanents you control.").statics[0].perQ.q).toEqual({ kind: "colorsAmong" });
  });

  it("Lebensverlust-Auslöser, -Bedingungen und -Mengen", () => {
    expect(parse("Enchantment", "Whenever an opponent loses life, you gain that much life.").triggers[0]).toMatchObject({ event: "lifeLoss", scope: { owner: "opp" }, effects: [{ type: "life", nFromDamage: true }] });
    expect(parse("Enchantment", "Whenever one or more opponents lose life, draw a card.").triggers[0].event).toBe("lifeLoss");
    expect(parse("Artifact", "{T}: Put a soul counter on ~ for each player who lost life this turn.").activated[0].effects[0].perQ).toEqual({ kind: "playersLostLife", who: "any" });
  });

  it("Verliehene Fähigkeiten in Anführungszeichen (Mana, aktiviert) für Gruppen, Auren und Ausrüstung", () => {
    expect(parse("Enchantment", "Creature tokens you control have \"{T}: Add one mana of any color.\"").grantedAbilities[0]).toMatchObject({ spec: { kind: "creature", token: true }, mana: [["W", "U", "B", "R", "G"]] });
    expect(parse("Enchantment — Aura", "Enchant land\nEnchanted land has \"{T}, Pay 1 life: Draw a card.\"").attachActivated[0].effects).toEqual([{ type: "draw", who: { k: "you" }, n: 1 }]);
    const gear = parse("Artifact — Equipment", "Equipped creature gets +2/+2 and has vigilance and \"{T}: Add {G}.\"\nEquip {2}");
    expect(gear.attachMana).toEqual([["G"]]);
    expect(gear.attach).toMatchObject({ p: 2, th: 2, grants: ["vigilance"] });
    expect(parse("Creature — X", "Each Human creature you control has \"{R}, {T}: This creature deals 1 damage to any target.\"").grantedAbilities[0].spec).toMatchObject({ subtypes: ["human"] });
  });

  it("Kopien („becomes a copy …“, Klone aus dem Friedhof, bis Zugende) und Basis-Stärke", () => {
    const shore = parse("Land", "{4}{U}: ~ becomes a copy of target creature you control until end of turn, except it isn't legendary and it's a Robot artifact in addition to its other types.").activated[0];
    expect(shore.effects[0]).toMatchObject({ type: "becomeCopy", t: 0, until: "eot", mods: { nonlegendary: true, artifact: true, addSubtypes: ["robot"] } });
    const kimahri = parse("Creature — Ronso", "At the beginning of combat on your turn, put a +1/+1 counter on ~ and tap target creature an opponent controls. Then you may have ~ become a copy of that creature, except its name is ~ and it has vigilance and this ability.").triggers[0];
    expect(kimahri.unparsed).toEqual([]);
    expect(kimahri.effects[2].effects[0]).toMatchObject({ type: "becomeCopy", t: 0, until: "permanent", mods: { keepName: true, keepAbility: true, kws: ["vigilance"] } });
    expect(parse("Creature — X", "Whenever a Dragon you control enters, you may have ~ become a copy of it until end of turn, except its name is ~ and it's legendary in addition to its other types.").triggers[0].effects[0].effects[0]).toMatchObject({ subject: true, mods: { legendary: true } });
    expect(parse("Creature — Klingon", "ChoH'a' — You may have ~ enter as a copy of a creature card in a graveyard, except he's a Klingon Spy in addition to his other types and has menace.").cloneOnEnter).toMatchObject({ zone: "anyGraveyard", mods: { kws: ["menace"], addSubtypes: ["klingon", "spy"] } });
    expect(parse("Creature — Trill", "You may have ~ enter as a copy of any creature card in your graveyard that was put there from the battlefield this turn, except her name is ~ and she's a legendary Trill in addition to her other types.").cloneOnEnter).toMatchObject({ zone: "graveyard", diedThisTurn: true, mods: { keepName: true, legendary: true } });
    expect(parse("Artifact", "{T}: Add {R}.\nAs ~ enters, you may have it become a copy of any creature on the battlefield until end of turn, except it has haste.").cloneOnEnter).toMatchObject({ untilEot: true, mods: { kws: ["haste"] } });
    expect(parse("Creature — Dragon", "You may have ~ enter as a copy of a creature you control with power 4 or greater, except it's a Dragon in addition to its other types and it has flying.").cloneOnEnter).toMatchObject({ mine: true, spec: { stat: { op: "gte", n: 4 } } });
    expect(parse("Instant", "Put a flying counter on target creature you control. Until end of turn, it has base power and toughness 5/5.").spell.effects[1]).toEqual({ type: "setBase", t: 0, p: 5, th: 5, eot: true });
    const arm = parse("Artifact — Equipment", "Equipped creature has base power and toughness 7/7 and can't be blocked by creatures with power 2 or less.\nEquip {7}");
    expect(arm.attachBase).toEqual({ p: 7, th: 7 });
    expect(arm.attach.grants).toEqual(["block-min-power:3"]);
  });

  it("„Each player/opponent may …“ mit Folgesätzen", () => {
    expect(parse("Sorcery", "Each player may discard their hand and draw five cards.").spell.effects).toEqual([{ type: "eachMay", who: { k: "each" }, effects: [{ type: "discardHand", who: { k: "you" } }, { type: "draw", who: { k: "you" }, n: 5 }] }]);
    const tribute = parse("Sorcery", "Each opponent may sacrifice a nontoken creature of their choice. Each opponent who doesn't loses 2 life.").spell;
    expect(tribute.unparsed).toEqual([]);
    expect(tribute.effects[1]).toMatchObject({ type: "forEachMay", did: false, effects: [{ type: "life", n: -2 }] });
    const tempt = parse("Sorcery", "Each opponent may create X 1/1 red Elemental creature tokens with haste. For each opponent who does, create X 1/1 red Elemental creature tokens with haste.").spell;
    expect(tempt.effects[1]).toMatchObject({ type: "repeatPerMay", did: true, effects: [{ type: "token", name: "Elemental" }] });
    expect(parse("Sorcery", "Each player may discard a card. Each player who discarded a card this way draws a card.").spell.unparsed).toEqual([]);
  });

  it("Fokus-Paket A: Fähigkeitswörter, Hand abwerfen, feste Zielzahl, Kosten, Filter, Equip mit Filter", () => {
    expect(parse("Creature — X", "Jump — During your turn, ~ has flying.").selfGrantsYourTurn).toEqual(["flying"]);
    expect(parse("Creature — X", "Yes — {1}, {T}: Untap two other target creatures.").activated[0]).toMatchObject({ effects: [{ type: "untap", t: 0 }, { type: "untap", t: 1 }], unparsed: [] });
    expect(parse("Sorcery", "Discard your hand, then draw four cards.").spell.effects).toEqual([{ type: "discardHand", who: { k: "you" } }, { type: "draw", who: { k: "you" }, n: 4 }]);
    expect(parse("Sorcery", "Each player may discard their hand and draw five cards. Then ~ deals 5 damage to each opponent who discarded their hand this way.").spell.effects[1]).toEqual({ type: "damage", n: 5, to: { k: "mayYes", opponentsOnly: true } });
    expect(parse("Sorcery", "Up to three target creatures can't block this turn.").spell.effects).toHaveLength(3);
    expect(parse("Creature — X", "Equipment and Vehicle spells you cast cost {1} less to cast.").costMods).toEqual([{ amount: 1, types: ["equipment", "vehicle"] }]);
    expect(parse("Creature — X", "Spells you cast from your graveyard cost {2} less to cast.").costMods).toEqual([{ amount: 2, fromGraveyard: true }]);
    expect(parse("Artifact", "Colorless creatures you control get +2/+2.").statics[0]).toMatchObject({ spec: { colorless: true }, p: 2 });
    expect(parse("Creature — X", "Whenever another historic permanent you control with mana value 3 or greater enters, draw a card.").triggers[0].scope).toMatchObject({ another: true, spec: { historic: true, mv: { op: "gte", n: 3 } } });
    expect(parse("Artifact — Equipment", "Equipped creature has nonbasic landwalk.\nEquip {1}").attach.grants).toEqual(["nonbasic landwalk"]);
    expect(parse("Artifact — Equipment", "Equip legendary creature {3}").activated[0].specs[0]).toMatchObject({ kind: "myCreature", legendary: true });
  });

  it("Fokus-Paket B", () => {
    expect(parse("Sorcery", "Each opponent may sacrifice a nontoken creature of their choice. Each opponent who doesn't loses 2 life for each instant and sorcery card in your graveyard.").spell.effects[1].effects[0]).toMatchObject({ type: "life", n: -2, perQ: { kind: "zone", zone: "graveyard" } });
    expect(parse("Enchantment", "Unlock Ability — Creatures you control with +1/+1 counters on them have reach and trample.").statics[0]).toMatchObject({ spec: { counter: "+1/+1" }, grants: ["reach", "trample"] });
    expect(parse("Instant", "Put a +1/+1 counter on target creature. Until end of turn, that creature can't be blocked by creatures your opponents control.").spell.effects[1]).toEqual({ type: "grantKw", kws: ["unblockable"], t: 0 });
    expect(parse("Creature — Elf", "Dualcast — The second spell you cast each turn costs {2} less to cast.").costMods).toEqual([{ amount: 2, nthSpell: 2 }]);
    expect(parse("Instant", "Another target legendary permanent you control gains indestructible for as long as you control ~.").spell.effects[0]).toMatchObject({ type: "grantWhileControl", kws: ["indestructible"] });
    expect(parse("Instant", "If you control a Swamp, you may pay 4 life rather than pay this spell's mana cost.\nDestroy target nonblack creature.").altLife).toMatchObject({ life: 4, cond: { kind: "controls" } });
    expect(parse("Artifact", "{3}, {T}: Exile any number of target players' graveyards.").activated[0].effects).toHaveLength(6);
    expect(parse("Instant", "Exile target artifact. If you cast this spell during your main phase, you may exile up to one other target artifact.").spell.effects[1]).toMatchObject({ type: "ifCond", cond: { kind: "castInMain" } });
    expect(parse("Instant", "Draw a card. If this spell was cast from exile, prevent all damage that would be dealt to you this turn.").spell.effects[1].effects).toEqual([{ type: "preventAllToYou" }]);
  });

  it("Fokus-Paket C: Friedhofsziele mit Filter, Rückkehr mit Marke, Zählungen „this way“, Bedingungen, Discover, Angriff auf dich", () => {
    expect(parse("Creature — X", "When ~ enters, return target non-Assassin historic card from your graveyard to your hand.").triggers[0].specs[0]).toEqual({ kind: "gyFilter", zone: "you", filter: { nonSubtypes: ["assassin"], historic: true } });
    expect(parse("Creature — Insect", "Whenever a creature you control without flying dies, return it to the battlefield under its owner's control with a flying counter on it.").triggers[0].effects[0]).toMatchObject({ type: "reanimate", subject: true, ownerControl: true, counterKind: "flying" });
    expect(parse("Creature — X", "When ~ enters, destroy all artifacts and enchantments. Put a +1/+1 counter on ~ for each permanent destroyed this way.").triggers[0].effects[1].perQ).toEqual({ kind: "destroyedThisWay" });
    expect(parse("Creature — X", "At the beginning of your end step, create a number of 1/1 white Soldier creature tokens equal to the number of opponents who control more creatures than you.").triggers[0].effects[0].xRef).toEqual({ kind: "oppsMoreCreatures" });
    expect(parse("Creature — X", "At the beginning of each end step, if a card left your graveyard this turn, ~ deals damage equal to its power to each opponent.").triggers[0].unparsed).toEqual([]);
    expect(parse("Creature — X", "At the beginning of your end step, put a time counter on ~. Then if she has nine or more time counters on her, sacrifice her.").triggers[0].effects[1]).toMatchObject({ type: "ifCond", cond: { kind: "selfCounters", counter: "time", n: 9 }, effects: [{ type: "sacrificeSelf" }] });
    expect(parse("Artifact", "{4}, {T}: Each opponent who lost life this turn sacrifices a creature with the greatest power among creatures they control.").activated[0].effects[0]).toMatchObject({ who: { k: "eachOppLostLife" }, greatest: true });
    expect(parse("Creature — X", "Whenever you draw your second card each turn, discover 4.").triggers[0].effects).toEqual([{ type: "discover", n: 4 }]);
    const lulu = parse("Creature — X", "Whenever an opponent attacks you, choose target creature attacking you. Put a stun counter on that creature.").triggers[0];
    expect(lulu).toMatchObject({ event: "youAttack", attacksYou: true, specs: [{ kind: "creature", attacking: true, attackingYou: true, chosenRef: true }] });
    expect(lulu.effects[1]).toEqual({ type: "counters", n: 1, kind: "stun", t: 0 });
    expect(parse("Creature — X", "Whenever ~ attacks, it deals damage equal to the number of equipped creatures you control to defending player.").triggers[0].effects[0]).toMatchObject({ to: { k: "defending" }, xRef: { spec: { equipped: true } } });
    expect(parse("Enchantment — Saga", "I — Each opponent sacrifices a nontoken creature of their choice.\nII — Draw a card.").notes).toEqual([]);
  });

  it("Fokus-Paket D: nachgestellte Bedingungen, Proliferate X, reflexives Abwerfen, Spielsteine mit Fähigkeit, becomes untapped", () => {
    expect(parse("Creature — X", "Whenever ~ attacks, draw a card. Then if ~ has power 7 or greater, create two Treasure tokens.").triggers[0].effects[1]).toMatchObject({ type: "ifCond", cond: { kind: "selfPower", n: 7 } });
    expect(parse("Creature — X", "Whenever ~ deals combat damage to an opponent, it deals that much damage to each other opponent if ~'s power is 7 or greater.").triggers[0].effects[0]).toMatchObject({ type: "ifCond", cond: { kind: "selfPower", n: 7 }, effects: [{ nFromDamage: true }] });
    expect(parse("Creature — X", "At the beginning of your end step, proliferate X times, where X is the number of nontoken creatures you control that entered this turn.").triggers[0].effects[0]).toMatchObject({ type: "proliferateTimes", n: "X", xRef: { spec: { token: false, enteredThisTurn: true } } });
    const seven = parse("Creature — Borg", "{T}: Draw a card, then discard a card. When you discard a nonland card this way, put two charge counters on up to one target artifact.").activated[0];
    expect(seven.unparsed).toEqual([]);
    expect(seven.effects[2]).toMatchObject({ type: "ifCond", cond: { kind: "discardedType", type: "land", non: true }, effects: [{ type: "counters", n: 2, kind: "charge", t: 0 }] });
    const circle = parse("Sorcery", "Create a 0/1 black Wizard creature token with \"Whenever you cast a noncreature spell, this token deals 1 damage to each opponent.\" Wizards you control get +1/+0 and gain lifelink until end of turn.").spell;
    expect(circle.unparsed).toEqual([]);
    expect(circle.effects[0]).toMatchObject({ type: "token", name: "Wizard", oracleText: "Whenever you cast a noncreature spell, ~ deals 1 damage to each opponent." });
    expect(parse("Artifact", "Whenever ~ becomes untapped, you may pay {2}. If you do, draw a card.").triggers[0].event).toBe("becomesUntapped");
    expect(parse("Creature — X", "{3}: Monstrosity X, where X is the number of counters among creatures you control.").activated[0].effects[0].xRef).toEqual({ kind: "countersAmong" });
  });

  it("Fokus-Paket E: Otherwise, Stärkevergleich, Spielgewinn, Kontrolle aller Artefakte, „one or two target“, Battle cry, Immortal Sun, Koloth", () => {
    const shelinda = parse("Creature — X", "Whenever another creature you control enters, put a +1/+1 counter on that creature if its power is less than ~'s power. Otherwise, put a +1/+1 counter on ~.").triggers[0];
    expect(shelinda.effects).toEqual([{ type: "ifCond", cond: { kind: "subjectPower", op: "lt" }, effects: [{ type: "counters", n: 1, kind: "+1/+1", subjectCard: true }] }, { type: "otherwise", effects: [{ type: "counters", n: 1, kind: "+1/+1", self: true }] }]);
    expect(parse("Creature — Dragon", "At the beginning of your upkeep, if you control twenty or more artifacts, you win the game.").triggers[0].effects[0]).toMatchObject({ type: "ifCond", cond: { kind: "controls", n: 20 }, effects: [{ type: "winGame" }] });
    expect(parse("Creature — Dragon", "Whenever ~ deals combat damage to a player, gain control of all artifacts that player controls.").triggers[0].effects).toEqual([{ type: "gainControlAll", what: "artifact", ofSubject: true }]);
    const kting = parse("Artifact — Spacecraft", "Whenever ~ enters or attacks, one or two target Klingons and/or Warriors you control gain flying until end of turn.").triggers[0];
    expect(kting.specs.map(spec => Boolean(spec.optional))).toEqual([false, true]);
    expect(parse("Creature — X", "Battle cry").triggers[0].effects[0]).toMatchObject({ type: "pumpAll", attackingOnly: true, p: 1 });
    const sun = parse("Artifact", "Players can't activate planeswalkers' loyalty abilities.\nAt the beginning of your draw step, draw an additional card.\nSpells you cast cost {1} less to cast.\nCreatures you control get +1/+1.");
    expect(sun.notes).toEqual([]);
    expect(sun.noLoyalty).toBe(true);
    expect(sun.costMods).toEqual([{ amount: 1 }]);
    const koloth = parse("Creature — Klingon", "At the beginning of your end step, each player creates two 1/1 white Tribble creature tokens with \"This token can't block.\"\nAll Tribbles get +1/+0 and are goaded.");
    expect(koloth.triggers[0].effects[0]).toMatchObject({ type: "token", n: 2, name: "Tribble", eachPlayer: true });
    expect(koloth.statics[0]).toMatchObject({ scope: "all", subtype: "tribble", goad: true });
    expect(parse("Artifact", "Whenever ~ attacks, each player mills a card. If a land card was milled this way, create a Treasure token.").triggers[0].effects[1].cond).toEqual({ kind: "milledType", type: "land" });
  });

  it("Fokus-Paket F", () => {
    expect(parse("Sorcery", "Search your library for up to two basic land cards, reveal those cards, put one onto the battlefield tapped and the other into your hand, then shuffle.").spell.unparsed).toEqual([]); // Cultivate bleibt verstanden
    expect(parse("Creature — X", "{2}, Remove two +1/+1 counters from among creatures you control: Draw a card.").activated[0].cost.extra).toEqual([{ kind: "removeAnyCounter", n: 2, counter: "+1/+1", among: "creature" }]);
    const grilka = parse("Creature — Klingon", "Whenever ~ attacks, until end of turn, it gains trample, haste, and \"Whenever this creature deals combat damage to a player, create that many tapped Treasure tokens.\"").triggers[0];
    expect(grilka.unparsed).toEqual([]);
    expect(grilka.effects[1].triggers[0].effects[0]).toMatchObject({ type: "namedToken", nFromDamage: true, tapped: true, name: "Treasure" });
    expect(parse("Artifact", "Whenever a land enters under an opponent's control, if that player controls more lands than you, you may put a land card from your hand onto the battlefield.").triggers[0].effects[0]).toMatchObject({ type: "ifCond", cond: { kind: "subjectMoreLands" } });
    expect(parse("Artifact — Equipment", "As long as ~ is attached to a creature, your opponents can't cast spells during your turn.").noOppCastOnMyTurn).toBe("attached");
    expect(parse("Creature — X", "Whenever you draw your third card each turn, draw a card.").triggers[0]).toMatchObject({ event: "youDrawNth", nth: 3 });
    expect(parse("Enchantment", "Whenever a creature you control attacks, it gets +1/+0 until end of turn for each other attacking creature that shares a creature type with it.").triggers[0].effects[0]).toMatchObject({ type: "pumpLast", perQ: { kind: "sharesTypeAttacking" } });
    expect(parse("Artifact", "At the beginning of your upkeep, look at the top card of your library. If it's a creature card of the chosen type, you may reveal it and put it into your hand.").triggers[0].unparsed).toEqual([]);
  });

  it("Fokus-Paket G", () => {
    expect(parse("Sorcery", "Each opponent chooses a creature with the greatest mana value among creatures they control. Return those creatures to their owners' hands.").spell.effects).toEqual([{ type: "chooseEach", who: { k: "eachOpp" }, byPlayer: true, spec: { kind: "creature" }, greatest: "mv" }, { type: "chosenAct", act: "bounce" }]);
    expect(parse("Sorcery", "If this spell was cast from exile, for each opponent, choose an artifact or land that player controls. Destroy the chosen permanents.").spell.unparsed).toEqual([]);
    expect(parse("Creature — Construct", "Whenever ~ enters or attacks, you may attach any number of target Equipment to it.").triggers[0].specs).toHaveLength(6);
    expect(parse("Creature — X", "When ~ enters, discard any number of cards, then draw that many cards plus one.").triggers[0].effects).toEqual([{ type: "discardAny" }, { type: "draw", who: { k: "you" }, n: 0, nFrom: { discarded: true }, plus: 1 }]);
    expect(parse("Creature — X", "Once during each of your turns, you may cast an artifact spell from your graveyard. If you cast a spell this way, that artifact enters tapped.").gyCastOnce).toEqual({ filter: { anyTypes: ["artifact"] }, entersTapped: true });
    expect(parse("Land", "{2}, {T}, Sacrifice ~: Destroy target nonbasic land an opponent controls. That land's controller may search their library for a basic land card, put it onto the battlefield, then shuffle.").activated[0].unparsed).toEqual([]);
    const limit = parse("Instant", "Tiered (Choose one additional cost.)\n• Cross-Slash — {0} — Destroy target tapped creature.\n• Blade Beam — {1} — Destroy any number of target tapped creatures with different controllers.\n• Omnislash — {3}{W} — Destroy all tapped creatures.").spell;
    expect(limit.modes.map(mode => mode.extraCost)).toEqual(["", "{1}", "{3}{W}"]);
    expect(limit.modes[1].specs[0]).toMatchObject({ distinctControllers: true, optional: true });
    expect(parse("Creature — Dwarf", "When ~ enters, you draw a card and target opponent may draw a card.").triggers[0].unparsed).toEqual([]);
  });

  it("Fokus-Paket H: instead-Ersetzungen, dynamische Stärke, Coven, eindeutige Namen, Thirst, Friedhof je Gegner, Manawert X", () => {
    const stitch = parse("Sorcery", "Return target creature card from your graveyard to your hand.\nThreshold — Return that card from your graveyard to the battlefield instead if there are seven or more cards in your graveyard.").spell;
    expect(stitch.unparsed).toEqual([]);
    expect(stitch.effects.map(effect => effect.type)).toEqual(["ifCond", "otherwise"]);
    expect(parse("Creature — Insect", "Whenever a land you control enters, create a 1/1 green Insect creature token. If you control six or more lands, create a token that's a copy of ~ instead.").triggers[0].effects[1].type).toBe("otherwise");
    expect(parse("Creature — X", "Strange new worlds — ~'s power and toughness are each equal to the number of differently named lands you control.").dynamicPT).toEqual({ q: { kind: "distinctLands" } });
    expect(parse("Creature — X", "When ~ enters, draw three cards. You may put up to three land cards from your hand onto the battlefield tapped.").triggers[0].effects[1]).toEqual({ type: "handToField", what: "land", count: 3, tapped: true });
    expect(parse("Creature — X", "Coven — As long as you control three or more creatures with different powers, you may cast creature spells from the top of your library.").topPlay.cond).toEqual({ kind: "coven" });
    expect(parse("Enchantment", "Whenever a nontoken creature you control enters, if it doesn't have the same name as another creature you control or a creature card in your graveyard, draw a card.").triggers[0].effects[0].cond).toEqual({ kind: "uniqueName" });
    expect(parse("Instant", "Draw three cards. Then discard two cards unless you discard an artifact card.").spell.effects[1]).toEqual({ type: "discardUnlessArtifact" });
    expect(parse("Creature — Avatar", "When ~ enters, for each opponent, you may put up to one target creature card from that player's graveyard onto the battlefield under your control.").triggers[0].specs[1]).toMatchObject({ kind: "gyFilter", oppIndex: 1 });
    expect(parse("Creature — X", "Whenever ~ attacks, return target creature card with mana value X or less from your graveyard to the battlefield, where X is ~'s power.").triggers[0].specs[0].filter.mvMaxQ).toEqual({ kind: "stat", ref: "self", stat: "power" });
    expect(parse("Creature — X", "{1}, {T}: Put a +1/+1 counter on each creature you control that entered this turn. If you put two or more +1/+1 counters on creatures this way, draw a card.").activated[0].unparsed).toEqual([]);
    expect(parse("Creature — Giant", "You may have ~ enter as a copy of any creature on the battlefield, except it isn't legendary and it has \"~'s power and toughness are each equal to the number of differently named lands you control.\"").cloneOnEnter).toMatchObject({ mine: false, mods: { dynamicQ: { kind: "distinctLands" } } });
  });

  it("Goad-Sätze", () => {
    expect(parse("Instant", "Goad target creature.").spell.effects).toEqual([{ type: "goad", t: 0 }]);
    expect(parse("Sorcery", "Goad all creatures you don't control.").spell.effects).toEqual([{ type: "goad", all: true }]);
    expect(parse("Sorcery", "Goad each creature target player controls.").spell.effects).toEqual([{ type: "goad", eachOfTarget: 0 }]);
    const two = parse("Sorcery", "Goad up to two target creatures.").spell;
    expect(two.effects).toHaveLength(2);
    expect(two.specs.every(spec => spec.optional)).toBe(true);
    const many = parse("Sorcery", "Goad up to X target creatures.").spell;
    expect(many.unparsed).toHaveLength(0);
    expect(many.specs.every(spec => spec.optional && spec.limitQ === "X")).toBe(true);
  });

  it("Mehrfach-Modi: „Choose two“, „one or more“, „both“ mit Kommandant, modaler Auslöser mit zwei Modi", () => {
    expect(parse("Sorcery", "Choose two —\n• Draw a card.\n• You gain 3 life.\n• Scry 2.").spell.modeCount).toEqual({ min: 2, max: 2 });
    expect(parse("Sorcery", "Choose one or more —\n• Draw a card.\n• You gain 3 life.").spell.modeCount).toEqual({ min: 1, max: 2 });
    expect(parse("Instant", "Choose one. If you control a commander as you cast this spell, you may choose both instead.\n• Draw a card.\n• Gain 3 life.").spell.modeCount).toMatchObject({ min: 1, max: 1, commanderMax: 2 });
    expect(parse("Instant", "Choose one —\n• Draw a card.\n• Gain 3 life.").spell.modeCount).toBeUndefined();
    const titan = parse("Creature — Giant", "When ~ enters, choose two —\n• Draw a card.\n• You gain 3 life.\n• Scry 1.").triggers[0];
    expect(titan.pick).toBe(2);
    expect(titan.modes).toHaveLength(3);
  });

  it("Einzeilige Modi, Länder mit „unless … eight or more lands“, Suche nach Basisländern", () => {
    expect(parse("Instant", "Choose one. If you control a commander as you cast this spell, you may choose both instead.\n• Draw a card.\n• Gain 3 life.").spell.modes).toHaveLength(2);
    expect(parse("Land", "~ enters tapped unless your opponents control eight or more lands.").entersTappedUnless).toEqual({ kind: "oppLands", n: 8 });
    expect(parse("Sorcery", "Search your library for a basic Plains, Island, or Swamp card, put it onto the battlefield tapped, then shuffle").spell.effects[0]).toMatchObject({ type: "search", what: "plains|island|swamp", tapped: true });
  });
});

describe("cardText: Auslöser der Gegner und Sammelmarker", () => {
  const parse = (typeLine, oracleText) => parseCardText({ name: "Karte", typeLine, oracleText });

  it("Gegner wirkt Spontanzauber, ein Vampir stirbt, Marker auf alle Angreifer, ~ kann nicht neutralisiert werden", () => {
    expect(parse("Creature — X", "Whenever an opponent casts an instant or sorcery spell, draw a card.").triggers[0]).toMatchObject({ event: "castKind", scope: { owner: "opp" } });
    expect(parse("Creature — X", "Whenever a Vampire you control dies, you gain 2 life.").triggers[0]).toMatchObject({ event: "creatureDies", scope: { subtype: "vampire", another: false } });
    expect(parse("Creature — X", "Whenever ~ attacks, put a +1/+1 counter on each attacking creature you control.").triggers[0].effects[0]).toMatchObject({ type: "countersAll", attacking: true });
    expect(parse("Instant", "This spell can't be countered.\nDraw a card.").uncounterable).toBe(true);
  });
});

describe("cardText: Sagas, Marker-Arten und Einzeltexte", () => {
  const parse = (typeLine, oracleText) => parseCardText({ name: "Karte", typeLine, oracleText });

  it("Saga: Kapitel werden zu Auslösern mit Nummer, höchstes Kapitel = Opferpunkt", () => {
    const parsed = parse("Enchantment — Saga", "(As this Saga enters and after your draw step, add a lore counter. Sacrifice after III.)\nI — Aerospark — Draw a card.\nII, III — You gain 2 life.");
    expect(parsed.saga).toEqual({ max: 3 });
    expect(parsed.triggers.map(trigger => [trigger.event, trigger.chapter])).toEqual([["chapter", 1], ["chapter", 2], ["chapter", 3]]);
    expect(parsed.notes).toEqual([]);
  });

  it("Schildmarker, Betäubungsmarker, alle Friedhöfe exilieren, „you and target opponent each draw“", () => {
    expect(parse("Sorcery", "Put a stun counter on target creature.").spell.effects[0]).toMatchObject({ type: "counters", kind: "stun" });
    expect(parse("Sorcery", "Put a shield counter on target creature.").spell.effects[0]).toMatchObject({ kind: "shield" });
    expect(parse("Sorcery", "Exile all graveyards.").spell.effects).toEqual([{ type: "exileAllGraveyards" }]);
    expect(parse("Sorcery", "You and target opponent each draw three cards.").spell.effects).toHaveLength(2);
  });
});

describe("cardText: Marker-Paket, Hideaway, Storm, Support, Madness, modale Auslöser", () => {
  const parse = (typeLine, oracleText) => parseCardText({ name: "Karte", typeLine, oracleText });

  it("Marker: verschieben, „put counters on a creature“, Bonus beim Eintritt, Filter nach Markern", () => {
    expect(parse("Sorcery", "Move a counter from target creature you control onto a second target creature you control.").spell.effects[0]).toMatchObject({ type: "moveCounter", from: 0, to: 1 });
    expect(parse("Creature — X", "Whenever you put one or more counters on a creature, draw a card.").triggers[0].event).toBe("countersPut");
    expect(parse("Creature — X", "Whenever a creature you control with a +1/+1 counter on it deals combat damage to a player, draw a card.").triggers[0]).toMatchObject({ event: "creatureDealsCombatDamage", scope: { counter: "+1/+1" } });
    expect(parse("Creature — X", "Each other nontoken creature you control enters with an additional +1/+1 counter on it.").etbBonus).toEqual({ kind: "+1/+1", nontoken: true });
  });

  it("Hideaway, Storm, Support, Madness, Job select", () => {
    const land = parse("Land", "Hideaway 4\n{G}, {T}: You may play the exiled card without paying its mana cost if creatures you control have total power 10 or greater.");
    expect(land.triggers[0].effects[0]).toMatchObject({ type: "hideaway", n: 4 });
    expect(land.activated[0].effects[0]).toMatchObject({ type: "playHidden", cond: { kind: "totalPower", n: 10 } });
    expect(parse("Sorcery", "Draw a card.\nStorm").storm).toBe(true);
    expect(parse("Creature — X", "Support 2").triggers[0].effects).toHaveLength(2);
    expect(parse("Creature — X", "Madness {1}{R}").madness).toEqual({ cost: "{1}{R}", life: 0 });
    expect(parse("Artifact — Equipment", "Job select").triggers[0].effects[0].type).toBe("jobSelect");
  });

  it("Modaler Auslöser: „When ~ enters, choose one —“ mit Aufzählung", () => {
    const parsed = parse("Creature — X", "When ~ enters, choose one —\n• Draw a card.\n• You gain 3 life.");
    expect(parsed.triggers[0]).toMatchObject({ event: "etb" });
    expect(parsed.triggers[0].modes).toHaveLength(2);
    expect(parsed.notes).toEqual([]);
  });
});

describe("cardText: Star-Trek- und Final-Fantasy-Paket", () => {
  const parse = (typeLine, oracleText) => parseCardText({ name: "Karte", typeLine, oracleText });

  it("Typ-Dauereffekte, verliehene Auslöser, Evasion, Unearth, Affinity für Typen", () => {
    expect(parse("Creature — X", "Klingons and Warriors you control have vigilance.").statics[0]).toMatchObject({ anyOf: ["klingon", "warrior"], grants: ["vigilance"] });
    expect(parse("Artifact", "Historic creatures you control have flying.").statics[0]).toMatchObject({ anyOf: ["artifact", "legendary"] });
    expect(parse("Artifact", "Artifact creatures you control have \"Whenever this creature deals combat damage to a player, draw a card.\"").grantedTriggers[0]).toMatchObject({ what: "artifact", trigger: { event: "dealsCombatDamage" } });
    expect(parse("Creature — X", "~ can't be blocked by creatures with power 2 or less.").blockMinPower).toBe(3);
    expect(parse("Creature — X", "Unearth {3}{B}").activated[0]).toMatchObject({ zone: "graveyard", effects: [{ type: "unearth" }] });
    expect(parse("Creature — X", "Affinity for Vulcans").costReduction).toEqual({ amount: 1, per: "vulcan", mine: true });
  });

  it("Einzeltexte der Decks", () => {
    expect(parse("Instant", "Counter target noncreature spell. Its controller creates two Treasure tokens.").spell.effects[1]).toMatchObject({ type: "namedToken", n: 2, forTargetController: 0 });
    expect(parse("Sorcery", "Destroy target artifact, target creature, target enchantment, and target land.").spell.specs).toHaveLength(4);
    expect(parse("Sorcery", "Destroy all creatures with no counters on them.").spell.effects[0]).toMatchObject({ noCounters: true });
    expect(parse("Sorcery", "Each player shuffles their hand and graveyard into their library, then draws seven cards.").spell.effects[0]).toEqual({ type: "wheel", n: 7 });
    expect(parse("Creature — X", "When ~ enters, destroy up to one target artifact or enchantment.").triggers[0].specs[0]).toMatchObject({ optional: true });
    expect(parse("Artifact", "At the beginning of each player's draw step, if ~ is untapped, that player draws an additional card.").triggers[0]).toMatchObject({ event: "drawStep", effects: [{ type: "ifCond", cond: { kind: "selfUntapped" } }] });
    expect(parse("Instant", "You gain 2 life, draw two cards, then discard two cards.").spell.effects.map(effect => effect.type)).toEqual(["life", "draw", "discard"]);
  });
});

describe("cardText: Star Trek/FF Runde 2", () => {
  const parse = (typeLine, oracleText) => parseCardText({ name: "Karte", typeLine, oracleText });

  it("Aktivierte Fähigkeit mit Modi wird in einzelne Fähigkeiten geteilt; Reanimation mit Filter", () => {
    const parsed = parse("Artifact", "{1}{W}, {T}, Exile ~: Choose one —\n• Return target creature card with mana value 4 or less from your graveyard to the battlefield tapped.\n• Exile target Skeleton, Spirit, or Zombie.");
    expect(parsed.activated).toHaveLength(2);
    expect(parsed.activated[0]).toMatchObject({ cost: { exileSelf: true }, effects: [{ type: "reanimate", tapped: true }], specs: [{ kind: "gyCreature", mvMax: 4 }] });
    expect(parsed.activated[1].specs[0]).toMatchObject({ subtypes: ["skeleton", "spirit", "zombie"] });
  });

  it("Kosten: Marker von beliebigem Permanent, Artefaktkreatur opfern, Karte aus der Hand abwerfen", () => {
    expect(parse("Creature — X", "{T}, Remove a counter from a nonland permanent you control: Draw a card.").activated[0].cost.extra[0]).toMatchObject({ kind: "removeAnyCounter", nonland: true });
    expect(parse("Creature — X", "{1}, Sacrifice an artifact creature: Draw a card.").activated[0].cost.extra[0]).toMatchObject({ kind: "sacrifice", artifactCreature: true });
    expect(parse("Creature — X", "{W}{B}, Discard this card: It deals 2 damage to target creature. You gain 2 life.").activated[0]).toMatchObject({ zone: "hand", cost: { discardSelf: true }, effects: [{ type: "damage" }, { type: "life" }] });
  });

  it("Auslöser und Einzeltexte", () => {
    expect(parse("Creature — X", "Whenever an Equipment you control enters, create a 2/2 red Rebel creature token.").triggers[0]).toMatchObject({ event: "permanentEnters", scope: { permType: "equipment" } });
    expect(parse("Creature — X", "Whenever another Klingon or Warrior you control enters, ~ deals 1 damage to each opponent.").triggers[0].scope).toMatchObject({ anyOf: ["klingon", "warrior"], another: true });
    expect(parse("Creature — X", "Klingon spells and Warrior spells you cast cost {1} less to cast.").costMod).toMatchObject({ anyOf: ["klingon", "warrior"] });
    expect(parse("Artifact", "~ enters with two charge counters on it.").entersWithCounters).toEqual({ n: 2, kind: "charge" });
    expect(parse("Sorcery", "Exile up to two target creatures.").spell.specs).toHaveLength(2);
    expect(parse("Creature — X", "When ~ enters, support 2.").triggers[0].effects).toHaveLength(2);
    expect(parse("Sorcery", "Look at the top seven cards of your library. Put two of them into your hand and the rest on the bottom of your library in any order.").spell.unparsed).toEqual([]);
    expect(parse("Creature — X", "When ~ enters, you may discard your hand. If you do, draw a card for each card discarded this way.").triggers[0].unparsed).toEqual([]);
  });
});

describe("cardText: Star Trek/FF Runde 3", () => {
  const parse = (typeLine, oracleText) => parseCardText({ name: "Karte", typeLine, oracleText });

  it("Kommandant/Angriff-Auslöser, Marker-Kosten, Eintritts-Marker, Token-Anthem", () => {
    expect(parse("Artifact", "Whenever your commander enters or attacks, put a page counter on ~.").triggers.map(t => [t.event, t.scope.commander])).toEqual([["creatureEnters", true], ["creatureAttacks", true]]);
    expect(parse("Creature — X", "Whenever a creature you control attacks, you gain 1 life.").triggers[0].event).toBe("creatureAttacks");
    expect(parse("Artifact", "{T}, Remove a counter from ~: Draw a card.").activated[0].cost.extra[0]).toMatchObject({ kind: "removeCounter", counter: "any" });
    expect(parse("Artifact", "~ enters with a page counter on it.").entersWithCounters).toEqual({ n: 1, kind: "page" });
    expect(parse("Creature — X", "Creature tokens you control get +1/+1.").statics[0]).toMatchObject({ tokenOnly: true, p: 1, th: 1 });
    expect(parse("Artifact Creature — Golem", "~'s power is equal to the number of artifacts you control.").dynamicPT).toMatchObject({ per: "artifact you control", powerOnly: true });
  });

  it("Spruchtexte: Drachen zerstören, Syphon Mind, Satyr Wayfinder, „for each attacking creature“", () => {
    expect(parse("Sorcery", "Destroy all non-Dragon creatures.").spell.effects[0]).toMatchObject({ type: "destroyAll", nonSubtype: "dragon" });
    expect(parse("Sorcery", "Each other player discards a card. You draw a card for each card discarded this way.").spell.unparsed).toEqual([]);
    expect(parse("Creature — X", "When ~ enters, reveal the top four cards of your library. You may put a land card from among them into your hand. Put the rest into your graveyard.").triggers[0].unparsed).toEqual([]);
    expect(parse("Instant", "Draw a card for each attacking creature.").spell.effects[0]).toMatchObject({ per: "attacking creature" });
  });
});

describe("cardText: Kurznamen legendärer Karten und weitere Satzformen", () => {
  it("„Loran“ steht für „Loran of the Third Path“, „Lieutenant Sulu“ für „Lieutenant Hikaru Sulu“", () => {
    const loran = parseCardText({ name: "Loran of the Third Path", typeLine: "Legendary Creature — Human Artificer", oracleText: "When Loran enters, destroy up to one target artifact or enchantment." });
    expect(loran.triggers[0]).toMatchObject({ event: "etb", effects: [{ type: "destroy" }] });
    const sulu = parseCardText({ name: "Lieutenant Hikaru Sulu", typeLine: "Legendary Creature — Human Soldier", oracleText: "Whenever Lieutenant Sulu becomes tapped, he explores." });
    expect(sulu.triggers[0].event).toBe("becomesTapped");
    // nicht legendär: keine Kurzform
    const plain = parseCardText({ name: "Goblin Guide", typeLine: "Creature — Goblin", oracleText: "Whenever a Goblin you control attacks, draw a card." });
    expect(plain.triggers[0]?.event).not.toBe("attacks");
  });

  it("„Then …“, „those creatures get …“, „you may sacrifice it“", () => {
    const parse = (typeLine, oracleText) => parseCardText({ name: "Karte", typeLine, oracleText });
    expect(parse("Creature — X", "When ~ enters, draw a card. Then put a +1/+1 counter on ~ for each creature you control.").triggers[0].unparsed).toEqual([]);
    expect(parse("Creature — X", "Whenever you attack with three or more creatures, those creatures get +1/+1 until end of turn.").triggers[0].effects[0]).toMatchObject({ type: "pumpAll", attackingOnly: true });
    expect(parse("Artifact", "At the beginning of your end step, you may sacrifice it.").triggers[0].effects[0]).toMatchObject({ type: "may" });
  });
});

describe("cardText: Fokus-Paket I", () => {
  const parse = (typeLine, oracleText) => parseCardText({ name: "Karte", typeLine, oracleText });
  it("Kicker, Fähigkeiten neutralisieren, Archfiend, Anger, Archiv", () => {
    const rite = parse("Sorcery", "Kicker {5} (You may pay an additional {5} as you cast this spell.)\nCreate a token that's a copy of target creature. If this spell was kicked, create five of those tokens instead.");
    expect(rite.kicker).toBe("{5}");
    expect(rite.spell.effects[0]).toMatchObject({ type: "ifCond", cond: { kind: "kicked" }, effects: [{ type: "copyOf", n: 5 }] });
    expect(rite.spell.unparsed).toEqual([]);
    const champ = parse("Creature — Klingon Warrior", "Kicker {2} (You may pay an additional {2} as you cast this spell.)\nDeathtouch\nWhen this creature enters, if it was kicked, other creatures you control gain deathtouch until end of turn.");
    expect(champ.kicker).toBe("{2}");
    expect(champ.triggers[0].unparsed).toEqual([]);
    expect(parse("Instant", "Counter target spell, activated ability, or triggered ability. (Mana abilities can't be targeted.)").spell.specs[0].kind).toBe("spellOrAbility");
    expect(parse("Creature — Demon", "Flying\nAt the beginning of each opponent's end step, that player chooses up to two creatures they control, then sacrifices the rest.").triggers[0].effects[0]).toMatchObject({ type: "keepN", n: 2 });
    expect(parse("Creature — Incarnation", "Haste\nAs long as this card is in your graveyard and you control a Mountain, creatures you control have haste.").gyStatic).toMatchObject({ grants: ["haste"] });
    expect(parse("Legendary Artifact", "If you would draw a card except the first one you draw in each of your draw steps, draw two cards instead.").drawDouble).toBe(true);
    expect(parse("Sorcery", "Exile target nonland permanent an opponent controls and all tokens that player controls with the same name as that permanent.").spell.effects.map(e => e.type)).toEqual(["exile", "exileSameNameTokens"]);
  });
});

