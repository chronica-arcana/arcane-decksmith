/**
 * Kartenpaket 7: Kontrollwechsel. „Gain control of … for as long as …“, „Target opponent gains control of ~“,
 * „Exchange control of … and …“, „Each player gains control of all creatures they own“.
 *
 * Effekte: { type: "seize", who, what, until, untap, haste } · { type: "swapControl", a, b, … } · { type: "goHome", spec, mine }.
 * `what` ist { self } | { t } | { it } (auslösende Karte) | { last } | { host } | { group, of }.
 */
const DURATIONS = [
  [/ until end of turn$/, "eot"],
  [/ until the end of your next turn$/, "myNextEnd"],
  [/ for as long as you control ~ and ~ remains tapped$/, "tapped"],
  [/ for as long as ~ remains tapped$/, "tapped"],
  [/ for as long as you control ~$/, "youControl"],
  [/ for as long as ~ remains on the battlefield$/, "remains"],
  [/ for as long as (?:it|that creature) is enchanted$/, "enchanted"]
];
const NOUNS = "creature|permanent|artifact|land|enchantment|planeswalker|equipment|vehicle|aura|token";
const pronounWords = new RegExp(`^(?:it|them|(?:that|those) (?:${NOUNS})s?)$`);

/** Dauer am Satzende abtrennen. */
function splitDuration(text) {
  for (const [re, until] of DURATIONS) if (re.test(text)) return [text.replace(re, ""), until];
  return [text, null];
}

/** Wessen/welche Permanents: Ziel, Rückbezug oder Gruppe. */
function objectOf(phrase, specs, h) {
  if (phrase === "~") return { self: true };
  if (/^enchanted (?:creature|permanent|artifact|land)$/.test(phrase)) return { host: true };
  if (pronounWords.test(phrase)) {
    const last = specs.findLastIndex(spec => !["player", "opponent"].includes(spec.kind));
    if (last !== -1) return { t: last };
    const it = h.pronoun()?.[phrase === "it" ? "it" : "that"];
    return it === "self" ? { self: true } : it === "subject" ? { it: true } : null;
  }
  if (/^(?:up to one (?:other |another )?|another )?target /.test(phrase)) {
    const t = h.addTarget(specs, phrase);
    return t !== null && !["player", "opponent", "spell"].includes(specs[t].kind) && !/^gy/.test(specs[t].kind) ? { t } : null;
  }
  let m;
  if ((m = phrase.match(/^all (?:other )?(.+?) (target (?:player|opponent)|that player) controls$/))) {
    const group = h.groupSpec(m[1]);
    if (!group || /^all other/.test(phrase)) return null;
    if (m[2] === "that player") return { group, of: { k: "subject" } };
    const t = h.addTarget(specs, m[2]);
    return t === null ? null : { group, of: { k: "target", t } };
  }
  if ((m = phrase.match(/^(?:all|each) (other )?(.+)$/)) && !/ they | of that type|attached/.test(phrase)) {
    const group = h.groupSpec(m[2]);
    return group ? { group: { ...group, ...(m[1] ? { another: true } : {}) } } : null;
  }
  return null;
}

/** Wer die Kontrolle bekommt. */
function takerOf(phrase, specs, h) {
  if (/^(?:target opponent|target player)$/.test(phrase)) {
    const t = h.addTarget(specs, phrase);
    return t === null ? null : { k: "target", t };
  }
  if (phrase === "that player") return { k: "subject" };
  if (phrase === "defending player") return { k: "defending" };
  if (phrase === "an opponent" || phrase === "another player of your choice") return { k: "pickOpp" };
  if (phrase === "the player to your right") return { k: "right" };
  if (phrase === "the player to your left") return { k: "left" };
  if (/^(?:its|(?:that|those) (?:creature|permanent|artifact|land|enchantment)s?'s?) controller$/.test(phrase)) {
    const last = specs.findLastIndex(spec => !["player", "opponent"].includes(spec.kind));
    if (last !== -1) return { k: "controllerOf", t: last };
    return h.pronoun()?.that === "subject" ? { k: "itsController" } : null;
  }
  return null;
}

const lowerOutside = text => text.split(/("[^"]*")/).map((part, i) => (i % 2 ? part : part.toLowerCase())).join("");

export function controlSentence(raw, specs, h) {
  let s = lowerOutside(raw.trim().replace(/\.$/, ""));
  if (!/\bcontrol of\b/.test(s)) return null;
  const mark = specs.length;
  const undo = () => ((specs.length = mark), null);
  let m;
  if ((m = s.match(/^(.+) at the beginning of the next end step$/))) {
    const inner = controlSentence(m[1], specs, h);
    return inner && specs.length === mark ? [{ type: "later", at: "end", effects: inner }] : undo();
  }
  if ((m = s.match(/^(each player|you) gains? control of (?:all|each) (.+?) (?:they|you) own$/)) || (m = s.match(/^()gain control of (?:all|each) (.+?) you own$/))) {
    const spec = h.groupSpec(m[2]);
    return spec ? [{ type: "goHome", spec, ...(m[1] === "each player" ? {} : { mine: true }) }] : null;
  }
  if ((m = s.match(/^exchange control of two (other )?target (.+?)( you don't control| you control)?( that share a (?:permanent|card) type)?$/)) && !m[1]) {
    const phrase = `target ${m[2].replace(/s$/, "")}${m[3] ?? ""}`;
    const a = h.addTarget(specs, phrase);
    const b = a === null ? null : h.addTarget(specs, phrase);
    if (b === null) return undo();
    specs[b] = { ...specs[b], notSame: a, ...(m[4] ? { rel: { to: a, kind: "type" } } : {}) };
    return [{ type: "swapControl", a: { t: a }, b: { t: b } }];
  }
  if ((m = s.match(/^exchange control of (~|enchanted creature|(?:another )?target .+?) and ((?:another )?target .+)$/))) {
    const a = objectOf(m[1], specs, h);
    if (!a) return undo();
    let rest = m[2];
    let rel = null;
    let c;
    if (a.t !== undefined) {
      if ((c = rest.match(/^(.+?) (?:with equal or lesser mana value|with mana value less than or equal to that permanent's mana value)$/))) [rest, rel] = [c[1], "mv"];
      else if ((c = rest.match(/^(.+?) that shares (?:a (?:card|permanent) type|one of those types) with it$/))) [rest, rel] = [c[1], "type"];
      else if ((c = rest.match(/^(.+?) with power less than or equal to that creature's power( an opponent controls)?$/))) [rest, rel] = [`${c[1]}${c[2] ?? ""}`, "power"];
    }
    rest = rest.replace(/ you neither own nor control$/, () => ((rel = "notOwned"), " you don't control"));
    const another = /^another /.test(rest);
    const t = h.addTarget(specs, a.t === undefined ? rest : rest.replace(/^another /, ""));
    if (t === null) return undo();
    if (rel === "notOwned") specs[t] = { ...specs[t], notOwned: true };
    else if (rel) specs[t] = { ...specs[t], rel: { to: a.t, kind: rel } };
    if (a.t !== undefined && (another || !specs[a.t].ctrl)) specs[t] = { ...specs[t], notSame: a.t };
    return [{ type: "swapControl", a, b: { t } }];
  }
  // „For each opponent, gain control of (up to one) target … that player controls“
  if ((m = s.match(/^for each opponent, gain control of (up to one )?target (.+?) that player controls( .+)?$/))) {
    const [tail, until] = splitDuration(m[3] ?? "");
    const spec = h.parseTargetSpec(`target ${m[2]}${tail}`);
    if (!spec) return null;
    const out = [];
    for (let i = 0; i < 5; i += 1) {
      specs.push({ ...spec, optional: true, limitGroup: mark, oppIndex: i });
      out.push({ type: "seize", who: { k: "you" }, t: mark + i, ...(until ? { until } : {}) });
    }
    return out;
  }
  if ((m = s.match(/^until end of turn, (.+)$/))) s = `${m[1]} until end of turn`;
  let untap = false;
  let haste = false;
  // „…, untap that creature, and it gains haste until end of turn“
  if ((m = s.match(/^(.+? until end of turn), untap (?:it|them|that creature|that permanent)(?:, and (?:it|they) gains? haste until end of turn)?$/))) {
    haste = /haste until end of turn$/.test(s);
    [s, untap] = [m[1], true];
  } else if ((m = s.match(/^(.+?) and (?:it|they) gains? haste until end of turn$/))) [s, haste] = [`${m[1]} until end of turn`, true];
  else if ((m = s.match(/^(.+?), then untap (?:it|them|all .+)$/))) [s, untap] = [m[1], true];
  if ((m = s.match(/^(?:you may )?untap (.+?) and gain control of (?:it|them)( until .+)?$/))) [s, untap] = [`gain control of ${m[1]}${m[2] ?? ""}`, true];
  if (/^you may /.test(s) || /^if /.test(s)) return undo();
  const [body, until] = splitDuration(s);
  if (!(m = body.match(/^(?:(.+?) )?gains? control of (.+)$/))) return undo();
  if (/\buntil\b|\bfor as long as\b/.test(body)) return undo();
  const who = !m[1] || m[1] === "you" ? { k: "you" } : takerOf(m[1], specs, h);
  if (!who) return undo();
  const what = objectOf(m[2].replace(/^the other creature$/, "that creature"), specs, h);
  if (!what) return undo();
  if (what.t !== undefined && what.t === who.t) return undo();
  return [{ type: "seize", who, ...(what.t === undefined ? { what } : { t: what.t }), ...(until ? { until } : {}), ...(untap ? { untap } : {}), ...(haste ? { haste } : {}) }];
}

const GERMAN_UNTIL = { eot: " bis zum Zugende", myNextEnd: " bis zum Ende deines nächsten Zuges", youControl: ", solange du diese Karte kontrollierst", remains: ", solange diese Karte im Spiel ist", enchanted: ", solange sie verzaubert ist" };
const GERMAN_TAKER = { you: "Du übernimmst", target: "Der gewählte Spieler übernimmt", subject: "Dieser Spieler übernimmt", defending: "Der verteidigende Spieler übernimmt", pickOpp: "Ein Gegner deiner Wahl übernimmt", right: "Der Spieler rechts von dir übernimmt", left: "Der Spieler links von dir übernimmt", controllerOf: "Der Beherrscher des Ziels übernimmt", itsController: "Der Beherrscher der auslösenden Karte übernimmt" };
export function describeControl(effect) {
  if (effect.type === "goHome") return effect.mine ? "Du erhältst passende Permanents zurück, die dir gehören." : "Jeder Spieler erhält die passenden Permanents zurück, die ihm gehören.";
  if (effect.type === "swapControl") return `Tauscht die Kontrolle über ${effect.a.self ? "diese Karte" : effect.a.host ? "die verzauberte Kreatur" : "das erste Ziel"} und ${effect.a.t === undefined ? "das Ziel" : "das zweite Ziel"}.`;
  if (effect.type !== "seize") return null;
  const what = effect.what ?? {};
  const object = what.self ? "diese Karte" : what.host ? "die verzauberte Karte" : what.it ? "die auslösende Karte" : what.group ? "alle passenden Permanents" : "das Ziel";
  return `${GERMAN_TAKER[effect.who.k]} die Kontrolle über ${object}${GERMAN_UNTIL[effect.until] ?? ""}${effect.untap ? ", enttappt" : ""}${effect.haste ? ", mit Eile" : ""}.`;
}
