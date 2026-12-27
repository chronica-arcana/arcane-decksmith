import { describe, expect, it } from "vitest";
import { buildSynergyGraph } from "./graph";
import { tagsOf } from "./tags";
import type { SynergyCard } from "./types";

const card = (name: string, typeLine: string, oracleText: string, extra: Partial<SynergyCard> = {}): SynergyCard => ({
  id: name.toLowerCase(), name, typeLine, oracleText, count: 1, manaCost: "", cmc: 3, colorIdentity: [],
  isCommander: false, isBasicLand: false, isOwned: true, isSimulated: false, gameChanger: false, ...extra
});
/** Regeln, die zwei Karten verbinden (Konflikte mit „-“). */
const rules = (a: SynergyCard, b: SynergyCard) =>
  buildSynergyGraph([a, b]).edges.flatMap(edge => edge.reasons.map(reason => (reason.kind === "conflict" ? "-" : "") + reason.ruleId));

const carmen = card("Carmen, Cruel Skymarcher", "Legendary Creature — Vampire Soldier", "Flying\nWhenever a player sacrifices a permanent, put a +1/+1 counter on Carmen and you gain 1 life.\nWhenever Carmen attacks, return up to one target permanent card with mana value less than or equal to Carmen's power from your graveyard to the battlefield.", { cmc: 5 });
const artist = card("Blood Artist", "Creature — Vampire", "Whenever this creature or another creature dies, target player loses 1 life and you gain 1 life.");
const zulaport = card("Zulaport Cutthroat", "Creature — Human Rogue Ally", "Whenever this creature or another creature you control dies, each opponent loses 1 life and you gain 1 life.");
const reaper = card("Midnight Reaper", "Creature — Zombie Knight", "Whenever a nontoken creature you control dies, this creature deals 1 damage to you and you draw a card.");
const wurm = card("Massacre Wurm", "Creature — Phyrexian Wurm", "When this creature enters, creatures your opponents control get -2/-2 until end of turn.\nWhenever a creature an opponent controls dies, that player loses 2 life.", { cmc: 6 });
const tracker = card("Tireless Tracker", "Creature — Human Scout", "Landfall — Whenever a land you control enters, investigate.\nWhenever you sacrifice a Clue, put a +1/+1 counter on this creature.");
const swords = card("Swords to Plowshares", "Instant", "Exile target creature. Its controller gains life equal to its power.");
const vindicate = card("Vindicate", "Sorcery", "Destroy target permanent.");
const shatter = card("Soul Shatter", "Instant", "Each opponent sacrifices a creature or planeswalker with the greatest mana value among creatures and planeswalkers they control.");
const fleshbag = card("Fleshbag Marauder", "Creature — Zombie Warrior", "When this creature enters, each player sacrifices a creature of their choice.");
const seer = card("Viscera Seer", "Creature — Vampire Wizard", "Sacrifice a creature: Scry 1.");
const blossom = card("Bitterblossom", "Kindred Enchantment — Faerie", "At the beginning of your upkeep, you lose 1 life and create a 1/1 black Faerie Rogue creature token with flying.");

describe("Sterben, Opfern und Verbannen", () => {
  it.each([
    ["Verbannen lässt nicht sterben", swords, artist, []],
    ["Zerstören lässt eine gegnerische Kreatur sterben", vindicate, artist, ["kill-payoff"]],
    ["… aber keine eigene", vindicate, zulaport, []],
    ["… und ist kein Opfern", vindicate, carmen, []],
    ["Gegner opfert: „a player sacrifices“", shatter, carmen, ["edict-payoff"]],
    ["Gegner opfert: „a creature dies“", shatter, artist, ["edict-payoff"]],
    ["Gegner opfert: nicht „creature you control dies“", shatter, zulaport, []],
    ["Jeder Spieler opfert: auch eigene Kreaturen", fleshbag, zulaport, ["edict-payoff"]],
    ["Eigenes Outlet löst alles Eigene aus", seer, zulaport, ["outlet-payoff"]],
    ["… aber keine gegnerischen Kreaturen", seer, wurm, []],
    ["Spielsteine lösen „creature dies“ aus", blossom, artist, ["fodder-payoff"]],
    ["… aber nicht „nontoken creature dies“", blossom, reaper, []],
    ["Spielsteine sterben nicht durch Opfern allein", blossom, carmen, []],
    ["Ein Outlet kann auch Nichtspielsteine opfern", seer, reaper, ["outlet-payoff"]],
    ["Hinweis-Belohnung braucht Artefakt-Outlet", seer, tracker, []]
  ])("%s", (_, a, b, expected) => {
    expect(rules(a, b).filter(rule => !["creature-care", "team-boost", "recursion-fodder", "recursion-target", "ramp-commander", "outlet-recursion"].includes(rule) && !rule.startsWith("tribe:"))).toEqual(expected);
  });

  it("ein Boardwipe, der verbannt oder zurückschickt, löst keine Todesfähigkeiten aus", () => {
    expect(rules(card("Wrath of God", "Sorcery", "Destroy all creatures. They can't be regenerated."), artist)).toContain("wipe-death");
    expect(rules(card("Evacuation", "Instant", "Return all creatures to their owners' hands."), artist)).toEqual([]);
    expect(rules(card("Descend upon the Sinful", "Sorcery", "Exile all creatures."), artist)).toEqual([]);
  });

  it("verbindet Opfer nach Kartentyp: Schätze, Fetchländer, beliebige Permanents", () => {
    const smothering = card("Schatzmacher", "Enchantment", "When this enchantment enters, create a Treasure token.");
    const ironworks = card("Krark-Clan Ironworks", "Artifact", "Sacrifice an artifact: Add {C}{C}.");
    const rite = card("Rite of Oblivion", "Sorcery", "As an additional cost to cast this spell, sacrifice a nonland permanent.\nExile target nonland permanent.");
    expect(rules(smothering, ironworks)).toContain("fodder-outlet");
    expect(rules(smothering, seer)).toEqual([]);
    expect(rules(smothering, carmen)).toContain("self-sac");
    expect(rules(rite, carmen)).toContain("outlet-payoff");
    expect(rules(card("Marsh Flats", "Land", "{T}, Pay 1 life, Sacrifice this land: Search your library for a Plains or Swamp card, put it onto the battlefield, then shuffle."), carmen)).toContain("self-sac");
  });

  it("Rest in Peace verhindert Sterben, aber nicht das Opfern", () => {
    const rip = card("Rest in Peace", "Enchantment", "When this enchantment enters, exile all graveyards.\nIf a card or token would be put into a graveyard from anywhere, exile it instead.");
    expect(rules(rip, artist)).toEqual(["-hate-death"]);
    expect(rules(rip, card("Mayhem Devil", "Creature — Devil", "Whenever a player sacrifices a permanent, this creature deals 1 damage to any target."))).toEqual([]);
  });

  it("Schlüsselwörter wirken wie ausgeschrieben", () => {
    expect(rules(card("Sidisi, Undead Vizier", "Legendary Creature — Zombie Snake", "Deathtouch\nExploit"), artist)).toContain("outlet-payoff");
    expect(tagsOf(card("Battle Angels of Tyr", "Creature — Angel Knight", "Flying, myriad"))).toContain("token_maker");
    expect(tagsOf(card("Ledger Shredder", "Creature — Bird Advisor", "Flying\nWhenever a player casts their second spell each turn, this creature connives."))).toContain("discard_outlet");
    expect(tagsOf(card("Crypt Ghast", "Creature — Spirit", "Extort"))).toEqual(expect.arrayContaining(["drain", "lifegain"]));
    expect(tagsOf(card("Quasiduplicate", "Sorcery", "Jump-start"))).toContain("recurring");
    // Landcycling bringt das Land nur auf die Hand
    expect(tagsOf(card("Troll of Khazad-dûm", "Creature — Troll", "Swampcycling {1}"))).not.toContain("land_ramp");
  });

  it("Spielsteine für den Gegner sind kein eigenes Futter", () => {
    const gift = tagsOf(card("Generous Gift", "Instant", "Destroy target permanent. Its controller creates a 3/3 green Elephant creature token."));
    expect(gift).not.toContain("token_maker");
    expect(gift).not.toContain("sac_fodder");
  });
});

describe("Rückholung und Stärke", () => {
  const titan = card("Sun Titan", "Creature — Giant", "Vigilance\nWhenever this creature enters or attacks, you may return target permanent card with mana value 3 or less from your graveyard to the battlefield.", { cmc: 6 });
  const small = card("Elvish Visionary", "Creature — Elf Shaman", "When this creature enters, draw a card.", { cmc: 2 });
  const big = card("Gray Merchant of Asphodel", "Creature — Zombie", "When this creature enters, each opponent loses 2 life.", { cmc: 5, power: 2 });

  it("beachtet Manabetrag und Kartentyp", () => {
    expect(rules(titan, small)).toContain("recursion-fodder");
    expect(rules(titan, big)).not.toContain("recursion-fodder");
    expect(rules(card("Archaeomancer", "Creature — Human Wizard", "When this creature enters, return target instant or sorcery card from your graveyard to your hand."), small)).not.toContain("recursion-fodder");
  });

  it.each([
    ["Animate Dead", "Enchantment — Aura", "Enchant creature card in a graveyard\nWhen this Aura enters, if it's on the battlefield, it loses \"enchant creature card in a graveyard\" and gains \"enchant creature put onto the battlefield with this Aura.\" Return enchanted creature card to the battlefield under your control and attach this Aura to it."],
    ["Victimize", "Sorcery", "Choose two target creature cards in your graveyard. Sacrifice a creature. If you do, return the chosen cards to the battlefield tapped."],
    ["Rise of the Dark Realms", "Sorcery", "Put all creature cards from all graveyards onto the battlefield under your control."]
  ])("%s holt große Kreaturen zurück", (name, type, text) => {
    expect(rules(card(name, type, text), big)).toContain("recursion-target");
  });

  it("nutzt die echte Stärke und schätzt sie nur, wenn sie fehlt", () => {
    expect(tagsOf(big)).not.toContain("big_body");
    expect(tagsOf({ ...big, power: undefined })).toContain("big_body");
    expect(tagsOf({ ...small, power: 4 })).toContain("big_body");
  });

  it("„nontoken creature enters“ belohnt keine Spielsteine", () => {
    expect(rules(blossom, card("Soul Warden", "Creature — Human Cleric", "Whenever another creature enters, you gain 1 life."))).toContain("token-enters");
    expect(rules(blossom, card("Guardian Project", "Enchantment", "Whenever a nontoken creature you control enters, draw a card."))).not.toContain("token-enters");
  });
});
