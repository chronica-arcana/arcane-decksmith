/** Ersatzeffekte zu replaceText.js: die Engine fragt an festen Stellen nach, was an die Stelle eines Ereignisses tritt. */
const living = (game, id) => Boolean(game.players[id]) && !game.players[id].eliminated;
const sideOk = (who, owner, player) => !who || who === "any" || (player === owner) === (who === "you");

/** Alle gerade gültigen Regeln für ein Ereignis: von Permanents und „this turn“-Effekten. */
function rulesOn(game, on, k) {
  if (game.phase !== "playing") return [];
  const out = (game.turnReplace ?? []).filter(item => item.turn === game.turn.number && item.rule.on === on && living(game, item.owner)).map(item => ({ rule: item.rule, owner: item.owner, card: game.cards[item.source] ?? null }));
  if (!k.gameUses(game, `replace:${on}`, rules => (rules.replace ?? []).some(rule => rule.on === on)) && !game.shapesUsed) return out;
  for (const owner of game.seats) for (const id of game.players[owner].battlefield) {
    const card = game.cards[id];
    if (!card || card.faceDown) continue;
    for (const rule of k.defOf(game, card).rules?.replace ?? []) if (rule.on === on && (!rule.cond || k.holds(game, { controller: owner, source: id, targets: [] }, rule.cond))) out.push({ rule, owner, card });
  }
  return out;
}

/** Schaden: Faktor und Zuschlag; `become: "counters"` meldet, dass statt des Schadens Marker entstehen. */
export function replaceDamage(game, source, amount, targetId, combat, k) {
  const victim = game.cards[targetId];
  const victimOwner = game.players[targetId] ? targetId : victim?.owner;
  let counters = false;
  for (const { rule, owner, card } of rulesOn(game, "damage", k)) {
    const { from, to } = rule;
    if (rule.combat !== undefined && rule.combat !== Boolean(combat)) continue;
    if (Object.keys(from).length > 0) {
      if (!source) continue;
      const def = k.defOf(game, source);
      if ((from.self && source.id !== card?.id) || (from.host && source.id !== card?.attachedTo) || (from.another && source.id === card?.id)) continue;
      if (from.ctrl && (from.ctrl === "you") !== (source.owner === owner)) continue;
      if (from.odd && (def.manaValue ?? 0) % 2 === 0) continue;
      if (from.filter && !k.castFilterOk(def, from.filter)) continue;
      if (from.spell && k.onBattlefield(game, source.id)) continue;
      if (from.entered && !k.enteredThisTurn(game, source)) continue;
      if (from.spec && !(k.onBattlefield(game, source.id) && k.fits(game, source.id, from.spec, owner, card))) continue;
    }
    if (to.player && victim) continue;
    if ((to.opp && victimOwner === owner) || (to.mine && victimOwner !== owner)) continue;
    if (to.self && targetId !== card?.id) continue;
    if (to.host && (!victim || targetId !== card?.attachedTo)) continue;
    if (to.hostPlayer && card?.attachedTo !== (to.all ? victimOwner : targetId)) continue;
    if (to.spec && !(victim && k.fits(game, victim.id, to.spec, owner, card))) continue;
    if (rule.become) counters = rule.become === "minus" ? "-1/-1" : "+1/+1";
    else amount = amount * rule.mult + (rule.plus ?? (rule.plusQ ? Math.max(0, k.evalQuantity(game, { controller: owner, source: card?.id ?? null, targets: [] }, rule.plusQ)) : 0));
  }
  return { amount, counters };
}

/** „Damage that would reduce your life total to less than 1 reduces it to 1 instead.“ */
export function lifeAfterDamage(game, userId, amount, k) {
  const { life } = game.players[userId];
  if (life - amount >= 1 || life < 1 || !rulesOn(game, "lifeFloor", k).some(({ owner }) => owner === userId)) return life - amount;
  k.addLog(game, `${game.players[userId].name} fällt durch den Schaden nur auf 1 Lebenspunkt.`);
  return 1;
}

/** Eine Karte würde vom Schlachtfeld in den Friedhof gehen: `null` oder { to, … }. */
export function replaceDeath(game, card, k) {
  if (!k.onBattlefield(game, card.id)) return null;
  if (card.leash) return { to: "exile" };
  for (const { rule, owner, card: source } of rulesOn(game, "die", k)) {
    if (rule.self ? source?.id !== card.id : (rule.another && source?.id === card.id) || !k.fits(game, card.id, rule.spec, owner, source)) continue;
    if (rule.hitBySelf && !(card.hitSources?.turn === game.turn.number && card.hitSources.ids.includes(source?.id))) continue;
    if (rule.effects) game.triggerQueue.push({ controller: owner, source: source?.id, sourceName: source ? k.nameOf(game, source.id) : "Effekt", trigger: { event: "replaced", text: "Ersatzeffekt", summary: "Ersatzeffekt: die Kreatur ging ins Exil.", effects: rule.effects, specs: [], unparsed: [] } });
    if (rule.back && !card.token) game.delayedReturns = [...(game.delayedReturns ?? []), card.id];
    return { to: "exile" };
  }
  return graveyardRule(game, card, k);
}

function graveyardRule(game, card, k) {
  const home = card.origOwner ?? card.owner;
  const own = (k.defOf(game, card).rules?.replace ?? []).find(rule => rule.on === "graveyard" && rule.self);
  if (own) return { to: own.to };
  return rulesOn(game, "graveyard", k).some(({ rule, owner }) => !rule.self && sideOk(rule.who, owner, home)) ? { to: "exile" } : null;
}

/** Neu in einen Friedhof gelegte Karten (abgeworfen, gemillt, verrechnet …), für die ein Ersatzeffekt gilt. */
export function sweepGraveyards(game, k) {
  const used = k.gameUses(game, "replace:graveyard", rules => (rules.replace ?? []).some(rule => rule.on === "graveyard")) || (game.turnReplace ?? []).some(item => item.rule.on === "graveyard");
  if (!used) return;
  const lying = new Set();
  for (const seat of game.seats) for (const id of [...game.players[seat].graveyard]) {
    const card = game.cards[id];
    if (!card) continue;
    lying.add(id);
    if (card.inGrave) continue;
    const hit = graveyardRule(game, card, k);
    if (!hit) {
      card.inGrave = true;
      continue;
    }
    const player = game.players[seat];
    player.graveyard.splice(player.graveyard.indexOf(id), 1);
    if (hit.to === "library") {
      player.library.push(id);
      k.shuffle(player.library);
      k.addLog(game, `${k.nameOf(game, id)} wird in die Bibliothek gemischt, statt in den Friedhof zu gehen.`);
    } else {
      player.exile.push(id);
      k.addLog(game, `${k.nameOf(game, id)} geht ins Exil statt in den Friedhof.`);
    }
  }
  for (const card of Object.values(game.cards)) if (card.inGrave && !lying.has(card.id)) delete card.inGrave;
}

/** Wie viele Karten werden statt `count` gezogen? */
export function replaceDraw(game, userId, count, k) {
  let n = count;
  for (const { rule, owner } of rulesOn(game, "draw", k)) if (sideOk(rule.who, owner, userId)) n = rule.n ? n * rule.n : n + (rule.plus ?? 0);
  return Math.min(n, 60);
}

/** Notion Thief, Hullbreacher, Alms Collector: Ein Gegner zieht weniger, dafür bekommt ein anderer etwas. */
export function skimDraws(game, userId, count, k) {
  if (count < 1 || game.skimming || game.phase !== "playing") return count;
  game.skimming = true; // jeder Zug wird nur einmal ersetzt
  try {
    const thief = rulesOn(game, "skim", k).find(({ owner }) => owner !== userId);
    if (thief) {
      const kept = game.turn.active === userId && game.turn.drawStepFirst === true ? 1 : 0;
      const taken = count - kept;
      if (taken > 0) k.addLog(game, `${game.players[userId].name} zieht ${taken} Karte${taken === 1 ? "" : "n"} nicht (${thief.card ? k.nameOf(game, thief.card.id) : "Ersatzeffekt"}).`);
      for (let i = 0; i < taken; i += 1) {
        if (thief.rule.draw) k.drawCards(game, thief.owner, 1);
        else k.runEffects(game, thief.rule.effects, { controller: thief.owner, source: thief.card?.id, sourceName: thief.card ? k.nameOf(game, thief.card.id) : "Effekt", targets: [] });
      }
      return kept;
    }
    const share = count >= 2 ? rulesOn(game, "shareDraw", k).find(({ owner }) => owner !== userId) : null;
    if (!share) return count;
    k.drawCards(game, share.owner, 1);
    return 1;
  } finally {
    delete game.skimming;
  }
}

/** Containment Priest: Eine nicht gewirkte Kreatur geht ins Exil, ohne ins Spiel zu kommen. */
export const entryBarred = (game, card, k) => !card.token && !card.castZone && Boolean(k.defOf(game, card).types.creature) && rulesOn(game, "enter", k).some(({ card: source }) => source?.id !== card.id);
/** Primal Vigor: Verdoppler für alle Spieler. */
export const tokenTwice = (game, k) => 2 ** rulesOn(game, "tokenTwice", k).length;

/** Lebensgewinn der Gegner: `null` (unverändert), 0 (keiner) oder negativ (Verlust). */
export function replaceGain(game, userId, n, k) {
  const hits = rulesOn(game, "gain", k).filter(({ rule, owner }) => sideOk(rule.who, owner, userId));
  return hits.length === 0 ? null : hits.some(({ rule }) => rule.to === "none") ? 0 : -n;
}

export function replaceLoss(game, userId, n, k) {
  for (const { rule, owner } of rulesOn(game, "lose", k)) if (sideOk(rule.who, owner, userId) && !(rule.mine && game.turn.active !== owner)) n *= rule.mult;
  return n;
}

export function replaceMill(game, userId, n, k) {
  if (n <= 0) return n;
  for (const { rule, owner } of rulesOn(game, "mill", k)) if (sideOk(rule.who, owner, userId)) n = n * rule.mult + rule.plus;
  return n;
}

export function replaceCounters(game, card, kind, n, k) {
  for (const { rule, owner, card: source } of rulesOn(game, "counter", k)) {
    if (rule.kind !== "any" && rule.kind !== kind) continue;
    if (rule.byYou && game.actingFor && game.actingFor !== owner) continue;
    if (rule.self ? source?.id !== card.id : !rule.specs.some(spec => k.fits(game, card.id, spec, owner, source))) continue;
    n = n * (rule.mult ?? 1) + (rule.plus ?? 0);
  }
  return Math.max(0, n);
}

/** Merkt vor, dass Spielsteine entstanden sind; die Zusätze kommen einmal je Wirkung (siehe `settleTokens`). */
export function noteTokens(game, userId, id) {
  if (game.addingTokens || game.phase !== "playing") return;
  game.tokensMade = [...(game.tokensMade ?? []), { userId, id }];
}

export function settleTokens(game, k) {
  const made = game.tokensMade;
  if (!made) return;
  delete game.tokensMade;
  for (const { rule, owner, card } of rulesOn(game, "token", k)) {
    const hits = made.filter(item => item.userId === owner && item.id !== card?.id && game.cards[item.id]).map(item => k.defOf(game, game.cards[item.id]));
    if (!hits.some(def => (!rule.what || def.types[rule.what]) && (!rule.name || def.name.toLowerCase() === rule.name))) continue;
    game.addingTokens = true;
    try {
      k.runEffects(game, rule.effects, { controller: owner, source: card?.id, sourceName: card ? k.nameOf(game, card.id) : "Effekt", targets: [] });
    } finally {
      delete game.addingTokens;
    }
  }
}

/** Zusätzliche Würfel: der niedrigste Wurf zählt nicht. */
export function rollBest(game, userId, sides, k) {
  let best = 1 + Math.floor(Math.random() * sides);
  for (const { owner } of rulesOn(game, "dice", k)) if (owner === userId) best = Math.max(best, 1 + Math.floor(Math.random() * sides));
  return best;
}
/** Zwei Münzen, eine zählt nicht: die gewonnene wird behalten. */
export const flipWon = (game, userId, k) => {
  let won = Math.random() < 0.5;
  for (const { owner } of rulesOn(game, "coin", k)) if (owner === userId) won = won || Math.random() < 0.5;
  return won;
};

/** Bedingungen zu `replaceCondition`. */
export function replaceHolds(game, ctx, cond, k) {
  const source = game.cards[ctx.source];
  switch (cond.kind) {
    case "altPaid": return (ctx.castInfo?.alt ?? source?.castAlt) === cond.what;
    case "playedLand": return game.turn.active === ctx.controller && (game.turn.landsPlayed ?? 0) > 0;
    case "castFromGrave": return Boolean(ctx.castInfo ? ctx.castInfo.fromGy : source?.castZone === "graveyard");
    case "targetPoison": {
      const id = (ctx.targets ?? []).find(Boolean);
      const player = game.players[game.stack.find(item => item.sid === id)?.controller ?? ctx.targetController ?? game.cards[id]?.owner];
      return (player?.poison ?? 0) >= cond.n;
    }
    case "refFits": {
      const card = (cond.subject ? null : game.cards[[...(ctx.targets ?? [])].reverse().find(id => game.cards[id])]) ?? game.cards[ctx.subjectCard] ?? game.cards[source?.attachedTo];
      return Boolean(card) && k.onBattlefield(game, card.id) && cond.specs.some(spec => k.fits(game, card.id, spec, ctx.controller, source));
    }
    case "sacrificedStat": return (ctx.snap?.[ctx.sacrificed]?.[cond.of] ?? 0) >= cond.n;
    case "sacrificedWas": {
      const def = ctx.snap?.[ctx.sacrificed]?.def;
      return Boolean(def) && (cond.word === "legendary" ? Boolean(def.types.legendary) : k.hasSubtype(def, cond.word));
    }
    case "diedPower": return (game.cards[ctx.subjectCard]?.lastStats?.power ?? 0) >= cond.n;
    case "subjectMv": return (k.defOf(game, game.cards[ctx.subjectCard] ?? {})?.manaValue ?? 0) >= cond.n;
    case "graveyardSize": return game.seats.some(id => living(game, id) && !(cond.who === "opp" && id === ctx.controller) && game.players[id].graveyard.length >= cond.n);
    case "exactLife": return game.players[ctx.controller].life === cond.n;
    default: return undefined;
  }
}

export function runReplace(game, effect, ctx, k) {
  if (effect.type === "leash") {
    for (const id of k.lastCards(ctx)) if (game.cards[id] && k.onBattlefield(game, id)) game.cards[id].leash = true;
    return false;
  }
  if (effect.type !== "turnReplace") return undefined;
  // Was schon im Friedhof liegt, bleibt dort; die Regel gilt erst ab jetzt
  if (effect.rule.on === "graveyard") for (const seat of game.seats) for (const id of game.players[seat].graveyard) if (game.cards[id]) game.cards[id].inGrave = true;
  game.turnReplace = [...(game.turnReplace ?? []).filter(item => item.turn === game.turn.number), { rule: effect.rule, owner: ctx.controller, source: ctx.source ?? null, turn: game.turn.number }];
  k.addLog(game, `${ctx.sourceName ?? "Effekt"}: Ein Ersatzeffekt gilt bis zum Zugende.`);
  return false;
}
