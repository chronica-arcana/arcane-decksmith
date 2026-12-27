import { canRecur, recursionTargets, type GameEvent } from "./events";
import { normalizedText } from "./tags";
import type { SynergyNode } from "./types";

/** Themen, aus denen ein Deckplan bestehen kann. Kreaturentypen kommen als `tribe:<typ>` hinzu. */
export const THEMES = {
  sacrifice: "Opfern und Sterben", tokens: "Spielsteine", life: "Lebenspunkte", graveyard: "Friedhof", discard: "Abwerfen", etb: "Betreten des Spiels",
  counters: "Marker", poison: "Gift", energy: "Energie", spells: "Zaubersprüche", artifacts: "Artefakte", enchantments: "Verzauberungen",
  equipment: "Ausrüstung und Auren", combat: "Angriff", landfall: "Länder", draw: "Kartenziehen", exile: "Spielen aus dem Exil", power: "Hohe Stärke",
  cycling: "Umwandlung", creatures: "Kreaturenzauber", historic: "Historisch", mutate: "Mutieren", defender: "Verteidiger", abilities: "Aktivierte Fähigkeiten"
} as const;
export type Theme = keyof typeof THEMES;


/** Verbindet jede Karte mit Tag aus `a` mit jeder Karte mit Tag aus `b`. */
export interface TagRule {
  id: string;
  a: string[];
  b: string[];
  weight: number;
  /** Begründung im Tooltip; `{a}`/`{b}` werden durch die Kartennamen ersetzt. */
  text: string;
  /** Themenbereich für den Deckplan. Ohne Thema ist die Verbindung lose: sichtbar, aber ohne Einfluss auf den Score. */
  theme?: Theme;
  /** Optionale Zusatzbedingung für das konkrete Paar. */
  when?: (a: SynergyNode, b: SynergyNode) => boolean;
}

const has = (node: SynergyNode, ...tags: string[]) => tags.some(tag => node.tags.includes(tag));

/** Holt `a` die Karte `b` wirklich zurück? Kartentyp und Manabetragsgrenze müssen passen. */
const recurs = (a: SynergyNode, b: SynergyNode, toBattlefield = false) =>
  recursionTargets(normalizedText(a)).some(target => (!toBattlefield || target.toBattlefield) && canRecur(target, b));

/** „Whenever a nontoken creature …“ und „… an opponent controls enters“ lösen eigene Spielsteine nicht aus. */
const paysForOwnTokens = (node: SynergyNode) =>
  [...normalizedText(node).matchAll(/whenever ([^,.]*creatures?[^,.]*) enters?/g)].some(([, subject]) => !/nontoken|opponent|don't control/.test(subject));

/**
 * Sterben und Opfern: `graph.ts` prüft über events.ts, ob das Ereignis die Fähigkeit wirklich auslöst
 * (sterben ≠ verbannen, eigene ≠ gegnerische Kreatur, Spielstein ≠ Nichtspielstein). {a} verursacht, {b} reagiert.
 */
export const EVENT_RULES: Record<GameEvent["source"], { id: string; weight: number; text: string }> = {
  outlet: { id: "outlet-payoff", weight: 2, text: "{a} löst {b} auf Kommando aus" },
  fodder: { id: "fodder-payoff", weight: 1, text: "{a} stirbt gern, {b} belohnt das" },
  self: { id: "self-sac", weight: 0.75, text: "{a} opfert sich selbst bzw. seine Spielsteine und löst {b} aus" },
  edict: { id: "edict-payoff", weight: 1.25, text: "{a} lässt Gegner opfern und löst {b} aus" },
  kill: { id: "kill-payoff", weight: 0.75, text: "{a} entfernt ein gegnerisches Permanent und löst {b} aus" },
  wipe: { id: "wipe-death", weight: 1, text: "{a} räumt den Tisch und löst {b} aus" }
};
export const FODDER_RULE = { id: "fodder-outlet", weight: 1.5, text: "{a} liefert Opfer für {b}" };
export const TRIBE_WEIGHT = 1.25;

const THEME_OF_RULE = new Map<string, Theme>();

/** Thema einer Regel; `undefined` bei losen Verbindungen. */
export function themeOf(ruleId: string): string | undefined {
  if (ruleId.startsWith("tribe:")) return ruleId;
  if (THEME_OF_RULE.size === 0) {
    for (const rule of SYNERGY_RULES) if (rule.theme) THEME_OF_RULE.set(rule.id, rule.theme);
    for (const { id } of [...Object.values(EVENT_RULES), FODDER_RULE]) THEME_OF_RULE.set(id, "sacrifice");
  }
  return THEME_OF_RULE.get(ruleId);
}

export const SYNERGY_RULES: TagRule[] = [
  { id: "token-payoff", a: ["token_maker"], b: ["token_payoff", "wide_payoff"], weight: 1.25, theme: "tokens", text: "{a} erzeugt Spielsteine, {b} macht mehr daraus" },
  { id: "token-enters", a: ["token_maker"], b: ["creature_enters_payoff"], weight: 1.25, theme: "tokens", text: "Jeder Spielstein von {a} löst {b} aus", when: (_, b) => paysForOwnTokens(b) },
  { id: "blink-enters", a: ["blink"], b: ["creature_enters_payoff"], weight: 0.75, theme: "etb", text: "{a} lässt Kreaturen erneut eintreten und löst {b} aus" },
  { id: "lifegain", a: ["lifegain"], b: ["lifegain_payoff"], weight: 1.5, theme: "life", text: "Lebensgewinn durch {a} löst {b} aus" },
  { id: "drain-payoff", a: ["drain", "death_drain"], b: ["lifeloss_payoff"], weight: 1.5, theme: "life", text: "Lebensverlust durch {a} löst {b} aus" },
  { id: "recursion-fodder", a: ["recursion"], b: ["dies_value", "etb_value"], weight: 1, theme: "graveyard", text: "{a} holt {b} zurück und nutzt die Fähigkeit erneut", when: (a, b) => has(b, "creature") && recurs(a, b) },
  { id: "recursion-target", a: ["recursion"], b: ["high_value_target"], weight: 1.25, theme: "graveyard", text: "{a} holt {b} günstig aus dem Friedhof", when: (a, b) => recurs(a, b, true) },
  { id: "mill-graveyard", a: ["self_mill", "discard_outlet"], b: ["graveyard_payoff", "recursion", "recurring"], weight: 1, theme: "graveyard", text: "{a} füllt den Friedhof für {b}" },
  { id: "outlet-recursion", a: ["sac_outlet"], b: ["recursion", "recurring"], weight: 1, theme: "graveyard", text: "{a} bringt Karten in den Friedhof, {b} nutzt sie erneut", when: (_, b) => (has(b, "creature") && has(b, "recurring")) || recursionTargets(normalizedText(b)).some(target => target.types.length === 0 || target.types.includes("creature")) },
  { id: "discard-payoff", a: ["discard_outlet"], b: ["discard_payoff"], weight: 1.5, theme: "discard", text: "Abwerfen für {a} löst {b} aus" },
  { id: "opp-discard", a: ["opp_discard"], b: ["discard_payoff"], weight: 1.25, theme: "discard", text: "{a} lässt Gegner abwerfen, {b} profitiert", when: (_, b) => !/you discard/i.test(b.oracleText) },
  { id: "etb-blink", a: ["etb_value"], b: ["blink"], weight: 1.5, theme: "etb", text: "{b} löst die Eintrittsfähigkeit von {a} erneut aus" },
  { id: "etb-double", a: ["etb_value"], b: ["etb_double"], weight: 1.75, theme: "etb", text: "{b} verdoppelt die Eintrittsfähigkeit von {a}" },
  { id: "etb-copy", a: ["etb_value", "high_value_target"], b: ["copier"], weight: 0.75, theme: "etb", text: "{a} ist ein gutes Kopierziel für {b}", when: a => has(a, "creature") },
  { id: "counters", a: ["counters_source"], b: ["counters_payoff"], weight: 1.25, theme: "counters", text: "{a} verteilt Marker, {b} nutzt sie" },
  { id: "poison", a: ["poison"], b: ["poison", "proliferate"], weight: 1.5, theme: "poison", text: "{a} und {b} bauen gemeinsam Giftmarker auf" },
  { id: "energy", a: ["energy_source"], b: ["energy_payoff"], weight: 1.25, theme: "energy", text: "{a} liefert Energie für {b}" },
  { id: "spells", a: ["spell"], b: ["spell_payoff"], weight: 1, theme: "spells", text: "Das Wirken von {a} löst {b} aus" },
  { id: "artifacts", a: ["artifact", "treasure_maker"], b: ["artifact_payoff"], weight: 1, theme: "artifacts", text: "{a} ist bzw. erzeugt ein Artefakt für {b}" },
  { id: "enchantments", a: ["enchantment"], b: ["enchantment_payoff"], weight: 1.25, theme: "enchantments", text: "{a} ist eine Verzauberung für {b}" },
  { id: "equipment", a: ["equipment"], b: ["equipment_payoff"], weight: 1.5, theme: "equipment", text: "{b} belohnt Ausrüstung bzw. Auren wie {a}" },
  { id: "evasion-attack", a: ["evasion_enabler"], b: ["attack_payoff"], weight: 0.75, theme: "combat", text: "{a} bringt {b} im Kampf durch", when: (_, b) => has(b, "creature") },
  { id: "extra-combat", a: ["extra_combat"], b: ["attack_payoff"], weight: 1.5, theme: "combat", text: "{a} lässt {b} mehrfach angreifen" },
  { id: "landfall", a: ["land_ramp"], b: ["landfall"], weight: 1.25, theme: "landfall", text: "{a} bringt Länder ins Spiel und löst {b} aus" },
  { id: "draw", a: ["draw"], b: ["draw_payoff"], weight: 1.25, theme: "draw", text: "{a} zieht Karten, {b} belohnt das" },
  { id: "opp-draw", a: ["opp_draw"], b: ["opp_draw_payoff"], weight: 1.75, theme: "draw", text: "{a} lässt Gegner ziehen, {b} bestraft das" },
  { id: "exile-play", a: ["exile_play"], b: ["exile_play_payoff"], weight: 1.5, theme: "exile", text: "{a} spielt aus dem Exil, {b} belohnt das" },
  { id: "wipe-shield", a: ["boardwipe"], b: ["mass_protection"], weight: 1.25, text: "{b} schützt den eigenen Tisch vor {a}" },
  { id: "power-boost", a: ["power_boost"], b: ["power_payoff"], weight: 1, theme: "power", text: "{a} macht Kreaturen stärker, {b} belohnt hohe Stärke" },
  { id: "power-body", a: ["big_body"], b: ["power_payoff"], weight: 1, theme: "power", text: "{a} bringt hohe Stärke für {b} mit" },
  { id: "any-counters", a: ["counters_source", "minus_source"], b: ["any_counter_payoff"], weight: 1, theme: "counters", text: "{a} verteilt Marker, {b} nutzt sie" },
  { id: "minus-counters", a: ["minus_source"], b: ["minus_payoff"], weight: 1.25, theme: "counters", text: "{a} verteilt −1/−1-Marker, {b} nutzt sie" },
  { id: "cycling", a: ["cycling"], b: ["cycling_payoff"], weight: 1.25, theme: "cycling", text: "Umwandlung von {a} löst {b} aus bzw. wird davon unterstützt" },
  { id: "creature-spells", a: ["creature"], b: ["creature_spell_payoff"], weight: 0.75, theme: "creatures", text: "Das Wirken von {a} nutzt {b}" },
  { id: "historic", a: ["historic"], b: ["historic_payoff"], weight: 1, theme: "historic", text: "{a} ist historisch und nutzt {b}" },
  { id: "mutate", a: ["mutate"], b: ["mutate"], weight: 1, theme: "mutate", text: "{a} und {b} mutieren auf dieselbe Kreatur" },
  { id: "defender", a: ["defender"], b: ["defender_payoff"], weight: 1.25, theme: "defender", text: "{a} ist ein Verteidiger für {b}" },
  { id: "activated", a: ["activated_creature"], b: ["activated_payoff"], weight: 1, theme: "abilities", text: "{b} unterstützt die aktivierte Fähigkeit von {a}" },
  { id: "untap-team", a: ["untap_team"], b: ["tap_ability"], weight: 1, theme: "abilities", text: "{a} enttappt {b} für eine weitere Nutzung" },
  // Lose Verbindungen (ohne Thema): in der Ansicht sichtbar, im Score ohne Wirkung
  { id: "team-boost", a: ["team_boost"], b: ["creature", "token_maker"], weight: 0.6, text: "{a} wirkt auf alle eigenen Kreaturen, auch auf {b}" },
  { id: "creature-care", a: ["creature_care", "power_payoff"], b: ["creature"], weight: 0.4, text: "{a} arbeitet mit beliebigen eigenen Kreaturen, auch mit {b}", when: a => !has(a, "team_boost") },
  { id: "equip-commander", a: ["equipment"], b: ["commander"], weight: 0.5, text: "{b} trägt {a}", when: (_, b) => has(b, "creature") },
  { id: "ramp-top", a: ["ramp"], b: ["expensive"], weight: 0.4, text: "{a} beschleunigt das teure {b}" },
  { id: "ramp-commander", a: ["ramp"], b: ["commander"], weight: 0.5, text: "{a} bringt {b} früher ins Spiel", when: (_, b) => b.cmc >= 4 },
  { id: "fixing", a: ["mana_land"], b: ["commander"], weight: 0.4, text: "{a} liefert passendes Mana für {b}", when: landFixesCommander },
  { id: "protect-commander", a: ["protection", "mass_protection"], b: ["commander"], weight: 0.75, text: "{a} schützt {b}", when: (_, b) => has(b, "creature") },
  { id: "tutor-commander", a: ["tutor"], b: ["key_card"], weight: 0.5, text: "{a} findet die passende Schlüsselkarte {b}" }
];

/** Land erzeugt mindestens eine Farbe des Kommandanten (oder sucht/erzeugt beliebige Farben). */
function landFixesCommander(land: SynergyNode, commander: SynergyNode): boolean {
  const text = land.oracleText;
  if (/any color|any type|commander's color identity|search your library for/i.test(text)) return true;
  if (commander.colorIdentity.length === 0) return /add \{C\}/i.test(text);
  // Länder mit Basislandtyp erzeugen dessen Farbe, auch wenn das nur im Erinnerungstext steht
  const basicType: Record<string, RegExp> = { W: /\bPlains\b/, U: /\bIsland\b/, B: /\bSwamp\b/, R: /\bMountain\b/, G: /\bForest\b/ };
  if (commander.colorIdentity.some(color => basicType[color]?.test(land.typeLine))) return true;
  return commander.colorIdentity.some(color => new RegExp(`add [^.]*\\{(?:[^}]*/)?${color}(?:/[^}]*)?\\}`, "i").test(text));
}

/** Paarweise Reibung zwischen zwei Karten des eigenen Decks. */
export const CONFLICT_RULES: TagRule[] = [
  { id: "hate-recursion", a: ["graveyard_hate"], b: ["recursion", "recurring", "graveyard_payoff"], weight: 2, text: "{a} verbannt auch den eigenen Friedhof, den {b} braucht" },
  { id: "hate-death", a: ["graveyard_hate"], b: ["dies_payoff"], weight: 1.5, text: "Durch {a} sterben Kreaturen nicht mehr, {b} löst nicht aus", when: a => /would be put into a graveyard/i.test(a.oracleText) },
  { id: "stop-etb", a: ["etb_stop"], b: ["etb_value", "creature_enters_payoff"], weight: 2, text: "{a} unterbindet die Eintrittsfähigkeit von {b}", when: (_, b) => has(b, "creature") },
  { id: "stop-lifegain", a: ["no_lifegain"], b: ["lifegain", "lifegain_payoff"], weight: 2, text: "{a} verhindert den Lebensgewinn von {b}" },
  { id: "stop-artifacts", a: ["artifact_hate"], b: ["artifact"], weight: 1.5, text: "{a} trifft auch das eigene {b}" }
];

/** Schwellen für deckweite Reibung (Manakurve, Boardwipes). */
export const DECK_LIMITS = {
  /** Ab so vielen Karten mit Manabetrag ≥ 6 gilt das Deck als manahungrig … */
  expensiveCards: 7,
  /** … oder ab diesem Durchschnitt der Nichtländer … */
  averageCmc: 3.6,
  /** … wenn zugleich weniger Beschleunigung vorhanden ist (je 100 Karten). */
  rampPer100: 8,
  /** So wenige Kreaturen/Spielsteinerzeuger verkraften einen eigenen Boardwipe ohne Anker. */
  boardwipeVictims: 8
};
