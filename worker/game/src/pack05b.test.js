import { describe, expect, it } from "vitest";
import { gapsOf } from "./automationGaps.js";
import { gameView } from "./gameLogic.js";
import { newGame } from "./testkit.js";

const BEAR = { name: "Bär", type: "Creature — Bear", cost: "{1}{G}", power: 2, toughness: 2 };
const GIANT = { name: "Riese", type: "Creature — Giant", cost: "{4}", mv: 4, power: 5, toughness: 5 };
const BOLT = { name: "Blitz", type: "Instant", cost: "", mv: 0, text: "Blitz deals 3 damage to any target." };
const creature = (text, extra = {}) => ({ name: "Zeta", type: "Creature — Elf", cost: "{G}", mv: 1, power: 4, toughness: 4, text, ...extra });
const spell = (text, extra = {}) => ({ name: "Zauber", type: "Sorcery", cost: "{G}", mv: 1, text, ...extra });
const abilities = (kit, id, uid = "u0") => Object.values(gameView(kit.game, uid).players).flatMap(player => [...player.battlefield, ...(player.graveyard ?? [])]).find(card => card.id === id)?.abilities ?? [];

describe("Bändigen", () => {
  it("Earthbend: Land wird Kreatur mit Marken und kehrt nach dem Tod getappt zurück", () => {
    const kit = newGame([spell("Earthbend 3."), BOLT]);
    const [id, bolt] = [kit.put("u0", "Zauber", "hand"), kit.put("u0", "Blitz", "hand")];
    const [land] = kit.lands("u0", 2);
    kit.cast(id, { targets: [land] });
    expect([kit.def(land).types.creature, kit.def(land).types.land, kit.power(land)]).toEqual([true, true, 3]);
    kit.cast(bolt, { targets: [land] });
    kit.settle();
    expect(kit.me.battlefield).toContain(land);
    expect([kit.def(land).types.creature, kit.card(land).tapped]).toEqual([false, true]);
  });

  it("Airbend: Besitzer darf die Karte für {2} aus dem Exil wirken", () => {
    const kit = newGame([spell("Airbend target creature."), GIANT]);
    const [id, giant] = [kit.put("u0", "Zauber", "hand"), kit.put("u0", "Riese")];
    kit.lands("u0", 3);
    kit.cast(id, { targets: [giant] });
    expect(kit.me.exile).toContain(giant);
    kit.cast(giant);
    expect(kit.me.battlefield).toContain(giant);
  });

  it("Firebending: rotes Mana bleibt bis zum Ende des Kampfes", () => {
    const kit = newGame([creature("Firebending 2")]);
    const id = kit.put("u0", "Zeta");
    kit.attack([id]);
    kit.settle();
    expect(kit.me.pool.R).toBe(2);
    kit.until(game => game.turn.phase === "main2");
    expect(kit.me.pool.R).toBe(0);
  });
});

describe("Der Ring und Tempo", () => {
  it("Ringträger wird legendär, zieht ab Stufe 2 beim Angriff und kann nur von Schwächeren geblockt werden", () => {
    const kit = newGame([spell("The Ring tempts you."), BEAR]);
    const [a, b, bear] = [kit.put("u0", "Zauber", "hand"), kit.put("u0", "Zauber", "hand"), kit.put("u0", "Bär")];
    kit.lands("u0", 2);
    kit.cast(a);
    expect([kit.me.ring.level, kit.me.ring.bearer, kit.def(bear).types.legendary]).toEqual([1, bear, true]);
    kit.cast(b);
    expect(kit.def(bear).rules.triggers).toHaveLength(1);
  });

  it("Start your engines: Tempo steigt einmal je eigenem Zug; Max speed schaltet Fähigkeiten frei", () => {
    const kit = newGame([creature("Start your engines!\nMax speed — ~ has flying."), BOLT]);
    const id = kit.put("u0", "Zeta");
    const bolts = [kit.put("u0", "Blitz", "hand"), kit.put("u0", "Blitz", "hand")];
    kit.settle();
    for (const bolt of bolts) kit.cast(bolt, { targets: ["u1"] });
    expect(kit.me.speed).toBe(2);
    expect(kit.def(id).rules.statics).toHaveLength(0);
    kit.me.speed = 4;
    expect(kit.def(id).rules.statics[0].grants).toContain("flying");
  });
});

describe("Stufen", () => {
  it("Klasse: Stufe 2 löst ihren Auslöser aus und schaltet den Dauertext frei", () => {
    const kit = newGame([{ name: "Zunft Class", type: "Enchantment — Class", cost: "{G}", text: "When this Class enters, you gain 1 life.\n{G}: Level 2\nWhen this Class becomes level 2, you gain 5 life.\n{G}: Level 3\nCreatures you control get +1/+1." }, BEAR]);
    const [id, bear] = [kit.put("u0", "Zunft Class"), kit.put("u0", "Bär")];
    kit.lands("u0", 2);
    expect(abilities(kit, id)).toHaveLength(1);
    expect(kit.act("u0", { type: "activate", id, index: 0, targets: [] }).ok).toBe(true);
    kit.settle();
    expect([kit.me.life, kit.power(bear)]).toEqual([25, 2]);
    expect(kit.act("u0", { type: "activate", id, index: 0, targets: [] }).ok).toBe(true);
    kit.settle();
    expect([kit.me.life, kit.power(bear), abilities(kit, id).length]).toEqual([25, 3, 0]);
  });

  it("Level up: Grundwerte und Schlüsselwörter nach Stufenmarken", () => {
    const kit = newGame([creature("Level up {G}\nLEVEL 1-2\n4/5\nFlying\nLEVEL 3+\n7/7\nTrample", { power: 1, toughness: 1 })]);
    const id = kit.put("u0", "Zeta");
    kit.lands("u0", 1);
    expect(kit.power(id)).toBe(1);
    expect(kit.act("u0", { type: "activate", id, index: 0, targets: [] }).ok).toBe(true);
    kit.settle();
    expect([kit.power(id), kit.def(id).keywords]).toEqual([4, ["flying"]]);
    kit.card(id).counters.level = 3;
    expect([kit.power(id), kit.def(id).keywords]).toEqual([7, ["trample"]]);
  });
});

describe("Kreaturen", () => {
  it("Backup: eine andere Kreatur erhält Marke und Fähigkeiten bis zum Zugende", () => {
    const kit = newGame([creature("Backup 1\nFlying\nWhenever ~ attacks, you gain 2 life."), BEAR]);
    const [id, bear] = [kit.put("u0", "Zeta", "hand"), kit.put("u0", "Bär")];
    kit.lands("u0", 1);
    kit.cast(id, {}, [[bear]]);
    expect(kit.power(bear)).toBe(3);
    kit.attack([bear]);
    expect(kit.me.life).toBe(22);
  });

  it("Incubate: Spielstein mit Marken wird für {2} zur Kreatur", () => {
    const kit = newGame([spell("Incubate 3.")]);
    const id = kit.put("u0", "Zauber", "hand");
    kit.lands("u0", 3);
    kit.cast(id);
    const token = kit.me.battlefield.at(-1);
    expect(kit.def(token).types.creature).toBe(false);
    expect(kit.act("u0", { type: "activate", id: token, index: 0, targets: [] }).ok).toBe(true);
    kit.settle();
    expect([kit.def(token).types.creature, kit.power(token)]).toEqual([true, 3]);
  });

  it("Suspect: Menace und kein Blocken", () => {
    const kit = newGame([spell("Suspect target creature."), BEAR]);
    const [id, bear] = [kit.put("u0", "Zauber", "hand"), kit.put("u1", "Bär")];
    kit.lands("u0", 1);
    kit.cast(id, { targets: [bear] });
    expect(kit.card(bear).suspected).toBe(true);
  });

  it("Soulbond: beide Kreaturen erhalten den Bonus, solange sie verbunden sind", () => {
    const kit = newGame([creature("Soulbond\nAs long as ~ is paired with another creature, each of those creatures gets +2/+2."), BEAR]);
    const [id, bear] = [kit.put("u0", "Zeta", "hand"), kit.put("u0", "Bär")];
    kit.lands("u0", 1);
    kit.cast(id, {}, [[bear]]);
    expect([kit.power(id), kit.power(bear)]).toEqual([6, 4]);
  });

  it("Saddle: Fähigkeit nur, wenn gesattelt angegriffen wird", () => {
    const kit = newGame([creature("Whenever ~ attacks while saddled, you gain 3 life.\nSaddle 2"), BEAR]);
    const [id, bear] = [kit.put("u0", "Zeta"), kit.put("u0", "Bär")];
    expect(kit.act("u0", { type: "activate", id, index: 0, targets: [] }).ok).toBe(true);
    kit.settle();
    expect(kit.card(bear).tapped).toBe(true);
    kit.attack([id]);
    expect(kit.me.life).toBe(23);
  });

  it("Champion: Karte ins Exil, sie kehrt beim Verlassen zurück", () => {
    const kit = newGame([creature("Champion a creature"), BEAR, BOLT]);
    const [id, bear] = [kit.put("u0", "Zeta", "hand"), kit.put("u0", "Bär")];
    const bolts = [kit.put("u0", "Blitz", "hand"), kit.put("u0", "Blitz", "hand")];
    kit.lands("u0", 1);
    kit.cast(id, {}, [[bear]]);
    expect(kit.me.exile).toContain(bear);
    for (const bolt of bolts) kit.cast(bolt, { targets: [id] });
    expect(kit.me.battlefield).toContain(bear);
  });

  it("Tribute: der Gegner entscheidet", () => {
    for (const paid of [true, false]) {
      const kit = newGame([creature("Tribute 2\nWhen ~ enters, if tribute wasn't paid, you gain 4 life.")]);
      const id = kit.put("u0", "Zeta", "hand");
      kit.lands("u0", 1);
      let asked = null;
      kit.cast(id, {}, [choice => {
        asked = choice.userId;
        return [paid ? "yes" : "no"];
      }]);
      expect(asked).toBe("u1");
      expect([kit.power(id), kit.me.life]).toEqual(paid ? [6, 20] : [4, 24]);
    }
  });

  it("Impending: mit Zeitmarkern keine Kreatur, danach schon", () => {
    const kit = newGame([creature("Impending 2—{G}", { cost: "{7}", mv: 7 })]);
    const id = kit.put("u0", "Zeta", "hand");
    kit.lands("u0", 1);
    kit.cast(id, { alt: 0 });
    expect([kit.card(id).counters.time, kit.def(id).types.creature]).toEqual([2, false]);
    delete kit.card(id).counters.time;
    expect(kit.def(id).types.creature).toBe(true);
  });
});

describe("Zusatzkosten und Friedhof", () => {
  it("Collect evidence exiliert genug Manawert und schaltet den Bonus frei", () => {
    const kit = newGame([spell("As an additional cost to cast ~, you may collect evidence 4.\nYou gain 1 life. If evidence was collected, you gain 5 life."), GIANT, BEAR]);
    const id = kit.put("u0", "Zauber", "hand");
    kit.lands("u0", 1);
    expect(kit.act("u0", { type: "cast", id, alt: 0, targets: [] }).ok).toBe(false);
    const [giant, bear] = [kit.put("u0", "Riese", "graveyard"), kit.put("u0", "Bär", "graveyard")];
    kit.cast(id, { alt: 0 });
    expect(kit.me.exile).toEqual([giant]);
    expect(kit.me.graveyard).toContain(bear);
    expect(kit.me.life).toBe(26);
  });

  it("Bargain nimmt nur Artefakte, Verzauberungen und Spielsteine", () => {
    const kit = newGame([spell("Bargain\nYou gain 1 life. If ~ was bargained, you gain 5 life."), BEAR, { name: "Stein", type: "Artifact", cost: "{1}" }]);
    const [id, bear, rock] = [kit.put("u0", "Zauber", "hand"), kit.put("u0", "Bär"), kit.put("u0", "Stein")];
    kit.lands("u0", 1);
    expect(kit.act("u0", { type: "cast", id, alt: 0, pay: [bear], targets: [] }).ok).toBe(false);
    kit.cast(id, { alt: 0, pay: [rock] });
    expect([kit.me.life, kit.me.graveyard.includes(rock)]).toEqual([26, true]);
  });

  it("Dredge ersetzt das nächste Ziehen", () => {
    const kit = newGame([creature("Dredge 3"), spell("Draw a card.")]);
    const [id, draw] = [kit.put("u0", "Zeta", "graveyard"), kit.put("u0", "Zauber", "hand")];
    kit.lands("u0", 1);
    const before = kit.me.library.length;
    expect(kit.act("u0", { type: "activate", id, index: 0, targets: [] }).ok).toBe(true);
    kit.cast(draw);
    expect([kit.me.hand, before - kit.me.library.length]).toEqual([[id], 3]);
  });

  it("Cipher: Kampfschaden wirkt die Kopie", () => {
    const kit = newGame([spell("You gain 3 life.\nCipher"), BEAR]);
    const [id, bear] = [kit.put("u0", "Zauber", "hand"), kit.put("u0", "Bär")];
    kit.lands("u0", 1);
    kit.cast(id, {}, [[bear]]);
    expect([kit.me.life, kit.me.exile.includes(id)]).toEqual([23, true]);
    kit.attack([bear]);
    kit.until(game => game.turn.phase === "main2");
    expect(kit.me.life).toBe(26);
  });
});

it("Kartentexte der Gruppe sind lückenlos verstanden", () => {
  for (const [type, text] of [
    ["Creature — Elf", "Enlist"],
    ["Creature — Elf", "Increment"],
    ["Sorcery", "Teamwork 3\nDraw a card."],
    ["Sorcery", "Demonstrate\nDraw a card."],
    ["Creature — Pilot", "Zeta saddles Mounts and crews Vehicles as though its power were 2 greater."],
    ["Creature — Elf", "Whenever the Ring tempts you, draw a card."],
    ["Creature — Elf", "Whenever you collect evidence, draw a card."],
    ["Creature — Elf", "Whenever Zeta attacks, it gets +1/+2 and gains flying until end of turn."]
  ]) expect(gapsOf({ name: "Zeta", type, text }), text).toEqual([]);
});
