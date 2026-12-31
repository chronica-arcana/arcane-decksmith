/** Einschränkungen und Pflichten zu limitText.js: Die Engine fragt an festen Stellen nach, was gerade verboten oder vorgeschrieben ist. */
const alive = (game, id) => Boolean(game.players[id]) && !game.players[id].eliminated;

/** Alle gerade gültigen Regeln eines Bereichs: { rule, owner, card } */
export function limitsOn(game, on, k) {
  if (game.phase !== "playing") return [];
  const out = [];
  for (const item of game.limits ?? []) {
    if (item.rule.on !== on || !alive(game, item.owner)) continue;
    if (item.until === "tapped" && !(game.cards[item.source]?.tapped && k.onBattlefield(game, item.source))) continue;
    if (item.until === "while" && !(game.cards[item.source]?.owner === item.owner && k.onBattlefield(game, item.source))) continue;
    out.push({ rule: item.rule, owner: item.owner, card: game.cards[item.source] ?? null });
  }
  if (!k.gameUses(game, `limit:${on}`, rules => (rules.limits ?? []).some(rule => rule.on === on)) && !game.shapesUsed && !game.limitTokens) return out;
  for (const owner of game.seats) for (const id of game.players[owner].battlefield) {
    const card = game.cards[id];
    if (!card || card.faceDown) continue;
    for (const rule of k.defOf(game, card).rules?.limits ?? []) if (rule.on === on && (!rule.cond || k.holds(game, { controller: owner, source: id, targets: [] }, rule.cond))) out.push({ rule, owner, card });
  }
  return out;
}

const compare = (game, { side, q }, id, owner, card, k) => {
  const limit = k.evalQuantity(game, { controller: owner, source: card?.id ?? null, targets: [] }, q);
  const power = k.powerOf(game, game.cards[id]);
  return side === "greater" ? power > limit : side === "less" ? power < limit : power >= limit;
};
/** Zusätzliche Merkmale einer Gruppe (siehe EXTRAS in limitText.js). */
function onlyHits(game, only, item, owner, card, k) {
  const def = k.defOf(game, item);
  const tests = {
    goaded: () => k.hasKeyword(game, item, "goaded") || k.hasKeyword(game, item, "goaded-host"),
    ptMax: n => k.powerOf(game, item) <= n || k.toughnessOf(game, item) <= n,
    parity: side => ((def.manaValue ?? 0) % 2 === 0) === (side === "even"),
    noCounter: kind => !((item.counters?.[kind] ?? 0) > 0),
    counter: kind => (kind === "any" ? Object.values(item.counters ?? {}).some(n => n > 0) : (item.counters?.[kind] ?? 0) > 0),
    snow: () => /\bSnow\b/.test(def.typeLine ?? ""),
    modified: () => Object.values(item.counters ?? {}).some(n => n > 0) || k.permanents(game).some(other => other.attachedTo === item.id && (k.hasSubtype(k.defOf(game, other), "equipment") || (k.hasSubtype(k.defOf(game, other), "aura") && other.owner === item.owner))),
    aura: whose => k.permanents(game).some(other => other.attachedTo === item.id && k.hasSubtype(k.defOf(game, other), "aura") && (whose === "any" || other.owner === owner)),
    thOverP: () => k.toughnessOf(game, item) > k.powerOf(game, item),
    sameName: () => Boolean(card) && def.name === k.defOf(game, card).name,
    chosenColor: () => Boolean(card?.chosenColor) && k.colorsOfCard(game, item).includes(card.chosenColor),
    noKw: words => words.every(word => !k.hasKeyword(game, item, word)),
    token: () => Boolean(item.token),
    mono: () => k.colorsOfCard(game, item).length === 1,
    kw: word => k.hasKeyword(game, item, word),
    monarch: () => game.monarch === item.owner,
    commander: () => Boolean(item.cmd)
  };
  return Object.entries(only).every(([key, value]) => tests[key](value));
}
/** Gehört die Karte zu der beschriebenen Gruppe? */
export function inGroup(game, group, id, owner, card, k) {
  if (!group || !game.cards[id]) return false;
  if (group.self) return id === card?.id;
  if (group.host) return Boolean(card?.attachedTo) && id === card.attachedTo;
  if (group.ids) return group.ids.includes(id);
  if (group.owner && game.cards[id].owner !== group.owner) return false;
  if (group.not?.includes(id)) return false;
  if (group.only && !onlyHits(game, group.only, game.cards[id], owner, card, k)) return false;
  return group.specs.some(spec => k.fitsSpec(game, id, spec, owner, card ?? { id: null, owner })) && (!group.cmp || compare(game, group.cmp, id, owner, card, k));
}

function appliesTo(game, { rule, owner, card }, id, k) {
  if (!inGroup(game, rule.who, id, owner, card, k)) return false;
  if (!rule.stat) return true;
  const value = (rule.stat.of === "power" ? k.powerOf : k.toughnessOf)(game, game.cards[id]);
  return (rule.stat.side === "less" ? value <= rule.stat.n : value >= rule.stat.n) !== Boolean(rule.stat.not);
}

const sideHits = (game, vs, owner, target) => {
  if (!vs) return true;
  const walker = game.cards[target];
  if (walker) return Boolean(vs.walkers || vs.walkersOnly) && Boolean(game.players[walker.owner]) && walker.owner === owner;
  return !vs.walkersOnly && target === owner;
};

/** Darf diese Kreatur dieses Ziel (Spieler oder Planeswalker) angreifen? Liefert den Grund oder `null`. */
export function attackBan(game, card, target, defender, k, { count = null } = {}) {
  for (const entry of limitsOn(game, "attack", k)) {
    const { rule, owner } = entry;
    if (rule.solo && (count === null || count > 1)) continue;
    if (rule.extraTurn && !game.turn.extra) continue;
    if (rule.repeat && !(game.turn.attackLog?.[card.id] ?? []).includes(target)) continue;
    if (rule.defCond && k.holds(game, { controller: defender, source: card.id, targets: [] }, rule.defCond) === Boolean(rule.defNot)) continue;
    if (sideHits(game, rule.vs, owner, target) && appliesTo(game, entry, card.id, k)) return "Kartentext";
  }
  return null;
}

/** Darf `blocker` überhaupt bzw. diesen Angreifer blocken? */
export function blockBan(game, attacker, blocker, k) {
  for (const entry of limitsOn(game, "block", k)) {
    const { rule, owner, card } = entry;
    if (rule.solo || !appliesTo(game, entry, blocker.id, k)) continue;
    if (!rule.what) return "Einschränkung";
    if (attacker && inGroup(game, rule.what, attacker.id, owner, card, k) !== Boolean(rule.except)) return "Kartentext";
  }
  if (!attacker) return null;
  for (const entry of limitsOn(game, "blocked", k)) {
    const { rule, owner, card } = entry;
    if (rule.alone !== undefined && ((game.combat?.attackers.length ?? 0) === 1) !== rule.alone) continue;
    if (!appliesTo(game, entry, attacker.id, k)) continue;
    if (!rule.by || inGroup(game, rule.by, blocker.id, owner, card, k) !== Boolean(rule.except)) return "unblockbar";
  }
  return null;
}

/** So viele Blocker braucht der Angreifer mindestens („can't be blocked except by three or more creatures“). */
export const minBlockers = (game, attacker, k) => limitsOn(game, "minBlockers", k).filter(entry => appliesTo(game, entry, attacker.id, k)).reduce((most, { rule }) => Math.max(most, rule.n), 1);
export const oneBlocker = (game, attacker, k) => limitsOn(game, "maxBlockers", k).some(entry => appliesTo(game, entry, attacker.id, k));
export const soloBan = (game, on, id, k) => limitsOn(game, on, k).some(entry => entry.rule.solo && appliesTo(game, entry, id, k));
export const shadowBlocker = (game, blocker, k) => limitsOn(game, "shadowBlock", k).some(entry => appliesTo(game, entry, blocker.id, k));
/** Getappte Kreaturen, die trotzdem blocken dürfen (Masako). */
export const blocksTapped = (game, card, k) => limitsOn(game, "tappedBlock", k).some(entry => appliesTo(game, entry, card.id, k));

/** Angriffspflicht: `null` oder { to: [Spieler], away: [Spieler] } */
export function attackDuty(game, card, k) {
  const rules = limitsOn(game, "mustAttack", k).filter(entry => appliesTo(game, entry, card.id, k));
  if (rules.length === 0) return null;
  return { to: rules.flatMap(({ rule, owner }) => (rule.to === "you" ? [owner] : rule.toId ? [rule.toId] : [])), away: rules.filter(({ rule }) => rule.away).map(({ owner }) => owner) };
}
export const mustBlock = (game, card, k) => limitsOn(game, "mustBlock", k).some(entry => appliesTo(game, entry, card.id, k));
/** Muss dieser Angreifer geblockt werden? `blocker` prüft „by a Dalek“. */
export const mustBeBlocked = (game, attacker, blocker, k) =>
  limitsOn(game, "mustBlocked", k).some(entry => appliesTo(game, entry, attacker.id, k) && (!entry.rule.by || (blocker && inGroup(game, entry.rule.by, blocker.id, entry.owner, entry.card, k))));
/** Gegner, die mit mindestens einer Kreatur angreifen müssen: Liste der erlaubten Verteidiger je Regel. */
export const mustAttackAny = (game, userId, k) => limitsOn(game, "mustAttackAny", k).filter(({ owner }) => owner !== userId);

/** Höchstzahl an Angreifern/Blockern („No more than one creature can attack each combat“). */
export function combatMax(game, on, entries, k) {
  for (const { rule, owner } of limitsOn(game, on, k)) if (entries.filter(target => sideHits(game, rule.vs ? { ...rule.vs, walkers: false } : null, owner, target)).length > rule.n) return rule.n;
  return null;
}

/** Zusätzliche Kosten der Angreifer bzw. Blocker: { mana, life } */
export function combatTax(game, on, pairs, k) {
  let mana = "";
  let life = 0;
  for (const entry of limitsOn(game, on, k)) {
    const { rule, owner, card } = entry;
    const n = pairs.filter(({ id, target, attacker }) => (rule.by ? appliesTo(game, entry, attacker, k) : appliesTo(game, entry, id, k)) && sideHits(game, rule.vs, owner, target)).length;
    if (n === 0) continue;
    if (rule.life) life += rule.life * n;
    else if (rule.q) mana += `{${Math.max(0, k.evalQuantity(game, { controller: owner, source: card?.id ?? null, targets: [] }, rule.q)) * n}}`;
    else mana += rule.mana.repeat(n);
  }
  return { mana: mana.replace(/\{0\}/g, ""), life };
}

// ---------------------------------------------------------------------------
// Spieler: Wirken, Länder, Fähigkeiten
// ---------------------------------------------------------------------------

function meansPlayer(game, { rule, owner, card }, userId) {
  if (rule.who?.ids) return rule.who.ids.includes(userId);
  switch (rule.who) {
    case "you": return userId === owner;
    case "opp": return userId !== owner;
    case "all": return true;
    case "defending": {
      const attack = game.combat?.attackers.find(attacker => attacker.id === card?.id);
      return Boolean(attack) && (game.players[attack.target] ? attack.target : game.cards[attack.target]?.owner) === userId;
    }
    case "hostPlayer": return card?.attachedTo === userId;
    case "hostCtrl": return game.cards[card?.attachedTo]?.owner === userId;
    default: return false;
  }
}

/** Verbietet eine Regel diesen Zauber? */
export function castBan(game, userId, def, zone, k) {
  return limitsOn(game, "cast", k).some(entry => {
    const { rule, card } = entry;
    if (!meansPlayer(game, entry, userId) || !k.castFilterOk(def, rule.filter)) return false;
    const mv = def.manaValue ?? 0;
    if (rule.parity && (mv % 2 === 0) !== (rule.parity === "even")) return false;
    if (rule.overLands && mv <= game.players[userId].battlefield.filter(id => k.defOf(game, game.cards[id]).types.land).length) return false;
    if (rule.chosen === "color" && !(card?.chosenColor && k.colorsOfDef(def).includes(card.chosenColor))) return false;
    if (rule.chosen === "type" && !(card?.chosenType && k.hasSubtype(def, card.chosenType))) return false;
    if (rule.from && !rule.from.includes(zone)) return false;
    if (rule.notFrom?.includes(zone)) return false;
    if (rule.phase === "combat" && !["attackers", "blockers", "damage"].includes(game.turn.phase)) return false;
    if (rule.phase === "yours" && game.turn.active !== entry.owner) return false;
    if (!rule.max) return true;
    const cast = game.players[userId].castDefs?.turn === game.turn.number ? game.players[userId].castDefs.ids : [];
    return cast.filter(id => game.cards[id] && k.castFilterOk(k.defOf(game, game.cards[id]), rule.filter)).length >= rule.max;
  });
}
export const landBan = (game, userId, zone, k) => limitsOn(game, "land", k).some(entry => meansPlayer(game, entry, userId) && (!entry.rule.from || entry.rule.from.includes(zone)));
/** „Activated abilities of … can't be activated“: gilt für Fähigkeiten von Permanents im Spiel. */
export const useBan = (game, id, mana, k) => limitsOn(game, "use", k).some(entry => !(mana && entry.rule.spareMana) && inGroup(game, entry.rule.who, id, entry.owner, entry.card, k));
export const actBan = (game, userId, ability, k) => limitsOn(game, "act", k).some(entry => meansPlayer(game, entry, userId) && !(entry.rule.loyaltyOk && ability.cost.loyalty !== undefined));

// ---------------------------------------------------------------------------
// Enttappen
// ---------------------------------------------------------------------------

export const staysTapped = (game, card, k) => limitsOn(game, "untap", k).some(entry => appliesTo(game, entry, card.id, k));

/** „Players can't untap more than one land …“: enttappbare Karten, die zurückstehen müssen → [{ n, ids }] je Regel. */
export function untapCaps(game, userId, ids, k) {
  return limitsOn(game, "untapMax", k)
    .filter(entry => meansPlayer(game, entry, userId))
    .map(({ rule, owner, card }) => ({ n: rule.n, ids: ids.filter(id => inGroup(game, rule.what, id, owner, card, k)) }))
    .filter(cap => cap.ids.length > cap.n);
}

/** Abgelaufene Regeln entfernen: am Zugende bzw. zu Beginn des nächsten Zuges von `userId`. */
export function endLimits(game, when, userId) {
  if (!game.limits) return;
  game.limits = game.limits.filter(item => {
    if (when === "end") return item.until !== "eot" && !(item.until === "yourNextEnd" && item.owner === userId && item.turn < game.turn.number);
    return !(item.until === "yourNext" && item.owner === userId);
  });
}

const STEPS = {
  any: () => true,
  main1: phase => ["upkeep", "draw", "main1"].includes(phase),
  combat: phase => ["attackers", "blockers", "damage"].includes(phase),
  combatOpen: (phase, game) => phase === "attackers" || (phase === "blockers" && !game.combat?.done?.length),
  untilBlocks: (phase, game) => ["upkeep", "draw", "main1", "attackers"].includes(phase) || (phase === "blockers" && !game.combat?.done?.length),
  untilAttack: phase => ["upkeep", "draw", "main1", "attackers"].includes(phase),
  untilDamage: (phase, game) => ["upkeep", "draw", "main1", "attackers", "blockers"].includes(phase) || (phase === "damage" && Boolean(game.combat)),
  attacked: (phase, game) => phase === "blockers" && Boolean(game.combat) && !game.combat.done?.length,
  blocked: (phase, game) => phase === "damage" && Boolean(game.combat), // geblockt, der Schaden steht noch aus
  late: phase => ["main2", "end"].includes(phase),
  end: phase => phase === "end"
};
/** Zeitfenster („Cast ~ only during combat on an opponent's turn“). */
export function timingHolds(game, ctx, cond, k) {
  if (cond.kind === "limitCount") {
    const source = ctx.source ? game.cards[ctx.source] ?? null : null;
    return k.permanents(game).filter(item => !(cond.other && item.id === (ctx.subjectCard ?? ctx.source)) && inGroup(game, cond.group, item.id, ctx.controller, source, k)).length >= cond.n;
  }
  if (cond.kind === "limitFact") {
    if (cond.what === "emptyHand") return game.seats.some(id => alive(game, id) && game.players[id].hand.length === 0);
    if (cond.what === "sameLands" || cond.what === "landNames") {
      const names = game.players[ctx.controller].battlefield.map(id => k.defOf(game, game.cards[id])).filter(def => def.types.land).map(def => def.name);
      const counts = names.reduce((map, name) => map.set(name, (map.get(name) ?? 0) + 1), new Map());
      return cond.what === "landNames" ? counts.size >= cond.n : [...counts.values()].some(n => n >= cond.n);
    }
    if (cond.what === "poisoned") return (game.players[ctx.controller].counters?.poison ?? game.players[ctx.controller].poison ?? 0) > 0;
    const { castDefs } = game.players[ctx.controller];
    return castDefs?.turn === game.turn.number && castDefs.ids.some(id => game.cards[id] && k.castFilterOk(k.defOf(game, game.cards[id]), { historic: true }));
  }
  if (cond.kind !== "timing") return undefined;
  if (cond.turn && (game.turn.active === ctx.controller) !== (cond.turn === "you")) return false;
  if (cond.turnsMin && (game.players[ctx.controller].turnsTaken ?? 0) < cond.turnsMin) return false;
  if (!STEPS[cond.step](game.turn.phase, game)) return false;
  return !cond.me || game.combat.attackers.some(entry => k.attackTargetOwner(game, entry.target) === ctx.controller);
}

/** Karten, auf die sich „it“/„those creatures“ ohne eigenes Ziel beziehen. */
const referred = (ctx, many, k) => {
  const ids = many && ctx.lastGroup?.length ? ctx.lastGroup : k.lastCards(ctx);
  return ids.length > 0 ? ids : ctx.subjectCard ? [ctx.subjectCard] : [];
};

const defenderFor = (game, ctx, k) => {
  const entry = game.combat?.attackers.find(attacker => attacker.id === ctx.source) ?? game.combat?.attackers.find(attacker => attacker.id === ctx.subjectCard);
  return entry ? k.attackTargetOwner(game, entry.target) : null;
};

/** Antwort auf die Enttapp-Auswahl: der Reihe nach, solange keine Obergrenze überschritten wird. */
export function limitStep(game, step, ids, k) {
  if (step.what !== "limitUntap") return false;
  const done = [];
  for (const id of ids) if (step.caps.every(cap => !cap.ids.includes(id) || done.filter(other => cap.ids.includes(other)).length < cap.n)) done.push(id);
  for (const id of done) k.untapCard(game, game.cards[id]);
  if (done.length > 0) k.addLog(game, `Enttappt: ${done.map(id => k.nameOf(game, id)).join(", ")}.`);
  return true;
}

/** @returns `undefined`, wenn der Effekt nicht hierher gehört. */
export function runLimit(game, effect, ctx, rest, k) {
  if (effect.type === "untapChoice") {
    const options = [...new Set(effect.caps.flatMap(cap => cap.ids))].filter(id => k.onBattlefield(game, id) && game.cards[id].tapped);
    const max = Math.min(options.length, effect.caps.reduce((sum, cap) => sum + cap.n, 0));
    if (max <= 0) return false;
    return k.openChoice(game, { userId: ctx.controller, kind: "cards", prompt: `Enttappsegment: Wähle höchstens ${max} zum Enttappen`, options, min: 0, max, queue: rest, ctx, step: { type: "mechanic", what: "limitUntap", caps: effect.caps } });
  }
  if (effect.type !== "limitNow") return undefined;
  let who = effect.who;
  if (effect.t !== undefined) {
    if (!ctx.targets[effect.t]) return false;
    who = { ids: [ctx.targets[effect.t]] };
  } else if (effect.self) who = { ids: [ctx.source] };
  else if (effect.host) who = { ids: [game.cards[ctx.source]?.attachedTo].filter(Boolean) };
  else if (effect.last) who = { ids: referred(ctx, effect.lastMany, k) };
  else if (effect.player === "defending") {
    who = { ids: [defenderFor(game, ctx, k)].filter(Boolean) };
  } else if (effect.player === "controllerOf") who = { ids: k.playersOf(game, { k: "controllerOf", t: effect.of }, ctx) };
  else if (effect.player) {
    const id = ctx.subject ?? ctx.targets.find(target => game.players[target]);
    who = { ids: id ? [id] : [] };
  }
  if (effect.orSelf && who.ids.length === 0) who = { ids: [ctx.source].filter(Boolean) };
  if (who?.ids && who.ids.length === 0) return false;
  if (effect.ofPlayer) {
    const of = effect.ofPlayer;
    const id = of.t !== undefined ? ctx.targets[of.t] : of === "defending" ? defenderFor(game, ctx, k) : ctx.subject ?? ctx.targets.map(target => (game.players[target] ? target : game.cards[target]?.owner)).find(Boolean);
    if (!id) return false;
    who = { ...who, owner: id, ...(effect.notLast ? { not: ctx.targets.filter(target => game.cards[target]) } : {}) };
  }
  const toId = effect.toT !== undefined ? ctx.targets[effect.toT] : effect.toLast ? ctx.subject ?? ctx.targets.find(target => game.players[target]) : null;
  for (const rule of effect.rules) {
    const fixed = { ...rule, who, ...(toId ? { toId } : {}) };
    if (rule.mana === "{X}") fixed.mana = `{${ctx.x ?? 0}}`;
    game.limits = [...(game.limits ?? []), { rule: fixed, owner: ctx.controller, source: ctx.source ?? null, until: effect.until, turn: game.turn.number }];
  }
  k.addLog(game, `${ctx.sourceName}: ${(who?.ids ?? []).map(id => game.players[id]?.name ?? k.nameOf(game, id)).join(", ") || "Neue Einschränkung"} (${k.describeLimit(effect).replace(/^Einschränkung: |\.$/g, "")}).`);
  return false;
}
