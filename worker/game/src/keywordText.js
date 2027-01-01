import { readReplacement } from "./replaceText.js";
/**
 * Kartenpaket 5: Schlüsselwörter, die eine Karte auf besonderem Weg ins Spiel bringen – andere Kosten, andere Zone,
 * anderes Zeitfenster, anderer Zaubertext oder eine verdeckte Seite.
 *
 * Alle laufen über `rules.altCosts`. Zusätzliche Felder eines Eintrags:
 *   zone      Zone, aus der gewirkt wird (sonst Hand oder Kommandozone)
 *   timing    "unblocked" (nach den Blocks mit ungeblocktem Angreifer) | "miracle" (gerade als erste Karte gezogen)
 *   spell     eigener Zaubertext (Awaken, Cleave, Gift)
 *   face      Gestalt der Karte auf Stapel und Schlachtfeld: "down" | "proto" | "bestow" (shapes.js: `maskDef`)
 *   reduceBy  Kosten sinken um "power" bzw. "mv" der dafür getappten/geopferten Karte
 *   copy      so viele Kopien beim Wirken
 *   after     was nach dem Verrechnen gilt ("dash", "blitz", "warp", "sneak", "gift")
 *
 * Unbekanntes bleibt als offene Zeile stehen.
 */
const COST = "(?:\\{[^}]+\\})+";
const re = (text, flags = "i") => new RegExp(text.replace(/COST/g, `(${COST})`), flags);
const WORDS = ["", "a", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const CREATURE = { kind: "creature" };

export const addAlt = (result, alt) => {
  result.altCosts = [...(result.altCosts ?? []), { extras: [], ...alt }];
};
const addAbility = (result, ability) => {
  result.activated.push({ index: result.activated.length, cost: { mana: "", tap: false, sacrifice: false }, sorcery: false, specs: [], unparsed: [], ...ability });
};
const unblocked = { kind: "return", n: 1, what: "permanent", spec: { ...CREATURE }, unblocked: true };
const mana = (cost, more = {}) => ({ mana: cost, tap: false, sacrifice: false, ...more });

/** Zeilenregeln wie in commonText.js: `(Treffer, result) => neue Zeile(n) | undefined (= erledigt)`. */
export const ENTRY_KEYWORDS = [
  [re("^suspend (\\d+) ?[—-] ?COST$"), (m, result) => (result.suspends = true) && addAbility(result, {
    text: m[0], zone: "hand", special: true, timing: "cast", cost: mana(m[2], { exileSelf: true }),
    effects: [{ type: "suspendSelf", n: Number(m[1]) }], summary: `Aussetzen (Suspend): mit ${m[1]} Zeitmarkern ins Exil; danach kostenlos wirken.`
  })],
  [re("^plot COST$"), (m, result) => addAbility(result, {
    text: m[0], zone: "hand", special: true, sorcery: true, plot: true, cost: mana(m[1], { exileSelf: true }),
    effects: [{ type: "plotSelf" }], summary: "Plot: ins Exil; in einem späteren Zug kostenlos wirken."
  })],
  [re("^warp COST$"), (m, result) => addAlt(result, { mana: m[1], after: "warp", label: `Warp ${m[1]}` })],
  [re("^bestow COST$"), (m, result) => addAlt(result, { mana: m[1], face: "bestow", label: `Bestow ${m[1]}` })],
  [re("^prototype COST ?[—-] ?(\\d+)/(\\d+)$"), (m, result) => {
    result.proto = { mana: m[1], p: Number(m[2]), th: Number(m[3]) };
    addAlt(result, { mana: m[1], face: "proto", label: `Prototype ${m[1]} (${m[2]}/${m[3]})` });
  }],
  [re("^mayhem COST$"), (m, result) => addAlt(result, { mana: m[1], zone: "graveyard", cond: { kind: "selfDiscarded" }, label: `Mayhem ${m[1]}` })],
  [re("^harmonize COST$"), (m, result) => {
    addAlt(result, { mana: m[1], zone: "graveyard", exileAfter: true, label: `Harmonize ${m[1]}` });
    addAlt(result, { mana: m[1], zone: "graveyard", exileAfter: true, extras: [{ kind: "tap", n: 1, what: "creature" }], reduceBy: "power", label: `Harmonize ${m[1]}, Kreatur tappen (Kosten sinken um ihre Stärke)` });
  }],
  [re("^emerge(?: from (artifact|creature))? COST$"), (m, result) => addAlt(result, {
    mana: m[2], extras: [{ kind: "sacrifice", n: 1, what: (m[1] ?? "creature").toLowerCase() }], reduceBy: "mv", label: `Emerge ${m[2]} (Kosten sinken um den Manawert des Opfers)`
  })],
  [re("^miracle COST$"), (m, result) => addAlt(result, { mana: m[1], timing: "miracle", label: `Miracle ${m[1]}` })],
  [re("^sneak COST$"), (m, result) => addAlt(result, { mana: m[1], timing: "unblocked", extras: [unblocked], after: "sneak", label: `Sneak ${m[1]}` })],
  [re("^(commander )?ninjutsu COST$"), (m, result) => addAbility(result, {
    text: m[0], zone: "hand", ...(m[1] ? { orCommand: true } : {}), cost: mana(m[2], { extra: [unblocked] }),
    effects: [{ type: "ninjutsu" }], summary: "Ninjutsu: kommt getappt und angreifend ins Spiel."
  })],
  [re("^(mega)?morph COST$"), (m, result) => {
    result.morph = { mana: m[2], ...(m[1] ? { mega: true } : {}) };
    addAlt(result, { mana: "{3}", face: "down", label: "Verdeckt als 2/2 wirken (Morph) {3}" });
  }],
  [re("^disguise COST$"), (m, result) => {
    result.morph = { mana: m[1], ward: "{2}" };
    addAlt(result, { mana: "{3}", face: "down", label: "Verdeckt als 2/2 mit Ward {2} wirken (Disguise) {3}" });
  }],
  [/^start your engines!?$/i, (m, result) => {
    result.engines = true;
  }],
  [re("^level up COST$"), (m, result) => addAbility(result, { text: m[0], sorcery: true, cost: mana(m[1]), effects: [{ type: "counters", n: 1, kind: "level", self: true }], summary: `Level up ${m[1]}: ein Stufenmarker.` })],
  [re("^COST: Level (\\d)$"), (m, result) => addAbility(result, { text: m[0], sorcery: true, cost: mana(m[1]), effects: [{ type: "classLevel", n: Number(m[2]) }], summary: `Stufe ${m[2]} erreichen.` })],
  [/^saddle (\d+)$/i, (m, result) => addAbility(result, { text: m[0], sorcery: true, cost: mana("", { crew: Number(m[1]) }), effects: [{ type: "saddle" }], summary: `Satteln ${m[1]}: Kreaturen mit Gesamtstärke ${m[1]} tappen.` })],
  [/^firebending (\d+)$/i, (m, result) => {
    result.triggers.push({ event: "attacks", text: m[0], specs: [], unparsed: [], effects: [{ type: "combatMana", n: Number(m[1]) }], summary: `Feuerbändigen: ${m[1]} rotes Mana bis zum Ende des Kampfes.` });
  }],
  [/^enlist$/i, (m, result) => {
    result.triggers.push({ event: "attacks", text: "Enlist", specs: [], unparsed: [], effects: [{ type: "enlist" }], summary: "Enlist: nicht angreifende Kreatur tappen, ihre Stärke dazuzählen." });
  }],
  [/^increment$/i, (m, result) => {
    result.triggers.push({ event: "castSpell", scope: { owner: "you", another: false }, text: "Increment", specs: [], unparsed: [], effects: [{ type: "increment" }], summary: "Increment: +1/+1-Marker, wenn mehr Mana ausgegeben wurde als Stärke oder Widerstandskraft." });
  }],
  [/^tribute (\d+)$/i, (m, result) => {
    result.triggers.push({ event: "etb", text: m[0], specs: [], unparsed: [], effects: [{ type: "tribute", n: Number(m[1]) }], summary: `Tribut ${m[1]}: Ein Gegner entscheidet über ${m[1]}× +1/+1-Marker.` });
  }],
  [/^soulbond$/i, (m, result) => {
    const effects = more => [{ type: "pair", ...more }];
    const base = { text: "Soulbond", specs: [], unparsed: [], summary: "Seelenbund: mit einer anderen Kreatur verbinden." };
    result.triggers.push({ ...base, event: "etb", effects: effects() }, { ...base, event: "creatureEnters", scope: { owner: "you", another: true }, effects: effects({ subject: true }) });
  }],
  [re("^impending (\\d+) ?[—-] ?COST$"), (m, result) => {
    addAlt(result, { mana: m[2], after: "impending", n: Number(m[1]), label: `Impending ${m[2]} (${m[1]} Zeitmarker, erst danach Kreatur)` });
    result.triggers.push({ event: "endStep", scope: { owner: "you", another: false }, text: "Impending", specs: [], unparsed: [], effects: [{ type: "ifCond", cond: { kind: "impending" }, effects: [{ type: "impendingTick" }] }], summary: "Impending: entfernt einen Zeitmarker." });
  }],
  [/^undaunted$/i, (m, result) => {
    result.costRules = [...(result.costRules ?? []), { amount: 1, q: { kind: "opponents" } }];
  }],
  [re("^reconfigure COST$"), (m, result) => {
    result.reconfigure = true;
    addAbility(result, { text: m[0], sorcery: true, cost: mana(m[1]), specs: [{ kind: "creature", another: true, ctrl: "you" }], effects: [{ type: "equipSelf", t: 0 }], summary: `Reconfigure ${m[1]}: anlegen (dann keine Kreatur).` });
    addAbility(result, { text: `${m[0]} `, sorcery: true, cost: mana(m[1]), activateIf: { kind: "selfAttached" }, effects: [{ type: "unattachSelf" }], summary: `Reconfigure ${m[1]}: ablegen (wieder Kreatur).` });
  }]
];

/** Schlüsselwörter nur für Spontanzauber und Hexereien (Kopien des Zaubers). `true`, wenn die Zeile erledigt ist. */
export function copyKeyword(line, result, h) {
  let m;
  const text = line.trim().replace(/\.$/, "");
  if ((m = text.match(re("^replicate COST$")))) {
    Object.assign(result, { kicker: m[1], multikicker: true, replicate: true });
    return true;
  }
  if ((m = text.match(/^casualty (\d+)$/i))) {
    const spec = h.groupSpec(`creature with power ${m[1]} or greater`);
    if (!spec) return false;
    addAlt(result, { addMana: "", extras: [{ kind: "sacrifice", n: 1, what: "permanent", spec }], copy: 1, label: `Casualty ${m[1]}: Kreatur opfern, Zauber kopieren` });
    return true;
  }
  if (/^conspire$/i.test(text)) {
    addAlt(result, { addMana: "", extras: [{ kind: "tap", n: 2, what: "creature", sameColor: true }], copy: 1, label: "Conspire: zwei Kreaturen tappen, Zauber kopieren" });
    return true;
  }
  return false;
}

const PRESENTS = {
  "a card": "draws a card",
  "a food": "creates a Food token",
  "a treasure": "creates a Treasure token",
  "a tapped fish": "creates a tapped 1/1 blue Fish creature token",
  "an extra turn": "takes an extra turn after this one",
  "an octopus": "creates an 8/8 blue Octopus creature token"
};
const upper = text => text.charAt(0).toUpperCase() + text.slice(1);

/** Beide Fassungen eines Gift-Textes: ohne und mit versprochenem Geschenk. */
function giftVersions(text) {
  const plain = [];
  const promised = [];
  for (const line of text.split("\n")) {
    const [a, b] = [[], []];
    for (const sentence of line.match(/[^.]+(?:\.(?!\s|$)[^.]*)*\.?/g) ?? []) {
      const s = sentence.trim();
      let m;
      if ((m = s.match(/^If the gift was promised, (?:instead )?(.+?)( instead)?\.?$/i)) && !/^when/i.test(s)) {
        if (/^If the gift was promised, instead /i.test(s) || m[2]) b.pop();
        b.push(`${upper(m[1])}.`);
      } else if ((m = s.match(/^If the gift wasn't promised, (.+?)\.?$/i))) a.push(`${upper(m[1])}.`);
      else {
        a.push(s);
        b.push(s);
      }
    }
    plain.push(a.join(" "));
    promised.push(b.join(" "));
  }
  return { plain: plain.filter(Boolean).join("\n"), promised: promised.filter(Boolean).join("\n") };
}

/**
 * Karten mit zwei Fassungen ihres Textes (Cleave, Awaken, Gift): beide werden getrennt ausgewertet, die zweite hängt an
 * den alternativen Kosten. `null`, wenn die Karte keine solche Zeile hat.
 */
export function cardVersions({ name, typeLine, oracleText }, parse) {
  const raw = String(oracleText ?? "");
  if (!/^(?:Cleave|Awaken|Gift) /m.test(raw)) return null;
  const text = raw.replace(/\s*\([^()]*\)/g, "");
  const spell = /Instant|Sorcery/.test(typeLine ?? "");
  const read = oracle => parse({ name, typeLine, oracleText: oracle });
  const both = (base, other, alt) => {
    const open = other.spell?.unparsed ?? [];
    if (!base.spell || base.spell.modes || other.spell?.modes) return null;
    addAlt(base, { ...alt, spell: other.spell });
    for (const line of open) if (!base.spell.unparsed.includes(line)) base.spell = { ...base.spell, unparsed: [...base.spell.unparsed, line] };
    return base;
  };
  let m;
  if (spell && (m = text.match(re("^Cleave COST$", "m")))) {
    const rest = text.replace(m[0], "").trim();
    return both(read(rest.replace(/[[\]]/g, "")), read(rest.replace(/ ?\[[^\]]*\]/g, "")), { mana: m[1], label: `Cleave ${m[1]}` });
  }
  if (spell && (m = text.match(re("^Awaken (\\d+) ?— ?COST$", "m"))) && WORDS[m[1]]) {
    const rest = text.replace(m[0], "").trim();
    const other = read(rest);
    const base = read(rest);
    if (!other.spell || other.spell.modes) return null;
    const t = other.spell.specs.length;
    const awake = { ...other, spell: { ...other.spell, specs: [...other.spell.specs, { kind: "land", ctrl: "you" }], effects: [...other.spell.effects, { type: "awakenLand", t, n: Number(m[1]) }] } };
    return both(base, awake, { mana: m[2], label: `Awaken ${m[1]} – ${m[2]}` });
  }
  if ((m = text.match(/^Gift (an? [A-Za-z ]+|a card)$/m)) && PRESENTS[m[1].toLowerCase()]) {
    const rest = text.replace(m[0], "").trim();
    const present = PRESENTS[m[1].toLowerCase()];
    const label = `Geschenk versprechen (${m[1].replace(/^an? /, "")})`;
    if (spell) {
      const { plain, promised } = giftVersions(rest);
      return both(read(plain), read(`Target opponent ${present}.\n${promised}`), { addMana: "", label });
    }
    const base = read(rest);
    const gift = read(`When ~ enters, that player ${present}.`).triggers[0];
    const given = parse({ name: "~", typeLine: "Sorcery", oracleText: `Target opponent ${present}.` }).spell;
    if (!given || given.unparsed.length > 0) return null;
    void gift;
    addAlt(base, { addMana: "", after: "gift", label, spell: { effects: [], specs: given.specs, unparsed: [] } });
    base.present = given.effects;
    return base;
  }
  return null;
}

// ---------- Karten mit Stufen ----------
const openLines = rules => [
  ...rules.notes,
  ...rules.triggers.flatMap(item => item.unparsed),
  ...rules.activated.flatMap(item => item.unparsed)
];
/** Setzt Grundtext und Stufen zusammen; offene Zeilen aller Stufen stehen in `notes` des Grundtexts. */
function withStages(read, stageBy, base, stages) {
  const result = read(base);
  const parsed = stages.map(({ text, ...stage }) => ({ ...stage, text, rules: read(text) }));
  const watches = [...new Set([result, ...parsed.map(stage => stage.rules)].flatMap(rules => rules.watches ?? []))];
  const known = new Set(openLines(result));
  for (const line of parsed.flatMap(stage => openLines(stage.rules))) {
    if (known.has(line)) continue;
    known.add(line);
    result.notes = [...result.notes, line];
  }
  return Object.assign(result, { stageBy, stageText: base, stages: parsed }, watches.length > 0 ? { watches } : {});
}

/** Klassen, „Level up“ und „Max speed — …“; `null`, wenn die Karte keine Stufen hat. */
export function stagedCard({ name, typeLine, oracleText }, parse) {
  const lines = String(oracleText ?? "").replace(/ ?\([^()]*\)/g, "").split("\n").map(line => line.trim()).filter(Boolean);
  const read = text => parse({ name, typeLine, oracleText: text });
  if (/\bClass\b/.test(typeLine ?? "")) lines.forEach((line, i) => {
    lines[i] = line.replace(/\bthis Class\b/gi, "~");
  });
  if (/\bClass\b/.test(typeLine ?? "") && lines.slice(0, -1).some(line => /^\{[^:]+: Level 2$/.test(line))) {
    const parts = [[]];
    const costs = [];
    for (const line of lines) {
      const next = line.match(/^(\{[^:]+): Level (\d)$/);
      if (next) {
        costs.push(line);
        parts.push([]);
      } else parts.at(-1).push(line);
    }
    // „When this Class becomes level 2“ gehört nur zu seiner Stufe
    const text = level => [...parts.slice(0, level).flatMap((part, i) => part.filter(line => i === level - 1 || !/^When .+? becomes level \d/.test(line))), ...(costs[level - 1] ? [costs[level - 1]] : [])].join("\n");
    return withStages(read, "class", text(1), parts.slice(1).map((_, i) => ({ min: i + 2, max: i + 2, text: text(i + 2) })));
  }
  // Belagerungen: „As ~ enters, choose Khans or Dragons.“ – danach gilt nur die Zeile der gewählten Seite
  const sides = lines.map(line => line.match(/^As .+? enters, choose ([A-Z]\w+) or ([A-Z]\w+)\.$/)).find(Boolean);
  if (sides) {
    const names = [sides[1], sides[2]];
    const sideOf = line => names.findIndex(word => new RegExp(`^(?:• )?${word} — `).test(line));
    const base = lines.filter(line => line !== sides[0] && sideOf(line) === -1);
    const own = names.map((_, i) => lines.filter(line => sideOf(line) === i).map(line => line.replace(/^(?:• )?\w+ — /, "")));
    if (own.every(list => list.length > 0)) {
      const result = withStages(read, "side", base.join("\n"), own.map((list, i) => ({ min: i + 1, max: i + 1, text: [...base, ...list].join("\n") })));
      return Object.assign(result, { chooseSide: names });
    }
  }
  if (lines.some(line => /^Level up /i.test(line)) && lines.some(line => /^LEVEL \d/.test(line))) {
    const base = [];
    const stages = [];
    for (const line of lines) {
      const head = line.match(/^LEVEL (\d+)(?:-(\d+)|\+)$/);
      const size = line.match(/^(\d+)\/(\d+)$/);
      if (head) stages.push({ min: Number(head[1]), ...(head[2] ? { max: Number(head[2]) } : {}), lines: [] });
      else if (stages.length === 0) base.push(line);
      else if (size) Object.assign(stages.at(-1), { p: Number(size[1]), th: Number(size[2]) });
      else stages.at(-1).lines.push(line);
    }
    const up = base.find(line => /^Level up /i.test(line));
    return withStages(read, "level", base.join("\n"), stages.map(({ lines: own, ...stage }) => ({ ...stage, text: [up, ...own].join("\n") })));
  }
  if (lines.some(line => /^Max speed — /.test(line))) {
    return withStages(read, "speed", lines.filter(line => !/^Max speed — /.test(line)).join("\n"), [{ min: 4, text: lines.map(line => line.replace(/^Max speed — /, "")).join("\n") }]);
  }
  return null;
}

/** Backup N: alles nach der Backup-Zeile bekommt auch die Zielkreatur. */
export function backupCard({ name, typeLine, oracleText }, parse) {
  const lines = String(oracleText ?? "").replace(/ ?\([^()]*\)/g, "").split("\n").map(line => line.trim()).filter(Boolean);
  const at = lines.findIndex(line => /^backup \d+(?:, backup \d+)*$/i.test(line));
  if (at === -1) return null;
  const result = parse({ name, typeLine, oracleText: lines.filter((_, i) => i !== at).join("\n") });
  const own = parse({ name, typeLine, oracleText: lines.slice(at + 1).join("\n") });
  const keywords = lines.slice(at + 1).filter(line => /^[A-Za-z ,]+$/.test(line)).flatMap(line => line.toLowerCase().split(/, */));
  const known = new Set(["triggers", "activated", "notes", "spell", "watches", "ward", "wardLife", "toxic", "manaAbilities", "selfGrants", "inert"]);
  const strange = Object.keys(own).filter(key => !known.has(key) && own[key] && !(Array.isArray(own[key]) && own[key].length === 0));
  if (strange.length > 0) {
    result.notes = [...result.notes, lines[at]];
    return result;
  }
  const lend = { keywords: [...keywords, ...(own.selfGrants ?? [])], triggers: own.triggers, activated: own.activated };
  for (const key of ["ward", "wardLife", "toxic", "manaAbilities"]) if (own[key]) lend[key] = own[key];
  for (const [, n] of lines[at].matchAll(/backup (\d+)/gi)) {
    result.triggers.push({
      event: "etb", text: `Backup ${n}`, summary: `Backup ${n}: ${n}× +1/+1-Marker auf eine Kreatur; eine andere erhält auch die Fähigkeiten dieser Karte bis zum Zugende.`,
      specs: [{ kind: "creature" }], unparsed: [], effects: [{ type: "counters", n: Number(n), kind: "+1/+1", t: 0 }, { type: "backup", t: 0, lend }]
    });
  }
  result.watches = [...new Set([...(result.watches ?? []), "etb"])];
  return result;
}

// ---------- Flüche: Auren an Spielern ----------
const patchCurse = trigger => {
  const next = { ...trigger, enchanted: true };
  if (next.who === "opp") next.who = "enchanted";
  if (next.toWho === "opp") next.toWho = "enchanted";
  return next;
};
/** „Enchant player“: Zeilen über den verzauberten Spieler werden wie Zeilen über einen Gegner gelesen und danach auf ihn eingeschränkt. */
export function curseCard({ name, typeLine, oracleText }, parse, h) {
  if (!/\bAura\b/.test(typeLine ?? "")) return null;
  const lines = String(oracleText ?? "").replace(/ ?\([^()]*\)/g, "").split("\n").map(line => line.trim()).filter(Boolean);
  const at = lines.findIndex(line => /^Enchant (?:player|opponent)$/i.test(line));
  if (at === -1) return null;
  const mine = lines.filter((line, i) => i !== at && !/\benchanted (?:player|opponent)\b/i.test(line));
  const result = parse({ name, typeLine: "Enchantment", oracleText: mine.join("\n") });
  for (const line of lines.filter(item => /\benchanted (?:player|opponent)\b/i.test(item))) {
    let text = line;
    const same = text.match(/^(Whenever enchanted player is attacked, )(.+?\.) Each opponent attacking that player (?:does the same|.+)\.$/i);
    if (same) text = same[1] + same[2];
    text = text
      .replace(/^At the beginning of (?:each of )?enchanted (?:player|opponent)'s/i, "At the beginning of each opponent's")
      .replace(/^At the beginning of combat on enchanted (?:player|opponent)'s turn/i, "At the beginning of combat on each opponent's turn")
      .replace(/^((?:Nonlegendary )?creatures) enchanted (?:player|opponent) controls/i, "$1 your opponents control")
      .replace(/^Enchanted (?:player|opponent) can't/i, "Your opponents can't")
      .replace(/^Creatures attacking enchanted (?:player|opponent)/i, "Creatures attacking your opponents")
      .replace(/\benchanted (?:player|opponent)\b/gi, "an opponent");
    const sub = parse({ name, typeLine: "Enchantment", oracleText: text });
    const direct = /enchanted player/i.test(line) && /\binstead\b/i.test(line) ? readReplacement(line, h) : null;
    if (direct && !direct.turn) {
      result.replace = [...(result.replace ?? []), direct.rule]; // Curse of Bloodletting
      continue;
    }
    const other = Object.keys(sub).filter(key => !["triggers", "statics", "notes", "watches", "spell", "activated"].includes(key) && sub[key] && !(Array.isArray(sub[key]) && sub[key].length === 0));
    const open = sub.notes.length + sub.triggers.reduce((sum, item) => sum + item.unparsed.length, 0) + sub.activated.length + other.length > 0 || sub.triggers.length + sub.statics.length === 0 || sub.triggers.some(item => item.event === "state");
    const plain = sub.statics.every(rule => rule.scope === "opp");
    if (open || !plain) {
      result.notes = [...result.notes, line];
      continue;
    }
    result.triggers.push(...sub.triggers.map(patchCurse).map(item => ({ ...item, text: line, ...(same ? { effects: [...item.effects, { type: "attackerToo", effects: item.effects }] } : {}) })));
    result.statics.push(...sub.statics.map(rule => ({ ...rule, enchanted: true })));
    result.watches = [...new Set([...(result.watches ?? []), ...(sub.watches ?? [])])];
  }
  result.aura = true;
  result.enchantsPlayer = true;
  result.spell = { effects: [], specs: [{ kind: /opponent/i.test(lines[at]) ? "opponent" : "player" }], unparsed: [], summary: "Verzaubert einen Spieler." };
  return result;
}
