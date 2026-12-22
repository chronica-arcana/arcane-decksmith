import { describe, expect, it } from "vitest";
import { newGame } from "./testkit.js";

const BEAR = { name: "Bär", type: "Creature — Bear", cost: "{1}{G}", power: 2, toughness: 2 };
const GIANT = { name: "Riese", type: "Creature — Giant", cost: "{4}{G}", mv: 5, power: 5, toughness: 5 };
const BOLT = { name: "Funke", type: "Instant", cost: "{G}", mv: 1, text: "Draw a card." };
const RELIC = { name: "Relikt", type: "Artifact", cost: "{3}", mv: 3 };
const PEAK = { name: "Mountain", type: "Basic Land — Mountain" };
const main1 = game => game.turn.phase === "main1" && game.stack.length === 0 && !game.choice;

/** Legt Karten in dieser Reihenfolge oben auf die Bibliothek (die letzte liegt ganz oben). */
const stackTop = (kit, uid, ...names) =>
  names.map(name => {
    const id = kit.put(uid, name, "exile");
    kit.game.players[uid].exile.pop();
    return id;
  }).map(id => (kit.game.players[uid].library.push(id), id));
const activate = (kit, id, extra = {}, answers = []) => {
  const result = kit.act("u0", { type: "activate", id, index: 0, targets: [], ...extra });
  if (!result.ok) throw new Error(result.error);
  kit.settle(answers);
};
const toEnd = kit => kit.until(game => game.turn.number > 1);

describe("Paket L: aufgedeckte Karten", () => {
  it("K'Ehleyr: jeder deckt auf und zieht, je Nichtland-Karte ein Marker", () => {
    const kit = newGame([BEAR, { name: "K'Ehleyr", type: "Creature — Klingon", cost: "{G}", power: 2, toughness: 2, text: "Parley — At the beginning of combat on your turn, each player reveals the top card of their library, then draws a card. For each nonland card revealed this way, put a +1/+1 counter on K'Ehleyr." }]);
    const id = kit.put("u0", "K'Ehleyr");
    stackTop(kit, "u0", "Bär");
    stackTop(kit, "u1", "Forest");
    kit.until(game => game.turn.phase === "attackers" && game.stack.length === 0);
    expect(kit.card(id).counters["+1/+1"]).toBe(1);
    expect([kit.me.hand.length, kit.foe.hand.length]).toEqual([1, 1]);
  });

  it("Alexander: Schaden in Höhe des größten aufgedeckten Manawerts", () => {
    const kit = newGame([BEAR, GIANT, { name: "Alexander", type: "Creature — Klingon", power: 1, toughness: 1, text: "{T}: Each player reveals the top card of their library, then draws a card. Alexander deals X damage to a random opponent, where X is the greatest mana value among cards revealed this way." }]);
    const id = kit.put("u0", "Alexander");
    stackTop(kit, "u0", "Riese");
    stackTop(kit, "u1", "Bär");
    activate(kit, id);
    expect(kit.foe.life).toBe(15);
  });

  it.each([["Relikt", 1, 0], ["Bär", 0, 2]])("B'Elanna: %s aufgedeckt → %i Karten, %i Marker", (top, cards, counters) => {
    const kit = newGame([BEAR, RELIC, { name: "B'Elanna", type: "Creature — Klingon", power: 3, toughness: 3, text: "{2}, {T}: Surveil 2, then you may reveal the top card of your library. If an artifact card is revealed this way, draw a card. If you don't draw a card this way, put two +1/+1 counters on B'Elanna." }]);
    const id = kit.put("u0", "B'Elanna");
    kit.lands("u0", 2);
    stackTop(kit, "u0", top, top);
    activate(kit, id, {}, [[]]); // Surveil: nichts in den Friedhof
    expect(kit.me.hand.length).toBe(cards);
    expect(kit.card(id).counters["+1/+1"] ?? 0).toBe(counters);
  });
});

describe("Paket L: Karten anderer Zonen wirken", () => {
  const SPOCK = { name: "Commander Spock", type: "Legendary Creature — Vulcan", cost: "{G}", power: 2, toughness: 2, text: "Strange new worlds — Whenever Commander Spock enters or attacks, reveal the top card of your library. You may cast that card without paying its mana cost if that spell's mana value is equal to or less than the number of differently named lands you control. If it's a land card, you may put it onto the battlefield tapped. If that card is still on top of your library, draw a card." };

  it("Spock: billige Karte kostenlos, teure wird gezogen, Land aufs Feld", () => {
    const play = top => {
      const kit = newGame([BEAR, GIANT, PEAK, SPOCK]);
      kit.lands("u0", 1);
      kit.put("u0", "Mountain");
      const [id] = stackTop(kit, "u0", top);
      kit.cast(kit.put("u0", "Commander Spock", "hand"));
      return { kit, id };
    };
    const cheap = play("Bär");
    expect(cheap.kit.me.hand).toEqual([]);
    cheap.kit.cast(cheap.id);
    expect(cheap.kit.me.battlefield).toContain(cheap.id);
    const big = play("Riese");
    expect(big.kit.me.hand).toEqual([big.id]);
    const land = play("Mountain");
    expect(land.kit.me.battlefield).toContain(land.id);
    expect(land.kit.card(land.id).tapped).toBe(true);
    expect(land.kit.me.hand).toEqual([]);
  });

  it("Spock: nicht gewirkte Karte liegt am Zugende wieder oben auf der Bibliothek", () => {
    const kit = newGame([BEAR, PEAK, SPOCK]);
    kit.lands("u0", 1);
    kit.put("u0", "Mountain");
    const [id] = stackTop(kit, "u0", "Bär");
    kit.cast(kit.put("u0", "Commander Spock", "hand"));
    toEnd(kit);
    expect(kit.me.library.at(-1)).toBe(id);
  });

  const STRAGO = { name: "Strago and Relm", type: "Creature — Human Wizard", power: 1, toughness: 3, text: "Sketch and Lore — {2}{G}, {T}: Target opponent exiles cards from the top of their library until they exile an instant, sorcery, or creature card. You may cast that card without paying its mana cost. If you cast a creature spell this way, it gains haste and \"At the beginning of the end step, sacrifice this creature.\" Activate only as a sorcery." };

  it("Strago and Relm: gegnerische Kreatur mit Eile, am Ende geopfert – Friedhof des Besitzers", () => {
    const kit = newGame([BEAR, STRAGO]);
    const id = kit.put("u0", "Strago and Relm");
    kit.lands("u0", 3);
    const [bear, land] = stackTop(kit, "u1", "Bär", "Forest");
    activate(kit, id, { targets: ["u1"] });
    expect(kit.foe.exile).toEqual([land]);
    kit.cast(bear);
    expect(kit.me.battlefield).toContain(bear);
    kit.attack([bear]);
    toEnd(kit);
    expect(kit.foe.graveyard).toContain(bear);
    expect(kit.card(bear).owner).toBe("u1");
  });

  it("Strago and Relm: gewirkter Spontanzauber kehrt in den Friedhof des Besitzers zurück; ungenutzt ins Exil", () => {
    const play = cast => {
      const kit = newGame([BOLT, STRAGO]);
      const id = kit.put("u0", "Strago and Relm");
      kit.lands("u0", 3);
      const [spell] = stackTop(kit, "u1", "Funke");
      activate(kit, id, { targets: ["u1"] });
      if (cast) kit.cast(spell);
      toEnd(kit);
      return { kit, spell };
    };
    const used = play(true);
    expect(used.kit.foe.graveyard).toContain(used.spell);
    expect(used.kit.me.graveyard).not.toContain(used.spell);
    const unused = play(false);
    expect(unused.kit.foe.exile).toEqual([unused.spell]);
  });

  it("Uhura: X Karten exilieren, einen Zauber kostenlos, der Rest unter die Bibliothek", () => {
    const kit = newGame([BOLT, BEAR, PEAK, { name: "Uhura", type: "Creature — Human", power: 1, toughness: 3, text: "Strange new worlds — {4}, {T}: Target opponent exiles the top X cards of their library, where X is the number of differently named lands you control. You may cast an instant or sorcery spell from among them without paying its mana cost. Then that player puts the rest on the bottom of their library in a random order." }]);
    const id = kit.put("u0", "Uhura");
    kit.lands("u0", 4);
    kit.put("u0", "Mountain");
    const [bolt, bear] = stackTop(kit, "u1", "Funke", "Bär");
    activate(kit, id, { targets: ["u1"] }, [[bolt]]);
    expect(kit.foe.library[0]).toBe(bear);
    expect(kit.foe.exile).toEqual([]);
    kit.cast(bolt);
    expect(kit.me.hand.length).toBe(1);
    expect(kit.foe.graveyard).toContain(bolt);
  });

  it("Locke: jeder mahlt; Land → Treasure; gemahlte Karte wird bezahlt gewirkt", () => {
    const kit = newGame([BEAR, { name: "Locke", type: "Creature — Human", power: 2, toughness: 3, text: "Mug — Whenever Locke attacks, each player mills a card. If a land card was milled this way, create a Treasure token. Until end of turn, you may cast a spell from among those cards." }]);
    const id = kit.put("u0", "Locke");
    kit.lands("u0", 2);
    stackTop(kit, "u0", "Forest");
    const [bear] = stackTop(kit, "u1", "Bär");
    kit.attack([id]);
    kit.until(game => game.turn.phase === "main2" && !game.choice, [choice => [choice.options[0]]]);
    expect(kit.me.battlefield.some(cardId => kit.def(cardId).name === "Treasure")).toBe(true);
    kit.cast(bear);
    expect(kit.me.battlefield).toContain(bear);
    expect(kit.me.battlefield.filter(cardId => kit.def(cardId).types.land && kit.card(cardId).tapped).length + (kit.me.battlefield.some(cardId => kit.def(cardId).name === "Treasure") ? 0 : 1)).toBe(2);
  });

  it("Furious Rise: die Erlaubnis hält über Züge und endet mit der nächsten exilierten Karte", () => {
    const kit = newGame([GIANT, BOLT, { name: "Furious Rise", type: "Enchantment", text: "At the beginning of your end step, if you control a creature with power 4 or greater, exile the top card of your library. You may play that card until you exile another card with Furious Rise." }]);
    kit.put("u0", "Furious Rise");
    kit.put("u0", "Riese");
    const [second, first] = stackTop(kit, "u0", "Funke", "Funke");
    kit.until(game => game.turn.number === 2);
    expect(kit.card(first).playBy).toBe("u0");
    kit.me.library.splice(kit.me.library.indexOf(second), 1);
    kit.until(game => game.turn.number === 3 && main1(game));
    kit.me.library.push(second);
    expect(kit.card(first).playBy).toBe("u0");
    kit.until(game => game.turn.number === 4);
    expect(kit.card(first).playBy).toBeUndefined();
    expect(kit.card(second).playBy).toBe("u0");
  });
});

describe("Paket L: Kampf und Auswahl", () => {
  it("Auron: exiliert nur schwächere Kreaturen des angegriffenen Spielers, bis er geht", () => {
    const kit = newGame([BEAR, GIANT, { name: "Auron", type: "Creature — Human", power: 2, toughness: 5, text: "Shooting Star — Whenever Auron attacks, put a +1/+1 counter on it. When you do, exile target creature defending player controls with power less than Auron's power until Auron leaves the battlefield." }], { players: 3 });
    const id = kit.put("u0", "Auron");
    const bear = kit.put("u1", "Bär");
    kit.put("u1", "Riese");
    kit.put("u2", "Bär");
    kit.attack([id]);
    let offered = null;
    kit.until(game => game.turn.phase === "main2" || kit.foe.exile.length > 0, [choice => (offered = [...choice.options])]);
    expect(offered).toEqual([bear]);
    expect(kit.power(id)).toBe(3);
    kit.card(id).damage = 99;
    kit.until(() => kit.me.graveyard.includes(id));
    expect(kit.foe.battlefield).toContain(bear);
  });

  it("Conformer Shuriken: tappt das Ziel und gleicht die Stärke mit Markern aus", () => {
    const kit = newGame([BEAR, GIANT, { name: "Shuriken", type: "Artifact — Equipment", text: "Equipped creature has \"Whenever this creature attacks, tap target creature defending player controls. If that creature has greater power than this creature, put a number of +1/+1 counters on this creature equal to the difference.\"\nEquip {2}" }]);
    const bear = kit.put("u0", "Bär");
    kit.card(kit.put("u0", "Shuriken")).attachedTo = bear;
    const giant = kit.put("u1", "Riese");
    kit.attack([bear]);
    kit.until(() => kit.card(giant).tapped);
    expect(kit.power(bear)).toBe(5);
  });

  it("Giant Space Amoeba: -3/-0 und eine Kopie", () => {
    const kit = newGame([GIANT, { name: "Amöbe", type: "Creature — Germ", power: 3, toughness: 3, text: "Whenever this creature attacks, target creature defending player controls gets -3/-0 until end of turn, then create a token that's a copy of this creature." }]);
    const id = kit.put("u0", "Amöbe");
    const giant = kit.put("u1", "Riese");
    kit.attack([id]);
    kit.until(() => kit.power(giant) === 2);
    expect(kit.me.battlefield.filter(cardId => kit.def(cardId).name === "Amöbe").length).toBe(2);
  });

  it("Cait Sith: +X/+0 in Höhe des Manawerts der exilierten Karte", () => {
    const kit = newGame([GIANT, { name: "Cait Sith", type: "Creature — Cat", power: 2, toughness: 2, text: "Lucky Slots — At the beginning of combat on your turn, scry 1, then exile the top card of your library. You may play that card this turn. When you exile a card this way, target creature you control gets +X/+0 until end of turn, where X is that card's mana value." }]);
    const id = kit.put("u0", "Cait Sith");
    stackTop(kit, "u0", "Riese");
    kit.until(game => game.turn.phase === "attackers" && game.stack.length === 0 && !game.choice, [[id], []]);
    expect(kit.power(id)).toBe(7);
  });

  it("Gogo: Kopie, beide +2/+0, Eile und Angriffspflicht", () => {
    const kit = newGame([GIANT, { name: "Gogo", type: "Legendary Creature — Wizard", power: 2, toughness: 4, text: "At the beginning of combat on your turn, you may have Gogo become a copy of another target creature you control until end of turn, except its name is Gogo. If you do, Gogo and that creature each get +2/+0 and gain haste until end of turn and attack this turn if able." }]);
    const id = kit.put("u0", "Gogo");
    const giant = kit.put("u0", "Riese", "battlefield", { sick: true });
    kit.until(game => game.turn.phase === "attackers" && game.stack.length === 0 && !game.choice);
    expect([kit.power(id), kit.power(giant)]).toEqual([7, 7]);
    expect(kit.act("u0", { type: "declareAttackers", attackers: [{ id, target: "u1" }] }).ok).toBe(false);
    kit.attack([id, giant]);
  });

  it("T'Pring: Kampf der gewählten Kreaturen, je gestorbener Kreatur eine Karte für dich", () => {
    const kit = newGame([BEAR, { name: "T'Pring", type: "Creature — Vulcan", cost: "{G}", power: 1, toughness: 3, text: "Kal-if-fee — When T'Pring enters, choose another target creature you control and target creature an opponent controls. You may have the chosen creatures fight each other. Whenever a creature that fought this way dies this turn, you draw a card." }]);
    kit.lands("u0", 1);
    const mine = kit.put("u0", "Bär");
    const theirs = kit.put("u1", "Bär");
    kit.cast(kit.put("u0", "T'Pring", "hand"), {}, [[mine], [theirs], ["yes"]]);
    kit.settle();
    expect(kit.me.graveyard).toContain(mine);
    expect(kit.foe.graveyard).toContain(theirs);
    expect([kit.me.hand.length, kit.foe.hand.length]).toEqual([2, 0]);
  });

  it("Palace Jailer: die Kreatur kehrt zurück, sobald ein Gegner Monarch wird", () => {
    const kit = newGame([BEAR, { name: "Jailer", type: "Creature — Human Soldier", cost: "{G}", power: 2, toughness: 2, text: "When this creature enters, you become the monarch.\nWhen this creature enters, exile target creature an opponent controls until an opponent becomes the monarch." }]);
    kit.lands("u0", 1);
    const bear = kit.put("u1", "Bär");
    kit.cast(kit.put("u0", "Jailer", "hand"));
    expect(kit.game.monarch).toBe("u0");
    expect(kit.foe.exile).toEqual([bear]);
    const other = kit.put("u1", "Bär");
    kit.until(game => game.turn.active === "u1" && game.turn.phase === "attackers");
    expect(kit.act("u1", { type: "declareAttackers", attackers: [{ id: other, target: "u0" }] }).ok).toBe(true);
    for (let i = 0; i < 20 && kit.game.monarch === "u0"; i += 1) kit.game.combat?.phaseWaiting ? kit.act("u0", { type: "declareBlockers", blocks: [] }) : kit.act(kit.game.priority, { type: "pass" });
    expect(kit.game.monarch).toBe("u1");
    expect(kit.foe.battlefield).toContain(bear);
  });

  it.each([["yes", 3, 20], ["no", 0, 10]])("Combustible Gearhulk: Gegner antwortet %s", (answer, cards, life) => {
    const kit = newGame([GIANT, { name: "Gearhulk", type: "Artifact Creature — Construct", cost: "{G}", power: 6, toughness: 6, text: "When this creature enters, target opponent may have you draw three cards. If the player doesn't, you mill three cards, then this creature deals damage to that player equal to the total mana value of those cards." }]);
    kit.lands("u0", 1);
    stackTop(kit, "u0", "Riese", "Forest", "Riese");
    kit.cast(kit.put("u0", "Gearhulk", "hand"), {}, [["u1"], choice => (expect(choice.userId).toBe("u1"), [answer])]);
    expect(kit.me.hand.length).toBe(cards);
    expect(kit.foe.life).toBe(life);
  });
});

describe("Paket L: Suchen, Friedhof, Leben", () => {
  const PLAINS = { name: "Plains", type: "Basic Land — Plains" };
  const SCHOLAR = { name: "Scholar", type: "Creature — Human Scout", power: 1, toughness: 1, text: "This creature enters with a +1/+1 counter on it.\n{T}, Remove a counter from a permanent you control: Search your library for a Plains card and reveal it. If an opponent controls more lands than you, you may put that card onto the battlefield tapped. If you don't put the card onto the battlefield, put it into your hand. Then shuffle." };

  it.each([[2, "battlefield"], [0, "hand"]])("Scholar of New Horizons: Gegner hat %i Länder → %s", (lands, zone) => {
    const kit = newGame([PLAINS, SCHOLAR]);
    const id = kit.put("u0", "Scholar");
    kit.card(id).counters["+1/+1"] = 1;
    kit.lands("u1", lands);
    activate(kit, id, { pay: [id] }, [choice => [choice.options[0]]]);
    expect(kit.me[zone].filter(cardId => kit.def(cardId).name === "Plains").length).toBe(1);
  });

  it.each([[3, "hand"], [7, "battlefield"]])("Aerith: %i Leben erhalten → %s", (gained, zone) => {
    const kit = newGame([BEAR, { name: "Aerith", type: "Creature — Human Cleric", power: 3, toughness: 5, text: "Raise — At the beginning of your end step, if you gained life this turn, return target creature card from your graveyard to your hand. If you gained 7 or more life this turn, return that card to the battlefield instead." }]);
    kit.put("u0", "Aerith");
    const bear = kit.put("u0", "Bär", "graveyard");
    kit.me.lifeGainTurn = kit.game.turn.number;
    kit.me.lifeGained = gained;
    toEnd(kit);
    expect(kit.me[zone]).toContain(bear);
  });

  it("G'raha Tia: zahlt Leben in Höhe des Manawerts für einen Hero mit Markern (einmal je Zug)", () => {
    const kit = newGame([RELIC, { name: "G'raha", type: "Creature — Cat Wizard", power: 3, toughness: 3, text: "Throw Wide the Gates — Whenever you cast a noncreature spell, you may pay X life, where X is that spell's mana value. If you do, create a 1/1 colorless Hero creature token and put X +1/+1 counters on it. Do this only once each turn." }]);
    kit.put("u0", "G'raha");
    kit.lands("u0", 6);
    kit.cast(kit.put("u0", "Relikt", "hand"));
    kit.cast(kit.put("u0", "Relikt", "hand"));
    const heroes = kit.me.battlefield.filter(id => kit.def(id).name === "Hero");
    expect(heroes.map(kit.power)).toEqual([4]);
    expect(kit.me.life).toBe(17);
  });

  it("Krile: nur Kreaturenkarten mit genau dem Manawert des Zaubers", () => {
    const kit = newGame([RELIC, BEAR, { name: "Ork", type: "Creature — Orc", mv: 3, power: 3, toughness: 3 }, { name: "Krile", type: "Creature — Dwarf Wizard", power: 2, toughness: 4, text: "Trace Aether — Whenever you cast a noncreature spell, you may return target creature card with mana value equal to that spell's mana value from your graveyard to your hand. Do this only once each turn." }]);
    kit.put("u0", "Krile");
    kit.lands("u0", 3);
    kit.put("u0", "Bär", "graveyard");
    const orc = kit.put("u0", "Ork", "graveyard");
    kit.cast(kit.put("u0", "Relikt", "hand"), {}, [choice => (expect(choice.options).toEqual([orc]), [orc])]);
    expect(kit.me.hand).toEqual([orc]);
  });

  it("Janice Rand: Marker auf den Kommandanten, erstes Land getappt aufs Feld", () => {
    const kit = newGame([BEAR, { name: "Rand", type: "Creature — Human", power: 1, toughness: 1, text: "Whenever a commander you control enters or attacks, put a +1/+1 counter on it, then reveal cards from the top of your library until you reveal a land card. Put that card onto the battlefield tapped and the rest on the bottom of your library in a random order." }]);
    kit.put("u0", "Rand");
    const boss = kit.put("u0", "Bär");
    kit.card(boss).cmd = true;
    const [land, top] = stackTop(kit, "u0", "Forest", "Bär");
    kit.attack([boss]);
    kit.until(() => kit.me.battlefield.includes(land));
    expect(kit.card(boss).counters["+1/+1"]).toBe(1);
    expect(kit.card(land).tapped).toBe(true);
    expect(kit.me.library[0]).toBe(top);
  });

  it("Chief Scott: Kreatur aus der Hand mit X zusätzlichen Markern", () => {
    const kit = newGame([BEAR, PEAK, { name: "Scott", type: "Creature — Human", power: 2, toughness: 2, text: "Strange new worlds — {6}, {T}: You may put a creature or Spacecraft card from your hand onto the battlefield. It enters with X additional +1/+1 counters on it if it's a creature and X additional charge counters on it if it's a Spacecraft, where X is the number of differently named lands you control." }]);
    const id = kit.put("u0", "Scott");
    kit.lands("u0", 5);
    kit.put("u0", "Mountain");
    const bear = kit.put("u0", "Bär", "hand");
    activate(kit, id);
    expect(kit.me.battlefield).toContain(bear);
    expect(kit.card(bear).counters).toEqual({ "+1/+1": 2 });
  });
});

describe("Paket L: Sagas", () => {
  it("Magus Sisters: jedes Kapitel wählt zufällig einen von drei Modi", () => {
    const kit = newGame([BEAR, { name: "Schwestern", type: "Enchantment Creature — Saga Faerie", cost: "{G}", power: 5, toughness: 5, text: "I, II, III — Choose one at random —\n• Combine Powers! — Put three +1/+1 counters on target creature.\n• Defense! — Put a shield counter on target creature. You gain 3 life.\n• Fight! — This creature fights up to one target creature an opponent controls." }]);
    kit.lands("u0", 1);
    const enemy = kit.put("u1", "Bär");
    const id = kit.put("u0", "Schwestern", "hand");
    const rules = kit.def(id).rules;
    expect(rules.triggers.map(trigger => [trigger.chapter, trigger.random, trigger.modes.length])).toEqual([[1, true, 3], [2, true, 3], [3, true, 3]]);
    kit.cast(id, {}, [choice => [choice.options.find(option => option === (choice.options.includes(id) ? id : enemy))]]);
    const card = kit.card(id);
    expect(Boolean(card.counters["+1/+1"] === 3 || (card.counters.shield === 1 && kit.me.life === 23) || kit.foe.graveyard.includes(enemy))).toBe(true);
  });

  it("Unification: Besitzer zieht zwei und mischt ein; Raumschiff aus dem Friedhof; beide ziehen", () => {
    const kit = newGame([BEAR, { name: "Shuttle", type: "Artifact — Spacecraft" }, { name: "Unification", type: "Enchantment — Saga", cost: "{G}", text: "I — The owner of up to one target creature draws two cards, then shuffles that creature into their library.\nII — You may put a Spacecraft card from your hand or graveyard onto the battlefield.\nIII — You and target opponent each draw two cards." }]);
    kit.lands("u0", 1);
    const bear = kit.put("u1", "Bär");
    const ship = kit.put("u0", "Shuttle", "graveyard");
    kit.cast(kit.put("u0", "Unification", "hand"), {}, [[bear]]);
    expect(kit.foe.hand.length).toBe(2);
    expect(kit.foe.library.includes(bear) || kit.foe.hand.includes(bear)).toBe(true);
    kit.until(game => game.turn.number === 3 && main1(game), []);
    expect(kit.me.battlefield).toContain(ship);
  });

  it("Yojimbo: Angriffssteuer bis zum nächsten eigenen Zug, Treasure je starkem Gegner", () => {
    const TEXT = "I — Exile target artifact, enchantment, or tapped creature an opponent controls.\nII, III — Until your next turn, creatures can't attack you unless their controller pays {2} for each of those creatures.\nIV — Create X Treasure tokens, where X is the number of opponents who control a creature with power 4 or greater.";
    const kit = newGame([BEAR, GIANT, RELIC, { name: "Yojimbo", type: "Enchantment Creature — Saga Samurai", cost: "{G}", power: 5, toughness: 5, text: TEXT }]);
    kit.lands("u0", 1);
    kit.put("u1", "Bär");
    const giant = kit.put("u1", "Riese");
    const relic = kit.put("u1", "Relikt");
    const id = kit.put("u0", "Yojimbo", "hand");
    kit.cast(id, {}, [choice => (expect(choice.options).toEqual([relic]), [relic])]); // ungetappte Kreaturen sind kein Ziel
    expect(kit.foe.exile).toEqual([relic]);
    kit.until(game => game.turn.number === 4 && game.turn.phase === "attackers"); // Kapitel II lief in Zug 3
    expect(kit.act("u1", { type: "declareAttackers", attackers: [{ id: giant, target: "u0" }] }).ok).toBe(false);
    kit.lands("u1", 2);
    expect(kit.act("u1", { type: "declareAttackers", attackers: [{ id: giant, target: "u0" }] }).ok).toBe(true);
    kit.card(id).counters.lore = 3;
    kit.until(game => game.turn.number === 5 && main1(game));
    expect(kit.me.attackTaxTurn).toBeUndefined();
    expect(kit.me.battlefield.filter(cardId => kit.def(cardId).name === "Treasure").length).toBe(1);
  });
});
