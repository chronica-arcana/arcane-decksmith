import type { SynergyCard, SynergyRole } from "./types";

/**
 * Tag-Erkennung. Jede Regel liest nur den Kartentext; neue Mechaniken brauchen
 * hier eine Zeile und in `rules.ts` die passende Verbindung.
 */
export interface TagContext {
  card: SynergyCard;
  /** Regeltext klein, ohne Erinnerungstext, eigener Name durch „~“ ersetzt. */
  text: string;
  type: string;
}

type TagTest = RegExp | ((context: TagContext) => boolean);

const isCreature = (c: TagContext) => /\bcreature\b/.test(c.type);
const isLand = (c: TagContext) => /\bland\b/.test(c.type);
const isSpell = (c: TagContext) => /\b(instant|sorcery)\b/.test(c.type);

/** Symmetrische Friedhofsverbannung trifft auch das eigene Spiel; „target player's graveyard“ nicht. */
const SELF_GRAVEYARD_HATE =
  /exile (?:all graveyards|all cards from all graveyards|each (?:player's )?graveyard)|each player exiles (?:all cards from )?their graveyard|if a card (?:or token )?would be put into a graveyard from anywhere, exile/;

export const TAG_RULES: Array<[tag: string, test: TagTest]> = [
  // Opfern und Sterben
  ["sac_outlet", /sacrifice (?:a|an|another|one or more|any number of|two|three|x) (?:other |nontoken |untapped )*(?:creatures?|permanents?|artifact or creature|creature or \w+)[^.:]*:|additional cost to cast ~, sacrifice (?:a|an|one or more|any number of|two|x) (?:creatures?|artifact or creature|permanents?)|you may sacrifice (?:a|another|one or more|any number of) (?:other )?creatures?/],
  ["death_payoff", /whenever (?:~ or )?(?:another|a|one or more) (?:other )?(?:nontoken |nonland )?(?:creatures?|permanents?)[^,.]*(?:dies?|put into (?:a|your) graveyard from the battlefield)|whenever ~ or another [^,.]*dies|whenever (?:you|a player) sacrifices?|whenever (?:equipped|enchanted) creature dies/],
  ["death_drain", c => /whenever [^.]*(?:dies|sacrifice)[^.]*(?:loses? \d+ life|loses? x life|deals? \d+ damage)/.test(c.text)],
  ["dies_value", c => isCreature(c) && /when(?:ever)? ~ (?:enters or )?dies|\b(?:persist|undying|afterlife)\b/.test(c.text)],
  ["recurring", /return ~ from your graveyard to (?:the battlefield|your hand)|cast ~ from your graveyard|\b(?:persist|undying|escape|unearth|embalm|eternalize|encore)\b/],

  // Spielsteine und viele Kreaturen
  ["token_maker", /creates? (?!a (?:treasure|clue|food|map|blood|powerstone))[^.]*creature tokens?|\b(?:populate|amass|fabricate|afterlife)\b|creates? [^.]*tokens? that(?:'s| are) (?:a )?cop/],
  ["token_payoff", /tokens? (?:would be created|you control|entering)|populate|for each (?:creature )?token|twice that many (?:of those )?tokens/],
  ["wide_payoff", /creatures you control get \+|for each creature you control|number of creatures you control|\bconvoke\b|whenever you attack with (?:two|three|four|\w+ or more)/],
  ["creature_enters_payoff", /whenever (?:~ or )?(?:another|a|one or more) (?:other )?(?:nontoken )?creatures?[^,.]*enters?/],

  // Lebenspunkte
  ["lifegain", /\blifelink\b|you gain (?:\d+|x|that much|life)|\bgain (?:\d+|x) life/],
  ["lifegain_payoff", /whenever you gain life|if you (?:would gain|gained) (?:\d+ or more )?life|for each 1 life you gain|life you gained this turn/],
  ["drain", /(?:each opponent|target opponent|target player|that player|defending player) loses (?:\d+|x|that much|half)[^.]*life/],
  ["lifeloss_payoff", /whenever (?:an opponent|one or more opponents) loses? life|if an opponent lost (?:\d+ or more )?life|opponents? (?:who )?lost life this turn/],
  ["no_lifegain", /^players can't gain life|\bplayers can't gain life/],

  // Friedhof
  ["recursion", /return (?:up to \w+ )?(?:target|all|each|a|another target|two|x) [^.]*cards?[^.]* from (?:your|a) graveyard|put (?:target|all|a) [^.]*cards? from (?:your|a) graveyard onto the battlefield|you may (?:cast|play) [^.]*from your graveyard/],
  ["self_mill", /\bmills? (?:a|two|three|four|five|six|x|\d+|that many) cards?|put (?:the top|the rest|them|those cards)[^.]*into your graveyard|search your library for [^.]*put (?:it|them|that card) into your graveyard|\bsurveil\b|\bdredge\b/],
  ["graveyard_payoff", /(?:cards?|creatures?) (?:\w+ )*in your graveyard|\b(?:delirium|threshold|descend|undergrowth|delve|flashback|escape)\b|cards? (?:are put into|leaves?) your graveyard/],
  ["graveyard_hate", SELF_GRAVEYARD_HATE],
  ["discard_outlet", /discard (?:a|two|three|x|your|any number of) (?:\w+ )?(?:cards?|hand)[^.:]*:|draw [^.]*(?:,|and|\. then) (?:then )?discard|additional cost to cast ~, discard/],
  ["discard_payoff", /whenever you discard|whenever (?:a player|an opponent) discards|\bmadness\b|if you discarded/],
  ["opp_discard", /(?:each|target) (?:opponent|player) discards/],

  ["cycling", /\b\w*cycling (?:\{|—)/],
  ["cycling_payoff", /whenever (?:you|a player) cycles?|cycling (?:abilities|costs?)|has cycling/],

  // Betreten und Verlassen
  ["etb_value", c => !isLand(c) && !isSpell(c) && /when(?:ever)? ~ enters/.test(c.text)],
  ["blink", /exile (?:up to \w+ )?(?:another )?(?:target|any number of)[^.]*(?:you control|permanent|creature)[^.]*(?:, then|\. )[^.]*return (?:it|them|that card|those cards|the exiled card)[^.]*to the battlefield|return (?:a|another|target|another target|up to \w+) (?:other )?(?:target )?(?:nonland )?(?:creatures?|(?:nonland )?permanents?) you control to (?:its|their) owner's hand/],
  ["etb_double", /causes a triggered ability of a permanent you control to trigger/],
  ["etb_stop", /creatures entering (?:the battlefield )?don't cause abilities to trigger/],
  ["copier", /cop(?:y|ies) of (?:target|another|any|a) [^.]*creature|enter as a copy of/],

  // Wirkt auf das ganze Team oder auf beliebige eigene Kreaturen: Jede Kreatur im Deck profitiert davon
  ["team_boost", new RegExp([
    // Farb- oder typgebundene Boni („White creatures …“, „Other Merfolk creatures …“) gelten nicht für jede Kreatur
    /(?:^|[\n.,:;"•—]\s*|\b(?:and|then|other|each|all|attacking|nontoken) )creatures? you control(?: of the chosen color)? (?:gets? \+|have|has|gains?|enters? with|deal damage equal|can attack|can't be blocked|assigns? combat damage)/,
    /counters? on each (?:other |attacking |nontoken )*creature you control/,
    /untap (?:all|each) (?:other )?(?:creatures?|permanents) you control/,
    /double the (?:power|number of \+1\/\+1 counters)[^.]*each (?:other )?creature you control/,
    /damage that would be dealt to (?:attacking )?creatures you control/,
    /(?:^|\n|\. )creature spells you (?:control|cast) (?:cost|have|can't be countered)/
  ].map(part => part.source).join("|"))],
  ["creature_care", c => !isSpell(c) && /\b(?:target|another target|up to \w+ target|a|another|each|one or more) (?:other |attacking |nontoken )*creatures? you control\b(?! with (?!power|base power|toughness))(?![^.]*:)|tap an untapped creature you control|put [^.]*\+1\/\+1 counters? on (?:each of )?(?:another |up to \w+ (?:other )?)?target creatures?|whenever you cast (?:a|another|your first) creature spell|creatures you control (?:attack|deal combat damage)|number of (?:other )?creatures you control|for each (?:other )?creature you control/.test(c.text)],
  ["power_payoff", /you control [^.]*greatest (?:power|toughness)|(?:greatest|total|highest) (?:power|toughness) (?:among |of )?(?:other )?creatures you control|creatures? you control with power (?:\d+|x) or greater|you control (?:a|another|two or more) creatures? with power|creature with power (?:\d+|x) or greater (?:you control|enters)|\b(?:ferocious|formidable)\b|creature you control deals (?:x )?damage equal to its power|(?:draw cards|life|tokens?) equal to (?:that creature's|the sacrificed creature's|the greatest) power|x is (?:that creature's|the sacrificed creature's) power/],
  ["power_boost", /(?:creature|creatures|~)[^.]*gets? \+(?:[1-9x]\d*)\/|put [^.]*\+1\/\+1 counters? on|\bdouble [^.]*power/],
  ["big_body", c => isCreature(c) && c.card.cmc >= 5],
  ["defender", c => isCreature(c) && /\bdefender\b/.test(c.text)],
  ["defender_payoff", /creatures? (?:you control )?with defender(?: you control| can attack|:)|creatures? you control with defender|sacrifice a creature with defender/],
  ["untap_team", /untap (?:all|each) (?:other )?(?:creatures|permanents|nonland permanents|artifacts)[^.]*you control/],
  ["activated_creature", c => isCreature(c) && /(?:^|\n)[^"\n]*(?:\{[^}]+\}|sacrifice|discard|pay)[^"\n.]*:/.test(c.text)],
  ["activated_payoff", /(?:activated abilities|activate abilities) of (?:other )?creatures you control|abilities you activate of creatures/],
  ["tap_ability", c => !isLand(c) && /\{t\}[^.:\n]*:/.test(c.text)],

  // Marker
  ["counters_source", /put [^.]*\+1\/\+1 counters? on|enters with [^.]*\+1\/\+1 counter|\b(?:mentor|evolve|outlast|riot|training|bolster|backup|fabricate|renown|adapt|support)\b/],
  ["counters_payoff", /with (?:a|one or more) \+1\/\+1 counters? on|\bproliferate\b|(?:one or more|twice that many|that many plus one)[^.]*counters|whenever (?:one or more|a) (?:\+1\/\+1 )?counters?|for each (?:\+1\/\+1 )?counter|remove (?:a|any number of|x) \+1\/\+1 counters?/],
  ["any_counter_payoff", /if you put (?:a|one or more) counters?|if it had (?:one or more )?counters|with (?:a counter|counters|one or more counters) on (?:it|them)|move (?:a|any number of|one or more) counters?|remove any number of counters|number of counters|whenever (?:you put )?one or more counters/],
  ["minus_source", /put [^.]*-1\/-1 counters? on|\b(?:wither|infect|blight)\b|enters with [^.]*-1\/-1 counter/],
  ["minus_payoff", /remove [^.]*-1\/-1 counters?|creatures? (?:you control |an opponent controls |your opponents control |you don't control )?with (?:a|one or more) -1\/-1 counters? on|whenever [^.]*-1\/-1 counters?[^.]*(?:is|are) put|whenever you put [^.]*-1\/-1 counters?|for each -1\/-1 counter/],
  ["poison", /\b(?:toxic|infect|poisonous)\b|poison counter/],
  ["proliferate", /\bproliferate\b/],
  ["energy_source", /you get (?:\{e\}|an amount of \{e\}|x \{e\})/],
  ["energy_payoff", /pay (?:\{e\}|x \{e\}|any amount of \{e\}|\w+ \{e\})/],

  // Zaubersprüche
  ["spell", isSpell],
  ["spell_payoff", /whenever you cast (?:or copy )?(?:an?|your \w+) (?:instant|sorcery|noncreature|spell)|\b(?:magecraft|prowess|storm)\b|instant (?:and|or) sorcery (?:spells?|cards?)/],
  ["cast_payoff", /whenever you cast (?:a|your (?:first|second|third)) spell/],

  ["creature_spell_payoff", /whenever you cast (?:a|another|your first) (?:\w+ )?creature spell|creature spells? you (?:control|cast)/],
  ["historic", c => /\b(?:legendary|artifact|saga)\b/.test(c.type)],
  ["historic_payoff", /\bhistoric\b/],
  ["mutate", /\bmutates?\b/],

  // Artefakte, Verzauberungen, Ausrüstung
  ["artifact", c => /\bartifact\b/.test(c.type)],
  ["treasure_maker", /creates? [^.]*(?:treasure|clue|food|blood|map|powerstone) tokens?|\binvestigate\b/],
  ["artifact_payoff", /artifacts? (?:spells? )?you (?:control|cast)|whenever (?:another|an|one or more)(?: nontoken)? artifacts?|\b(?:affinity for artifacts|metalcraft|improvise)\b|sacrifice (?:an|another|two|three) artifacts?|whenever you cast an artifact/],
  ["artifact_hate", /activated abilities of artifacts can't be activated|(?:^|\n)artifacts [^.]*don't untap/],
  ["enchantment", c => /\benchantment\b/.test(c.type)],
  ["enchantment_payoff", /enchantments? (?:spells? )?you (?:control|cast)|whenever (?:another|an) enchantment|\bconstellation\b|whenever you cast an enchantment/],
  ["equipment", c => /\bequipment\b/.test(c.type) || (/\baura\b/.test(c.type) && /enchant(?:ed)? creature[^.]*(?:gets \+|has|you control)/.test(c.text))],
  ["equipment_payoff", /\bequipment (?:you control|attached|cards?)|whenever [^.]*becomes? equipped|for each (?:aura and )?equipment|(?:auras? (?:and|or) equipment)|\bequipped creatures\b/],

  // Kampf
  ["attack_payoff", /whenever (?:~|a|another|one or more|you)[^,.]*(?:attacks?\b|deals? combat damage)/],
  ["evasion_enabler", /(?:creatures you control|equipped creature|target creature|enchanted creature)[^.]*(?:haste|flying|menace|trample|can't be blocked|unblockable|double strike)/],
  ["extra_combat", /additional combat phase/],

  // Länder und Mana
  ["land_ramp", /search your library for [^.]*(?:land|forest|plains|island|swamp|mountain) cards?|additional lands?|put (?:a|up to \w+|any number of|that) (?:basic )?land cards?[^.]*onto the battlefield/],
  ["landfall", /\blandfall\b|whenever a land (?:you control )?enters|lands you control/],
  ["ramp", c => !isLand(c) && (/add (?:\{|one mana|two mana|three mana|x mana|an amount|that much)|creates? [^.]*treasure tokens?|spells? (?:you cast )?costs? \{[^}]+\} less/.test(c.text) || /search your library for [^.]*(?:land|forest|plains|island|swamp|mountain) cards?[^.]*(?:onto the battlefield|put (?:it|them|that card|those cards|one) onto)/.test(c.text))],
  ["mana_land", c => isLand(c) && !c.card.isBasicLand && (/add (?:\{|one mana|two mana)|search your library for/.test(c.text) || /\b(?:plains|island|swamp|mountain|forest)\b/.test(c.type))],
  ["expensive", c => !isLand(c) && c.card.cmc >= 6],

  // Karten, Suche, Kontrolle
  ["draw", /\bdraws? (?:a|two|three|four|five|six|seven|x|that many|an additional) cards?|\bdraw cards equal\b/],
  ["draw_payoff", /whenever you draw|for each card you've drawn|cards? you draw (?:each|this) turn/],
  ["opp_draw", /each (?:player|opponent) draws|each player discards their hand, then draws/],
  ["opp_draw_payoff", /whenever an opponent draws/],
  ["tutor", c => /search your library for (?:a|an|up to \w+|two|three|any number of|x) (?!basic|land|forest|plains|island|swamp|mountain)/.test(c.text) && !/search your library for [^.]*\bland cards?/.test(c.text)],
  ["exile_play", /exile the top [^.]*(?:cards?|library)[^]*?you may (?:play|cast)/],
  ["exile_play_payoff", /(?:play|cast) (?:a (?:land|card|spell)|spells?|cards?)[^.]*from exile/],
  ["removal", /(?:destroy|exile) (?:up to \w+ )?target (?!card|player|opponent)[^.]*(?:creature|permanent|artifact|enchantment|planeswalker)|counter target|deals? (?:\d+|x) damage to (?:any target|target)|target creature gets -/],
  ["boardwipe", /(?:destroy|exile) (?:all|each) (?:other )?(?:creatures?|nonland permanents|permanents|nontoken creatures)|(?:all|each) (?:other )?creatures? gets? -|damage to each (?:other )?creature|return (?:all|each) (?:nonland permanents?|creatures?)|each (?:player|opponent) sacrifices (?:all|two|three|x|\w+) creatures/],
  ["mass_protection", /(?:creatures|permanents) you control (?:gain|have|phase|get)[^.]*(?:indestructible|hexproof|phase out|protection)|(?:creatures|permanents) you control phase out/],
  ["protection", c => /(?:target|equipped|enchanted) (?:creature|permanent)[^.]*(?:indestructible|hexproof|shroud|protection from|phases out)|(?:creatures|permanents) you control[^.]*(?:indestructible|hexproof|phase out)|commander[^.]*(?:indestructible|hexproof)/.test(c.text)],
  ["creature", isCreature]
];

/** Kreaturentypen, die im Regeltext Alltagswörter sind oder keinen Stamm bilden. */
const TRIBE_STOPWORDS = new Set(["creature", "legendary", "artifact", "enchantment", "land", "token", "snow", "basic", "world", "kindred", "tribal", "time", "wall", "ally"]);

export function normalizedText(card: SynergyCard): string {
  // Erinnerungstext entfernen, sonst zählt z. B. „Treasure … add one mana“ bei jeder Schatzkarte doppelt
  let text = card.oracleText;
  for (let pass = 0; pass < 3; pass += 1) text = text.replace(/\([^()]*\)/g, " ");
  for (const face of card.name.split(" // ")) {
    text = text.split(face).join("~");
    // Legendäre Karten nennen sich im Text kurz: „Yawgmoth“ statt „Yawgmoth, Thran Physician“
    const short = face.split(",")[0];
    if (short !== face && short.length > 3) text = text.split(short).join("~");
  }
  return text
    .toLowerCase()
    .replace(/’/g, "'")
    .replace(/this (?:creature|artifact|enchantment|land|permanent|spell|vehicle|equipment|aura|card|saga|token)\b/g, "~")
    .replace(/[^\S\n]+/g, " ")
    .trim();
}

export function subtypesOf(typeLine: string): string[] {
  return typeLine
    .toLowerCase()
    .split(" // ")
    .flatMap(face => (/(creature|kindred|tribal)/.test(face) ? (face.split("—")[1] ?? "").trim().split(/\s+/) : []))
    .filter(word => word && !TRIBE_STOPWORDS.has(word));
}

const plural = (word: string) =>
  ({ elf: "elves", dwarf: "dwarves", wolf: "wolves", werewolf: "werewolves", mouse: "mice", fungus: "fungi" })[word] ??
  (word.endsWith("y") && !/[aeiou]y$/.test(word) ? `${word.slice(0, -1)}ies` : /(?:s|x|z|ch|sh)$/.test(word) ? `${word}es` : `${word}s`);

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Alle im Deck vorkommenden Kreaturentypen – nur diese können einen Stamm bilden. */
export function deckTribes(cards: SynergyCard[]): string[] {
  return [...new Set(cards.flatMap(card => subtypesOf(card.typeLine)))].sort();
}

/**
 * Tags einer Karte. Stammes-Tags: `tribe:zombie` (ist einer bzw. erzeugt welche)
 * und `tribe_payoff:zombie` (belohnt sie).
 */
export function tagsOf(card: SynergyCard, tribes: string[] = []): string[] {
  const context: TagContext = { card, text: normalizedText(card), type: card.typeLine.toLowerCase() };
  const tags = TAG_RULES
    .filter(([, test]) => (test instanceof RegExp ? test.test(context.text) : test(context)))
    .map(([tag]) => tag);

  // Opferfutter: Spielsteinerzeuger, Kreaturen mit Todesfähigkeit und wiederkehrende Kreaturen
  if (tags.includes("token_maker") || tags.includes("dies_value") || (tags.includes("recurring") && tags.includes("creature"))) {
    tags.push("sac_fodder");
  }
  if (tags.includes("creature") && (card.cmc >= 6 || (card.cmc >= 5 && tags.includes("etb_value")))) tags.push("high_value_target");

  const own = new Set(subtypesOf(card.typeLine));
  const changeling = /\bchangeling\b/.test(context.text);
  const mentionsChosenType = /chosen type|choose a creature type/.test(context.text);
  for (const tribe of tribes) {
    const word = `(?:${escapeRegExp(tribe)}|${escapeRegExp(plural(tribe))})`;
    const makesTokens = new RegExp(`creates?[^.]*\\b${word}\\b[^.]*tokens?`).test(context.text);
    if (own.has(tribe) || changeling || makesTokens) tags.push(`tribe:${tribe}`);
    // Erzeugte Spielsteine zählen nicht als Belohnung: Satzteile mit „create … token“ ausblenden
    const withoutTokens = context.text.replace(/creates?[^.]*tokens?/g, " ");
    if (new RegExp(`\\b${word}\\b`).test(withoutTokens)) tags.push(`tribe_payoff:${tribe}`);
  }
  if (mentionsChosenType) tags.push("tribe_payoff:*");
  return tags;
}

const ROLE_PRIORITY: Array<[SynergyRole, string[]]> = [
  ["recursion", ["recursion"]],
  ["outlet", ["sac_outlet", "discard_outlet", "blink"]],
  ["payoff", ["death_payoff", "lifegain_payoff", "lifeloss_payoff", "graveyard_payoff", "token_payoff", "wide_payoff", "creature_enters_payoff", "counters_payoff", "spell_payoff", "cast_payoff", "artifact_payoff", "enchantment_payoff", "equipment_payoff", "landfall", "draw_payoff", "opp_draw_payoff", "discard_payoff", "energy_payoff", "exile_play_payoff", "attack_payoff", "etb_double", "extra_combat"]],
  ["control", ["boardwipe", "removal", "graveyard_hate", "protection", "opp_discard", "artifact_hate"]],
  ["mana", ["mana_land", "ramp", "land_ramp"]],
  ["fuel", ["sac_fodder", "self_mill", "token_maker", "lifegain", "counters_source", "energy_source", "treasure_maker", "draw", "tutor", "creature", "equipment"]]
];

/** Eine Hauptrolle je Karte: die erste zutreffende in der Reihenfolge oben. */
export function roleOfTags(tags: string[], card: Pick<SynergyCard, "typeLine">): SynergyRole {
  if (/\bLand\b/.test(card.typeLine)) return "mana";
  return ROLE_PRIORITY.find(([, wanted]) => wanted.some(tag => tags.includes(tag)))?.[0] ?? "other";
}
