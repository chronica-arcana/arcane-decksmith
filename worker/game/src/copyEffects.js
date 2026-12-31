/** Wirkungen zu copyText.js: Spielstein-Kopien, Kopien auf dem Stapel, „wird zur Kopie von …“. */

/** Macht `card` zur Kopie von `target`; „until end of turn“ endet mit dem Zug, „until your next turn“ beim nächsten eigenen Zugbeginn. */
export function turnInto(game, card, target, { until, mods, by }, k) {
  const key = `copy:${card.id}:${k.tick(game)}`;
  game.xdefs[key] = k.copyDef(k.plainDef(game, target), mods ?? {});
  if (until === "eot") card.baseDef = card.baseDef ?? card.def;
  else if (until === "nextTurn") card.copyBack = { by, def: card.copyBack?.def ?? card.baseDef ?? card.def };
  else card.cloneOf = card.cloneOf ?? card.def;
  card.def = key;
}

/** Beginn des eigenen Zuges: „until your next turn“-Kopien enden. */
export function endCopies(game, userId) {
  for (const card of Object.values(game.cards)) {
    if (card.copyBack?.by !== userId) continue;
    delete game.xdefs[card.def];
    card.def = card.copyBack.def;
    delete card.copyBack;
  }
}

const isInstantOrSorcery = def => Boolean(def.types.instant || def.types.sorcery);

export function runCopy(game, effect, ctx, rest, k) {
  const source = ctx.source ? game.cards[ctx.source] : null;
  const me = ctx.controller;
  const name = ctx.sourceName ?? "Effekt";
  const find = ref => {
    if (ref.self) return source;
    if (ref.host) return game.cards[source?.attachedTo ?? ctx.hostId];
    if (ref.it) return game.cards[ctx.subjectCard];
    if (ref.sacrificed) return game.cards[ctx.sacrificed ?? ctx.paidSacrifice?.id ?? ctx.paidSacrifice];
    if (ref.exiled) return game.cards[(ctx.lastExiled ?? []).at(-1) ?? (source?.exiledIds ?? []).at(-1)];
    return game.cards[ctx.targets?.[ref.t]];
  };
  const make = (owner, original, item) => {
    const base = k.defOf(game, original);
    const id = k.createCopyToken(game, owner, base, null, null, item.mods);
    if (!id) return null;
    const token = game.cards[id];
    if (item.tapped) token.tapped = true;
    if (item.attacking && game.combat) k.joinAttack(game, token, game.combat.attackers.find(entry => entry.id === ctx.source)?.target ?? game.combat.attackers[0]?.target ?? k.opponents(game, owner)[0]);
    k.enterBattlefield(game, token);
    if (item.mods?.enterCounter) k.putCounters(game, token, item.mods.enterCounter, 1);
    ctx.madeTokens = [...(ctx.madeTokens ?? []), id];
    return id;
  };
  switch (effect.type) {
    case "tokenOf": {
      const original = find(effect.from);
      if (!original) return false;
      const n = effect.n === "X" ? Math.max(0, ctx.x ?? 0) : effect.n;
      for (const owner of effect.who ? k.playersOf(game, effect.who, ctx) : [me]) {
        let made = 0;
        for (let i = 0; i < n; i += 1) if (make(owner, original, effect)) made += 1;
        k.addLog(game, `${game.players[owner].name} erzeugt ${made === 1 ? "eine Kopie" : `${made} Kopien`} von ${k.nameOf(game, original.id)} (${name}).`);
      }
      return false;
    }
    case "copyEach": {
      const cards = k.permanents(game).filter(card => k.fits(game, card.id, effect.group, me, source) && !(effect.other && card.id === source?.id) && (effect.whose === undefined || card.owner === ctx.targets?.[effect.whose]));
      for (const card of cards) for (let i = 0; i < effect.n; i += 1) make(me, card, effect);
      k.addLog(game, `${game.players[me].name} kopiert ${cards.length} Karte${cards.length === 1 ? "" : "n"} als Spielsteine (${name}).`);
      return false;
    }
    case "turnInto": {
      const target = find(effect.of);
      if (!target) return false;
      const cards = effect.who.group ? k.permanents(game).filter(card => k.fits(game, card.id, effect.who.group, me, source)) : [find(effect.who)];
      let n = 0;
      for (const card of cards) {
        if (!card || card.id === target.id || !k.onBattlefield(game, card.id)) continue;
        turnInto(game, card, target, { ...effect, by: me }, k);
        n += 1;
      }
      k.addLog(game, `${n === 1 ? "Eine Karte wird" : `${n} Karten werden`} zur Kopie von ${k.nameOf(game, target.id)} (${name}).`);
      return false;
    }
    case "copyStack": {
      const original = effect.t !== undefined || effect.ability
        ? game.stack.find(item => item.sid === (effect.ability ? ctx.abilitySid : ctx.targets?.[effect.t]))
        : [...game.stack].reverse().find(item => item.kind === "spell" && item.cardId === (effect.self ? ctx.source : ctx.subjectCard ?? ctx.source)); // „When you cast ~, copy it“: kein eigenes Subjekt
      if (!original) return false;
      const n = effect.q ? Math.max(0, k.evalQuantity(game, ctx, effect.q)) : effect.n;
      const made = k.copyOnStack(game, original, me, n, effect.mods);
      ctx.madeCopies = made;
      if (made.length > 0) k.addLog(game, `${game.players[me].name} kopiert ${original.cardId ? k.nameOf(game, original.cardId) : `eine Fähigkeit von ${original.sourceName ?? "?"}`}${made.length > 1 ? ` (${made.length}-mal)` : ""} (${name}).`);
      return effect.retarget ? runCopy(game, { type: "retargetCopies" }, ctx, rest, k) : false;
    }
    case "retargetCopies": {
      const next = (ctx.madeCopies ?? []).flatMap(sid => (game.stack.find(item => item.sid === sid)?.targets ?? []).map((_, at) => ({ type: "retargetCopy", sid, at })));
      ctx.madeCopies = [];
      if (next.length === 0) return false;
      k.runEffects(game, [...next, ...rest], ctx);
      return true;
    }
    case "spellToHand": {
      const index = game.stack.findIndex(item => item.sid === ctx.targets?.[effect.t]);
      const item = game.stack[index];
      const card = item?.cardId ? game.cards[item.cardId] : null;
      if (!card) return false;
      game.stack.splice(index, 1);
      if (item.copy) return false; // eine Kopie hört außerhalb des Stapels auf zu bestehen
      card.owner = card.origOwner ?? card.owner;
      game.players[card.owner].hand.push(card.id);
      k.addLog(game, `${k.nameOf(game, card.id)} geht zurück auf die Hand (${name}).`);
      return false;
    }
    default: return undefined;
  }
}

/** Kopie eines permanenten Zaubers löst sich auf: sie wird zum Spielstein (Regel 608.3f). Gibt `true` zurück, wenn das zutraf. */
export function resolvePermanentCopy(game, item, card, k) {
  const def = k.defOf(game, card);
  if (!item.copy || isInstantOrSorcery(def)) return false;
  if (def.rules?.aura && !k.onBattlefield(game, item.targets?.[0])) {
    k.addLog(game, `Die Kopie von ${def.name} verpufft (Ziel nicht mehr gültig).`);
    return true;
  }
  const id = k.createCopyToken(game, item.controller, def, null, null, item.copyMods ?? {});
  if (!id) return true;
  const token = game.cards[id];
  if (item.x !== undefined) token.enterX = item.x;
  if (item.kicked) token.kicked = true;
  k.enterBattlefield(game, token);
  if (def.rules?.aura) token.attachedTo = item.targets[0];
  k.addLog(game, `Die Kopie von ${def.name} kommt als Spielstein ins Spiel.`);
  return true;
}
