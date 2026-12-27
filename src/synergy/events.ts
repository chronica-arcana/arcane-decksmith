import type { SynergyCard } from "./types";

/**
 * Ereignisse rund um Sterben, Opfern und Verlassen des Spiels. In MTG sind das verschiedene Dinge:
 * Geopferte Kreaturen sterben, verbannte nicht; „you sacrifice“ löst nicht aus, wenn ein Gegner opfert.
 * Deshalb beschreibt jede Karte genau, was sie verursacht (`GameEvent`) und worauf sie reagiert (`Trigger`).
 */
type Verb = "sac" | "die" | "leave";
export type PermanentType = "creature" | "artifact" | "enchantment" | "land" | "planeswalker";

/** Gemeinsame Einschränkungen eines Permanents; fehlende Angaben heißen „egal“. */
interface ObjectFilter {
  types: PermanentType[];
  /** true = nur Spielsteine, false = nur Nichtspielsteine. */
  token?: boolean;
  /** Untertypen in der Einzahl, z. B. `zombie` oder `food`. */
  subtypes?: string[];
}

export interface GameEvent extends ObjectFilter {
  verb: Verb;
  /** Wessen Permanent betroffen ist bzw. wer opfert. */
  side: "own" | "opponent" | "both";
  /** Wodurch es dazu kommt; bestimmt Regel und Gewicht. */
  source: "outlet" | "fodder" | "self" | "edict" | "kill" | "wipe";
}

export interface Trigger extends ObjectFilter {
  verb: Verb;
  side: "own" | "opponent" | "any";
}

export interface CardEvents {
  causes: GameEvent[];
  triggers: Trigger[];
}

const ALL_TYPES: PermanentType[] = ["creature", "artifact", "enchantment", "land", "planeswalker"];
const ARTIFACT_TOKENS = ["treasure", "food", "clue", "blood", "map", "powerstone", "gold", "junk", "lander", "mutagen"];
/** Untertypen, die kein Kreaturentyp sind. */
const SUBTYPE_KIND: Record<string, PermanentType> = {
  ...Object.fromEntries(ARTIFACT_TOKENS.map(name => [name, "artifact" as const])),
  equipment: "artifact", vehicle: "artifact", aura: "enchantment", saga: "enchantment", room: "enchantment",
  forest: "land", island: "land", swamp: "land", plains: "land", mountain: "land", desert: "land", gate: "land"
};
const NO_SUBTYPE = new Set(
  "a an another other one two three four five x or more and any number of up to the that this those you your control controls an opponent opponents player players nontoken token tokens attacking blocking tapped untapped legendary nonland noncreature nonartifact nonlegendary basic nonbasic white blue black red green colorless multicolored commander with without power toughness greater less mana value on it counter counters is are was were be dealt damage by turn during had has if in from don't owner's own historic modified face-down snow enters attacks or/and card cards each time first".split(" ")
);

const singular = (word: string) =>
  ({ elves: "elf", dwarves: "dwarf", wolves: "wolf", werewolves: "werewolf", mice: "mouse", fungi: "fungus", plains: "plains" })[word] ??
  (/ies$/.test(word) && word !== "zombies" && word !== "faeries" && word !== "aries" ? `${word.slice(0, -3)}y` : /(?:ss|us)$/.test(word) ? word : word.replace(/s$/, ""));

/** Liest Kartentypen, Spielstein-Angabe und Untertypen aus einer Wendung wie „another nontoken Zombie you control“. */
function parseObject(phrase: string): ObjectFilter | null {
  const text = phrase.toLowerCase();
  const token = /\bnontoken\b/.test(text) ? false : /\btokens?\b/.test(text) ? true : undefined;
  const types = ALL_TYPES.filter(type => new RegExp(`\\b${type}s?\\b`).test(text));
  if (/\bpermanents?\b/.test(text)) return { types: /\bnonland\b/.test(text) ? ALL_TYPES.filter(type => type !== "land") : /\bnoncreature\b/.test(text) ? ALL_TYPES.filter(type => type !== "creature") : ALL_TYPES, token };
  if (types.length > 0) return { types, token };
  // Nur der Teil vor Zusätzen wie „you control with …“ nennt den Untertyp
  const words = text.split(/\b(?:you|an opponent|your opponents|with|without|on|from|is|are|this|dealt)\b/)[0].match(/[a-z'-]+/g) ?? [];
  const subtypes = words.filter(word => !NO_SUBTYPE.has(word)).map(singular);
  if (subtypes.length > 0) return { types: [...new Set(subtypes.map(word => SUBTYPE_KIND[word] ?? "creature"))], token, subtypes };
  return token === undefined && !/\bcards?\b/.test(text) ? null : { types: ALL_TYPES, token };
}

const TRIGGER_VERB = /\b(dies?|(?:is|are) put into (?:a|an|your|their|its owner's|an opponent's) graveyard from (?:the battlefield|anywhere(?! other))|leaves? the battlefield|sacrifices?)\b/;

function parseTriggers(text: string): Trigger[] {
  const found: Trigger[] = [];
  for (const [, clause] of text.matchAll(/\bwhen(?:ever)? ([^,.\n]*)/g)) {
    let rest = clause;
    for (let match = TRIGGER_VERB.exec(rest); match; match = TRIGGER_VERB.exec(rest)) {
      const before = rest.slice(0, match.index).trim();
      const after = rest.slice(match.index + match[0].length).trim();
      if (match[0].startsWith("sacrifice")) {
        const object = parseObject(after);
        // „When you sacrifice ~“ betrifft nur die Karte selbst
        if (object && !after.startsWith("~")) found.push({ verb: "sac", side: /^you\b/.test(before) ? "own" : /opponent/.test(before) ? "opponent" : "any", ...object });
        break;
      }
      const subject = before.replace(/^(?:~|this) (?:enters )?or (?!dies?\b)/, "").replace(/ enters or$/, "").trim();
      const object = /^~?$/.test(subject) || subject === "~ enters or" ? null : parseObject(subject);
      if (object) {
        const verb: Verb = /^leave/.test(match[0]) ? "leave" : "die";
        const opponent = /(?:an opponent|your opponents|opponents) controls?|you don't control|opponent's/.test(`${subject} ${match[0]}`);
        const own = /you control|your graveyard|you own|\b(?:equipped|enchanted) (?:creature|permanent)/.test(`${subject} ${match[0]}`);
        found.push({ verb, side: opponent ? "opponent" : own ? "own" : "any", ...object });
      }
      // „Whenever ~ dies or another artifact you control is put …“: zweiter Teil gehört dazu
      const next = /^or (.*)/.exec(after);
      if (!next) break;
      rest = next[1];
    }
  }
  // Morbid und verwandte Fähigkeiten fragen ab, ob in diesem Zug etwas gestorben ist
  if (/\bif a creature died this turn|creatures? (?:that )?died this turn/.test(text)) {
    found.push({ verb: "die", side: /died under your control this turn|creatures? you control[^.]*died/.test(text) ? "own" : "any", types: ["creature"] });
  }
  if (/permanent (?:you controlled )?left the battlefield (?:under your control )?this turn/.test(text)) found.push({ verb: "leave", side: "own", types: ALL_TYPES });
  return found;
}

const COUNT = "(?:a|an|another|one or more|any number of|up to \\w+|two|three|four|five|six|thirteen|x|that many|\\d+|all|half)";
/** Schneidet ein Objekt vor dem nächsten Satzteil ab; Aufzählungen („artifact, creature, or land“) bleiben ganz. */
const objectPart = (phrase: string) =>
  phrase.replace(/(\bnon\w+), (?=non)/g, "$1 ").split(/,(?! (?:or |and )?(?:other |nontoken |noncreature )*(?:artifact|creature|enchantment|land|planeswalker)s?\b)|\b(?:if|when|as|unless|then|rather|in addition|for each|of their choice|and (?!(?:\/or )?(?:artifact|creature|enchantment|land|planeswalker)))\b/)[0];

/** Alles, was du selbst opfern kannst: Kosten, zusätzliche Kosten, „you may sacrifice …“ und Schlüsselwörter. */
function parseOutlets(text: string): GameEvent[] {
  const found: GameEvent[] = [];
  const add = (object: ObjectFilter) => found.push({ verb: "sac", side: "own", source: "outlet", ...object });
  for (const match of text.matchAll(new RegExp(`\\bsacrifice ${COUNT} ([^.:;"\\n]*)`, "g"))) {
    const before = text.slice(0, match.index).split(/[.\n:;"]/).at(-1)!;
    if (/\bwhen(?:ever)? [^,]*$/.test(before) || /\b(?:they|players?|opponents?|controller|owner|can't)(?: may| must| can| each| can't)*\s*$/.test(before)) continue;
    const object = parseObject(objectPart(match[0].replace(/^sacrifice /, "")));
    if (object) add(object);
  }
  if (/\b(?:exploit|devour|casualty|emerge)\b/.test(text)) add({ types: ["creature"] });
  if (/\bbargain\b/.test(text)) {
    add({ types: ["artifact", "enchantment"] });
    add({ types: ALL_TYPES, token: true });
  }
  return found;
}

/** Spielsteine, die nicht du, sondern ein anderer Spieler bekommt („Its controller creates …“), zählen nicht. */
export function withoutForeignTokens(text: string): string {
  return text.replace(/\b(?:controller|owner|opponents?|that player|target player|they)(?: may)? (?:each )?creates? [^.]*/g, " ");
}

/** Schlüsselwörter, deren Spielsteine nur im (entfernten) Erinnerungstext stehen. */
const TOKEN_KEYWORDS: Array<[pattern: RegExp, subtypes: string[]]> = [
  [/\bamass\b/, ["army", "zombie", "orc"]], [/\bfabricate\b/, ["servo"]], [/\bafterlife\b/, ["spirit"]], [/\bmobilize\b/, ["warrior"]],
  [/\bliving weapon\b/, ["germ", "phyrexian"]], [/\bfor mirrodin!/, ["rebel"]], [/\bjob select\b/, ["hero"]], [/\bincubate\b/, ["incubator", "phyrexian"]],
  [/\b(?:populate|myriad|squad|offspring|encore|embalm|eternalize)\b/, []]
];
export const TOKEN_KEYWORD = new RegExp(TOKEN_KEYWORDS.map(([pattern]) => pattern.source).join("|"));

function parseFodder(card: SynergyCard, text: string): GameEvent[] {
  const found: GameEvent[] = [];
  const type = card.typeLine.toLowerCase();
  const creature = /\bcreature\b/.test(type);
  const own = [...(type.split("—")[1] ?? "").matchAll(/[a-z'-]+/g)].map(match => match[0]);
  const mine = withoutForeignTokens(text);

  let creatureTokens = false;
  for (const [, phrase, copy] of mine.matchAll(/\bcreates? ([^.]*?)\btokens?\b( that(?:'s| are) (?:a )?cop)?/g)) {
    const words: string[] = phrase.match(/[a-z'-]+/g) ?? [];
    const made = ARTIFACT_TOKENS.filter(name => words.includes(name));
    if (made.length > 0 && !words.includes("creature")) found.push({ verb: "sac", side: "own", source: "self", types: ["artifact"], token: true, subtypes: made });
    else if (words.includes("creature") || copy) {
      creatureTokens = true;
      found.push({ verb: "die", side: "own", source: "fodder", types: words.includes("artifact") ? ["creature", "artifact"] : ["creature"], token: true, subtypes: words });
    }
  }
  if (/\binvestigate\b/.test(mine)) found.push({ verb: "sac", side: "own", source: "self", types: ["artifact"], token: true, subtypes: ["clue"] });
  for (const [pattern, subtypes] of TOKEN_KEYWORDS) {
    if (!pattern.test(mine)) continue;
    creatureTokens = true;
    found.push({ verb: "die", side: "own", source: "fodder", types: ["creature"], token: true, subtypes: [...subtypes, ...own] });
  }
  if (creature && (/when(?:ever)? ~ (?:enters or )?dies|\b(?:persist|undying)\b/.test(text) || RECURS.test(text))) {
    found.push({ verb: "die", side: "own", source: "fodder", types: ["creature"], token: false, subtypes: own });
  }

  // Die Karte opfert sich selbst: Fetchländer, „Sacrifice ~: …“, Evoke, Blitz
  const permanent = ALL_TYPES.filter(kind => new RegExp(`\\b${kind}\\b`).test(type));
  if (permanent.length > 0 && (/\bsacrifice ~/.test(text.replace(/"[^"]*"/g, "")) || (creature && /\b(?:evoke|blitz)\b/.test(text)))) {
    found.push({ verb: "sac", side: "own", source: "self", types: permanent, token: false, subtypes: own });
  }
  if (/\bsacrifice (?:it|them|those tokens|that token|the token|that creature)\b/.test(mine)) {
    found.push({ verb: "sac", side: "own", source: "self", types: ["creature"], ...(creatureTokens ? { token: true } : {}) });
  }
  if (/\bmobilize\b/.test(mine)) found.push({ verb: "sac", side: "own", source: "self", types: ["creature"], token: true, subtypes: ["warrior"] });
  return found;
}

/** Kehrt selbst aus dem Friedhof zurück oder lässt sich von dort noch einmal nutzen. */
export const RECURS =
  /return ~ from your graveyard to (?:the battlefield|your hand)|cast ~ from your graveyard|\b(?:persist|undying|escape|unearth|embalm|eternalize|encore|disturb|jump-start|aftermath|harmonize)\b/;

/** Gegnerische Opfer („each opponent sacrifices …“), gezielte Entfernung und Boardwipes. */
function parseInteraction(text: string): GameEvent[] {
  const found: GameEvent[] = [];
  const edict = new RegExp(`\\b(each|target|that|defending|any number of target|each other|another target) (opponents?|players?)\\b[^.]*?\\bsacrifices? (${COUNT} [^.]*)`, "g");
  for (const [, which, who, phrase] of text.matchAll(edict)) {
    const object = parseObject(objectPart(phrase));
    if (object) found.push({ verb: "sac", side: which === "each" && /^player/.test(who) ? "both" : "opponent", source: "edict", ...object });
  }
  if (/\bannihilator\b/.test(text)) found.push({ verb: "sac", side: "opponent", source: "edict", types: ALL_TYPES });

  for (const match of text.matchAll(/\b(destroy|exile) (?:up to \w+ |any number of |x |two |three )?(?:other |another )?target ([^.]*)(\.[^.]*)?/g)) {
    const phrase = objectPart(match[2]);
    const returns = /\breturn (?:it|them|that|those|the exiled)/.test(match[0]);
    if (/\bcards?\b|graveyard|\bspell\b|\bplayer\b|\bopponent\b(?! controls)|you control|you own/.test(phrase) || (match[1] === "exile" && returns)) continue;
    const object = parseObject(phrase);
    if (object) found.push({ verb: match[1] === "exile" ? "leave" : "die", side: "opponent", source: "kill", ...object });
  }
  const damage =
    /deals? (?:[2-9]|\d\d|x|that much|twice)[^.]*damage[^.]*(?:any target|any number of targets|target (?!player|opponent)[^.]*creature)|damage equal to [^.]*to (?:any target|(?:another |up to \w+ )?target creature)|target creature[^.]* gets? -(?:\d+|x)\/-(?:[2-9]|\d\d|x)|\bfights? (?:up to \w+ )?(?:another )?target creature/;
  if (damage.test(text)) found.push({ verb: "die", side: "opponent", source: "kill", types: ["creature"] });

  for (const [sentence] of text.matchAll(/[^.\n]+/g)) {
    const mass = /\b(destroy|exile|return) (?:all|each) ([^.]*)/.exec(sentence);
    const shrink = /\b(?:all|each) (?:other )?creatures?[^.]* gets? -(?:\d+|x)\/-/.test(sentence) || /damage to each (?:other )?creature/.test(sentence) || /creatures your opponents control get -(?:\d+|x)\/-/.test(sentence);
    if (!mass && !shrink) continue;
    if (mass && (/\bcards?\b|graveyard|you control|tokens? (?:created|that)/.test(mass[2]) || (mass[1] === "return" && !/hand/.test(mass[2])))) continue;
    const object = shrink ? { types: ["creature" as const] } : parseObject(objectPart(mass![2]));
    const side = /(?:your opponents|an opponent|target player|target opponent|that player) controls?|you don't control/.test(sentence) ? "opponent" : "both";
    if (object) found.push({ verb: shrink || mass![1] === "destroy" ? "die" : "leave", side, source: "wipe", ...object });
  }
  return found;
}

/** `text` ist der normalisierte Regeltext aus `normalizedText`. */
export function eventsOf(card: SynergyCard, text: string): CardEvents {
  return { causes: [...parseOutlets(text), ...parseFodder(card, text), ...parseInteraction(text)], triggers: parseTriggers(text) };
}

/** Opfern lässt sterben, Sterben verlässt das Spiel – umgekehrt gilt das nicht. */
const IMPLIES: Record<Verb, Verb[]> = { sac: ["sac", "die", "leave"], die: ["die", "leave"], leave: ["leave"] };

function objectsFit(cause: ObjectFilter, wanted: ObjectFilter, freeChoice: boolean): boolean {
  if (!cause.types.some(type => wanted.types.includes(type))) return false;
  if (cause.token !== undefined && wanted.token !== undefined && cause.token !== wanted.token) return false;
  if (!wanted.subtypes) return true;
  if (cause.subtypes) return wanted.subtypes.some(type => cause.subtypes!.map(singular).includes(type) || cause.subtypes!.includes("changeling"));
  // Ein Outlet ohne Einschränkung kann auch den passenden Untertyp opfern
  return freeChoice;
}

/** Löst das Ereignis der einen Karte die Fähigkeit der anderen aus? */
export function triggersOn(cause: GameEvent, trigger: Trigger): boolean {
  if (!IMPLIES[cause.verb].includes(trigger.verb)) return false;
  if (cause.side !== "both" && trigger.side !== "any" && cause.side !== trigger.side) return false;
  return objectsFit(cause, trigger, cause.source === "outlet");
}

/** Kann das Outlet dieses Futter opfern? */
export const feeds = (fodder: GameEvent, outlet: GameEvent): boolean => objectsFit(fodder, outlet, false);

export interface RecursionTarget {
  /** Kartentypen inkl. `instant`/`sorcery`; leer = jede Karte. */
  types: string[];
  subtypes: string[];
  maxManaValue?: number;
  toBattlefield: boolean;
}

/** Was eine Karte aus dem Friedhof zurückholt, mit Typ- und Manabetragsgrenze. */
export function recursionTargets(text: string): RecursionTarget[] {
  const found: RecursionTarget[] = [];
  const read = (phrase: string, toBattlefield: boolean) => {
    const limit = /mana value (\d+) or less/.exec(phrase);
    const types = ["instant", "sorcery", "artifact", "enchantment", "land", "planeswalker", "creature"].filter(type => new RegExp(`(?<!non)\\b${type}s?\\b`).test(phrase));
    const permanent = /\bpermanents?\b|\bhistoric\b/.test(phrase);
    const words = (phrase.split(/\b(?:cards?|spells?)\b/)[0].match(/[a-z'-]+/g) ?? []).filter(word => !NO_SUBTYPE.has(word) && !["target", "all", "return", "put", "cast", "play", "choose", "it", "them", "enchant", "lands", "permanent", "random", "at", "chosen", "exiled"].includes(word) && !types.includes(singular(word)));
    found.push({
      types: permanent ? ["creature", "artifact", "enchantment", "land", "planeswalker"] : types,
      subtypes: types.length === 0 && !permanent ? words.map(singular) : [],
      ...(limit ? { maxManaValue: Number(limit[1]) } : {}),
      toBattlefield
    });
  };
  for (const match of text.matchAll(/\b(?:return|puts?|returns) ((?:up to \w+|any number of|that many|target|all|each|a|an|another|two|three|x|one|the)\b[^.]*?cards?[^.]*?) from (?:your|a|their|all) graveyards?([^.]*)/g)) read(match[1] + match[2], /onto the battlefield|to the battlefield/.test(match[0]));
  for (const match of text.matchAll(/\breturn from your graveyard to the battlefield ([^.]*)/g)) read(match[1], true);
  for (const match of text.matchAll(/\byou may (?:cast|play) ([^.]*?)from your graveyard/g)) if (!/^~/.test(match[1])) read(match[1], false);
  for (const match of text.matchAll(/\b(?:enchant|choose[^.]*?target|target|all|each|puts? all) ((?:[a-z]+ )*?cards?) (?:in|from) (?:your|a|their|all) graveyards?([^]{0,320})/g)) {
    if (/\breturn (?:it|them|that|those|the chosen|enchanted|each)[^.]*(?:battlefield|hand)|onto the battlefield/.test(match[2])) read(match[1], /to the battlefield|onto the battlefield/.test(match[2]));
  }
  for (const match of text.matchAll(/\beach player (?:returns|puts) ([^.]*?cards?[^.]*graveyard[^.]*)/g)) read(match[1], /battlefield/.test(match[1]));
  for (const match of text.matchAll(/([^.\n]*?cards?) in your graveyard (?:gains?|has|have) (?:flashback|escape|unearth|encore|jump-start|embalm|disturb)/g)) read(match[1], false);
  return found;
}

export function canRecur(target: RecursionTarget, card: SynergyCard): boolean {
  if (target.maxManaValue !== undefined && card.cmc > target.maxManaValue) return false;
  const type = card.typeLine.toLowerCase();
  if (target.types.length > 0) return target.types.some(kind => type.includes(kind));
  return target.subtypes.length === 0 || target.subtypes.some(kind => new RegExp(`\\b${kind}\\b`).test(type));
}
