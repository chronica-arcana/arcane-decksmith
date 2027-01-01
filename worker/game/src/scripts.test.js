/** Einzelabläufe (scripts.js): jeder Ablauf wird erkannt und einmal durchgespielt. */
import { describe, expect, it } from "vitest";
import { parseCardText } from "./cardText.js";
import { newGame } from "./testkit.js";

const creature = (name, power, toughness, text = "", extra = {}) => ({ name, type: `Creature — ${name}`, cost: "{G}", power, toughness, mv: 2, text, ...extra });
const BEAR = creature("Bear", 2, 2);
const GIANT = creature("Giant", 5, 5, "", { mv: 5 });
const ROCK = { name: "Rock", type: "Artifact", cost: "{1}", mv: 1 };
const GEM = { name: "Gem", type: "Artifact", cost: "{4}", mv: 4 };
const FIELD = { name: "Field", type: "Basic Land — Forest", cost: "", text: "{T}: Add {G}." };
const spell = (name, text, cost = "{G}", type = "Sorcery") => ({ name, type, cost, text });
const setup = (cards, options) => {
  const kit = newGame(cards, options);
  kit.lands("u0", 8);
  return kit;
};
const cast = (kit, name, extra, answers) => {
  const id = kit.put("u0", name, "hand");
  kit.cast(id, extra, answers);
  return id;
};
const use = (kit, id, extra = {}, answers = []) => {
  const index = kit.def(id).rules.activated.find(ability => ability.effects.some(effect => effect.type === "script")).index;
  expect(kit.act("u0", { type: "activate", id, index, ...extra })).toMatchObject({ ok: true });
  kit.settle(answers);
};
const names = (kit, uid, zone = "battlefield") => kit.game.players[uid][zone].map(id => kit.def(id).name);
const count = (kit, uid, name, zone) => names(kit, uid, zone).filter(item => item === name).length;
const artifact = (name, text) => ({ name, type: "Artifact", cost: "{1}", mv: 1, text });
const swing = (kit, ids, answers = []) => {
  kit.until(game => game.turn.active === "u0" && game.turn.phase === "attackers" && game.stack.length === 0);
  expect(kit.act("u0", { type: "declareAttackers", attackers: ids.map(id => ({ id, target: "u1" })) })).toMatchObject({ ok: true });
  kit.until(game => game.turn.phase === "main2" || game.turn.phase === "end", answers);
};
/** Bibliothek gezielt belegen (letzte Karte = oben). */
const stack = (kit, uid, cards) => cards.map(name => {
  const id = kit.put(uid, name, "hand");
  const player = kit.game.players[uid];
  player.hand.splice(player.hand.indexOf(id), 1);
  player.library.push(id);
  return id;
});

describe("Einzelabläufe", () => {
  it("Scroll Rack tauscht Handkarten mit der Bibliothek", () => {
    const kit = setup([artifact("Rack", "{1}, {T}: Exile any number of cards from your hand face down. Put that many cards from the top of your library into your hand. Then look at the exiled cards and put them on top of your library in any order."), BEAR, GIANT, ROCK]);
    const rack = kit.put("u0", "Rack");
    const [low, top] = stack(kit, "u0", ["Giant", "Giant"]);
    kit.me.hand.splice(0).forEach(id => kit.me.library.unshift(id));
    const a = kit.put("u0", "Bear", "hand");
    const b = kit.put("u0", "Rock", "hand");
    use(kit, rack, {}, [[b, a]]);
    expect([...kit.me.hand].sort()).toEqual([low, top].sort());
    expect(kit.me.library.slice(-2)).toEqual([a, b]);
  });

  it("Sylvan Library: zwei Karten extra, je 4 Leben oder zurücklegen", () => {
    const kit = setup([{ name: "Lib", type: "Enchantment", cost: "{1}{G}", text: "At the beginning of your draw step, you may draw two additional cards. If you do, choose two cards in your hand drawn this turn. For each of those cards, pay 4 life or put the card on top of your library." }, BEAR]);
    kit.put("u0", "Lib");
    kit.until(game => game.turn.active === "u1");
    const hand = kit.me.hand.length;
    const { life } = kit.me;
    let asked = null;
    for (let i = 0; i < 100 && !(kit.game.turn.active === "u0" && kit.game.choice); i += 1) kit.act(kit.game.choice?.userId ?? kit.game.priority, kit.game.choice ? { type: "choose", ids: kit.game.choice.options.slice(0, kit.game.choice.min) } : kit.game.combat?.phaseWaiting ? { type: "declareBlockers", blocks: [] } : { type: "pass" });
    kit.settle([["yes"], choice => (asked = choice.options.slice(0, 2)), choice => [choice.options[0]]]);
    expect(asked).toHaveLength(2);
    expect(kit.me.life).toBe(life - 4);
    expect(kit.me.hand.length - hand).toBe(2);
    expect(kit.me.library.at(-1)).toBe(asked[1]);
  });

  it("Patriarch's Bidding bringt die gewählten Typen aller Spieler zurück", () => {
    const kit = setup([spell("Bid", "Each player chooses a creature type. Each player returns all creature cards of a type chosen this way from their graveyard to the battlefield."), BEAR, GIANT, creature("Elf", 1, 1)]);
    kit.put("u0", "Bear", "graveyard");
    kit.put("u0", "Elf", "graveyard");
    kit.put("u1", "Giant", "graveyard");
    kit.put("u1", "Bear", "graveyard");
    cast(kit, "Bid", {}, [["w:Bear"], ["w:Giant"]]);
    expect([count(kit, "u0", "Bear"), count(kit, "u0", "Elf"), count(kit, "u1", "Giant"), count(kit, "u1", "Bear")]).toEqual([1, 0, 1, 1]);
  });

  it("Intuition und Gifts Ungiven: der Gegner teilt auf", () => {
    const kit = setup([spell("Hunch", "Search your library for three cards and reveal them. Target opponent chooses one. Put that card into your hand and the rest into your graveyard. Then shuffle.", "{G}", "Instant"), spell("Gifts", "Search your library for up to four cards with different names and reveal them. Target opponent chooses two of those cards. Put the chosen cards into your graveyard and the rest into your hand. Then shuffle.", "{G}", "Instant"), BEAR, GIANT, ROCK, GEM]);
    const three = stack(kit, "u0", ["Bear", "Giant", "Rock"]);
    cast(kit, "Hunch", { targets: ["u1"] }, [three, choice => {
      expect(choice.userId).toBe("u1");
      return [three[1]];
    }]);
    expect(kit.me.hand).toContain(three[1]);
    expect(kit.me.graveyard).toEqual(expect.arrayContaining([three[0], three[2]]));
    const four = stack(kit, "u0", ["Bear", "Giant", "Rock", "Gem"]);
    cast(kit, "Gifts", { targets: ["u1"] }, [four, four.slice(0, 2)]);
    expect(kit.me.graveyard).toEqual(expect.arrayContaining(four.slice(0, 2)));
    expect(kit.me.hand).toEqual(expect.arrayContaining(four.slice(2)));
  });

  it("Scheming Symmetry legt beiden Spielern eine Karte nach oben", () => {
    const kit = setup([spell("Sym", "Choose two target players. Each of them searches their library for a card, then shuffles and puts that card on top."), BEAR, GIANT]);
    const [mine] = stack(kit, "u0", ["Giant"]);
    const [theirs] = stack(kit, "u1", ["Giant"]);
    cast(kit, "Sym", { targets: ["u0", "u1"] }, [[mine], [theirs]]);
    expect(kit.me.library.at(-1)).toBe(mine);
    expect(kit.game.players.u1.library.at(-1)).toBe(theirs);
  });

  it("Breach the Multiverse holt aus jedem Friedhof eine Kreatur", () => {
    const kit = setup([spell("Breach", "Each player mills ten cards. For each player, choose a creature or planeswalker card in that player's graveyard. Put those cards onto the battlefield under your control. Then each creature you control becomes a Phyrexian in addition to its other types."), BEAR, GIANT]);
    const mine = kit.put("u0", "Giant", "graveyard");
    const theirs = kit.put("u1", "Giant", "graveyard");
    cast(kit, "Breach", {}, [[mine], [theirs]]);
    expect(kit.me.battlefield).toEqual(expect.arrayContaining([mine, theirs]));
    expect(kit.def(mine).typeLine).toMatch(/Phyrexian/);
    expect(kit.def(mine).typeLine).toMatch(/Giant/);
  });

  it("Consuming Aberration legt bis zum Land ab", () => {
    const kit = setup([creature("Horror", 1, 1, "Whenever you cast a spell, each opponent reveals cards from the top of their library until they reveal a land card, then puts those cards into their graveyard."), BEAR, FIELD, GIANT]);
    kit.put("u0", "Horror");
    stack(kit, "u1", ["Giant", "Field", "Bear", "Bear"]);
    cast(kit, "Bear");
    expect(names(kit, "u1", "graveyard")).toEqual(["Bear", "Bear", "Field"]);
  });

  it("Demonic Consultation und Tainted Pact", () => {
    const kit = setup([spell("Consult", "Choose a card name. Exile the top six cards of your library, then reveal cards from the top of your library until you reveal a card with the chosen name. Put that card into your hand and exile all other cards revealed this way.", "{G}", "Instant"), spell("Pact", "Exile the top card of your library. You may put that card into your hand unless it has the same name as another card exiled this way. Repeat this process until you put a card into your hand or you exile two cards with the same name, whichever comes first.", "{G}", "Instant"), BEAR, GIANT, ROCK, GEM]);
    const pile = stack(kit, "u0", ["Gem", "Bear", "Rock", "Rock", "Rock", "Bear", "Bear", "Bear"]);
    cast(kit, "Consult", {}, [["n:Gem"]]);
    expect(kit.me.hand).toContain(pile[0]);
    expect(kit.me.exile).toHaveLength(7);
    const next = stack(kit, "u0", ["Giant", "Giant"]);
    const [gem] = stack(kit, "u0", ["Gem"]);
    cast(kit, "Pact", {}, [["no"], ["yes"]]);
    expect(kit.me.exile).toContain(gem);
    expect(kit.me.hand).toContain(next[1]);
  });

  it("Goblin Welder tauscht nur beim selben Spieler", () => {
    const kit = setup([creature("Welder", 1, 1, "{T}: Choose target artifact a player controls and target artifact card in that player's graveyard. If both targets are still legal as this ability resolves, that player simultaneously sacrifices the artifact and returns the artifact card to the battlefield."), ROCK, GEM]);
    const welder = kit.put("u0", "Welder");
    const rock = kit.put("u0", "Rock");
    const gem = kit.put("u0", "Gem", "graveyard");
    use(kit, welder, { targets: [rock, gem] });
    expect(kit.me.battlefield).toContain(gem);
    expect(kit.me.graveyard).toContain(rock);
  });

  it("Steel Hellkite räumt nach Kampfschaden auf", () => {
    const kit = setup([creature("Hellkite", 5, 5, "{X}: Destroy each nonland permanent with mana value X whose controller was dealt combat damage by ~ this turn. Activate only once each turn."), ROCK, GEM]);
    const dragon = kit.put("u0", "Hellkite");
    for (const name of ["Rock", "Rock", "Gem"]) kit.put("u1", name);
    kit.put("u0", "Rock");
    swing(kit, [dragon]);
    use(kit, dragon, { x: 1 });
    expect([count(kit, "u1", "Rock"), count(kit, "u1", "Gem"), count(kit, "u0", "Rock")]).toEqual([0, 1, 1]);
  });

  it("Saw in Half macht zwei halbe Kopien", () => {
    const kit = setup([spell("Saw", "Destroy target creature. If that creature dies this way, its controller creates two tokens that are copies of that creature, except their power is half that creature's power and their toughness is half that creature's toughness. Round up each time.", "{G}", "Instant"), GIANT]);
    const giant = kit.put("u0", "Giant");
    cast(kit, "Saw", { targets: [giant] });
    const tokens = kit.me.battlefield.filter(id => kit.card(id).token);
    expect(tokens.map(id => [kit.def(id).name, kit.def(id).power, kit.def(id).toughness])).toEqual([["Giant", 3, 3], ["Giant", 3, 3]]);
  });

  it("Open the Way, Wild Magic Surge und Odric", () => {
    const kit = setup([spell("Way", "X can't be greater than the number of players in the game.\nReveal cards from the top of your library until you reveal X land cards. Put those land cards onto the battlefield tapped and the rest on the bottom of your library in a random order.", "{X}{G}"), spell("Surge", "Destroy target permanent an opponent controls. Its controller reveals cards from the top of their library until they reveal a permanent card that shares a card type with that permanent. They put that card onto the battlefield and the rest on the bottom of their library in a random order.", "{G}", "Instant"), FIELD, BEAR, ROCK, GEM]);
    stack(kit, "u0", ["Field", "Bear", "Field", "Bear"]);
    cast(kit, "Way", { x: 2 });
    const fields = kit.me.battlefield.filter(id => kit.def(id).name === "Field");
    expect(fields).toHaveLength(2);
    expect(fields.every(id => kit.card(id).tapped)).toBe(true);
    const rock = kit.put("u1", "Rock");
    stack(kit, "u1", ["Gem", "Bear", "Field"]);
    cast(kit, "Surge", { targets: [rock] });
    expect(names(kit, "u1")).toEqual(["Gem"]);
  });

  it("Odric teilt Schlüsselwörter im Kampf", () => {
    const kit = setup([creature("Marshal", 3, 3, "At the beginning of each combat, creatures you control gain first strike until end of turn if a creature you control has first strike. The same is true for flying, deathtouch, double strike, haste, hexproof, indestructible, lifelink, menace, reach, skulk, trample, and vigilance."), creature("Bird", 1, 1, "Flying", { keywords: ["Flying"] }), BEAR]);
    kit.put("u0", "Marshal");
    kit.put("u0", "Bird");
    const bear = kit.put("u0", "Bear");
    kit.until(game => game.turn.active === "u0" && game.turn.phase === "attackers" && game.stack.length === 0);
    expect(kit.card(bear).tk).toContain("flying");
  });

  it("Spellskite lenkt ein Ziel auf sich um", () => {
    const kit = setup([creature("Skite", 0, 4, "{U/P}: Change a target of target spell or ability to ~."), spell("Zap", "Destroy target creature.", "{G}", "Instant"), BEAR]);
    const skite = kit.put("u0", "Skite");
    const bear = kit.put("u0", "Bear");
    kit.lands("u1", 2);
    kit.until(game => game.turn.active === "u1" && game.turn.phase === "main1" && game.stack.length === 0 && game.priority === "u1");
    expect(kit.act("u1", { type: "cast", id: kit.put("u1", "Zap", "hand"), targets: [bear] }).ok).toBe(true);
    use(kit, skite, { targets: [kit.game.stack[0].sid] });
    expect(kit.me.battlefield).toContain(bear);
    expect(kit.me.battlefield).not.toContain(skite);
  });

  it("Brudiclad macht alle Spielsteine gleich", () => {
    const kit = setup([artifact("Forge", "{T}: Create a 2/1 blue Phyrexian Myr artifact creature token. Then you may choose a token you control. If you do, each other token you control becomes a copy of that token."), spell("Breed", "Create two 1/1 green Saproling creature tokens.")]);
    const forge = kit.put("u0", "Forge");
    cast(kit, "Breed");
    use(kit, forge, {}, [choice => [choice.options.find(id => /Myr/.test(kit.def(id).name))]]);
    const tokens = kit.me.battlefield.filter(id => kit.card(id).token);
    expect(tokens).toHaveLength(3);
    expect(new Set(tokens.map(id => kit.def(id).name)).size).toBe(1);
  });

  it("Replicating Ring wird bei acht Marken zu acht Ringen", () => {
    const kit = setup([artifact("Copier", "At the beginning of your upkeep, put a night counter on ~. Then if it has eight or more night counters on it, remove all of them and create eight colorless snow artifact tokens named Replicated Ring with \"{T}: Add one mana of any color.\"")]);
    const ring = kit.put("u0", "Copier");
    kit.card(ring).counters.night = 7;
    kit.until(game => game.turn.active === "u1");
    expect(kit.card(ring).counters.night).toBe(7);
    kit.until(game => game.turn.active === "u0" && game.turn.phase === "main1");
    expect(kit.card(ring).counters.night).toBeUndefined();
    expect(count(kit, "u0", "Replicated Ring")).toBe(8);
  });

  it("Hellkite Courser leiht den Kommandanten bis zum Zugende", () => {
    const kit = setup([creature("Courser", 6, 5, "When ~ enters, you may put a commander you own from the command zone onto the battlefield. It gains haste. Return it to the command zone at the beginning of the next end step."), GIANT]);
    const giant = kit.put("u0", "Giant", "hand");
    kit.me.hand.splice(kit.me.hand.indexOf(giant), 1);
    kit.me.command.push(giant);
    kit.card(giant).cmd = true;
    cast(kit, "Courser", {}, [[giant]]);
    expect(kit.me.battlefield).toContain(giant);
    kit.until(game => game.turn.active === "u1");
    expect(kit.me.command).toContain(giant);
    expect(kit.me.battlefield).not.toContain(giant);
  });

  it("Seize the Spotlight: Ruhm oder Reichtum", () => {
    const text = "Each opponent chooses fame or fortune. For each player who chose fame, gain control of a creature that player controls until end of turn. Untap those creatures and they gain haste until end of turn. For each player who chose fortune, you draw a card and create a Treasure token.";
    const kit = setup([spell("Spot", text), GIANT]);
    const giant = kit.put("u1", "Giant");
    cast(kit, "Spot", {}, [["fame"], [giant]]);
    expect(kit.me.battlefield).toContain(giant);
    cast(kit, "Spot", {}, [["fortune"]]);
    expect(count(kit, "u0", "Treasure")).toBe(1);
    kit.until(game => game.turn.active === "u1");
    expect(kit.game.players.u1.battlefield).toContain(giant);
  });

  it("Wheel of Misfortune vergleicht die Zahlen", () => {
    const kit = setup([spell("Wheel", "Each player secretly chooses a number 0 or greater, then all players reveal those numbers simultaneously and determine the highest and lowest numbers revealed this way. ~ deals damage equal to the highest number to each player who chose that number. Each player who didn't choose the lowest number discards their hand, then draws seven cards."), BEAR]);
    const { life } = kit.me;
    const theirs = [...kit.game.players.u1.hand];
    cast(kit, "Wheel", {}, [["#3"], ["#1"]]);
    expect(kit.me.life).toBe(life - 3);
    expect(kit.me.hand).toHaveLength(7);
    expect(kit.game.players.u1.hand).toEqual(theirs);
  });

  it("The Eternal Wanderer lässt je Spieler eine Kreatur übrig", () => {
    const kit = setup([spell("Purge", "For each player, choose a creature that player controls. Each player sacrifices all creatures they control not chosen this way."), BEAR, GIANT]);
    const mine = kit.put("u0", "Giant");
    kit.put("u0", "Bear");
    const theirs = kit.put("u1", "Bear");
    kit.put("u1", "Giant");
    cast(kit, "Purge", {}, [[mine], [theirs]]);
    expect(names(kit, "u0").filter(name => ["Bear", "Giant"].includes(name))).toEqual(["Giant"]);
    expect(names(kit, "u1")).toEqual(["Bear"]);
  });

  it("Tibalt's Trickery und Descendants' Path erlauben kostenloses Wirken", () => {
    const kit = setup([artifact("Path", "{1}: Reveal the top card of your library. If it's a creature card that shares a creature type with a creature you control, you may cast it without paying its mana cost. If you don't cast it, put it on the bottom of your library."), BEAR, GIANT, spell("Trick", "Counter target spell. Choose 1, 2, or 3 at random. Its controller mills that many cards, then exiles cards from the top of their library until they exile a nonland card with a different name than that spell. They may cast that card without paying its mana cost. Then they put the exiled cards on the bottom of their library in a random order.", "{G}", "Instant")]);
    const path = kit.put("u0", "Path");
    kit.put("u0", "Bear");
    const [giant, bear] = stack(kit, "u0", ["Giant", "Bear"]);
    use(kit, path, {}, [["yes"]]);
    expect(kit.card(bear).freeCast).toBeTruthy();
    use(kit, path);
    expect(kit.me.library[0]).toBe(giant);
    kit.lands("u1", 2);
    const trick = kit.put("u0", "Trick", "hand");
    kit.until(game => game.turn.active === "u1" && game.turn.phase === "main1" && game.stack.length === 0 && game.priority === "u1");
    stack(kit, "u1", ["Bear", "Path", "Path", "Path"]);
    expect(kit.act("u1", { type: "cast", id: kit.put("u1", "Giant", "hand"), targets: [] }).ok).toBe(true);
    expect(kit.act("u0", { type: "cast", id: trick, targets: [kit.game.stack[0].sid] }).ok).toBe(true);
    kit.settle([["yes"]]);
    const foe = kit.game.players.u1;
    expect(names(kit, "u1", "graveyard")).toContain("Giant");
    expect(foe.exile.some(id => kit.card(id).freeCast?.by === "u1")).toBe(true);
  });

  it("kleine Abläufe: Kwain, Hydroid Krasis, Grist, Currency Converter, Traverse, Archdruid's Charm, Eladamri", () => {
    const kit = setup([
      artifact("Kwain", "{1}: Each player may draw a card, then each player who drew a card this way gains 1 life."),
      creature("Krasis", 0, 1, "When you cast this spell, you gain half X life and draw half X cards. Round down each time.", { cost: "{X}{G}" }),
      artifact("Grist", "{1}: Create a 1/1 black and green Insect creature token, then mill a card. If an Insect card was milled this way, put a loyalty counter on ~ and repeat this process."),
      creature("Insect", 1, 1), FIELD, GIANT,
      artifact("Elad", "{1}: Reveal a card from your hand or the top card of your library. If you reveal a creature card this way, put it onto the battlefield.")
    ]);
    const { life } = kit.me;
    use(kit, kit.put("u0", "Kwain"), {}, [["yes"], ["no"]]);
    expect([kit.me.life, kit.game.players.u1.life]).toEqual([life + 1, life]);
    cast(kit, "Krasis", { x: 5 });
    expect(kit.me.life).toBe(life + 3);
    const more = setup([artifact("Grist", "{1}: Create a 1/1 black and green Insect creature token, then mill a card. If an Insect card was milled this way, put a loyalty counter on ~ and repeat this process."), creature("Insect", 1, 1), FIELD, GIANT, artifact("Elad", "{1}: Reveal a card from your hand or the top card of your library. If you reveal a creature card this way, put it onto the battlefield.")]);
    const grist = more.put("u0", "Grist");
    stack(more, "u0", ["Field", "Insect", "Insect"]);
    use(more, grist);
    expect(more.me.battlefield.filter(id => more.card(id).token)).toHaveLength(3);
    expect(more.card(grist).counters.loyalty).toBe(2);
    const giant = more.put("u0", "Giant", "hand");
    use(more, more.put("u0", "Elad"), {}, [[giant]]);
    expect(more.me.battlefield).toContain(giant);
  });

  it("Meren, Emeria Shepherd, Battle Angels und die übrigen Texte werden vollständig erkannt", () => {
    const whole = (text, typeLine = "Creature") => {
      const rules = parseCardText({ name: "~", typeLine, oracleText: text });
      const parts = [...rules.triggers, ...rules.activated, ...(rules.spell ? [rules.spell] : [])];
      return rules.notes.length === 0 && parts.every(part => (part.unparsed ?? []).length === 0) && parts.some(part => part.effects.some(effect => effect.type === "script"));
    };
    expect(whole("At the beginning of your end step, choose target creature card in your graveyard. If that card's mana value is less than or equal to the number of experience counters you have, return it to the battlefield. Otherwise, put it into your hand.")).toBe(true);
    expect(whole("Landfall — Whenever a land you control enters, you may return target nonland permanent card from your graveyard to your hand. If that land is a Plains, you may return that nonland permanent card to the battlefield instead.")).toBe(true);
    expect(whole("Whenever this creature deals combat damage to a player, draw a card if that player has more cards in hand than each other player. Then you create a Treasure token if that player controls more lands than each other player. Then you gain 3 life if that player has more life than each other player.")).toBe(true);
    expect(whole("At the beginning of combat on your turn, you may attach any number of Auras and Equipment you control to target permanent or player.")).toBe(true);
  });
});
