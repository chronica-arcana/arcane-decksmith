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
