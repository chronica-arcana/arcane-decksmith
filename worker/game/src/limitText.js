/**
 * Kartenpaket 8: Einschränkungen und Pflichten („can't attack …“, „must be blocked …“, „can't cast …“, „don't untap …“).
 *
 * Dauerhafte Regeln stehen in `rules.limits` (Liste), zeitlich begrenzte legt der Effekt { type: "limitNow", rules, until } an.
 * Regelform: { on, who, … } mit on = attack | block | blocked | mustAttack | mustBlock | mustBlocked | attackTax | blockTax |
 * minBlockers | attackMax | blockMax | tappedBlock | shadowBlock | cast | land | act | untap | untapMax.
 * `who`: { self } | { host } | { specs, cmp } (Karten) bzw. "you" | "opp" | "all" | "hostPlayer" | "hostCtrl" (Spieler).
 */
const NUMBERS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const num = word => (/^\d+$/.test(word ?? "") ? Number(word) : NUMBERS[word] ?? null);
const OBJECTS = new Set(["equipment", "vehicle", "aura", "treasure", "food", "clue", "saga", "shrine", "blood", "map", "plains", "island", "swamp", "mountain", "forest"]);
const lower = raw => raw.trim().replace(/\.$/, "").replace(/^[A-Z][A-Za-z' ]{2,30}(?: \d+)? — /, "").toLowerCase();
const upMana = text => text.replace(/\{[^}]*\}/g, all => all.toUpperCase());

const okSpec = (spec, h) =>
  Boolean(spec) && !spec.optional && !["player", "opponent", "any", "spell"].includes(spec.kind) && !/^gy|spell/i.test(spec.kind) &&
  (spec.subtypes ?? []).every(word => h.isSubtype(word) || OBJECTS.has(word));

/** „creatures you control“, „Krakens, Leviathans, and Serpents you control“, „creatures with power greater than ~'s power“ → { specs, cmp } */
const singularWord = word => (/s$/.test(word) ? word : `${word}s`);
/** Merkmale, die eine Zielbeschreibung nicht kennt: [Muster, Rest, Merkmal] */
const EXTRAS = [
  [/^goaded (.+)$/, m => m[1], () => ({ goaded: true })],
  [/^(creatures?)(.*?) with power or toughness (\d+) or less$/, m => m[1] + m[2], m => ({ ptMax: Number(m[3]) })],
  [/^(creatures?)(.*?) with (even|odd) mana values?$/, m => m[1] + m[2], m => ({ parity: m[3] })],
  [/^((?:[a-z]+ )?(?:creatures?|permanents?|artifacts?|lands?))(.*?) with (.+?) counters? on (?:them|it)$/, m => m[1] + m[2], m => (/^no /.test(m[3]) ? { noCounter: m[3].slice(3) } : { counter: m[3].replace(/^an? ?/, "") || "any" })],
  [/^(creatures?)(.*?) that(?:'s|'re| are| is) enchanted( by an aura you control)?$/, m => m[1] + m[2], m => ({ aura: m[3] ? "mine" : "any" })],
  [/^(creatures?)(.*?) with toughness greater than (?:its|their) power$/, m => m[1] + m[2], () => ({ thOverP: true })],
  [/^creatures? named ~$/, () => "creatures", () => ({ sameName: true })],
  [/^snow (creatures|permanents|lands)(.*)$/, m => m[1] + m[2], () => ({ snow: true })],
  [/^enchanted (creatures|permanents?)(.*)$/, m => m[1] + m[2], () => ({ aura: "any" })],
  [/^modified (creatures?)(.*)$/, m => m[1] + m[2], () => ({ modified: true })],
  [/^creatures? of the chosen color(.*)$/, m => `creatures${m[1]}`, () => ({ chosenColor: true })],
  [/^creatures?(.*?) without (flying or reach|flying|defender)$/, m => `creatures${m[1]}`, m => ({ noKw: m[2].split(" or ") })],
  [/^creature tokens(.*)$/, m => `creatures${m[1]}`, () => ({ token: true })],
  [/^creatures? the monarch controls$/, () => "creatures", () => ({ monarch: true })],
  [/^monocolored creatures(.*)$/, m => `creatures${m[1]}`, () => ({ mono: true })],
  [/^creatures?(.*?) with horsemanship$/, m => `creatures${m[1]}`, () => ({ kw: "horsemanship" })],
  [/^creatures?(.*?) with an? .*stickers?.*$/, () => "?", () => ({})],
  [/^commander creatures(.*)$/, m => `creatures${m[1]}`, () => ({ commander: true })]
];

export function groupOf(phrase, h) {
  let text = phrase.trim().replace(/^(?:all|each|any) /, "").replace(/ of their choice$/, "");
  for (const [re, rest, only] of EXTRAS) {
    const hit = text.match(re);
    const group = hit ? groupOf(rest(hit).trim(), h) : null;
    if (group) return { ...group, only: { ...group.only, ...only(hit) } };
  }
  let cmp = null;
  let m;
  if ((m = text.match(/^(.*?creatures?(?: [a-z ]+? controls?)?) with power (greater|less|equal to or greater) than (.+)$/)) && !/^\d+$/.test(m[3])) {
    const q = h.parseQuantity(m[3].replace(/^the (?:enchanted|equipped) creature's/, "enchanted creature's").replace(/^to /, ""), item => h.parseTargetSpec(item));
    if (!q) return null;
    [text, cmp] = [m[1], { side: m[2], q }];
  }
  if ((m = text.match(/^(.+?) with (.+?) counters? on (?:it|them)$/)) && !/^(?:a|an|no) /.test(m[2])) text = `${m[1]} with a ${m[2]} counter on ${/s$/.test(m[1]) ? "them" : "it"}`;
  const another = /^other /.test(text);
  text = text.replace(/^other /, "");
  const one = part => {
    const spec = h.groupSpec(part) ?? h.parseTargetSpec(`target ${part}`);
    return okSpec(spec, h) ? { ...spec, ...(another ? { another: true } : {}) } : null;
  };
  const whole = one(text);
  if (whole) return { specs: [whole], ...(cmp ? { cmp } : {}) };
  m = text.match(/^(.+?)( you control| your opponents control| an opponent controls)?$/);
  const parts = m[1].split(/,? (?:and\/or|and|or) (?:by )?|, /);
  if (parts.length < 2) return null;
  const specs = parts.map(part => one(`${part}${m[2] ?? ""}`));
  return specs.every(Boolean) ? { specs, ...(cmp ? { cmp } : {}) } : null;
}

const TARGET_WHO = /^(?:all |each )?(other )?(.+?) (?:controlled by )?(target player|target opponent|that player|defending player)(?: controls?)?$/;
/** „it“/„that creature“ ohne Ziel: die Karte selbst oder die auslösende bzw. zuletzt bewegte Karte. */
export function pronounRef(text, h) {
  const refs = h.pronoun?.();
  const ref = refs?.[/^that /.test(text) ? "that" : "it"];
  if (/^(?:they|them|those|each)/.test(text)) return { last: true, many: true };
  return ref === "self" ? { self: true } : { last: true, ...(!refs && /^(?:it|he|she)$/.test(text) ? { orSelf: true } : {}) };
}

/** Wer ist gemeint? `specs` ist die Zielliste (nur in Sätzen, nicht in Dauereffekten). */
function subjectOf(phrase, h, specs) {
  const text = phrase.trim();
  if (text === "~") return { self: true };
  if (/^(?:enchanted|equipped) (?:creature|permanent|land|artifact)$/.test(text)) return { host: true };
  if (specs) {
    if (/^(?:it|that (?:creature|token|land|permanent|artifact)|the creature|he|she|they|(?:each of )?those (?:creatures|tokens|permanents|lands))$/.test(text)) return specs.length > 0 || /^(?:they|those|each)/.test(text) ? { last: true, many: /^(?:they|those|each)/.test(text) } : pronounRef(text, h);
    const theirs = text.match(TARGET_WHO);
    if (theirs) {
      const group = groupOf(theirs[2], h);
      if (!group || group.specs.some(spec => spec.ctrl)) return null;
      const t = /^target/.test(theirs[3]) ? h.addTarget(specs, theirs[3]) : null;
      if (/^target/.test(theirs[3]) && t === null) return null;
      return { ...group, ...(theirs[1] ? { notLast: true } : {}), ofPlayer: t !== null ? { t } : theirs[3] === "defending player" ? "defending" : "last" };
    }
    if (/^(?:another |up to (?:one|x) (?:other )?|x )?target /.test(text)) {
      const t = h.addTarget(specs, text);
      return t !== null && okSpec({ ...specs[t], optional: false }, h) ? { t } : null;
    }
    if (/\btarget\b/.test(text)) return null;
  }
  return groupOf(text, h);
}

const CONST = /^(.+?) (unless|if|as long as) (?!able)(.+)$/;
/** „you control an enchantment or an enchanted permanent“, „you control an artifact land“ */
const ownsKind = (text, h) => {
  const m = text.match(/^you control an? (.+)$/);
  const groups = m ? m[1].split(/ or an? /).map(part => groupOf(`${singularWord(part)} you control`, h)) : [null];
  return groups.every(Boolean) ? { kind: "limitCount", group: { specs: groups.flatMap(group => group.specs) }, n: 1 } : null;
};
/** Bedingung am Ende: { cond } allgemein, { defCond } über den verteidigenden Spieler, { stat } über die Kreatur selbst. */
function tailCondition(kind, text, who, h) {
  const not = kind === "unless";
  let m;
  if ((m = text.match(/^(?:its|his|her|~'s) (power|toughness) is (\d+) or (greater|less)$/))) return { stat: { of: m[1], n: Number(m[2]), side: m[3], not } };
  if (/^(?:it's|~ is|~'s) attacking alone$/.test(text)) return { alone: !not };
  if ((m = text.match(/^defending player (.+)$/))) {
    const own = m[1].replace(/^controls /, "you control ").replace(/^has /, "you have ").replace(/^is /, "you're ").replace(/\btheir\b/g, "your");
    const cond = /^you/.test(own) ? h.condition(own) ?? limitCondition(own, h) ?? ownsKind(own, h) : null;
    return cond ? { defCond: cond, ...(not ? { defNot: true } : {}) } : null;
  }
  const extra = limitCondition(text, h);
  if (extra) return { cond: not ? { kind: "not", cond: extra } : extra };
  const cond = h.condition(who.self ? text.replace(/^(?:it's|it is) /, "~ is ").replace(/^it /, "~ ") : text);
  if (!cond || (!who.self && /^it\b|^it's /.test(text))) return null;
  return { cond: not ? { kind: "not", cond } : cond };
}

const SIDES = { you: { side: "you" }, "you or planeswalkers you control": { side: "you", walkers: true }, "planeswalkers you control": { side: "you", walkersOnly: true } };
const VS = "(you or planeswalkers you control|planeswalkers you control|you)";

/** Preis je Angreifer/Blocker: „{2}“, „{X}“ mit Menge, „2 life“ */
function price(text, tail, h) {
  let m;
  if ((m = text.match(/^(\d+) life$/))) return { life: Number(m[1]) };
  if (!/^(?:\{[^}]+\})+$/.test(text)) return null;
  if (!/\{x\}/.test(text)) return { mana: upMana(text) };
  if (text !== "{x}") return null;
  if (!tail) return { mana: "{X}" }; // X steht beim Auflösen fest
  const q = h.parseQuantity(tail, item => h.parseTargetSpec(item));
  return q ? { q } : null;
}

/** Eine Aussage über Kreaturen im Kampf („can't block creatures you control“) → Regeln ohne `who`; `null`, wenn unverstanden. */
function combatRules(text, who, h) {
  let m;
  const rule = (on, extra = {}) => [{ on, ...extra }];
  // Preise
  if ((m = text.match(new RegExp(`^can't (attack or block|attack|block)(?: ${VS})? unless (?:their controllers?|its controller|you) pays? ((?:\\{[^}]+\\})+|\\d+ life)(?: for each (.+?))?(?:, where x is (.+))?$`)))) {
    const each = m[4];
    let cost = null;
    if (each && who.self && !/creatures?/.test(each)) {
      const q = h.parseQuantity(`the number of ${each.replace(/^(\+1\/\+1|[a-z]+) counter on it$/, "$1 counters on ~")}`, item => h.parseTargetSpec(item));
      cost = q && m[3] === "{1}" ? { q } : null;
    } else if (!each || /^(?:of those creatures|creature (?:they control|its controller controls) that's (?:attacking|blocking).*|(?:attacking|blocking) creature they control)$/.test(each)) cost = price(m[3], m[5], h);
    return cost ? m[1].split(" or ").map(on => ({ on: `${on}Tax`, ...cost, ...(m[2] ? { vs: SIDES[m[2]] } : {}) })) : null;
  }
  if ((m = text.match(/^can't be blocked unless defending player pays ((?:\{[^}]+\})+)(?: for each creature they control that's blocking it)?$/))) return rule("blockTax", { by: true, mana: upMana(m[1]) });
  // Bedingungen am Ende
  if (/ (?:unless|if|as long as) (?!able)/.test(text)) {
    m = text.match(CONST);
    const inner = m ? combatRules(m[1], who, h) : null;
    const tail = inner ? tailCondition(m[2], m[3], who, h) : null;
    return tail && !(tail.defCond && inner.some(item => item.on !== "attack")) ? inner.map(item => ({ ...item, ...tail })) : null;
  }
  if ((m = text.match(/^can't attack alone$/))) return rule("attack", { solo: true });
  if ((m = text.match(/^can't block alone$/))) return rule("block", { solo: true });
  if ((m = text.match(/^can't be blocked this turn except by (.+)$/))) return combatRules(`can't be blocked except by ${m[1]}`, who, h);
  if (text === "can't attack or block") return [{ on: "attack" }, { on: "block" }];
  if ((m = text.match(/^can't attack or block alone$/))) return [{ on: "attack", solo: true }, { on: "block", solo: true }];
  if (/^can't attack(?: a player it has already attacked this turn)$/.test(text)) return who.self ? rule("attack", { repeat: true }) : null;
  if (/^can't attack during extra turns$/.test(text)) return rule("attack", { extraTurn: true });
  if ((m = text.match(new RegExp(`^can't attack(?: ${VS})?$`)))) return rule("attack", m[1] ? { vs: SIDES[m[1]] } : {});
  if (text === "can't block") return rule("block");
  if ((m = text.match(/^can't (block or )?be blocked by (.+)$/)) && !/more than one/.test(m[2])) {
    const by = groupOf(m[2], h);
    return by ? [...(m[1] ? rule("block", { what: by }) : []), ...rule("blocked", { by })] : null;
  }
  if ((m = text.match(/^can't be blocked except by (\w+) or more creatures$/)) && num(m[1])) return rule("minBlockers", { n: num(m[1]) });
  if ((m = text.match(/^can't be blocked except by (.+)$/))) {
    const by = groupOf(m[1], h);
    return by ? rule("blocked", { by, except: true }) : null;
  }
  if (text === "can't be blocked") return rule("blocked");
  if ((m = text.match(/^(?:must )?blocks? (~|it|enchanted creature|equipped creature)(?: (?:this|each) (?:turn|combat))?(?: this turn)? if able$/)) && who.t !== undefined) return rule("blockIt", { what: m[1] });
  if (text === "can't be blocked by more than one creature") return rule("maxBlockers", { n: 1 });
  if ((m = text.match(/^can block only (.+)$/))) {
    const what = groupOf(m[1], h);
    return what ? rule("block", { what, except: true }) : null;
  }
  if (/^can block creatures with shadow as though (?:it|they) had shadow$/.test(text)) return rule("shadowBlock");
  if (/^can block creatures with shadow as though they didn't have shadow$/.test(text)) return rule("shadowBlock");
  if (/^can block as though they were untapped$/.test(text)) return rule("tappedBlock");
  if ((m = text.match(/^can't block (.+)$/)) && m[1] !== "alone") {
    const what = m[1] === "~" || (m[1] === "it" && who.cmp) ? { self: true } : groupOf(m[1], h);
    return what ? rule("block", { what }) : null;
  }
  const EACH = "(?: (?:each|this) (?:combat|turn))?(?: this turn)?";
  if (new RegExp(`^attacks?${EACH} if able and attacks? a player other than you if able$`).test(text)) return rule("mustAttack", { away: true });
  if (new RegExp(`^attacks?${EACH} if able$`).test(text)) return rule("mustAttack");
  if (new RegExp(`^attacks? you${EACH} if able$`).test(text)) return rule("mustAttack", { to: "you" });
  if (new RegExp(`^blocks?${EACH} if able$`).test(text)) return rule("mustBlock");
  if (new RegExp(`^attacks? or blocks?${EACH} if able$`).test(text)) return [{ on: "mustAttack" }, { on: "mustBlock" }];
  if ((m = text.match(new RegExp(`^(?:must )?be blocked${EACH}( by an? .+?)?${EACH} if able$`)))) {
    const by = m[1] ? groupOf(m[1].slice(4).replace(/^an? /, ""), h) : null;
    return m[1] && !by ? null : rule("mustBlocked", by ? { by } : {});
  }
  if (/^(?:don't|doesn't) untap during (?:their controllers'|its controller's|your|their) untap steps?$/.test(text)) return rule("untap");
  return null;
}

/** Zerlegt „can't be blocked by Walls and can't block“ in Teile, die je für sich verständlich sind. */
function combatParts(text, who, h) {
  const whole = combatRules(text, who, h);
  if (whole) return whole;
  for (let at = text.indexOf(" and "); at !== -1; at = text.indexOf(" and ", at + 1)) {
    const [left, right] = [text.slice(0, at).replace(/,$/, ""), text.slice(at + 5).replace(/^(?:they|it) /, "")];
    if (!/^(?:can|must|attack|block|be )/.test(right)) continue;
    const parts = [combatRules(left, who, h), combatParts(right, who, h)];
    if (parts.every(Boolean)) return parts.flat();
  }
  return null;
}

const VERB = /^(.+?) ((?:can't|can block|must be|attacks?|blocks?|don't untap|doesn't untap)\b.*)$/;

// ---------------------------------------------------------------------------
// Wirken, Länder spielen, Fähigkeiten aktivieren
// ---------------------------------------------------------------------------

const PLAYERS = { you: "you", players: "all", "each player": "all", "your opponents": "opp", "each opponent": "opp", opponents: "opp", "enchanted player": "hostPlayer", "enchanted creature's controller": "hostCtrl", "defending player": "defending", "each other player": "opp" };
const ZONE_WORDS = { graveyards: "graveyard", "their graveyards": "graveyard", libraries: "library", exile: "exile", "your hand": "hand", "their hands": "hand", "their hand": "hand" };

function castFilterOf(words, h) {
  const text = words.trim().replace(/ (?:and|and\/or) /g, " or ");
  if (!text) return {};
  if (text === "permanent") return { nonTypes: ["instant", "sorcery"] };
  const filter = h.castFilter(`a ${text} spell`) ?? h.castFilter(`${text} spell`);
  return filter && Object.keys(filter).length > 0 ? filter : null;
}

/** „cast creature spells“, „play lands“, „activate abilities that aren't mana abilities“ → Regel ohne `who` */
function banRule(text, h) {
  let m;
  if (text === "play lands") return { on: "land" };
  if (text === "play lands from your hand" || text === "play lands from their hands") return { on: "land", from: ["hand"] };
  if ((m = text.match(/^play lands or (cast spells from (?:your hand|their hands?))$/))) return [{ on: "land", from: ["hand"] }, banRule(m[1], h)];
  if (text === "activate abilities" || /^activate abilities (?:that aren't|unless they're) mana abilities(?: or loyalty abilities)?$/.test(text)) return { on: "act", ...(/loyalty/.test(text) ? { loyaltyOk: true } : {}) };
  if ((m = text.match(/^cast more than (one|two) (.*?)spells? each turn$/))) {
    const filter = castFilterOf(m[2], h);
    return filter ? { on: "cast", filter, max: num(m[1]) } : null;
  }
  m = text.match(/^cast (.*?)spells?(?: with (?:(even|odd) mana values?|mana value (\d+) or (less|greater)|(mana value greater than the number of lands that player controls)))?(?: of (the chosen color|the chosen type))?(?: from (.+?))?( during combat| during your turn)?$/);
  if (!m) return null;
  const filter = castFilterOf(m[1], h);
  if (!filter) return null;
  const rule = { on: "cast", filter };
  if (m[2]) rule.parity = m[2];
  if (m[3]) filter[m[4] === "less" ? "mvMax" : "mvMin"] = Number(m[3]);
  if (m[5]) rule.overLands = true;
  if (m[6]) rule.chosen = m[6].endsWith("color") ? "color" : "type";
  if (m[7]) {
    if (/^anywhere other than (?:their|your) hands?$/.test(m[7])) rule.notFrom = ["hand"];
    else {
      rule.from = m[7].split(/ or |, /).map(word => ZONE_WORDS[word]);
      if (!rule.from.every(Boolean)) return null;
    }
  }
  if (m[8]) rule.phase = m[8].trim() === "during combat" ? "combat" : "yours";
  return rule;
}

function banRules(text, h) {
  const whole = banRule(text, h);
  if (whole) return [whole].flat();
  for (const word of [" and can't ", " or ", ", and that player can't ", ", and they can't "]) {
    for (let at = text.indexOf(word); at !== -1; at = text.indexOf(word, at + 1)) {
      const right = text.slice(at + word.length);
      if (!/^(?:cast|play|activate) /.test(right)) continue;
      const parts = [banRule(text.slice(0, at), h), banRules(right, h)];
      if (parts.every(Boolean)) return parts.flat();
    }
  }
  return null;
}

const push = (result, key, ...items) => Boolean((result[key] = [...(result[key] ?? []), ...items]));

/** Zeitfenster für „Cast ~ only …“ und „Activate only …“ → Bedingung */
export function timingCondition(words, h) {
  const text = words.trim();
  let m;
  const step = (name, turn) => ({ kind: "timing", step: name, ...(turn ? { turn } : {}) });
  if ((m = text.match(/^(.+?) on (your|an opponent's) turn$/))) {
    const inner = timingCondition(m[1], h);
    return inner?.kind === "timing" ? { ...inner, turn: m[2] === "your" ? "you" : "opp" } : null;
  }
  switch (text) {
    case "during combat": return step("combat");
    case "during combat before blockers are declared": return step("combatOpen");
    case "before blockers are declared":
    case "before combat or during combat before blockers are declared": return step("untilBlocks");
    case "before attackers are declared": return step("untilAttack");
    case "before the combat damage step": return step("untilDamage");
    case "before combat": return step("main1");
    case "during the declare attackers step": return step("attacked");
    case "during the declare blockers step": return step("blocked");
    case "during your turn": return { kind: "yourTurn" };
    case "during an opponent's turn": return { kind: "fact", fact: "oppTurn" };
    case "during your end step": return step("end", "you");
    case "during an opponent's end step": return step("end", "opp");
    case "if you've been attacked this step": return { kind: "timing", step: "attacked", me: true };
    case "during your turn, before attackers are declared": return { kind: "beforeAttackers" };
    case "during combat after blockers are declared": return step("blocked");
    case "after combat": return step("late");
    case "during your declare attackers step": return step("attacked", "you");
    case "during an opponent's turn, before attackers are declared": return step("untilAttack", "opp");
    case "during combat on your turn before blockers are declared": return step("combatOpen", "you");
    case "during their turn": return { kind: "yourTurn" };
    default:
  }
  if ((m = text.match(/^if (.+)$/))) return h.condition(m[1]);
  return null;
}

/** „Cast ~ only during combat and only if …“, „You can't cast ~ unless …“ → Bedingung fürs Wirken */
function castOnly(text, h) {
  let m;
  if ((m = text.match(/^cast ~ only (.+)$/))) {
    const conds = m[1].split(/,? and only |, only /).map(part => timingCondition(part, h));
    return conds.every(Boolean) ? (conds.length === 1 ? conds[0] : { kind: "allOf", conds }) : null;
  }
  if ((m = text.match(/^you can't cast ~ unless (.+)$/))) return h.condition(m[1]);
  if (/^you can't cast ~ during your first, second, or third turns of the game$/.test(text)) return { kind: "timing", step: "any", turnsMin: 4 };
  return null;
}

/** Dauerhafte Zeile; `spell`: Zeile eines Spontanzaubers/einer Hexerei (nur Wirkbedingungen). */
export function limitLine(line, result, h, { spell = false } = {}) {
  if (/"/.test(line)) return false;
  let text = lower(line);
  const only = castOnly(text, h);
  if (only) return push(result, "castIf", only);
  if (spell || /\b(?:target|until)\b/.test(text) || /\bthis turn\b/.test(text.replace(/ who (?:has|have) cast .+? this turn/, "").replace(/ (?:unless|if|as long as) (?!able).+$/, ""))) return false;
  let m;
  let extra = {};
  if ((m = text.match(/^as long as (.+?), (.+)$/)) && !/^(?:enchanted|equipped)/.test(m[1])) {
    const cond = h.condition(m[1]);
    if (!cond) return false;
    [text, extra] = [m[2], { cond }];
  } else if ((m = text.match(/^during combat, (.+)$/))) [text, extra] = [m[1], { cond: { kind: "inCombat" } }];
  const add = (rules, who) => push(result, "limits", ...rules.map(rule => ({ ...rule, who, ...(extra.cond ? { cond: rule.cond ? { kind: "allOf", conds: [extra.cond, rule.cond] } : extra.cond } : {}) })));

  // Höchstzahlen
  if ((m = text.match(/^(each opponent|your opponents|players|you) can't block with (?:more than (one|two) creatures?(?: (?:each|this) (?:combat|turn))?|(.+))$/))) {
    if (m[2]) return add([{ on: "blockMax", n: num(m[2]) }], PLAYERS[m[1]]);
    const group = groupOf(`${m[3]}${m[1] === "you" ? " you control" : m[1] === "players" ? "" : " your opponents control"}`, h) ?? groupOf(m[3].replace(/^creatures/, m[1] === "you" ? "creatures you control" : "creatures your opponents control"), h);
    return group ? add([{ on: "block" }], group) : false;
  }
  if ((m = text.match(/^no more than (one|two|three) creatures? can (attack|block)( you)?(?: each (?:combat|turn))?$/))) return add([{ on: `${m[2]}Max`, n: num(m[1]), ...(m[3] ? { vs: SIDES.you } : {}) }], "all");
  if ((m = text.match(/^(players|your opponents|you) can't untap more than (one|two) (.+?) during (?:their|your) untap steps?$/))) {
    const what = groupOf(num(m[2]) === 1 ? `${m[3]}s` : m[3], h);
    return what ? add([{ on: "untapMax", n: num(m[2]), what }], PLAYERS[m[1]]) : false;
  }
  if ((m = text.match(/^(players|your opponents|you) skip (?:their|your) untap steps?$/))) return add([{ on: "untapMax", n: 0, what: { specs: [{ kind: "permanent" }] } }], PLAYERS[m[1]]);
  // Pflicht der Gegner, mit mindestens einer Kreatur anzugreifen
  if ((m = text.match(/^each opponent must attack (?:(you or a planeswalker you control) )?with at least one creature each combat if able$/))) return add([{ on: "mustAttackAny", ...(m[1] ? { vs: SIDES.you } : {}) }], "opp");
  // „Activated abilities of artifacts and creatures can't be activated“ (Cursed Totem, Stony Silence)
  if ((m = text.match(/^activated abilities of (.+?) can't be activated( unless they're mana abilities)?$/))) {
    const group = /chosen|named/.test(m[1]) ? null : groupOf(m[1].replace(/, and |, | and /g, " or "), h);
    return group ? add([{ on: "use", ...(m[2] ? { spareMana: true } : {}) }], group) : false;
  }
  // Wirken und Aktivieren
  if ((m = text.match(/^(.*?)spells(.*?) can't be cast$/))) {
    const rules = banRules(`cast ${m[1]}spells${m[2]}`, h);
    return rules ? add(rules, "all") : false;
  }
  if ((m = text.match(/^(.+?) who (?:has|have) cast an? (.+?) spell this turn can't cast additional \2 spells$/)) && PLAYERS[m[1]]) {
    const filter = castFilterOf(m[2], h);
    return filter ? add([{ on: "cast", filter, max: 1 }], PLAYERS[m[1]]) : false;
  }
  if ((m = text.match(/^(.+?) can't ((?:cast|play|activate) .+)$/)) && PLAYERS[m[1]]) {
    const rules = banRules(m[2], h);
    return rules ? add(rules, PLAYERS[m[1]]) : false;
  }
  m = text.match(VERB);
  if (!m) return false;
  const who = subjectOf(m[1], h, null);
  const rules = who ? combatParts(m[2], who, h) : null;
  return rules ? add(rules, who) : false;
}

/**
 * „Enchanted creature gets +1/+1 and can't be blocked except by creatures with flying“: Teilt die Zeile in den gewöhnlichen Teil (Werte,
 * Stichwörter) und die Einschränkung mit demselben Subjekt (und derselben Bedingung am Anfang). Liefert Kandidaten [links, rechts].
 */
export function splitLimits(line) {
  if (/"|\b(?:target|until|whenever|when|at the beginning)\b/i.test(line)) return [];
  const text = line.trim().replace(/\.$/, "").replace(/^[A-Z][A-Za-z' ]{2,30} — (?=[A-Z~])/, "");
  const head = text.match(/^(As long as .+?, )?(.+?) (?:gets?|has|have|is|are|can|can't|must|attacks?|blocks?)\b/i);
  if (!head) return [];
  const lead = head[1] ?? "";
  // „As long as equipped creature is attacking, it has …“
  const subject = /^it$/i.test(head[2]) ? null : head[2];
  const who = subject ?? (/\b(equipped creature|enchanted creature)\b/i.exec(lead)?.[1] ?? (/~/.test(lead) ? "~" : null));
  if (!who) return [];
  const body = text.slice(lead.length + head[2].length + 1);
  const out = [];
  for (const m of body.matchAll(/,? and (?=(?:can't|can block|must be|attacks?|blocks?|doesn't untap|don't untap)\b)|, (?=(?:can't|attacks?|blocks?|must be) )/g)) {
    const [left, right] = [body.slice(0, m.index), body.slice(m.index + m[0].length)];
    const tail = right.match(/^(.+?), and ((?:has|gets?|can't be sacrificed).+)$/); // „has trample, attacks each combat if able, and gets …“
    const make = part => `${lead}${who} ${part}.`;
    out.push(tail ? [make(`${left} and ${tail[2]}`), make(tail[1])] : [make(left), make(right)]);
  }
  return out;
}

/** „Enchanted creature gets +2/+2 as long as it's a Human. Otherwise, it can't attack or block.“ → [Zeile davor, Einschränkung] */
export function splitOtherwise(line) {
  const m = line.match(/^(enchanted creature|equipped creature)(.+) as long as (it's|you control enchanted creature)( an? .+?)?\. otherwise, it (can't .+)$/i);
  if (!m) return null;
  const cond = m[4] ? `${m[1]} is${m[4]}` : m[3];
  return { left: `${m[1]}${m[2]} as long as ${m[3]}${m[4] ?? ""}.`, cond: cond.toLowerCase(), right: `${m[1]} ${m[5]}` };
}

/** Bedingungen über das ganze Schlachtfeld, die sonst niemand kennt. */
export function limitCondition(raw, h) {
  const text = raw.trim();
  let m;
  const count = (phrase, n, more = {}) => {
    const group = groupOf(phrase, h);
    return n && group ? { kind: "limitCount", group, n, ...more } : null;
  };
  if ((m = text.match(/^there(?:'s| is) an? (.+) on the battlefield$/))) return count(singularWord(m[1]), 1);
  if ((m = text.match(/^there(?:'s| is) another (.+) on the battlefield$/))) return count(singularWord(m[1]), 1, { other: true });
  if ((m = text.match(/^there are (\w+) or more (.+) on the battlefield$/))) return count(m[2], num(m[1]));
  if ((m = text.match(/^you control at least (\w+) other (.+)$/))) return count(`${m[2]} you control`, num(m[1]), { other: true });
  if ((m = text.match(/^you control an? ([a-z]+) planeswalker$/)) && !["white", "blue", "black", "red", "green", "colorless", "legendary"].includes(m[1])) return { kind: "limitCount", group: { specs: [{ kind: "planeswalker", subtypes: [m[1]], ctrl: "you" }] }, n: 1 };
  if ((m = text.match(/^you control (\w+) or more (lands with the same name|differently named lands|lands with different names)$/)) && num(m[1])) return { kind: "limitFact", what: /same/.test(m[2]) ? "sameLands" : "landNames", n: num(m[1]) };
  if (text === "an opponent was dealt damage this turn") return { kind: "oppDamaged" };
  if (/^you've attacked this turn$/.test(text)) return h.condition("you attacked this turn");
  if (text === "a player has no cards in hand") return { kind: "limitFact", what: "emptyHand" };
  if (text === "you're poisoned") return { kind: "limitFact", what: "poisoned" };
  if (text === "an opponent has been dealt damage this turn") return { kind: "oppDamaged" };
  if (/^you've cast a historic spell this turn$/.test(text)) return { kind: "limitFact", what: "historicCast" };
  if (/^you(?:'ve)? cast a spell this turn$/.test(text)) return null;
  return null;
}

const TIME = [
  [/^until your next turn, /, "yourNext"], [/^until the end of your next turn, /, "yourNextEnd"], [/^(?:until end of turn|this turn), /, "eot"],
  [/ until your next turn$/, "yourNext"], [/ until the end of your next turn$/, "yourNextEnd"], [/ this (?:turn|combat)\b/, "eot"], [/ until end of turn$/, "eot"],
  [/ for as long as (?:you control ~|~ remains on the battlefield)$/, "while"], [/ for as long as ~ remains tapped$/, "tapped"], [/^for as long as ~ remains tapped, /, "tapped"], [/ (?:for|during) that combat$/, "eot"], [/ that combat\b/, "eot"]
];

/** Zeitlich begrenzte Einschränkung oder Pflicht als Satz. */
export function limitSentence(raw, specs, h) {
  if (/"/.test(raw)) return null;
  let text = lower(raw);
  let m;
  if (!/\b(?:can't|can block|must be blocked|attacks?|blocks?|(?:don't|doesn't) untap)\b/.test(text)) return null;
  // „gets +3/+3 until end of turn and must be blocked this turn if able“: Werte und Pflicht gelten demselben Subjekt
  if ((m = text.match(/^(.+?) ((?:gets?|gains?|loses?) .+? until end of turn),? and ((?:can't|can block|must be|attacks?|blocks?) .+)$/))) {
    const mark = specs.length;
    const first = h.parseSentence(`${m[1]} ${m[2]}`, specs);
    const again = specs.length > mark ? "it" : m[1];
    const second = first ? limitSentence(`${again} ${m[3]}`, specs, h) ?? h.parseSentence(`${again} ${m[3]}`, specs) : null;
    if (second) return [...first, ...second];
    specs.length = mark;
    return null;
  }
  let until = null;
  for (const [re, name] of TIME) if (!until && re.test(text)) [until, text] = [name, text.replace(re, "")];
  if (!until) return null;
  const mark = specs.length;
  const fail = () => {
    specs.length = mark;
    return null;
  };
  // Spieler: Wirken, Länder, Fähigkeiten
  if ((m = text.match(/^(.+?) can't ((?:cast|play|activate) .+)$/))) {
    const rules = banRules(m[2], h);
    if (!rules) return fail();
    let who = PLAYERS[m[1]] && !/^enchanted/.test(m[1]) ? { who: PLAYERS[m[1]] } : null;
    if (/^target (?:player|opponent)$/.test(m[1])) {
      const t = h.addTarget(specs, m[1]);
      who = t === null ? null : { t };
    } else if (/^(?:that player|they|defending player)$/.test(m[1])) who = { player: m[1] === "defending player" ? "defending" : "last" };
    else if (/^(?:its|that (?:creature|spell|permanent)'s) (?:controller|owner)$/.test(m[1]) && specs.length > 0) who = { player: "controllerOf", of: specs.length - 1 };
    return who ? [{ type: "limitNow", rules, until, ...who }] : fail();
  }
  m = text.match(VERB);
  if (!m) return fail();
  const both = m[1].match(/^~ and (up to one other target .+|(?:another )?target .+)$/);
  const who = subjectOf(both ? both[1] : m[1], h, specs);
  if (!who) return fail();
  let body = m[2];
  let to = null;
  const aim = body.match(/^attacks? (target opponent|that player) if able$/);
  if (aim) {
    if (aim[1] === "target opponent") {
      const t = h.addTarget(specs, aim[1]);
      if (t === null) return fail();
      to = { toT: t };
    } else to = { toLast: true };
    body = "attacks if able";
  }
  const rules = combatParts(body, who, h);
  if (!rules || rules.some(rule => rule.on === "untap" && !["while", "tapped"].includes(until))) return fail();
  const { t, last, many, self, host, orSelf, ofPlayer, notLast, ...group } = who;
  if (last && many && specs.length === 0) return [{ type: "limitNow", rules, until, last: true, lastMany: true }];
  const anchor = last && specs.length > 0 ? targetsOf(specs, many) : t !== undefined ? [t] : null;
  const base = { type: "limitNow", rules, until, ...(to ?? {}) };
  const out = anchor ? anchor.map(index => ({ ...base, t: index })) : [{ ...base, ...(last ? { last: true, ...(orSelf ? { orSelf: true } : {}) } : self ? { self: true } : host ? { host: true } : { who: group, ...(ofPlayer ? { ofPlayer } : {}), ...(notLast ? { notLast: true } : {}) }) }];
  return both ? [{ ...base, self: true }, ...out] : out;
}

const deep = (list, test) => (list ?? []).some(effect => test(effect) || deep(effect.effects, test));
/** Meint ein Satz mit „those creatures“/„they“ eine Gruppe, die ein früherer Satz liefern muss? */
export const needsGroup = list => deep(list, effect => Boolean(effect.lastMany || effect.who?.many));
const GROUPERS = new Set(["seize", "countersEach", "countersAll", "tapEach", "pumpAll", "control", "goad", "tapSet", "alter", "token", "copyOf"]);
/** Gibt es davor einen Effekt, der sich seine betroffenen Karten merkt (`ctx.lastGroup`)? */
export const makesGroup = list => deep(list, effect => GROUPERS.has(effect.type));

/** „it“ meint das letzte Ziel, „those creatures“ die ganze Zielgruppe des vorigen Satzes. */
export function targetsOf(specs, many) {
  const last = specs.length - 1;
  const group = specs[last]?.limitGroup;
  if (!many) return [last];
  return specs.map((_, i) => i).filter(i => (group === undefined ? /creature|permanent|land|artifact/i.test(specs[i].kind) : specs[i].limitGroup === group));
}

const DE = {
  attack: "kann nicht angreifen", block: "kann nicht (alles) blocken", blocked: "kann nicht (von allen) geblockt werden", mustAttack: "muss angreifen, wenn möglich", mustBlock: "muss blocken, wenn möglich",
  mustBlocked: "muss geblockt werden, wenn möglich", minBlockers: "braucht mehrere Blocker", cast: "Zauber dürfen nicht gewirkt werden", land: "Länder dürfen nicht gespielt werden", act: "Fähigkeiten dürfen nicht aktiviert werden",
  untap: "enttappt nicht", attackTax: "Angriffe kosten extra", blockTax: "Blocken kostet extra"
};
export const describeLimit = effect => `Einschränkung: ${[...new Set(effect.rules.map(rule => DE[rule.on] ?? "besondere Kampfregel"))].join("; ")}.`;
