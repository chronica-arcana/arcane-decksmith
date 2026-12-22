import { describe, expect, it } from "vitest";
import { gameView } from "./gameLogic.js";
import { newGame } from "./testkit.js";

const BEAR = { name: "Bär", type: "Creature — Bear", cost: "{1}{G}", power: 2, toughness: 2 };
const SAGE = { name: "Magier", type: "Creature — Human Wizard", cost: "{1}{G}", power: 1, toughness: 1 };
const BLADE = { name: "Klinge", type: "Artifact — Equipment", cost: "{1}", text: "Equipped creature gets +1/+0.\nEquip {1}" };
const ASSIM = "(To assimilate a card, put it onto the battlefield under your control with a +1/+1 counter. It's a Borg artifact creature and loses all other creature types.)";
const main2 = game => game.turn.phase === "main2" && game.stack.length === 0 && !game.choice;

describe("Paket K: Assimilieren", () => {
  const QUEEN = { name: "The Borg Queen", type: "Legendary Artifact Creature — Borg Noble", cost: "{G}", power: 3, toughness: 3, text: `Artifact creatures you control get +2/+2.\nWhenever The Borg Queen enters or attacks, target opponent exiles cards from the top of their library until they exile a creature card. Assimilate that card. They put the rest on the bottom in a random order. ${ASSIM}` };

  it("The Borg Queen: exiliert bis zur Kreatur, assimiliert sie, der Rest geht unter die Bibliothek", () => {
    const kit = newGame([BEAR, QUEEN]);
    const { game, me, foe } = kit;
    // oben: Wald, Wald, Bär
    const bear = foe.library.splice(foe.library.findIndex(id => kit.def(id).name === "Bär"), 1)[0];
    const forests = [kit.put("u1", "Forest", "exile"), kit.put("u1", "Forest", "exile")];
    foe.exile.length = 0;
    foe.library.push(bear, ...forests);
    const size = foe.library.length;
    kit.lands("u0", 1);
    kit.cast(kit.put("u0", "The Borg Queen", "hand"));
    expect(me.battlefield).toContain(bear);
    expect(kit.def(bear)).toMatchObject({ typeLine: "Artifact Creature — Borg", types: { artifact: true, creature: true } });
    expect(kit.power(bear)).toBe(2 + 1 + 2); // Marker und Bonus der Königin
    expect(foe.library.length).toBe(size - 1);
    expect(foe.exile).toEqual([]);
    expect(forests.every(id => foe.library.indexOf(id) < 2)).toBe(true);
    // stirbt der Borg, landet die Karte beim Besitzer und ist wieder ein Bär
    game.cards[bear].damage = 99;
    kit.act("u0", { type: "pass" });
    kit.until(() => foe.graveyard.includes(bear));
    expect(kit.def(bear).typeLine).toBe("Creature — Bear");
  });

  it("Gift of Perfection: eine der aufgedeckten Kreaturen, alle anderen Karten nach unten", () => {
    const kit = newGame([BEAR, { name: "Geschenk", type: "Sorcery", cost: "{G}", text: `Each opponent reveals cards from the top of their library until they reveal a creature card. Assimilate one of the creature cards revealed this way. Then each opponent puts the other cards they revealed this way on the bottom of their library in a random order. ${ASSIM}` }], { players: 3 });
    const { game, me } = kit;
    kit.lands("u0", 1);
    const sizes = [game.players.u1.library.length, game.players.u2.library.length];
    let picked;
    kit.cast(kit.put("u0", "Geschenk", "hand"), {}, [choice => (expect(choice.options).toHaveLength(2), (picked = choice.options[1]), [picked])]);
    expect(me.battlefield).toContain(picked);
    expect(game.players.u1.library.length + game.players.u2.library.length).toBe(sizes[0] + sizes[1] - 1);
  });

  it("Assimilate the Wounded: nur Kreaturen, die in diesem Zug gestorben sind", () => {
    const kit = newGame([BEAR, { name: "Verwundete", type: "Instant", cost: "{G}", text: "For each opponent, assimilate up to one target creature card from that player's graveyard that was put there from the battlefield this turn." }]);
    const { game, me } = kit;
    const old = kit.put("u1", "Bär", "graveyard");
    const fresh = kit.put("u1", "Bär", "graveyard");
    game.cards[fresh].diedTurn = game.turn.number;
    kit.lands("u0", 1);
    const id = kit.put("u0", "Verwundete", "hand");
    expect(kit.act("u0", { type: "cast", id, targets: [old, "", "", "", ""] }).ok).toBeFalsy();
    kit.cast(id, { targets: [fresh, "", "", "", ""] });
    expect(me.battlefield).toContain(fresh);
    expect(game.cards[fresh].counters["+1/+1"]).toBe(1);
  });

  it("Assimilation Assessor: assimiliert eine von ihm exilierte Kreatur", () => {
    const kit = newGame([BEAR, { name: "Prüfer", type: "Artifact Creature — Borg", cost: "{G}", power: 2, toughness: 2, text: "When this creature enters, exile target opponent's graveyard.\nWhenever this creature attacks, assimilate a creature card exiled with it." }]);
    const { game, me, foe } = kit;
    const bear = kit.put("u1", "Bär", "graveyard");
    kit.put("u1", "Forest", "graveyard");
    const other = kit.put("u1", "Bär", "exile"); // nicht vom Prüfer exiliert
    kit.lands("u0", 1);
    const judge = kit.put("u0", "Prüfer", "hand");
    kit.cast(judge);
    expect(foe.exile).toContain(bear);
    game.cards[judge].sinceSeq = 0;
    kit.attack([judge]);
    kit.settle();
    expect(me.battlefield).toContain(bear);
    expect(foe.exile).toContain(other);
  });

  it("The Best of Both Worlds: übernimmt eine Kreatur und gibt sie in Kapitel III zurück", () => {
    const kit = newGame([BEAR, { name: "Beste Welten", type: "Enchantment — Saga", cost: "{G}", text: "(As this Saga enters and after your draw step, add a lore counter. Sacrifice after III.)\nI — Assimilate target nonartifact creature an opponent controls.\nII — Artifact creatures you control get +2/+2 until end of turn.\nIII — Exile the Borg assimilated with this Saga, then return it to the battlefield under its owner's control." }]);
    const { game, me, foe } = kit;
    const bear = kit.put("u1", "Bär");
    kit.lands("u0", 1);
    const saga = kit.put("u0", "Beste Welten", "hand");
    kit.cast(saga);
    expect(me.battlefield).toContain(bear);
    expect(kit.def(bear).typeLine).toBe("Artifact Creature — Borg");
    game.cards[saga].counters.lore = 2;
    kit.until(g => g.turn.active === "u0" && g.turn.number > 1 && me.graveyard.includes(saga));
    expect(foe.battlefield).toContain(bear);
    expect(kit.def(bear).typeLine).toBe("Creature — Bear");
    expect(game.cards[bear].counters["+1/+1"] ?? 0).toBe(0);
  });
});

describe("Paket K: zusätzliche Kampfphasen, Rebound, Exert", () => {
  it("Own the Day: Angreifer enttappen, zusätzlicher Kampf und zusätzliche Hauptphase, billiger je angegriffenem Gegner", () => {
    const kit = newGame([BEAR, { name: "Tagwerk", type: "Sorcery", cost: "{2}{G}", text: "Battlefront — This spell costs {1} less to cast for each opponent you attacked this turn.\nUntap all creatures that attacked this turn. After this main phase, there is an additional combat phase followed by an additional main phase." }]);
    const { game, foe } = kit;
    const bear = kit.put("u0", "Bär");
    const lazy = kit.put("u0", "Bär");
    game.cards[lazy].tapped = true;
    kit.lands("u0", 2); // {3} minus {1}
    const spell = kit.put("u0", "Tagwerk", "hand");
    expect(kit.act("u0", { type: "cast", id: spell, targets: [] }).ok).toBeFalsy();
    kit.attack([bear]);
    kit.until(main2);
    expect(foe.life).toBe(18);
    kit.cast(spell);
    expect(game.cards[bear].tapped).toBe(false);
    expect(game.cards[lazy].tapped).toBe(true);
    kit.attack([bear]);
    kit.until(main2);
    expect(foe.life).toBe(16);
    expect(game.turn.number).toBe(1);
    kit.until(g => g.turn.number === 2);
  });

  it("Tifa: nach dem ersten Kampf folgt genau ein weiterer direkt danach", () => {
    const kit = newGame([{ name: "Tifa", type: "Legendary Creature — Human Monk", cost: "{G}", power: 7, toughness: 7, text: "Melee\nWhenever one or more creatures you control with power 7 or greater deal combat damage to a player, untap all creatures you control. If it's the first combat phase of your turn, there is an additional combat phase after this phase." }]);
    const { game, foe } = kit;
    foe.life = 40;
    const tifa = kit.put("u0", "Tifa");
    kit.attack([tifa]);
    const phases = [];
    kit.until(g => (phases.push(g.turn.phase), g.turn.phase === "attackers"));
    expect(phases).not.toContain("main2");
    expect(foe.life).toBe(32);
    kit.attack([tifa]);
    kit.until(main2);
    expect(foe.life).toBe(23);
    expect(game.cards[tifa].tapped).toBe(false); // enttappt erneut, aber kein dritter Kampf
    kit.until(g => g.turn.number === 2);
  });

  it("World at War: Kampf nach der zweiten Hauptphase, Rebound im nächsten eigenen Zug, danach Friedhof", () => {
    const kit = newGame([BEAR, { name: "Weltkrieg", type: "Sorcery", cost: "{G}", text: "After the second main phase this turn, there's an additional combat phase followed by an additional main phase. At the beginning of that combat, untap all creatures that attacked this turn.\nRebound (If you cast this spell from your hand, exile it as it resolves.)" }]);
    const { game, me, foe } = kit;
    const bear = kit.put("u0", "Bär");
    kit.lands("u0", 1);
    const spell = kit.put("u0", "Weltkrieg", "hand");
    kit.cast(spell);
    expect(me.exile).toContain(spell);
    kit.attack([bear]);
    kit.until(main2);
    kit.attack([bear]);
    kit.until(main2);
    expect(foe.life).toBe(16);
    kit.until(g => g.turn.number === 3 && g.turn.phase === "main1");
    expect(gameView(game, "u0").players[0].exile.find(card => card.id === spell).play.ok).toBe(true);
    kit.cast(spell);
    expect(me.graveyard).toContain(spell);
  });

  it("Rebound verfällt, wenn er nicht genutzt wird", () => {
    const kit = newGame([{ name: "Echo", type: "Sorcery", cost: "{G}", text: "You gain 1 life. If this spell was cast from your hand, draw a card.\nRebound" }]);
    const { me } = kit;
    kit.lands("u0", 1);
    const spell = kit.put("u0", "Echo", "hand");
    kit.cast(spell);
    expect(me.hand).toHaveLength(1); // „if this spell was cast from your hand“
    kit.until(g => g.turn.number === 5 && g.turn.phase === "main1");
    expect(me.exile).toContain(spell);
    expect(kit.act("u0", { type: "cast", id: spell, targets: [] }).ok).toBeFalsy();
  });

  it("Combat Celebrant: verausgabt sich, enttappt die anderen und bleibt danach getappt", () => {
    const kit = newGame([BEAR, { name: "Kämpferin", type: "Creature — Human Warrior", cost: "{G}", power: 4, toughness: 1, text: "If this creature hasn't been exerted this turn, you may exert it as it attacks. When you do, untap all other creatures you control and after this phase, there is an additional combat phase." }]);
    const { game, foe } = kit;
    const bear = kit.put("u0", "Bär");
    const celebrant = kit.put("u0", "Kämpferin");
    kit.attack([bear, celebrant]);
    kit.settle([["yes"]]);
    expect(game.cards[bear].tapped).toBe(false);
    expect(game.cards[celebrant].tapped).toBe(true);
    kit.attack([bear]);
    kit.until(main2);
    expect(foe.life).toBe(20 - 6 - 2);
    kit.until(g => g.turn.number === 3 && g.turn.phase === "main1");
    expect(game.cards[celebrant].tapped).toBe(true); // enttappt im nächsten Segment nicht
  });
});

describe("Paket K: Ausphasen", () => {
  it("Clever Concealment: samt Ausrüstung weg bis zum eigenen Zug, ohne „enters“ und ohne Verlassen-Auslöser", () => {
    const kit = newGame([BEAR, BLADE, { name: "Tarnung", type: "Instant", cost: "{G}", text: "Any number of target nonland permanents you control phase out." }]);
    const { game, me } = kit;
    const bear = kit.put("u0", "Bär");
    const blade = kit.put("u0", "Klinge");
    game.cards[blade].attachedTo = bear;
    game.cards[bear].counters["+1/+1"] = 1;
    kit.lands("u0", 1);
    kit.cast(kit.put("u0", "Tarnung", "hand"), { targets: [bear, "", "", "", "", "", "", "", "", ""] });
    expect(me.battlefield).not.toContain(bear);
    expect(me.battlefield).not.toContain(blade);
    expect(gameView(game, "u1").players[0].phased.map(card => card.name)).toEqual(["Bär", "Klinge"]);
    kit.until(g => g.turn.number === 2);
    expect(me.battlefield).not.toContain(bear);
    kit.until(g => g.turn.number === 3);
    expect(me.battlefield).toContain(bear);
    expect(game.cards[blade].attachedTo).toBe(bear);
    expect(kit.power(bear)).toBe(4);
  });

  it("U.S.S. Defiant: phast sich selbst und eine Kreatur aus", () => {
    const kit = newGame([BEAR, { name: "Defiant", type: "Legendary Artifact — Spacecraft", cost: "{G}", text: "Flash\nWhen Defiant enters, it and up to one target creature you control phase out." }]);
    const bear = kit.put("u0", "Bär");
    kit.lands("u0", 1);
    const ship = kit.put("u0", "Defiant", "hand");
    kit.cast(ship, {}, [[bear]]);
    expect(kit.me.phased).toEqual([ship, bear]);
  });
});

describe("Paket K: Marker übertragen", () => {
  const YUNA = { name: "Yuna", type: "Legendary Creature — Human Cleric", cost: "{G}", power: 2, toughness: 4, text: "Grand Summon — {T}: Add one mana of any color. When you next cast a creature spell this turn, that creature enters with two additional +1/+1 counters on it.\nWhenever another permanent you control is put into a graveyard from the battlefield, if it had one or more counters on it, you may put that number of +1/+1 counters on target creature." };

  it("Yuna: Marker eines gestorbenen Permanents (auch Spielstein) gehen über; Grand Summon gibt zwei Marker", () => {
    const kit = newGame([BEAR, YUNA]);
    const { game, me } = kit;
    const yuna = kit.put("u0", "Yuna");
    const dying = kit.put("u0", "Bär");
    const heir = kit.put("u0", "Bär");
    game.cards[dying].token = true;
    game.cards[dying].counters = { "+1/+1": 2, stun: 1 };
    game.cards[dying].damage = 99;
    kit.lands("u0", 1);
    const next = kit.put("u0", "Bär", "hand");
    kit.cast(next, { tap: [yuna, me.battlefield.at(-1)] }, [[heir]]);
    kit.settle([[heir]]);
    expect(game.cards[heir].counters["+1/+1"]).toBe(3);
    expect(game.cards[next].counters["+1/+1"]).toBe(2);
  });

  it("Resourceful Defense: dieselben Marker beim Verlassen (auch auf die Hand)", () => {
    const kit = newGame([BEAR, { name: "Abwehr", type: "Enchantment", cost: "{G}", text: "Whenever a permanent you control leaves the battlefield, if it had counters on it, put those counters on target permanent you control." }, { name: "Rückruf", type: "Instant", cost: "{G}", text: "Return target creature to its owner's hand." }]);
    const { game } = kit;
    kit.put("u0", "Abwehr");
    const leaver = kit.put("u0", "Bär");
    const heir = kit.put("u0", "Bär");
    game.cards[leaver].counters = { "+1/+1": 1, shield: 2 };
    kit.lands("u0", 1);
    kit.cast(kit.put("u0", "Rückruf", "hand"), { targets: [leaver] }, [[heir]]);
    expect(game.cards[heir].counters).toMatchObject({ "+1/+1": 1, shield: 2 });
  });

  it("Zack Fair: Marker und Ausrüstung gehen an die gerettete Kreatur", () => {
    const kit = newGame([BEAR, BLADE, { name: "Zack", type: "Legendary Creature — Human Soldier", cost: "{G}", power: 0, toughness: 1, text: "Zack enters with a +1/+1 counter on it.\n{1}, Sacrifice Zack: Target creature you control gains indestructible until end of turn. Put Zack's counters on that creature and attach an Equipment that was attached to Zack to that creature." }]);
    const { game } = kit;
    kit.lands("u0", 2);
    const zack = kit.put("u0", "Zack", "hand");
    kit.cast(zack);
    const blade = kit.put("u0", "Klinge");
    game.cards[blade].attachedTo = zack;
    const bear = kit.put("u0", "Bär");
    expect(kit.act("u0", { type: "activate", id: zack, index: 0, targets: [bear] }).error ?? "ok").toBe("ok");
    kit.settle();
    expect(kit.power(bear)).toBe(4);
    expect(game.cards[blade].attachedTo).toBe(bear);
  });

  it("Sin: nimmt Marker weg, kommt mit doppelt so vielen und vererbt sie beim Tod", () => {
    const kit = newGame([BEAR, { name: "Sin", type: "Legendary Creature — Leviathan Avatar", cost: "{G}", power: 5, toughness: 5, text: "Flying, trample\nAs Sin enters, remove all counters from any number of artifacts, creatures, and enchantments. Sin enters with X +1/+1 counters on it, where X is twice the number of counters removed this way.\nWhen Sin dies, put its counters on target creature you control, then shuffle this card into its owner's library." }]);
    const { game, me } = kit;
    const mine = kit.put("u0", "Bär");
    const theirs = kit.put("u1", "Bär");
    game.cards[mine].counters = { "+1/+1": 1 };
    game.cards[theirs].counters = { "+1/+1": 2 };
    kit.lands("u0", 1);
    const sin = kit.put("u0", "Sin", "hand");
    kit.cast(sin, {}, [[mine, theirs]]);
    expect(game.cards[sin].counters["+1/+1"]).toBe(6);
    expect(game.cards[theirs].counters).toEqual({});
    game.cards[sin].damage = 99;
    kit.act("u0", { type: "pass" });
    kit.settle([[mine]]);
    expect(game.cards[mine].counters["+1/+1"]).toBe(6);
    expect(me.library).toContain(sin);
  });

  it("Forgotten Ancient: verteilt Marker auf mehrere Kreaturen", () => {
    const kit = newGame([BEAR, SAGE, { name: "Urahn", type: "Creature — Elemental", cost: "{G}", power: 0, toughness: 3, text: "At the beginning of your upkeep, you may move any number of +1/+1 counters from this creature onto other creatures." }]);
    const { game } = kit;
    const old = kit.put("u0", "Urahn");
    const a = kit.put("u0", "Bär");
    const b = kit.put("u0", "Magier");
    game.cards[old].counters["+1/+1"] = 5;
    kit.until(g => g.turn.number === 3 && g.choice, []);
    kit.settle([[a], ["2"], [b], ["1"], []]);
    expect([old, a, b].map(id => game.cards[id].counters["+1/+1"])).toEqual([2, 2, 1]);
  });

  it("Together Forever: die gewählte Kreatur kehrt beim Sterben auf die Hand zurück", () => {
    const kit = newGame([BEAR, { name: "Für immer", type: "Enchantment", cost: "{G}", text: "{1}: Choose target creature with a counter on it. When that creature dies this turn, return that card to its owner's hand." }]);
    const { game, me } = kit;
    const bond = kit.put("u0", "Für immer");
    const bear = kit.put("u0", "Bär");
    game.cards[bear].counters["+1/+1"] = 1;
    kit.lands("u0", 1);
    expect(kit.act("u0", { type: "activate", id: bond, index: 0, targets: [bear] }).error ?? "ok").toBe("ok");
    kit.settle();
    game.cards[bear].damage = 99;
    kit.act("u0", { type: "pass" });
    kit.settle();
    expect(me.hand).toContain(bear);
  });

  it("Promise of Loyalty: jeder behält eine Kreatur, die den Wirkenden nicht angreifen kann", () => {
    const kit = newGame([BEAR, { name: "Treueschwur", type: "Sorcery", cost: "{G}", text: "Each player puts a vow counter on a creature they control and sacrifices the rest. Each of those creatures can't attack you or planeswalkers you control for as long as it has a vow counter on it." }]);
    const { game, foe } = kit;
    kit.put("u0", "Bär");
    const keep = kit.put("u1", "Bär");
    const gone = kit.put("u1", "Bär");
    kit.lands("u0", 1);
    kit.cast(kit.put("u0", "Treueschwur", "hand"), {}, [[keep]]);
    expect(foe.graveyard).toContain(gone);
    expect(game.cards[keep].counters.vow).toBe(1);
    kit.until(g => g.turn.number === 2 && g.turn.phase === "attackers");
    expect(kit.act("u1", { type: "declareAttackers", attackers: [{ id: keep, target: "u0" }] }).error).toMatch(/Treue/);
  });
});
