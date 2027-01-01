import { describe, expect, it, vi } from "vitest";
import { gapsOf } from "./automationGaps.js";
import { colorsSpent, emptyPool, planPayment } from "./manaPayment.js";
import { newGame } from "./testkit.js";

const BEAR = { name: "Bär", type: "Creature — Bear", cost: "{1}{G}", power: 2, toughness: 2 };
const RELIC = { name: "Relikt", type: "Artifact", cost: "{1}", mv: 1 };
const spell = (text, extra = {}) => ({ name: "Zauber", type: "Instant", cost: "", mv: 0, text, ...extra });
const land = (name, text, type = "Land") => ({ name, type, text });
const inPhase = phase => game => game.turn.phase === phase && game.stack.length === 0 && !game.choice;
const named = (kit, uid, name) => kit.game.players[uid].battlefield.filter(id => kit.def(id).name === name);
const activate = (kit, id, extra = {}, answers = []) => {
  const result = kit.act("u0", { type: "activate", id, index: 0, targets: [], ...extra });
  if (!result.ok) throw new Error(result.error);
  kit.settle(answers);
};

describe("Mana: vollständige Fähigkeiten", () => {
  it("Schmerzland: farbloses Mana ist umsonst, farbiges kostet 1 Leben", () => {
    const kit = newGame([land("Schmiede", "{T}: Add {C}.\n{T}: Add {R} or {W}. This land deals 1 damage to you."), { name: "Rot", type: "Artifact", cost: "{R}", mv: 1 }, RELIC]);
    const [a, b] = [kit.put("u0", "Schmiede"), kit.put("u0", "Schmiede")];
    kit.cast(kit.put("u0", "Relikt", "hand"));
    expect(kit.me.life).toBe(20);
    kit.cast(kit.put("u0", "Rot", "hand"));
    expect(kit.me.life).toBe(19);
    expect([a, b].every(id => kit.card(id).tapped)).toBe(true);
  });

  it("„für jede Kreatur“: Menge zählt beim Bezahlen, ohne Kreatur kein Mana", () => {
    const kit = newGame([BEAR, land("Wiege", "{T}: Add {G} for each creature you control."), { name: "Groß", type: "Creature — Beast", cost: "{2}{G}", power: 4, toughness: 4 }]);
    const cradle = kit.put("u0", "Wiege");
    const big = kit.put("u0", "Groß", "hand");
    expect(kit.act("u0", { type: "cast", id: big, targets: [] }).ok).toBe(false);
    for (let i = 0; i < 3; i += 1) kit.put("u0", "Bär");
    kit.cast(big);
    expect(kit.me.battlefield).toContain(big);
    expect(kit.card(cradle).tapped).toBe(true);
  });

  it("„drei Mana einer Farbe“: nie gemischt, aber jede Farbe wählbar", () => {
    const lotus = { id: "l", alts: ["W", "U", "B", "R", "G"].map(color => ({ units: Array(3).fill([color]) })) };
    const plan = manaCost => planPayment({ manaCost, pool: emptyPool(), sources: [lotus] });
    expect(plan("{U}{U}{U}").ok).toBe(true);
    expect(plan("{2}{G}").ok).toBe(true);
    expect(plan("{U}{R}").ok).toBe(false);
    expect(plan("{4}").ok).toBe(false);
    expect(colorsSpent(plan("{3}").spent)).toBe(1);
  });

  it("Beschränktes Mana: nur für Kreaturenzauber, von Hand nicht in den Pool", () => {
    const kit = newGame([BEAR, RELIC, land("Bau", "{T}: Add one mana of any color. Spend this mana only to cast a creature spell.")]);
    const [den] = [kit.put("u0", "Bau"), kit.put("u0", "Bau")];
    expect(kit.act("u0", { type: "cast", id: kit.put("u0", "Relikt", "hand"), targets: [] }).ok).toBe(false);
    expect(kit.act("u0", { type: "tapMana", id: den, color: "G" }).ok).toBe(false);
    const bear = kit.put("u0", "Bär", "hand");
    kit.cast(bear);
    expect(kit.me.battlefield).toContain(bear);
  });

  it("Bloom Tender: je Farbe deiner Permanents ein Mana; Zusätze, die niemand versteht, gelten als Lücke", () => {
    const kit = newGame([BEAR, { name: "Rotling", type: "Creature — Goblin", cost: "{R}", power: 1, toughness: 1 }, { name: "Blüte", type: "Creature — Elf", cost: "{1}{G}", power: 1, toughness: 1, text: "{T}: For each color among permanents you control, add one mana of that color." }]);
    const tender = kit.put("u0", "Blüte");
    kit.put("u0", "Rotling");
    expect(kit.act("u0", { type: "tapMana", id: tender }).ok || kit.act("u0", { type: "tapMana", id: tender, color: "R" }).ok).toBe(true);
    expect([kit.me.pool.R, kit.me.pool.G]).toEqual([1, 1]);
    expect(gapsOf({ name: "Pfad", type: "Land", text: "{T}: Add {G}. When that mana is spent to cast a creature spell, it gains banding." }).length).toBe(1);
  });

  it("Urborg: jedes Land gibt auch schwarzes Mana und zählt als Sumpf (Cabal Coffers)", () => {
    const kit = newGame([land("Urborg", "Each land is a Swamp in addition to its other land types.", "Legendary Land"), land("Kasse", "{2}, {T}: Add {B} for each Swamp you control."), { name: "Schwarz", type: "Artifact", cost: "{B}", mv: 1 }]);
    const [forest] = kit.lands("u0", 3);
    expect(kit.def(forest).typeLine).toBe("Basic Land — Forest");
    const urborg = kit.put("u0", "Urborg");
    expect(kit.def(forest).typeLine).toContain("Swamp");
    activate(kit, kit.put("u0", "Kasse"));
    expect(kit.me.pool.B).toBe(5);
    kit.cast(kit.put("u0", "Schwarz", "hand"));
    kit.me.battlefield.splice(kit.me.battlefield.indexOf(urborg), 1);
    kit.me.graveyard.push(urborg);
    expect(kit.def(forest).typeLine).toBe("Basic Land — Forest");
  });

  it("Blood Moon: Nichtstandardländer sind nur noch Gebirge", () => {
    const kit = newGame([land("Tempel", "{T}: Add {C}{C}."), { name: "Mond", type: "Enchantment", text: "Nonbasic lands are Mountains." }]);
    const temple = kit.put("u0", "Tempel");
    kit.put("u1", "Mond");
    kit.act("u0", { type: "tapMana", id: temple });
    expect([kit.me.pool.C, kit.me.pool.R]).toEqual([0, 1]);
  });

  it("Wild Growth: das verzauberte Land gibt ein zusätzliches Mana", () => {
    const kit = newGame([BEAR, { name: "Wuchs", type: "Enchantment — Aura", cost: "{G}", mv: 1, text: "Enchant land\nWhenever enchanted land is tapped for mana, its controller adds an additional {G}." }]);
    const [forest, other] = kit.lands("u0", 2);
    kit.cast(kit.put("u0", "Wuchs", "hand"), { targets: [forest], tap: [other] });
    const bear = kit.put("u0", "Bär", "hand");
    kit.cast(bear);
    expect(kit.me.battlefield).toContain(bear);
  });
});

describe("Zauber: Ziele, Suchen, Kosten", () => {
  it("„draws two cards and loses 2 life“ trifft den Zielspieler, nicht dich", () => {
    const kit = newGame([spell("Target player draws two cards and loses 2 life.")]);
    kit.cast(kit.put("u0", "Zauber", "hand"), { targets: ["u1"] });
    expect([kit.me.life, kit.foe.life, kit.foe.hand.length]).toEqual([20, 18, 2]);
  });

  it("Zauberziele nach Farbe, Typ und Manawert", () => {
    const kit = newGame([BEAR, { name: "Blau", type: "Sorcery", cost: "{U}", mv: 1, text: "Draw a card." }, spell("Counter target blue spell.", { name: "Rotschlag" }), spell("Counter target creature or artifact spell.", { name: "Kreaturenbann" })]);
    const stackSpell = kit.put("u1", "Blau", "hand");
    kit.game.stack.push({ sid: "s-test", kind: "spell", controller: "u1", cardId: stackSpell, x: 0, targets: [] });
    kit.foe.hand.splice(0);
    kit.game.priority = "u0";
    expect(kit.act("u0", { type: "cast", id: kit.put("u0", "Kreaturenbann", "hand"), targets: ["s-test"] }).ok).toBe(false);
    kit.cast(kit.put("u0", "Rotschlag", "hand"), { targets: ["s-test"] });
    expect(kit.foe.graveyard).toContain(stackSpell);
  });

  it("Suchen: oben auf die Bibliothek, mehrere in den Friedhof, Filter beachtet", () => {
    const kit = newGame([BEAR, RELIC, spell("Search your library for an artifact or enchantment card, reveal it, then shuffle and put that card on top.", { name: "Lehrer" }), spell("Search your library for up to three creature cards, put them into your graveyard, then shuffle.", { name: "Grab" })]);
    let relic;
    kit.cast(kit.put("u0", "Lehrer", "hand"), {}, [choice => (expect(choice.options.every(id => kit.def(id).types.artifact)).toBe(true), [(relic = choice.options[0])])]);
    expect(kit.me.library.at(-1)).toBe(relic);
    kit.cast(kit.put("u0", "Grab", "hand"), {}, [choice => (expect(choice.max).toBe(3), choice.options.slice(0, 3))]);
    expect(kit.me.graveyard.filter(id => kit.def(id).types.creature).length).toBe(3);
  });

  it("Zusatzkosten „Artefakt oder Kreatur“ und Werte der geopferten Kreatur", () => {
    const kit = newGame([BEAR, RELIC, spell("As an additional cost to cast this spell, sacrifice an artifact or creature.\nDraw two cards.", { name: "Handel" }), spell("As an additional cost to cast this spell, sacrifice a creature.\nAdd an amount of {B} equal to the sacrificed creature's mana value.", { name: "Opfer" })]);
    const [land1] = kit.lands("u0", 1);
    const [relic, bear] = [kit.put("u0", "Relikt"), kit.put("u0", "Bär")];
    const deal = kit.put("u0", "Handel", "hand");
    expect(kit.act("u0", { type: "cast", id: deal, targets: [], pay: [land1] }).ok).toBe(false);
    kit.cast(deal, { pay: [relic] });
    expect(kit.me.graveyard).toContain(relic);
    kit.cast(kit.put("u0", "Opfer", "hand"), { pay: [bear] });
    expect(kit.me.pool.B).toBe(2);
  });

  it("Pyroblast: neutralisiert und zerstört nur Blaues", () => {
    const kit = newGame([BEAR, { name: "Meerling", type: "Creature — Merfolk", cost: "{U}", power: 1, toughness: 1 }, spell("Choose one —\n• Counter target spell if it's blue.\n• Destroy target permanent if it's blue.")]);
    const [bear, fish] = [kit.put("u1", "Bär"), kit.put("u1", "Meerling")];
    kit.cast(kit.put("u0", "Zauber", "hand"), { mode: 1, targets: [bear] });
    kit.cast(kit.put("u0", "Zauber", "hand"), { mode: 1, targets: [fish] });
    expect(kit.foe.battlefield).toEqual([bear]);
  });

  it("Feat of Resistance: das Ziel bekommt den Schutz", () => {
    const kit = newGame([BEAR, spell("Put a +1/+1 counter on target creature you control. It gains protection from the color of your choice until end of turn.")]);
    const bear = kit.put("u0", "Bär");
    kit.cast(kit.put("u0", "Zauber", "hand"), { targets: [bear] }, [["color:R"]]);
    expect(kit.card(bear)).toMatchObject({ tempProt: ["R"], counters: { "+1/+1": 1 } });
  });

  it("Living Death und Aetherize", () => {
    const kit = newGame([BEAR, spell("Each player exiles all creature cards from their graveyard, then sacrifices all creatures they control, then puts all cards they exiled this way onto the battlefield.")]);
    const [alive, dead, foeDead] = [kit.put("u0", "Bär"), kit.put("u0", "Bär", "graveyard"), kit.put("u1", "Bär", "graveyard")];
    kit.cast(kit.put("u0", "Zauber", "hand"));
    expect(kit.me.battlefield).toEqual([dead]);
    expect(kit.me.graveyard).toContain(alive);
    expect(kit.foe.battlefield).toEqual([foeDead]);
    expect(kit.me.exile).toEqual([]);
  });

  it("Werte verdoppeln, Kampfbonus X samt Schlüsselwort", () => {
    const kit = newGame([BEAR, spell("Double the power and toughness of each creature you control until end of turn."), land("Schlucht", "{X}{G}, {T}: Target creature gets +X/+0 and gains trample until end of turn.")]);
    const bear = kit.put("u0", "Bär");
    kit.cast(kit.put("u0", "Zauber", "hand"));
    expect(kit.power(bear)).toBe(4);
    kit.lands("u0", 3);
    activate(kit, kit.put("u0", "Schlucht"), { targets: [bear], x: 2 });
    expect(kit.power(bear)).toBe(6);
    expect(kit.card(bear).tk).toContain("trample");
  });
});

describe("X: nie stillschweigend 0", () => {
  it("Aktivierung bezahlt X und reicht es weiter; das X beim Wirken gilt auch für „When ~ enters“", () => {
    const kit = newGame([land("Kammer", "{X}{X}, {T}, Sacrifice this land: Create X Treasure tokens."), { name: "Gadwick", type: "Creature — Wizard", cost: "{X}{G}", power: 3, toughness: 3, text: "When Gadwick enters, draw X cards." }]);
    const lands = kit.lands("u0", 4);
    const vault = kit.put("u0", "Kammer");
    expect(kit.act("u0", { type: "activate", id: vault, index: 0, targets: [], x: 3 }).ok).toBe(false);
    activate(kit, vault, { x: 2 });
    expect(named(kit, "u0", "Treasure").length).toBe(2);
    expect(lands.every(id => kit.card(id).tapped)).toBe(true);
    lands.forEach(id => (kit.card(id).tapped = false));
    kit.cast(kit.put("u0", "Gadwick", "hand"), { x: 3 });
    expect(kit.me.hand.length).toBe(3);
  });

  it("„where X is …“, das niemand versteht, gilt als Lücke; Folgesätze erben eine bekannte Menge", () => {
    const gaps = text => gapsOf({ name: "Zauber", type: "Sorcery", text }).length;
    expect(gaps("Create X 1/1 white Pegasus creature tokens with flying, where X is the number of letters in your name.")).toBe(1);
    expect(gaps("Create X 1/1 white Pegasus creature tokens with flying, where X is your life total.")).toBe(0);
    const kit = newGame([BEAR, spell("Draw X cards, where X is the number of creatures you control. You lose X life.")]);
    for (let i = 0; i < 3; i += 1) kit.put("u0", "Bär");
    kit.cast(kit.put("u0", "Zauber", "hand"));
    expect([kit.me.hand.length, kit.me.life]).toEqual([3, 17]);
  });
});

describe("Neue Mengenangaben", () => {
  const count = (kit, quantity) => {
    const before = kit.foe.life;
    kit.cast(kit.put("u0", drain(quantity).name, "hand"));
    return before - kit.foe.life;
  };
  const drain = quantity => ({ name: `Entzug ${quantity.replace(/\W/g, "")}`, type: "Sorcery", cost: "", mv: 0, text: `Each opponent loses X life, where X is ${quantity}.` });
  it("Landtypen, Gruppe, Gesamtstärke, Friedhöfe, halbe Lebenspunkte, verstorbene Kreaturen", () => {
    const list = ["the number of basic land types among lands you control", "the number of creatures in your party", "the total power of creatures you control", "the number of creature cards in all graveyards", "the number of card types among cards in your graveyard", "half your life total, rounded up", "the number of creatures that died this turn", "the amount of life you gained this turn"];
    const [domain, party, power, graves, types, half, died, gained] = list;
    const kit = newGame([BEAR, { name: "Schurkenmagier", type: "Creature — Human Rogue Wizard", power: 1, toughness: 1 }, { name: "Schurke", type: "Creature — Human Rogue", power: 1, toughness: 1 }, spell("Destroy target creature. You gain 2 life."), ...list.map(drain)]);
    kit.game.players.u1.life = 200;
    kit.lands("u0", 2);
    const [first] = [kit.put("u0", "Schurkenmagier"), kit.put("u0", "Schurkenmagier"), kit.put("u0", "Schurke"), kit.put("u0", "Schurke")];
    expect(count(kit, domain)).toBe(1);
    expect(count(kit, party)).toBe(2);
    expect(count(kit, power)).toBe(4);
    expect(count(kit, died)).toBe(0);
    kit.put("u1", "Bär", "graveyard");
    kit.cast(kit.put("u0", "Zauber", "hand"), { targets: [first] });
    expect(count(kit, graves)).toBe(2);
    expect(count(kit, types)).toBe(3); // Kreatur, Hexerei, Spontanzauber
    expect(count(kit, half)).toBe(11);
    expect(count(kit, died)).toBe(1);
    expect(count(kit, gained)).toBe(2);
  });
});

describe("Auslöser und verzögerte Effekte", () => {
  it("Arcane Denial: beide ziehen erst in der nächsten Versorgung", () => {
    const kit = newGame([BEAR, spell("Counter target spell. Its controller may draw up to two cards at the beginning of the next turn's upkeep.\nYou draw a card at the beginning of the next turn's upkeep.")]);
    const bear = kit.put("u1", "Bär", "hand");
    kit.foe.hand.splice(0);
    kit.game.stack.push({ sid: "s-test", kind: "spell", controller: "u1", cardId: bear, x: 0, targets: [] });
    kit.cast(kit.put("u0", "Zauber", "hand"), { targets: ["s-test"] });
    expect([kit.me.hand.length, kit.foe.hand.length]).toEqual([0, 0]);
    kit.until(game => game.turn.number === 2 && inPhase("main1")(game), [["2"]]);
    expect([kit.me.hand.length, kit.foe.hand.length]).toEqual([1, 3]); // u1 zieht zusätzlich im Ziehschritt
  });

  it("Pact of Negation: ohne Bezahlung ist die Partie verloren", () => {
    const pact = spell("Draw a card. At the beginning of your next upkeep, pay {3}{U}{U}. If you don't, you lose the game.");
    const kit = newGame([pact]);
    kit.cast(kit.put("u0", "Zauber", "hand"));
    kit.until(game => game.turn.number === 2 && inPhase("main1")(game));
    expect(kit.me.eliminated).toBeFalsy();
    kit.until(game => game.players.u0.eliminated, [["no"], ["no"]]);
  });

  it("Zweiter Zauber eines Spielers, Spielstein erzeugt oder geopfert", () => {
    const kit = newGame([spell("Create a Treasure token.", { count: 6 }), { name: "Lotho", type: "Creature — Halfling", power: 2, toughness: 1, text: "Whenever a player casts their second spell each turn, you gain 5 life." }, { name: "Fledermaus", type: "Creature — Bat", power: 2, toughness: 4, text: "Whenever you create or sacrifice a token, each opponent loses 1 life." }, RELIC]);
    kit.put("u0", "Lotho");
    kit.put("u0", "Fledermaus");
    kit.cast(kit.put("u0", "Zauber", "hand"));
    expect([kit.me.life, kit.foe.life]).toEqual([20, 19]);
    kit.cast(kit.put("u0", "Relikt", "hand")); // bezahlt mit dem Schatz
    expect([kit.me.life, kit.foe.life]).toEqual([25, 18]);
    kit.cast(kit.put("u0", "Zauber", "hand"));
    expect([kit.me.life, kit.foe.life]).toEqual([25, 17]);
  });

  it("„noncreature or Dragon spell“: beides löst aus, eine andere Kreatur nicht", () => {
    const kit = newGame([RELIC, { ...BEAR, cost: "", mv: 0 }, { name: "Drache", type: "Creature — Dragon", cost: "", mv: 0, power: 4, toughness: 4 }, { name: "Welpe", type: "Creature — Dragon", power: 1, toughness: 1, text: "Whenever you cast a noncreature or Dragon spell, this creature deals 1 damage to each opponent." }]);
    kit.put("u0", "Welpe");
    kit.lands("u0", 1);
    for (const [name, life] of [["Bär", 20], ["Drache", 19], ["Relikt", 18]]) {
      kit.cast(kit.put("u0", name, "hand"));
      expect(kit.foe.life).toBe(life);
    }
  });

  it("Vito: der Gegner verliert so viel Leben, wie du bekommst", () => {
    const kit = newGame([spell("You gain 3 life."), { name: "Vito", type: "Creature — Vampire", power: 1, toughness: 3, text: "Whenever you gain life, target opponent loses that much life." }]);
    kit.put("u0", "Vito");
    kit.cast(kit.put("u0", "Zauber", "hand"), {}, [["u1"]]);
    expect([kit.me.life, kit.foe.life]).toEqual([23, 17]);
  });

  it("Panharmonicon verdoppelt nur Auslöser durch Artefakte und Kreaturen", () => {
    const kit = newGame([{ name: "Panharmonicon", type: "Artifact", text: "If an artifact or creature entering causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time." }, { name: "Gast", type: "Creature — Spirit", cost: "", mv: 0, power: 1, toughness: 1, text: "When this creature enters, you gain 2 life." }, { name: "Schrein", type: "Enchantment", cost: "", mv: 0, text: "When this enchantment enters, you gain 1 life." }]);
    kit.put("u0", "Panharmonicon");
    kit.cast(kit.put("u0", "Gast", "hand"));
    expect(kit.me.life).toBe(24);
    kit.cast(kit.put("u0", "Schrein", "hand"));
    expect(kit.me.life).toBe(25);
  });

  it("Black Market Connections: ein bis drei Modi", () => {
    const kit = newGame([{ name: "Markt", type: "Enchantment", text: "At the beginning of your first main phase, choose one or more —\n• Sell Contraband — Create a Treasure token. You lose 1 life.\n• Buy Information — Draw a card. You lose 2 life.\n• Hire a Mercenary — Create a 3/2 colorless Shapeshifter creature token with changeling. You lose 3 life." }]);
    kit.put("u0", "Markt");
    kit.until(game => game.turn.number === 3 && inPhase("main1")(game), [choice => (expect([choice.min, choice.max]).toEqual([1, 3]), ["0", "2"])]);
    expect(kit.me.life).toBe(16);
    expect([named(kit, "u0", "Treasure").length, named(kit, "u0", "Shapeshifter").length]).toEqual([1, 1]);
  });

  it("Aktivierungsgrenzen: einmal je Zug, nur im eigenen Zug", () => {
    const kit = newGame([{ name: "Quelle", type: "Artifact", text: "{0}: You gain 1 life. Activate only once each turn." }, { name: "Uhr", type: "Artifact", text: "{0}: You gain 1 life. Activate only during your turn." }]);
    const [well, clock] = [kit.put("u0", "Quelle"), kit.put("u0", "Uhr")];
    activate(kit, well);
    expect(kit.act("u0", { type: "activate", id: well, index: 0, targets: [] }).ok).toBe(false);
    activate(kit, clock);
    activate(kit, clock);
    expect(kit.me.life).toBe(23);
    kit.until(game => game.turn.number === 2 && inPhase("main1")(game));
    kit.game.priority = "u0";
    expect(kit.act("u0", { type: "activate", id: clock, index: 0, targets: [] }).ok).toBe(false);
    activate(kit, well);
  });

  it("Spells can't be countered, zwei zusätzliche Länder, Gamble", () => {
    const kit = newGame([{ name: "Siegel", type: "Enchantment", text: "Spells you control can't be countered.\nYou may play two additional lands on each of your turns." }, spell("Search your library for a card, put that card into your hand, discard a card at random, then shuffle.", { name: "Wette" })]);
    kit.put("u0", "Siegel");
    for (let i = 0; i < 3; i += 1) expect(kit.act("u0", { type: "playLand", id: kit.put("u0", "Forest", "hand") }).ok).toBe(true);
    expect(kit.act("u0", { type: "playLand", id: kit.put("u0", "Forest", "hand") }).ok).toBe(false);
    const random = vi.spyOn(Math, "random").mockReturnValue(0);
    kit.cast(kit.put("u0", "Wette", "hand"));
    random.mockRestore();
    expect(kit.me.hand.length).toBe(1);
    expect(kit.me.graveyard.length).toBe(2);
  });
});
