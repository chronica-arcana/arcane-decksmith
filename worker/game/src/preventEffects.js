/** Auswertung der Schadensregeln aus preventText.js. `k` sind die Werkzeuge der Engine (MECH). */
import { inGroup } from "./limitEffects.js";

const onStack = (game, id) => game.stack.find(item => item.kind === "spell" && item.cardId === id) ?? (game.resolving?.cardId === id ? game.resolving : null);

/** Passt eine Quelle (oder ein Empfänger) zur Beschreibung? */
export function originFits(game, party, owner, ruleCard, id, k) {
  const card = game.cards[id];
  if (!card) return false;
  const def = k.defOf(game, card);
  if (party.k === "facing") {
    const blocks = game.combat?.blocks ?? [];
    return blocks.some(block => (party.way === "blocker" ? block.attacker === ruleCard?.id && block.blocker === id : block.blocker === ruleCard?.id && block.attacker === id));
  }
  if (party.k === "grp") {
    if (party.but?.includes(id) || party.butSub?.some(word => k.hasSubtype(def, word))) return false;
    return k.onBattlefield(game, id) && inGroup(game, party.group, id, owner, ruleCard, k);
  }
  if (party.side === "you" ? card.owner !== owner : party.side === "opp" && card.owner === owner) return false;
  // Ein Zauber fügt Schaden zu, während er verrechnet wird; danach ist die Karte ein Permanent oder liegt im Friedhof
  if (party.spell && (k.onBattlefield(game, id) || !(def.types.instant || def.types.sorcery || onStack(game, id)))) return false;
  if (party.types && !party.types.some(type => def.types[type])) return false;
  const colors = k.colorsOfCard(game, card);
  if (party.colors && !party.colors.some(color => colors.includes(color))) return false;
  if (party.colorless && colors.length > 0) return false;
  if (party.chosenColor && !(ruleCard?.chosenColor && colors.includes(ruleCard.chosenColor))) return false;
  if (party.chosenType && !(ruleCard?.chosenType && k.hasSubtype(def, ruleCard.chosenType))) return false;
  if (party.notSub && k.hasSubtype(def, party.notSub)) return false;
  if (party.keyword && !k.hasKeyword(game, card, party.keyword)) return false;
  if (party.atTarget && !onStack(game, id)?.targets?.includes(ruleCard?.id)) return false;
  if (party.unblocked && !(game.combat?.attackers.some(entry => entry.id === id) && !(game.combat.blocks ?? []).some(block => block.attacker === id))) return false;
  return true;
}

/** Trägt eine zeitlich begrenzte Regel ein; Ziele werden jetzt festgehalten. */
export function addShield(game, effect, rules, ctx, k) {
  const cardOf = id => game.stack.find(item => item.sid === id)?.cardId ?? id; // „target spell“: Schaden kommt von der Karte
  const fix = list => list?.map(party => {
    if (["target", "subject", "defending"].includes(party.k)) return { k: "ids", ids: k.partyIds(game, party, ctx).map(cardOf) };
    return party.butTarget === undefined ? party : { ...party, but: [ctx.targets[party.butTarget]] };
  });
  (game.shields ??= []).push({
    owner: ctx.controller, source: ctx.source, until: effect.until ?? "eot", ...(effect.once ? { once: true } : {}),
    ...(effect.follow ? { follow: effect.follow, targets: [...(ctx.targets ?? [])] } : {}), sourceName: ctx.sourceName,
    rules: rules.map(rule => ({ ...rule, ...(rule.to ? { to: fix(rule.to) } : {}), ...(rule.by ? { by: fix(rule.by) } : {}), ...(rule.redirectTo ? { redirectIds: k.partyIds(game, rule.redirectTo[0], ctx) } : {}) }))
  });
}

/** Folge einer Verhinderung: kommt wie ein Auslöser auf den Stapel und kennt die verhinderte Menge. */
export function queueFollow(game, follow, { owner, ruleCard, shield, targetId, stopped, source }, k) {
  if (follow.of) {
    const def = source ? k.defOf(game, source) : null;
    const creature = Boolean(def?.types.creature);
    const color = { red: "R", blue: "U", black: "B", white: "W", green: "G" }[follow.of];
    if (color ? !(source && k.colorsOfCard(game, source).includes(color)) : creature !== (follow.of === "creature")) return;
  }
  const name = shield?.sourceName ?? (ruleCard ? k.nameOf(game, ruleCard.id) : "Verhinderung");
  game.triggerQueue.push({
    controller: owner, source: shield?.source ?? ruleCard?.id ?? null, sourceName: name, damage: stopped, frozen: shield?.targets,
    subject: source?.owner, subjectCard: source?.id ?? (game.cards[targetId] ? targetId : undefined),
    trigger: { event: "prevented", text: `${stopped} Schaden verhindert`, effects: follow.effects, specs: follow.specs ?? [], unparsed: [], summary: `${stopped} Schaden wurde verhindert.` }
  });
}

/** „~ can't be countered“ unter einer Bedingung (Banefire). */
export function sureNow(game, item, def, k) {
  const rule = def.rules?.spell?.effects?.find(effect => effect.type === "sureDamage" && effect.uncounterable);
  return Boolean(rule) && (!rule.cond || k.holds(game, { controller: item.controller, source: item.cardId, targets: item.targets ?? [], x: item.x, castInfo: item }, rule.cond));
}

export function runPrevent(game, effect, ctx, rest, k) {
  if (effect.type === "sureDamage") {
    if (!effect.cond || k.holds(game, ctx, effect.cond)) game.sureDamage = ctx.source;
    return false;
  }
  if (effect.type !== "shieldPick") return null;
  const cards = [...new Set([...game.stack.map(item => item.cardId ?? item.source), ...k.permanents(game).map(card => card.id)])];
  const source = game.cards[ctx.source] ?? null;
  const options = cards.filter(id => game.cards[id] && originFits(game, { k: "origin", ...effect.filter }, ctx.controller, source, id, k));
  if (options.length === 0) return false;
  return k.openChoice(game, { userId: ctx.controller, kind: "cards", prompt: `${ctx.sourceName}: Wähle die Quelle des Schadens.`, options, min: 1, max: 1, step: { type: "shieldPick", effect }, queue: rest, ctx });
}
/** Antwort auf die Quellenwahl; `true`, wenn zuständig. */
export function preventStep(game, step, ids, ctx, k) {
  if (step.type !== "shieldPick") return false;
  addShield(game, step.effect, [{ ...step.effect.rule, by: [{ k: "ids", ids: [ids[0]] }] }], ctx, k);
  k.addLog(game, `${game.players[ctx.controller].name} wählt ${k.nameOf(game, ids[0])} als Quelle.`);
  return true;
}
