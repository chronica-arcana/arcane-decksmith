/**
 * Breite Satzformen für Dauereffekte und Effekte über Permanents: „<Wer> <Aussage>“, mit oder ohne Bedingung und Dauer.
 * Die Aussage selbst („gets +1/+1, is a Zombie and has "…"“) liest predicates.js.
 */
import { parsePredicate, predicateWorks, slimPredicate } from "./predicates.js";
import { parseCondition } from "./quantity.js";

const VERBS = "gets?|has|have|gains?|loses?|is|are|isn't|aren't|becomes?|can't|can|attacks?|doesn't|don't|must|assigns?|deals?";
const NOUN_KINDS = ["creature", "permanent", "artifact", "land", "enchantment", "planeswalker"];

/** Klein schreiben, aber Anführungszeichen und Manasymbole unverändert lassen. */
const lowerOutside = text => text.split(/("[^"]*")/).map((part, i) => (i % 2 ? part : part.toLowerCase().replace(/\{[^}]*\}/g, all => all.toUpperCase()))).join("");

/** Gruppe („other Zombies you control“, „creature tokens your opponents control“) als { scope, spec, another }. */
function groupOf(phrase, h) {
  let text = phrase.trim();
  if (/^commander creatures? you own$/.test(text)) return { scope: "you", spec: { kind: "creature", commander: true } };
  const each = text.match(/^(?:each|all|every) (.+)$/);
  if (each) text = each[1];
  const other = text.match(/^other (.+)$/);
  if (other) text = other[1];
  if (!each && !/^(?:[a-z-]+ )*[a-z-]+(?:s|men|folk|elves|dwarves|wolves)\b/.test(text)) return null; // Einzahl ohne „each“
  text = text.replace(/ with (\+1\/\+1 )?counters on them$/, (all, kind) => ` with a ${kind ?? ""}counter on it`);
  const spec = h.groupSpec(text);
  if (!spec || !NOUN_KINDS.includes(spec.kind === "myCreature" ? "creature" : spec.kind) || spec.optional) return null;
  const { ctrl, ...filter } = spec;
  if (filter.kind === "myCreature") filter.kind = "creature";
  if (ctrl && !["you", "opp"].includes(ctrl)) return null;
  return { scope: spec.kind === "myCreature" || ctrl === "you" ? "you" : ctrl === "opp" ? "opp" : "all", spec: filter, another: Boolean(other) };
}

/** Subjekt eines Dauereffekts; `host` meint das Permanent, an dem die Karte hängt. */
function subjectOf(phrase, h) {
  if (phrase === "~") return { scope: "self" };
  if (/^(?:enchanted|equipped|fortified) (?:creature|permanent|land|artifact|enchantment|planeswalker|equipment|vehicle)$/.test(phrase)) return { scope: "host" };
  return groupOf(phrase, h);
}

/** Teilt „<Wer> <Verb …>“ am ersten Verb, für das beide Seiten verständlich sind. */
function splitSubject(text, h, subject) {
  const re = new RegExp(`(?:^| )(${VERBS}) `, "g");
  const outside = text.replace(/"[^"]*"/g, all => "_".repeat(all.length));
  let m;
  while ((m = re.exec(outside))) {
    const at = m.index === 0 ? 0 : m.index + 1;
    re.lastIndex = at + 1;
    const who = subject(text.slice(0, at).trim());
    if (!who) continue;
    const pred = parsePredicate(text.slice(at), h);
    if (predicateWorks(pred)) return { who, pred: slimPredicate(pred) };
  }
  return null;
}

/** Zeile als Dauereffekt lesen; trägt Boni in `statics` und Veränderungen in `shaping` ein. */
export function broadLine(line, result, h) {
  const text = lowerOutside(line.trim().replace(/\.$/, "").replace(/\."$/, '."')).replace(/^[a-z][a-z' ]{2,30} — /, "");
  if (/until end of turn|this turn|this combat/.test(text.replace(/"[^"]*"/g, "").replace(/ as long as .*/, "").replace(/^as long as .+?, /, ""))) return false;
  if (h.quotesOwnName && /"/.test(text)) return false; // „~“ in der verliehenen Fähigkeit meint die Karte, nicht ihren Träger
  const outside = text.replace(/"[^"]*"/g, all => "_".repeat(all.length));
  const tries = [];
  let m;
  if ((m = outside.match(/^(as long as|during) (.+?), (.+)$/))) {
    // Das Komma kann in der Bedingung stehen: jede Trennstelle probieren
    for (let at = outside.indexOf(", "); at !== -1; at = outside.indexOf(", ", at + 1)) tries.push([text.slice(m[1].length + 1, at), text.slice(at + 2), m[1]]);
  } else if ((m = outside.match(/^(.+) as long as (.+)$/))) tries.push([text.slice(m[1].length + 12), text.slice(0, m[1].length), "as long as"]);
  else tries.push([null, text, null]);
  for (const [condText, body, word] of tries) {
    let cond = null;
    if (word === "during") {
      if (!["your turn", "turns other than yours"].includes(condText)) continue;
      cond = { kind: condText === "your turn" ? "yourTurn" : "notYourTurn" };
    } else if (condText) cond = parseCondition(/^~ /.test(body) ? condText.replace(/^it's /, "~ is ").replace(/^it has /, "~ has ") : condText, phrase => h.parseTargetSpec(phrase));
    if (condText && !cond) continue;
    const it = condText && (/^~ /.test(condText) ? { scope: "self" } : /^(?:enchanted|equipped) /.test(condText) ? { scope: "host" } : /^it's |^you/.test(condText) ? { scope: "self" } : null);
    const found = splitSubject(body, h, phrase => (phrase === "it" ? it : subjectOf(phrase, h)));
    if (!found) continue;
    const { who, pred } = found;
    if (pred.kws.some(kw => kw === "goaded-host") && who.scope !== "host") return false;
    const base = { scope: who.scope === "you" && who.another ? "youOther" : who.scope, ...(who.spec ? { spec: { ...who.spec, ...(who.another ? { another: true } : {}) } } : {}), ...(cond ? { cond } : {}) };
    const values = [pred.p, pred.th, pred.shape?.p, pred.shape?.th];
    if (values.some(value => value === "X" || value === "-X")) return false;
    if (pred.p || pred.th || pred.perQ || pred.kws.length || pred.revokes) {
      result.statics.push({ ...base, permanents: true, p: pred.p, th: pred.th, grants: pred.kws, ...(pred.revokes ? { revokes: pred.revokes } : {}), ...(pred.perQ ? { perQ: pred.perQ } : {}) });
    }
    if (pred.shape || pred.lend) result.shaping = [...(result.shaping ?? []), { ...base, ...(pred.shape ? { shape: pred.shape } : {}), ...(pred.lend ? { lend: pred.lend } : {}) }];
    return true;
  }
  return false;
}

/** Ziel oder Gruppe eines Effekts. */
function effectSubject(phrase, specs, h) {
  if (phrase === "~") return { self: true };
  if (/^(?:it|that (?:creature|permanent|artifact|land))$/.test(phrase)) return specs.length > 0 ? { t: specs.length - 1 } : null;
  if (/^(?:another |up to one (?:other )?)?target /.test(phrase)) {
    const mark = specs.length;
    const t = h.addTarget(specs, phrase);
    if (t === null || ![...NOUN_KINDS, "myCreature", "nonland"].includes(specs[t].kind)) {
      specs.length = mark;
      return null;
    }
    return { t };
  }
  const group = groupOf(phrase, h);
  return group ? { group } : null;
}

/** „Until end of turn, target creature you control becomes a 4/4 Dragon with flying.“ und verwandte Sätze. */
export function broadSentence(sentence, specs, h) {
  let text = lowerOutside(sentence.trim().replace(/\.$/, ""));
  let until = "forever";
  let m;
  const outside = () => text.replace(/"[^"]*"/g, all => "_".repeat(all.length));
  if ((m = outside().match(/^until (end of turn|your next turn), /))) [until, text] = [m[1], text.slice(m[0].length)];
  else if ((m = outside().match(/ until (end of turn|your next turn)$/))) [until, text] = [m[1], text.slice(0, -m[0].length)];
  else if ((m = outside().match(/ this turn$/))) [until, text] = ["end of turn", text.slice(0, -m[0].length)];
  else if ((m = outside().match(/ for as long as (~ remains tapped|you control ~|~ remains on the battlefield)$/))) [until, text] = [/tapped/.test(m[1]) ? "tapped" : "while", text.slice(0, -m[0].length)];
  // „until end of turn“ mitten im Satz: „gains flying until end of turn and becomes blue“ bleibt unverstanden
  if (/until|this turn/.test(outside())) return null;
  if (h.quotesOwnName && /"/.test(text)) return null;
  let quantity = null;
  if ((m = outside().match(/, where x is (.+)$/))) {
    quantity = h.parseQuantity(text.slice(-m[1].length), phrase => h.parseTargetSpec(phrase));
    if (!quantity) return null;
    text = text.slice(0, -m[0].length);
  }
  const mark = specs.length;
  const found = splitSubject(text, h, phrase => {
    specs.length = mark;
    return effectSubject(phrase, specs, h);
  });
  if (!found) {
    specs.length = mark;
    return null;
  }
  const { who, pred } = found;
  if (pred.perQ || pred.kws.some(kw => kw === "goaded-host" || kw === "cant-attack-host")) return (specs.length = mark), null;
  // Ohne Dauer sind nur bleibende Veränderungen sinnvoll („becomes a 5/5 …“), keine bloßen Boni
  if (until === "forever" && (pred.p || pred.th || !pred.shape)) return (specs.length = mark), null;
  const variable = [pred.p, pred.th, pred.shape?.p, pred.shape?.th].some(value => value === "X" || value === "-X");
  if (quantity && !variable) return (specs.length = mark), null;
  return [{ type: "alter", ...who, pred, until: { "end of turn": "eot", "your next turn": "myTurn", forever: "forever", tapped: "tapped", while: "while" }[until], ...(variable ? { p: "X" } : {}), ...(quantity ? { xRef: quantity } : {}) }];
}

const WORDS = { flying: "Flugfähigkeit", trample: "Trampelschaden", haste: "Eile", vigilance: "Wachsamkeit", deathtouch: "Todesberührung", lifelink: "Lebensverknüpfung", "first strike": "Erstschlag", "double strike": "Doppelschlag", indestructible: "Unzerstörbarkeit", hexproof: "Fluchsicherheit", menace: "Bedrohlichkeit", reach: "Reichweite", unblockable: "Unblockbarkeit", "cant-block": "kann nicht blocken", "cant-attack": "kann nicht angreifen", "must-attack": "muss angreifen", "must-be-blocked": "muss geblockt werden" };
const TYPE_WORDS = { creature: "Kreatur", artifact: "Artefakt", land: "Land", enchantment: "Verzauberung", planeswalker: "Planeswalker" };
const COLOR_WORDS = { W: "Weiß", U: "Blau", B: "Schwarz", R: "Rot", G: "Grün" };

/** Deutsche Kurzbeschreibung einer Veränderung. */
export function describeAlter(effect) {
  const { pred } = effect;
  const signed = value => (typeof value === "number" && value >= 0 ? `+${value}` : value === "X" ? "+X" : String(value));
  const parts = [];
  if (pred.p || pred.th) parts.push(`${signed(pred.p)}/${signed(pred.th)}`);
  if (pred.shape) {
    const { shape } = pred;
    if (shape.loseAll) parts.push("Verlust aller Fähigkeiten");
    if (shape.p !== undefined) parts.push(`Grundwerte ${shape.p}/${shape.th}`);
    const types = [...(shape.types ?? []).map(type => TYPE_WORDS[type]), ...(shape.subtypes ?? []).map(word => word[0].toUpperCase() + word.slice(1)), ...(shape.allTypes ? ["alle Kreaturentypen"] : [])];
    if (types.length) parts.push(`Typ ${types.join(" ")}`);
    if (shape.colors) parts.push(`Farbe ${shape.colors.map(color => COLOR_WORDS[color]).join("/")}`);
  }
  for (const kw of pred.kws) parts.push(WORDS[kw] ?? (kw.startsWith("protection") ? "Schutz" : kw.startsWith("extra-block") ? "zusätzliches Blocken" : kw));
  if (pred.revokes) parts.push(`Verlust von ${pred.revokes.map(kw => WORDS[kw] ?? kw).join(", ")}`);
  if (pred.lend) parts.push("eine verliehene Fähigkeit");
  const who = effect.self ? "Diese Karte" : effect.group ? { you: "Deine passenden Permanents", opp: "Passende Permanents deiner Gegner", all: "Alle passenden Permanents" }[effect.group.scope] : "Das Ziel";
  return `${who} erhält${effect.group ? "" : ""}: ${parts.join(", ")}${{ eot: " bis zum Zugende", myTurn: " bis zu deinem nächsten Zug", forever: "" }[effect.until]}.`;
}
