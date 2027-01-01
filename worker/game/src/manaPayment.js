/**
 * Mana bezahlen: aus dem Manapool und durch automatisches Tappen von Manaquellen.
 * Farbige Kosten werden per Zuordnung (Matching) gedeckt, der Rest mit den am wenigsten flexiblen Quellen.
 */
import { parseManaCost } from "./cardFacts.js";

const COLORS = ["W", "U", "B", "R", "G", "C"];

export const emptyPool = () => ({ W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 });
export const poolTotal = pool => COLORS.reduce((sum, color) => sum + (pool[color] ?? 0), 0);

/** Textform für Meldungen, z. B. "{2}{W}". */
export function describeCost(manaCost, x = 0, extraGeneric = 0) {
  const parsed = parseManaCost(manaCost);
  const parts = [];
  const generic = Math.max(0, parsed.generic + parsed.x * x + extraGeneric);
  if (generic > 0) parts.push(`{${generic}}`);
  for (const req of parsed.reqs) parts.push(`{${req.opts.join("/")}}`);
  return parts.join("") || "{0}";
}

function solve(reqs, generic, units) {
  // Zuordnung farbiger Kosten zu Einheiten (Kuhn-Algorithmus); wenig flexible Einheiten zuerst.
  const order = units.map((_, i) => i).sort((a, b) => units[a].opts.length - units[b].opts.length);
  const owner = new Map(); // Einheit → Kostenindex
  const tryAssign = (reqIndex, seen) => {
    for (const u of order) {
      if (seen.has(u) || !reqs[reqIndex].opts.some(color => units[u].opts.includes(color))) continue;
      seen.add(u);
      if (!owner.has(u) || tryAssign(owner.get(u), seen)) {
        owner.set(u, reqIndex);
        return true;
      }
    }
    return false;
  };
  for (let r = 0; r < reqs.length; r += 1) if (!tryAssign(r, new Set())) return null;

  const used = new Set(owner.keys());
  const paysFor = new Map([...owner].map(([u, r]) => [u, reqs[r].opts])); // Einheit → verlangte Farben
  const tapped = new Set([...used].map(u => units[u].src).filter(src => src !== null));

  let remaining = generic;
  const take = u => {
    used.add(u);
    remaining -= 1;
  };
  // 1) übrige Einheiten bereits getappter Quellen, 2) Pool, 3) weitere Quellen (am wenigsten flexibel zuerst)
  for (const u of order) if (remaining > 0 && !used.has(u) && units[u].src !== null && tapped.has(units[u].src)) take(u);
  for (const u of order) if (remaining > 0 && !used.has(u) && units[u].src === null) take(u);
  for (const u of order) {
    if (remaining <= 0) break;
    if (used.has(u) || units[u].src === null || tapped.has(units[u].src)) continue;
    tapped.add(units[u].src);
    for (const other of order) if (units[other].src === units[u].src && !used.has(other) && remaining > 0) take(other);
  }
  if (remaining > 0) return null;
  return { used, tapped, paysFor };
}

/**
 * Plant die Bezahlung.
 * @param {{ manaCost: string, x?: number, extraGeneric?: number, pool: object, sources: Array<{id: string, units: string[][]}> }} input
 * @returns {{ ok: true, tap: string[], poolUsed: object, poolAdd: object, lifeLoss: number } | { ok: false, missing: string }}
 */
/** Kann das bezahlte Mana diese Farben enthalten („if {W}{W} was spent to cast it“)? Jede Einheit zählt einmal. */
export function couldSpend(spent, wanted) {
  const owner = new Map();
  const place = (index, seen) => {
    for (let unit = 0; unit < spent.length; unit += 1) {
      if (seen.has(unit) || !spent[unit].includes(wanted[index])) continue;
      seen.add(unit);
      if (!owner.has(unit) || place(owner.get(unit), seen)) {
        owner.set(unit, index);
        return true;
      }
    }
    return false;
  };
  return wanted.every((_, index) => place(index, new Set()));
}

/** Wie viele verschiedene Farben lassen sich mit dem bezahlten Mana höchstens ausgeben (Converge)? */
export function colorsSpent(spent) {
  const byColor = {};
  const place = (unit, seen) => {
    for (const color of spent[unit]) {
      if (color === "C" || seen.has(color)) continue;
      seen.add(color);
      if (byColor[color] === undefined || place(byColor[color], seen)) {
        byColor[color] = unit;
        return true;
      }
    }
    return false;
  };
  return spent.reduce((count, _, unit) => count + (place(unit, new Set()) ? 1 : 0), 0);
}

/** Je kleiner, desto lieber: Nebenwirkungen zählen dagegen, Vorteile für den bezahlten Zauber (`rider`) dafür. */
export const sideWeight = side => (side.damage ?? 0) * 2 + (side.freeze ? 1 : 0) - (side.gain ? 0.5 : 0) - (side.rider ? 0.25 : 0) + (side.after ? (side.after.some(effect => effect.type !== "counters") ? 0.6 : -0.1) : 0);
const MAX_CHOICES = 300;

/**
 * Quellen mit mehreren gleichwertigen Fähigkeiten (`alts`, z. B. „drei Mana einer Farbe“): erst die ergiebigste Wahl, dann die anderen.
 */
export function planPayment(input) {
  const open = input.sources.filter(source => source.alts?.length > 1);
  if (open.length === 0) return planFixed({ ...input, sources: input.sources.map(source => (source.alts ? { id: source.id, ...source.alts[0] } : source)) });
  const parsed = parseManaCost(input.manaCost);
  const least = Math.max(0, parsed.generic + parsed.x * (input.x ?? 0) + (input.extraGeneric ?? 0)) + parsed.reqs.filter(req => req.kind !== "phyrexian").length;
  const most = poolTotal(input.pool) + input.sources.reduce((sum, source) => sum + (source.alts ? Math.max(...source.alts.map(alt => alt.units.length)) : source.units.length), 0);
  const pick = new Map(open.map(source => [source.id, 0]));
  let last = null;
  if (open.reduce((product, source) => Math.min(1e9, product * source.alts.length), 1) > MAX_CHOICES) {
    // zu viele Kombinationen zum Durchprobieren: erst eine Wahl, die die verlangten Farben gezielt deckt
    const wanted = new Map();
    for (const req of parsed.reqs) if (req.opts.length === 1) wanted.set(req.opts[0], (wanted.get(req.opts[0]) ?? 0) + 1);
    for (const color of COLORS) if (wanted.has(color)) wanted.set(color, wanted.get(color) - (input.pool[color] ?? 0));
    const chosen = new Map();
    const gives = (alt, color) => alt.units.filter(unit => unit.includes(color)).length;
    for (const source of [...open].sort((a, b) => a.alts.length - b.alts.length)) {
      const score = alt => [...wanted].reduce((sum, [color, need]) => sum + Math.min(Math.max(0, need), gives(alt, color)), 0);
      const best = source.alts.map((alt, index) => ({ index, score: score(alt) })).sort((a, b) => b.score - a.score || a.index - b.index)[0].index;
      chosen.set(source.id, best);
      for (const [color, need] of wanted) wanted.set(color, need - gives(source.alts[best], color));
    }
    const plan = planFixed({ ...input, sources: input.sources.map(source => (source.alts ? { id: source.id, ...source.alts[chosen.get(source.id) ?? 0] } : source)) });
    if (plan.ok) return plan;
  }
  for (let round = 0; round < MAX_CHOICES; round += 1) {
    last = planFixed({ ...input, sources: input.sources.map(source => (source.alts ? { id: source.id, ...source.alts[pick.get(source.id) ?? 0] } : source)) });
    if (last.ok || most < least) return last;
    let at = 0;
    while (at < open.length) {
      const next = pick.get(open[at].id) + 1;
      if (next < open[at].alts.length) {
        pick.set(open[at].id, next);
        break;
      }
      pick.set(open[at].id, 0);
      at += 1;
    }
    if (at === open.length) break;
  }
  return last;
}

function planFixed({ manaCost, x = 0, extraGeneric = 0, pool, sources }) {
  const parsed = parseManaCost(manaCost);
  const units = [];
  for (const color of COLORS) for (let i = 0; i < (pool[color] ?? 0); i += 1) units.push({ src: null, opts: [color] });
  for (const source of sources) for (const opts of source.units) units.push({ src: source.id, opts, side: source.side });

  const baseGeneric = Math.max(0, parsed.generic + parsed.x * x + extraGeneric);
  const attempts = [];
  attempts.push({ reqs: parsed.reqs, generic: baseGeneric, life: 0 });
  if (parsed.reqs.some(req => req.kind === "twobrid")) {
    const twos = parsed.reqs.filter(req => req.kind === "twobrid").length;
    attempts.push({ reqs: parsed.reqs.filter(req => req.kind !== "twobrid"), generic: baseGeneric + 2 * twos, life: 0 });
  }
  if (parsed.reqs.some(req => req.kind === "phyrexian")) {
    const phys = parsed.reqs.filter(req => req.kind === "phyrexian").length;
    attempts.push({ reqs: parsed.reqs.filter(req => req.kind !== "phyrexian"), generic: baseGeneric, life: 2 * phys });
  }

  for (const attempt of attempts) {
    const plan = solve(attempt.reqs, attempt.generic, units);
    if (!plan) continue;
    const poolUsed = emptyPool();
    const poolAdd = emptyPool();
    for (const u of plan.used) if (units[u].src === null) poolUsed[units[u].opts[0]] += 1;
    // Überschüssiges Mana getappter Quellen bleibt im Pool
    units.forEach((unit, u) => {
      if (unit.src !== null && plan.tapped.has(unit.src) && !plan.used.has(u)) poolAdd[unit.opts[0]] += 1;
    });
    // Nebenwirkungen der benutzten Farbe („~ deals 1 damage to you“); bei freier Wahl die schonendste Farbe
    const side = {};
    for (const u of plan.used) {
      const { src, opts, side: costs } = units[u];
      if (src === null || !costs) continue;
      const colors = plan.paysFor.has(u) ? opts.filter(color => plan.paysFor.get(u).includes(color)) : opts;
      const cheapest = colors.map(color => costs[color] ?? {}).sort((a, b) => sideWeight(a) - sideWeight(b))[0];
      if (sideWeight(cheapest) !== 0) side[src] = cheapest;
    }
    return { ok: true, side, tap: [...plan.tapped], poolUsed, poolAdd, lifeLoss: attempt.life, spent: [...plan.used].map(u => units[u].opts) };
  }
  return { ok: false, missing: describeCost(manaCost, x, extraGeneric) };
}
