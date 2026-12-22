import { describe, expect, it } from "vitest";
import { colorsSpent } from "./manaPayment.js";
import { newGame } from "./testkit.js";

const BEAR = { name: "Bär", type: "Creature — Bear", cost: "{1}{G}", power: 2, toughness: 2 };
const GIANT = { name: "Riese", type: "Creature — Giant", cost: "{4}{G}", mv: 5, power: 5, toughness: 5 };
const RELIC = { name: "Relikt", type: "Artifact", cost: "{1}", mv: 1 };
const BLADE = { name: "Klinge", type: "Artifact — Equipment", cost: "{1}", text: "Equipped creature gets +1/+0.\nEquip {3}" };
const MOUNTAIN = { name: "Mountain", type: "Basic Land — Mountain" };
const instant = (text, extra = {}) => ({ name: "Zauber", type: "Instant", cost: "{G}", mv: 1, text, ...extra });

const stackTop = (kit, uid, ...names) =>
  names.map(name => {
    const id = kit.put(uid, name, "exile");
    kit.game.players[uid].exile.pop();
    return id;
  }).map(id => (kit.game.players[uid].library.push(id), id));
const activate = (kit, id, extra = {}, answers = [], index = 0) => {
  const result = kit.act("u0", { type: "activate", id, index, targets: [], ...extra });
  if (!result.ok) throw new Error(result.error);
  kit.settle(answers);
};
const named = (kit, uid, name) => kit.game.players[uid].battlefield.filter(id => kit.def(id).name === name);
const attackersReady = game => game.turn.phase === "attackers" && game.stack.length === 0 && !game.choice;
const inPhase = phase => game => game.turn.phase === phase && game.stack.length === 0 && !game.choice;

describe("Paket M: Bibliothek und Friedhof", () => {
  it("Sword of Kahless: Klingone oder Krieger kommt aufs Schlachtfeld, der Rest nach unten", () => {
    const kit = newGame([BEAR, { name: "Krieger", type: "Creature — Klingon Warrior", power: 3, toughness: 3 }, { name: "Schwert", type: "Artifact — Equipment", text: "Equipped creature gets +2/+2 and has \"Whenever this creature attacks, look at the top five cards of your library. You may put a Klingon or Warrior creature card from among them onto the battlefield. Put the rest on the bottom of your library in a random order.\"\nEquip {2}" }]);
    const bear = kit.put("u0", "Bär");
    kit.card(kit.put("u0", "Schwert")).attachedTo = bear;
    const [warrior] = stackTop(kit, "u0", "Krieger", "Forest", "Forest", "Bär", "Forest");
    expect(kit.power(bear)).toBe(4);
    kit.attack([bear]);
    kit.until(() => kit.me.battlefield.includes(warrior), [choice => (expect(choice.options).toEqual([warrior]), [warrior])]);
  });

  it("Captain Kirk: Standardland oder die Enterprise, auch aus dem Friedhof", () => {
    const kit = newGame([BEAR, { name: "Starship Enterprise", type: "Legendary Artifact — Spacecraft" }, { name: "Kirk", type: "Legendary Creature — Human", cost: "{G}", power: 3, toughness: 3, text: "Whenever Kirk enters or attacks, search your library and/or graveyard for a basic land card or a card named Starship Enterprise, reveal it, and put it into your hand. If you search your library this way, shuffle." }]);
    kit.lands("u0", 1);
    const ship = kit.put("u0", "Starship Enterprise", "graveyard");
    kit.cast(kit.put("u0", "Kirk", "hand"), {}, [choice => (expect(choice.options.some(id => kit.def(id).name === "Bär")).toBe(false), [ship])]);
    expect(kit.me.hand).toEqual([ship]);
  });

  it("Rejoin the Fight: jeder Gegner wählt eine andere Kreatur", () => {
    const kit = newGame([BEAR, GIANT, { name: "Zauber", type: "Sorcery", cost: "{G}", text: "Mill three cards. Then starting with the next opponent in turn order, each opponent chooses a creature card in your graveyard that hasn't been chosen. Return each card chosen this way to the battlefield under your control." }], { players: 3 });
    kit.lands("u0", 1);
    const [bear, giant] = stackTop(kit, "u0", "Bär", "Riese", "Forest");
    const seen = [];
    kit.cast(kit.put("u0", "Zauber", "hand"), {}, [choice => (seen.push(choice.userId), [bear]), choice => (seen.push(choice.userId, ...choice.options), [giant])]);
    expect(seen).toEqual(["u1", "u2", giant]);
    expect(kit.me.battlefield).toEqual(expect.arrayContaining([bear, giant]));
  });

  it("Flayer of the Hatebound: löst nur bei Kreaturen aus dem eigenen Friedhof aus", () => {
    const kit = newGame([BEAR, { name: "Flayer", type: "Creature — Devil", power: 4, toughness: 2, text: "Whenever this creature or another creature enters from your graveyard, that creature deals damage equal to its power to any target." }, instant("Return target creature card from your graveyard to the battlefield.")]);
    kit.lands("u0", 3);
    kit.put("u0", "Flayer");
    kit.cast(kit.put("u0", "Bär", "hand"));
    expect(kit.foe.life).toBe(20);
    const bear = kit.put("u0", "Bär", "graveyard");
    kit.act("u0", { type: "note" });
    kit.cast(kit.put("u0", "Zauber", "hand"), { targets: [bear] }, [["u1"]]);
    expect(kit.me.battlefield).toContain(bear);
    expect(kit.foe.life).toBe(18);
  });

  it("Celes: ein Marker auf jede Kreatur, auch wenn zwei zugleich zurückkehren", () => {
    const kit = newGame([BEAR, { name: "Celes", type: "Creature — Human", power: 4, toughness: 4, text: "Whenever one or more other creatures you control enter, if one or more of them entered from a graveyard or was cast from a graveyard, put a +1/+1 counter on each creature you control." }, { name: "Zauber", type: "Sorcery", cost: "{G}", text: "Mill three cards. Then starting with the next opponent in turn order, each opponent chooses a creature card in your graveyard that hasn't been chosen. Return each card chosen this way to the battlefield under your control." }], { players: 3 });
    kit.lands("u0", 3);
    const celes = kit.put("u0", "Celes");
    kit.cast(kit.put("u0", "Bär", "hand"));
    expect(kit.power(celes)).toBe(4);
    const bears = [kit.put("u0", "Bär", "graveyard"), kit.put("u0", "Bär", "graveyard")];
    stackTop(kit, "u0", "Forest", "Forest", "Forest");
    kit.cast(kit.put("u0", "Zauber", "hand"));
    expect([celes, ...bears].map(kit.power)).toEqual([5, 3, 3]);
  });

  it("Unfinished Business: Kreatur samt Ausrüstung", () => {
    const kit = newGame([BEAR, BLADE, { name: "Zauber", type: "Sorcery", cost: "{G}", text: "Return target creature card from your graveyard to the battlefield, then return up to two target Aura and/or Equipment cards from your graveyard to the battlefield attached to that creature." }]);
    kit.lands("u0", 1);
    const [bear, blade] = [kit.put("u0", "Bär", "graveyard"), kit.put("u0", "Klinge", "graveyard")];
    kit.cast(kit.put("u0", "Zauber", "hand"), { targets: [bear, blade, ""] });
    expect(kit.card(blade).attachedTo).toBe(bear);
    expect(kit.power(bear)).toBe(3);
  });

  it("Espers to Magicite: gegnerische Friedhöfe ins Exil, Kopie als reines Artefakt", () => {
    const kit = newGame([BEAR, instant("Exile each opponent's graveyard. When you do, choose up to one target creature card exiled this way. Create a token that's a copy of that card, except it's an artifact and it loses all other card types.")]);
    kit.lands("u0", 1);
    const bear = kit.put("u1", "Bär", "graveyard");
    const mine = kit.put("u0", "Bär", "graveyard");
    kit.cast(kit.put("u0", "Zauber", "hand"));
    expect(kit.foe.exile).toEqual([bear]);
    expect(kit.me.graveyard).toContain(mine);
    const [token] = named(kit, "u0", "Bär");
    expect(kit.def(token).types).toMatchObject({ artifact: true, creature: false });
  });

  it("S.S. Botany Bay: exilierte eigene Kreaturen kehren bei Kampfschaden zurück", () => {
    const kit = newGame([BEAR, { name: "Botany Bay", type: "Legendary Artifact Creature — Spacecraft", power: 1, toughness: 4, text: "{T}: Each opponent exiles a card from their graveyard. You may exile a card from your graveyard.\nWhenever Botany Bay deals combat damage to a player, return each creature card you own exiled with it to the battlefield." }]);
    const ship = kit.put("u0", "Botany Bay");
    const [mine, theirs] = [kit.put("u0", "Bär", "graveyard"), kit.put("u1", "Bär", "graveyard")];
    const other = kit.put("u0", "Bär", "exile");
    activate(kit, ship, {}, [[theirs], [mine]]);
    expect([kit.foe.exile, kit.me.exile]).toEqual([[theirs], [other, mine]]);
    kit.card(ship).tapped = false;
    kit.attack([ship]);
    kit.until(inPhase("main2"));
    expect(kit.me.battlefield).toContain(mine);
    expect(kit.me.exile).toEqual([other]);
    expect(kit.foe.exile).toEqual([theirs]);
  });
});

describe("Paket M: Kampf und Schutz", () => {
  it("Merciful Mandate: enttappt und beendet den Kampf ohne Schaden", () => {
    const kit = newGame([BEAR, instant("Untap all creatures you control. If it's a combat phase, you may end the combat phase.")]);
    kit.lands("u0", 1);
    const bear = kit.put("u0", "Bär");
    const spell = kit.put("u0", "Zauber", "hand");
    kit.attack([bear]);
    kit.cast(spell);
    kit.until(inPhase("main2"));
    expect(kit.foe.life).toBe(20);
    expect(kit.card(bear).tapped).toBe(false);
  });

  it("Gatta and Luzzu: Schaden wird zu Markern", () => {
    const kit = newGame([BEAR, { name: "Gatta", type: "Creature — Human Soldier", cost: "{G}", power: 1, toughness: 1, text: "When Gatta enters, choose target creature you control. If damage would be dealt to that creature this turn, prevent that damage and put that many +1/+1 counters on it." }, instant("Zauber deals 3 damage to target creature.")]);
    kit.lands("u0", 2);
    const bear = kit.put("u0", "Bär");
    kit.cast(kit.put("u0", "Gatta", "hand"), {}, [[bear]]);
    kit.cast(kit.put("u0", "Zauber", "hand"), { targets: [bear] });
    expect(kit.card(bear)).toMatchObject({ damage: 0, counters: { "+1/+1": 3 } });
  });

  it("Right of Vengeance: der Angreifer stirbt, dafür ein Klingone mit Eile", () => {
    const kit = newGame([GIANT, instant("Until end of turn, whenever a creature deals combat damage to you, destroy that creature and create a 2/1 red Klingon Warrior creature token with haste.")]);
    kit.lands("u0", 1);
    const giant = kit.put("u1", "Riese");
    const spell = kit.put("u0", "Zauber", "hand");
    kit.until(game => game.turn.number === 2 && game.turn.phase === "attackers");
    kit.act("u1", { type: "declareAttackers", attackers: [{ id: giant, target: "u0" }] });
    expect(kit.game.combat.attackers.length).toBe(1);
    kit.until(game => game.priority === "u0" || game.combat?.phaseWaiting);
    kit.cast(spell);
    if (kit.game.combat.phaseWaiting) kit.act("u0", { type: "declareBlockers", blocks: [] });
    kit.until(() => kit.foe.graveyard.includes(giant));
    expect(kit.me.life).toBe(15);
    expect(named(kit, "u0", "Klingon Warrior").map(kit.power)).toEqual([2]);
  });

  it("Borg Incursion: zwei Borg und Schutz vor der gewählten Farbe bis zum Zugende", () => {
    const kit = newGame([BEAR, instant("Create two 1/1 colorless Borg artifact creature tokens, then artifact creatures you control gain protection from the color of your choice until end of turn."), { name: "Pfeil", type: "Instant", cost: "{G}", text: "Destroy target creature." }]);
    kit.lands("u0", 2);
    const bear = kit.put("u0", "Bär");
    kit.cast(kit.put("u0", "Zauber", "hand"), {}, [["color:G"]]);
    const borg = named(kit, "u0", "Borg");
    expect(borg.length).toBe(2);
    const arrow = kit.put("u0", "Pfeil", "hand");
    expect(kit.act("u0", { type: "cast", id: arrow, targets: [borg[0]] }).ok).toBe(false);
    expect(kit.act("u0", { type: "cast", id: arrow, targets: [bear] }).ok).toBe(true);
    kit.settle();
    kit.until(game => game.turn.number === 2);
    expect(kit.card(borg[0]).tempProt).toBeUndefined();
  });

  it("Estinien: zählt nur Gegner, die er selbst oder ein Drache getroffen hat", () => {
    const kit = newGame([BEAR, { name: "Drache", type: "Creature — Dragon", power: 2, toughness: 2 }, { name: "Estinien", type: "Creature — Elf Warrior", power: 3, toughness: 3, text: "At the beginning of your second main phase, you draw X cards and lose X life, where X is the number of your opponents who were dealt combat damage by Estinien or a Dragon this turn." }], { players: 4 });
    const [me, dragon, bear] = [kit.put("u0", "Estinien"), kit.put("u0", "Drache"), kit.put("u0", "Bär")];
    kit.until(attackersReady);
    kit.act("u0", { type: "declareAttackers", attackers: [{ id: me, target: "u1" }, { id: dragon, target: "u2" }, { id: bear, target: "u3" }] });
    kit.until(inPhase("main2"));
    expect(kit.me.hand.length).toBe(2);
    expect(kit.me.life).toBe(18);
  });

  it("Kang: beide aufgestachelt, solange Kang da ist; Marker beim Angriff Aufgestachelter", () => {
    const kit = newGame([BEAR, { name: "Kang", type: "Legendary Creature — Klingon", cost: "{G}", power: 3, toughness: 3, text: "When Kang enters, choose target creature an opponent controls. Kang and that creature are goaded for as long as you control Kang.\nWhenever one or more goaded creatures attack, put a +1/+1 counter on target creature you control." }], { players: 3 });
    kit.lands("u0", 1);
    const [bear, plain] = [kit.put("u1", "Bär"), kit.put("u1", "Bär")];
    const kang = kit.put("u0", "Kang", "hand");
    kit.cast(kang, {}, [[bear]]);
    kit.until(game => game.turn.number === 2 && game.turn.phase === "attackers");
    expect(kit.act("u1", { type: "declareAttackers", attackers: [{ id: plain, target: "u2" }] }).ok).toBe(false); // muss angreifen
    expect(kit.act("u1", { type: "declareAttackers", attackers: [{ id: bear, target: "u0" }] }).ok).toBe(false); // nicht den Aufstachler
    expect(kit.act("u1", { type: "declareAttackers", attackers: [{ id: bear, target: "u2" }] }).ok).toBe(true);
    kit.until(() => (kit.card(kang).counters["+1/+1"] ?? 0) === 1, [[kang]]);
    kit.me.battlefield.splice(kit.me.battlefield.indexOf(kang), 1);
    kit.me.graveyard.push(kang);
    kit.until(game => game.turn.number === 5 && game.turn.phase === "attackers");
    expect(kit.act("u1", { type: "declareAttackers", attackers: [] }).ok).toBe(true);
  });

  it("Concerted Effort: Schlüsselwörter und Schutz gelten für alle", () => {
    const kit = newGame([BEAR, { name: "Vogel", type: "Creature — Bird", power: 1, toughness: 1, keywords: ["flying"], text: "Flying\nProtection from red" }, { name: "Effort", type: "Enchantment", text: "At the beginning of each upkeep, creatures you control gain flying until end of turn if a creature you control has flying. The same is true for fear, first strike, double strike, landwalk, protection, trample, and vigilance." }]);
    const bear = kit.put("u0", "Bär");
    kit.put("u0", "Vogel");
    kit.put("u0", "Effort");
    kit.until(game => game.turn.number === 2 && inPhase("main1")(game));
    expect(kit.card(bear).tk).toContain("flying");
    expect(kit.card(bear).tk).not.toContain("trample");
    expect(kit.card(bear).tempProt).toEqual(["R"]);
  });

  it("Qo'noS Quartermaster: das Mana bleibt über Phasen, aber nicht über den Zug", () => {
    const kit = newGame([{ name: "Quartier", type: "Creature — Klingon", power: 2, toughness: 2, text: "Whenever this creature attacks, add one mana of any color. Until end of turn, you don't lose this mana as steps and phases end." }]);
    kit.attack([kit.put("u0", "Quartier")]);
    kit.until(inPhase("main2"), [["color:R"]]);
    expect(kit.me.pool.R).toBe(1);
    kit.until(game => game.turn.number === 2);
    expect(kit.me.pool.R).toBe(0);
  });
});

describe("Paket M: Kosten, Marker, Spielsteine", () => {
  it("Converge: größtmögliche Farbenzahl der bezahlten Einheiten", () => {
    expect(colorsSpent([["B"], ["B", "G"], ["C"]])).toBe(2);
    expect(colorsSpent([["W", "U", "B", "R", "G"], ["W", "U", "B", "R", "G"], ["B"]])).toBe(3);
    const kit = newGame([MOUNTAIN, { name: "Truths", type: "Sorcery", cost: "{2}{G}", text: "Converge — You draw X cards and lose X life, where X is the number of colors of mana spent to cast this spell." }]);
    kit.lands("u0", 2);
    kit.put("u0", "Mountain");
    kit.cast(kit.put("u0", "Truths", "hand"));
    expect([kit.me.hand.length, kit.me.life]).toEqual([2, 18]);
  });

  it("Lethal Scheme: mitbezahlende Kreatur führt Connive aus", () => {
    const kit = newGame([BEAR, GIANT, instant("Convoke\nDestroy target creature or planeswalker. Each creature that convoked this spell connives.", { cost: "{1}{G}" })]);
    kit.lands("u0", 1);
    const bear = kit.put("u0", "Bär");
    const giant = kit.put("u1", "Riese");
    const drop = kit.put("u0", "Riese", "hand");
    kit.cast(kit.put("u0", "Zauber", "hand"), { targets: [giant] }, [[drop]]);
    expect(kit.foe.graveyard).toContain(giant);
    expect(kit.card(bear)).toMatchObject({ tapped: true, counters: { "+1/+1": 1 } });
    expect(kit.me.graveyard).toContain(drop);
  });

  it.each([[false, 1], [true, 2]])("SOLDIER Military Program: Kommandant %s → höchstens %i Modi", (commander, max) => {
    const kit = newGame([BEAR, { name: "Programm", type: "Enchantment", text: "At the beginning of combat on your turn, choose one. If you control a commander, you may choose both instead.\n• Create a 1/1 white Soldier creature token.\n• Put a +1/+1 counter on each of up to two Soldiers you control." }]);
    kit.put("u0", "Programm");
    if (commander) kit.card(kit.put("u0", "Bär")).cmd = true;
    kit.until(attackersReady, [choice => (expect(choice.max).toBe(max), max === 2 ? ["0", "1"] : ["0"]), choice => choice.options]);
    expect(named(kit, "u0", "Soldier").map(kit.power)).toEqual([max]);
  });

  it("Forge of Heroes: nur ein in diesem Zug gekommener Kommandant", () => {
    const kit = newGame([BEAR, { name: "Forge", type: "Land", text: "{T}: Add {C}.\n{T}: Choose target commander that entered this turn. Put a +1/+1 counter on it if it's a creature and a loyalty counter on it if it's a planeswalker." }]);
    const forge = kit.put("u0", "Forge");
    const old = kit.put("u0", "Bär");
    const fresh = kit.put("u0", "Bär", "battlefield", { sick: true });
    kit.card(old).cmd = true;
    expect(kit.act("u0", { type: "activate", id: forge, index: 0, targets: [old] }).ok).toBe(false);
    kit.card(fresh).cmd = true;
    activate(kit, forge, { targets: [fresh] });
    expect(kit.card(fresh).counters).toEqual({ "+1/+1": 1 });
  });

  it("Good King Mog: Nichtkreaturzauber kopiert in diesem Zug einen Spielstein", () => {
    const kit = newGame([RELIC, { name: "Mog", type: "Enchantment Creature — Saga Moogle", cost: "{G}", power: 4, toughness: 4, text: "I — Create two 1/2 white Moogle creature tokens with lifelink.\nII, III — Whenever you cast a noncreature spell this turn, create a token that's a copy of a non-Saga token you control.\nIV — Put two +1/+1 counters on each other Moogle you control." }]);
    kit.lands("u0", 2);
    kit.cast(kit.put("u0", "Mog", "hand"));
    kit.cast(kit.put("u0", "Relikt", "hand"));
    expect(named(kit, "u0", "Moogle").length).toBe(2);
    kit.until(game => game.turn.number === 3 && inPhase("main1")(game));
    kit.cast(kit.put("u0", "Relikt", "hand"));
    expect(named(kit, "u0", "Moogle").length).toBe(3);
    kit.until(game => game.turn.number === 4);
    expect(kit.me.turnTriggers).toBeUndefined();
  });

  it("Setzer: The Blackjack, Münzwurf bei Kampfschaden, Treasures bei Gewinn", () => {
    const kit = newGame([GIANT, { name: "Setzer", type: "Legendary Creature — Human Pilot", cost: "{G}", power: 2, toughness: 2, text: "When Setzer enters, create The Blackjack, a legendary 3/3 colorless Vehicle artifact token with flying and crew 2.\nWhenever a Vehicle you control deals combat damage to a player, flip a coin.\nWhenever you win a coin flip, create two tapped Treasure tokens." }]);
    kit.lands("u0", 1);
    kit.put("u0", "Riese");
    kit.cast(kit.put("u0", "Setzer", "hand"));
    const [ship] = named(kit, "u0", "The Blackjack");
    expect(kit.def(ship)).toMatchObject({ typeLine: "Token Legendary Artifact — Vehicle", types: { creature: false, legendary: true } });
    kit.card(ship).sinceSeq = 0;
    activate(kit, ship);
    expect(kit.def(ship).types.creature).toBe(true);
    kit.attack([ship]);
    kit.until(inPhase("main2"));
    expect(kit.foe.life).toBe(17);
    const flip = kit.game.log.map(entry => entry.text ?? entry).find(text => /wirft eine Münze/.test(text));
    expect(flip).toBeTruthy();
    expect(named(kit, "u0", "Treasure").length).toBe(/gewinnt/.test(flip) ? 2 : 0);
  });

  it("Tragic Arrogance: je Spieler bleibt eine Karte jedes Typs, Länder bleiben", () => {
    const kit = newGame([BEAR, GIANT, RELIC, { name: "Zauber", type: "Sorcery", cost: "{G}", text: "For each player, you choose from among the permanents that player controls an artifact, a creature, an enchantment, and a planeswalker. Then each player sacrifices all other nonland permanents they control." }]);
    kit.lands("u0", 1);
    const mine = [kit.put("u0", "Bär"), kit.put("u0", "Riese"), kit.put("u0", "Relikt")];
    const theirs = [kit.put("u1", "Bär"), kit.put("u1", "Riese")];
    kit.cast(kit.put("u0", "Zauber", "hand"), {}, [[mine[1]], choice => (expect(choice.userId).toBe("u0"), [theirs[0]])]);
    expect(kit.me.battlefield.filter(id => !kit.def(id).types.land)).toEqual([mine[1], mine[2]]);
    expect(kit.foe.battlefield).toEqual([theirs[0]]);
    expect(kit.me.battlefield.length).toBe(3);
  });

  it("Helitrooper und Puresteel Paladin: Equip wird billiger bzw. kostenlos", () => {
    const TROOPER = { name: "Helitrooper", type: "Creature — Human Soldier", power: 2, toughness: 2, text: "Equip abilities you activate that target this creature cost {2} less to activate." };
    const PALADIN = { name: "Paladin", type: "Creature — Human Knight", power: 2, toughness: 2, text: "Metalcraft — Equipment you control have equip {0} as long as you control three or more artifacts." };
    const kit = newGame([BEAR, BLADE, RELIC, TROOPER, PALADIN]);
    const [bear, trooper, blade] = [kit.put("u0", "Bär"), kit.put("u0", "Helitrooper"), kit.put("u0", "Klinge")];
    kit.lands("u0", 1);
    expect(kit.act("u0", { type: "activate", id: blade, index: 0, targets: [bear] }).ok).toBe(false);
    activate(kit, blade, { targets: [trooper] });
    expect(kit.card(blade).attachedTo).toBe(trooper);
    kit.put("u0", "Paladin");
    kit.put("u0", "Relikt");
    expect(kit.act("u0", { type: "activate", id: blade, index: 0, targets: [bear] }).ok).toBe(false);
    kit.put("u0", "Relikt");
    activate(kit, blade, { targets: [bear] });
    expect(kit.card(blade).attachedTo).toBe(bear);
  });

  it("Ancient Greenwarden: Land-Auslöser lösen ein zusätzliches Mal aus, andere nicht", () => {
    const kit = newGame([BEAR, { name: "Warden", type: "Creature — Elemental", power: 5, toughness: 7, text: "If a land entering causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time." }, { name: "Landfreund", type: "Enchantment", text: "Landfall — Whenever a land you control enters, you gain 1 life.\nWhenever a creature you control enters, you gain 1 life." }]);
    kit.put("u0", "Warden");
    kit.put("u0", "Landfreund");
    kit.lands("u0", 2);
    kit.act("u0", { type: "playLand", id: kit.put("u0", "Forest", "hand") });
    kit.settle();
    expect(kit.me.life).toBe(22);
    kit.cast(kit.put("u0", "Bär", "hand"));
    expect(kit.me.life).toBe(23);
  });
});
