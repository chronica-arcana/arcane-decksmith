/**
 * Bekannte Endlosschleifen und Sofortsiege. Bewusst eine kuratierte Liste mit exakten Namen:
 * Schleifen aus Regeltexten abzuleiten wäre unzuverlässig. Nicht aufgeführte Kombos bleiben unerkannt.
 */
export interface KnownCombo {
  cards: string[];
  result: string;
  /** Zusätzlich nötiges Tag im Deck (z. B. ein beliebiges Opfer-Outlet). */
  needsTag?: string;
  /** Text zu Voraussetzungen, die sich nicht automatisch prüfen lassen. */
  note?: string;
}

const pairs = (first: string, others: string[], result: string, extra: Partial<KnownCombo> = {}): KnownCombo[] =>
  others.map(other => ({ cards: [first, other], result, ...extra }));

const LIFEGAIN_DRAINERS = ["Sanguine Bond", "Vito, Thorn of the Dusk Rose", "Cliffhaven Vampire", "Marauding Blight-Priest", "Defiant Bloodlord", "Enduring Tenacity"];

export const KNOWN_COMBOS: KnownCombo[] = [
  ...pairs("Exquisite Blood", LIFEGAIN_DRAINERS, "Unendlicher Lebensentzug"),
  ...pairs("Bloodthirsty Conqueror", LIFEGAIN_DRAINERS, "Unendlicher Lebensentzug"),
  ...pairs("Thassa's Oracle", ["Demonic Consultation", "Tainted Pact"], "Sofortiger Sieg mit leerer Bibliothek"),
  ...pairs("Kiki-Jiki, Mirror Breaker", ["Zealous Conscripts", "Deceiver Exarch", "Pestermite", "Felidar Guardian", "Restoration Angel", "Village Bell-Ringer", "Combat Celebrant"], "Unendlich viele Angreifer"),
  ...pairs("Splinter Twin", ["Deceiver Exarch", "Pestermite", "Village Bell-Ringer", "Zealous Conscripts"], "Unendlich viele Angreifer"),
  ...pairs("Dualcaster Mage", ["Twinflame", "Heat Shimmer"], "Unendlich viele Kopien mit Eile"),
  ...pairs("Deadeye Navigator", ["Peregrine Drake", "Great Whale", "Palinchron"], "Unendlich Mana"),
  ...pairs("Basalt Monolith", ["Rings of Brighthearth", "Power Artifact", "Forsaken Monument"], "Unendlich farbloses Mana"),
  ...pairs("Food Chain", ["Eternal Scourge", "Misthollow Griffin", "Squee, the Immortal"], "Unendlich Mana für Kreaturen"),
  ...pairs("Worldgorger Dragon", ["Animate Dead", "Necromancy", "Dance of the Dead"], "Unendlich Mana"),
  ...pairs("Helm of Obedience", ["Rest in Peace", "Leyline of the Void"], "Mühlt eine ganze Bibliothek"),
  ...pairs("Mindcrank", ["Bloodchief Ascension", "Duskmantle Guildmage"], "Unendlich Millen und Lebensverlust"),
  ...pairs("Chain of Smog", ["Witherbloom Apprentice", "Professor Onyx"], "Unendlicher Lebensentzug"),
  ...pairs("Niv-Mizzet, Parun", ["Curiosity", "Ophidian Eye", "Tandem Lookout"], "Unendlich Schaden (bis die Bibliothek leer ist)"),
  ...pairs("Niv-Mizzet, the Firemind", ["Curiosity", "Ophidian Eye", "Tandem Lookout"], "Unendlich Schaden (bis die Bibliothek leer ist)"),
  { cards: ["Grim Monolith", "Power Artifact"], result: "Unendlich farbloses Mana" },
  { cards: ["Isochron Scepter", "Dramatic Reversal"], result: "Unendlich Mana und Enttappen", note: "braucht Manasteine/-kreaturen für mindestens {3}, wovon {2} die Aktivierung zahlt" },
  { cards: ["Mikaeus, the Unhallowed", "Triskelion"], result: "Unendlich Schaden" },
  { cards: ["Heliod, Sun-Crowned", "Walking Ballista"], result: "Unendlich Schaden" },
  { cards: ["Devoted Druid", "Vizier of Remedies"], result: "Unendlich grünes Mana" },
  { cards: ["Painter's Servant", "Grindstone"], result: "Mühlt eine ganze Bibliothek" },
  { cards: ["Archangel of Thune", "Spike Feeder"], result: "Unendlich Leben und Marker" },
  { cards: ["Scurry Oak", "Rosie Cotton of South Lane"], result: "Unendlich viele Spielsteine" },
  { cards: ["Chatterfang, Squirrel General", "Pitiless Plunderer"], result: "Unendlich viele Tode und Schätze" },
  { cards: ["Time Sieve", "Thopter Assembly"], result: "Unendlich viele Extrazüge" },
  { cards: ["Godo, Bandit Warlord", "Helm of the Host"], result: "Unendlich viele Kampfphasen" },
  { cards: ["Aggravated Assault", "Sword of Feast and Famine"], result: "Unendlich viele Kampfphasen", note: "braucht genug Länder ({5})" },
  { cards: ["Aggravated Assault", "Bear Umbra"], result: "Unendlich viele Kampfphasen", note: "braucht genug Länder ({5})" },
  { cards: ["Aggravated Assault", "Savage Ventmaw"], result: "Unendlich viele Kampfphasen" },
  { cards: ["Gravecrawler", "Phyrexian Altar"], result: "Unendlich viele Tode", note: "braucht einen weiteren Zombie" },
  { cards: ["Karmic Guide", "Reveillark"], result: "Unendlich viele Tode", needsTag: "sac_outlet" },
  { cards: ["The Gitrog Monster", "Dakmor Salvage"], result: "Zieht und mühlt die ganze Bibliothek", needsTag: "discard_outlet" },
  { cards: ["Sword of the Meek", "Thopter Foundry", "Ashnod's Altar"], result: "Unendlich Leben und farbloses Mana" },
  { cards: ["Sword of the Meek", "Thopter Foundry", "Krark-Clan Ironworks"], result: "Unendlich Leben und farbloses Mana" },
  { cards: ["Underworld Breach", "Brain Freeze", "Lion's Eye Diamond"], result: "Mühlt alle Bibliotheken" }
];
