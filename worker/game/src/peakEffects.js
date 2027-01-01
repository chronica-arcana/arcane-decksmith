/** Zusätzliche Prüfung eines Auslösers (`only`). */
export function peakOnly(game, only, card, def, k) {
  if (only.types && !only.types.some(type => def.types[type])) return false;
  return !only.goaded || k.isGoaded(game, card);
}

/** Zusätzliche Bedingungen einer Zielangabe (`spec.peak`). */
export function peakFits(game, card, def, want, k) {
  if (want.gear && !Object.values(game.cards).some(other => other.attachedTo === card.id && k.onBattlefield(game, other.id) && /\b(?:Aura|Equipment)\b/.test(k.defOf(game, other).typeLine ?? ""))) return false;
  if (want.tapper && !(def.mana?.length || def.rules?.manaAbilities?.length || def.rules?.activated?.some(ability => ability.cost?.tap))) return false;
  if (want.colored && k.colorsOfDef(def).length === 0) return false;
  if (want.historic === false && (def.types.legendary || def.types.artifact || /\bSaga\b/.test(def.typeLine ?? ""))) return false;
  return true;
}

/** „You can't lose the game“ (Platinum Angel, Angel's Grace). */
export const cantLose = (game, userId, k) => game.turn.cantLose?.includes(userId) || (k.gameUses(game, "cantLose", rules => rules.cantLose) && game.players[userId].battlefield.some(id => k.defOf(game, game.cards[id]).rules?.cantLose));

/** Höchstzahl an Handkarten nach „maximum hand size is …“. */
export function handMax(game, userId, base, k) {
  if (!k.gameUses(game, "handShift", rules => rules.handShift || rules.handMax)) return base;
  let max = base;
  for (const seat of game.seats) for (const id of game.players[seat].battlefield) {
    const rules = k.defOf(game, game.cards[id]).rules ?? {};
    if (rules.handMax && seat === userId) max = rules.handMax;
    const shift = rules.handShift;
    if (shift && (shift.who === "any" || (shift.who === "you") === (seat === userId))) max += shift.n;
  }
  return Math.max(0, max);
}

/** Farben, deren Mana beim Wechsel der Segmente liegen bleibt. */
export const keptMana = (game, userId, k) => (k.gameUses(game, "keepMana", rules => rules.keepMana) ? [...new Set(game.players[userId].battlefield.flatMap(id => k.defOf(game, game.cards[id]).rules?.keepMana ?? []))] : []);

/** Wirkungen zu peakText.js; `undefined`, wenn nicht zuständig. */
const typesIn = (game, ids, k) => new Set(ids.flatMap(id => ["artifact", "battle", "creature", "enchantment", "instant", "land", "planeswalker", "sorcery"].filter(type => k.defOf(game, game.cards[id]).types[type])));

/** Alle bleibenden Karten, die zu einer Zielangabe passen. */
const matching = (game, spec, ctx, k) => k.permanents(game).filter(card => k.fitsSpec(game, card.id, spec, ctx.controller, { ...(game.cards[ctx.source] ?? {}), id: ctx.source, x: ctx.x ?? 0 }));

export function runPeak(game, effect, ctx, rest, k) {
  const player = game.players[ctx.controller];
  const source = game.cards[ctx.source] ?? null;
  const name = ctx.sourceName ?? "Effekt";
  const ask = (options, min, max, prompt, step, more = {}) => k.openChoice(game, { userId: ctx.controller, kind: "cards", prompt: `${name}: ${prompt}`, options, min, max, queue: rest, ctx, step: { type: "mechanic", ...step }, ...more });
  switch (effect.type) {
    case "poison": {
      const n = effect.n === "X" ? Math.max(0, effect.xValue ?? ctx.x ?? 0) : effect.n;
      for (const id of k.playersOf(game, effect.who, ctx)) {
        if (effect.kind) {
          game.players[id][effect.kind] = (game.players[id][effect.kind] ?? 0) + n;
          k.addLog(game, `${game.players[id].name} erhält ${n}× Erfahrung (jetzt ${game.players[id][effect.kind]}, ${name}).`);
          continue;
        }
        game.players[id].poison += n;
        k.addLog(game, `${game.players[id].name} erhält ${n} Giftmarke${n === 1 ? "" : "n"} (jetzt ${game.players[id].poison}, ${name}).`);
      }
      return false;
    }
    case "noGainTurn": {
      const ids = k.playersOf(game, effect.who, ctx);
      game.turn.noGain = [...new Set([...(game.turn.noGain ?? []), ...ids])];
      k.addLog(game, `${ids.map(id => game.players[id].name).join(", ")}: in diesem Zug kein Lebensgewinn (${name}).`);
      return false;
    }
    case "regenAll":
      for (const card of matching(game, effect.spec, ctx, k)) card.regen = true;
      k.addLog(game, `Alle passenden Kreaturen erhalten einen Regenerationsschild bis zum Zugende (${name}).`);
      return false;
    case "pumpKinds": {
      const word = (source?.chosenType ?? ctx.chosenType ?? "").toLowerCase();
      if (!word) return false;
      for (const card of k.creatures(game)) {
        if (k.hasSubtype(k.defOf(game, card), word) === Boolean(effect.not)) continue;
        card.tp = (card.tp ?? 0) + effect.p;
        card.tt = (card.tt ?? 0) + effect.th;
      }
      k.addLog(game, `Kreaturen, die keine ${word} sind, erhalten ${effect.p}/${effect.th} (${name}).`);
      return false;
    }
    case "eachCounters":
      for (const id of effect.ts ? effect.ts.map(t => ctx.targets[t]).filter(Boolean) : effect.made ? [...(ctx.madeTokens ?? [])] : [...(ctx.lastGroup ?? [])]) if (k.onBattlefield(game, id)) k.putCounters(game, game.cards[id], effect.kind, effect.n);
      return false;
    case "pileBack": {
      const word = (source?.chosenType ?? ctx.chosenType ?? "").toLowerCase();
      const limit = effect.sum === "X" ? ctx.x ?? 0 : effect.sum;
      const fits = player.graveyard.filter(id => {
        const def = k.defOf(game, game.cards[id]);
        if (id === ctx.source || !k.cardFilterOk(def, effect.filter)) return false;
        if (effect.chosenType && !(word && k.hasSubtype(def, word))) return false;
        if (effect.mvX && (def.manaValue ?? 0) > (ctx.x ?? 0)) return false;
        return limit === undefined || (def.manaValue ?? 0) <= limit;
      });
      if (fits.length === 0) {
        k.addLog(game, `${name}: keine passende Karte im Friedhof.`);
        return false;
      }
      if (effect.all) {
        bringBack(game, fits, effect, ctx, k);
        return false;
      }
      const hint = limit !== undefined ? ` mit Manawert zusammen höchstens ${limit}` : effect.distinct ? " mit verschiedenen Namen" : "";
      return ask(fits, 0, Math.min(effect.max ?? 99, fits.length), `Welche Karten kommen zurück${hint}?`, { what: "pileBack", effect: { to: effect.to, tapped: effect.tapped, distinct: effect.distinct, limit } });
    }
    case "discardRandom": {
      if (player.hand.length === 0) return false;
      const id = k.shuffle([...player.hand])?.[0] ?? player.hand[Math.floor(Math.random() * player.hand.length)];
      player.hand.splice(player.hand.indexOf(id), 1);
      player.graveyard.push(id);
      k.addLog(game, `${player.name} wirft zufällig ${k.nameOf(game, id)} ab (${name}).`);
      k.fireDiscards(game, [id], ctx.controller);
      return false;
    }
    case "lifeSet":
      for (const id of k.playersOf(game, effect.who, ctx)) {
        const target = game.players[id];
        const start = game.startLife ?? 40;
        const goal = effect.how === "double" ? target.life * 2 : effect.how === "half" ? Math.ceil(start / 2) : effect.how === "start" ? start : effect.how;
        if (goal !== target.life) k.shiftLife(game, id, goal - target.life, name);
      }
      return false;
    case "gyOpen":
      player.gyOpenTurn = game.turn.number;
      k.addLog(game, `${player.name} darf in diesem Zug Karten aus dem eigenen Friedhof spielen (${name}).`);
      return false;
    case "sureTurn":
      player.sureTurn = { turn: game.turn.number, types: effect.types ?? null };
      return false;
    case "endTurn":
      game.endTurnNow = true;
      return false;
    case "peakPlay": {
      const thisTurn = effect.until === "eot" || (effect.until === "endstep" && game.turn.active === ctx.controller && game.turn.phase !== "end");
      const until = effect.until === "forever" ? 1e9 : game.turn.number + (thisTurn ? 0 : roundsToOwn(game, ctx.controller, k));
      const ids = (ctx.lastExiled ?? []).filter(id => game.cards[id] && !(effect.castOnly && k.defOf(game, game.cards[id]).types.land));
      for (const id of ids) {
        const card = game.cards[id];
        if (card.owner !== ctx.controller) k.lendCard(game, id, ctx.controller, "exile");
        Object.assign(card, { playUntil: until, playBy: ctx.controller, ...(effect.any ? { playAny: ctx.controller } : {}) });
      }
      if (ids.length > 0) k.addLog(game, `${player.name} darf ${ids.length === 1 ? "die Karte" : `${ids.length} Karten`} ${effect.until === "forever" ? "aus dem Exil spielen, solange sie dort liegen" : thisTurn ? "in diesem Zug aus dem Exil spielen" : "bis zum Ende des nächsten Zuges aus dem Exil spielen"} (${name}).`);
      return false;
    }
    case "peakExileTop": {
      const n = effect.n === "X" ? effect.xValue ?? ctx.x ?? 0 : effect.n;
      const attacked = game.combat?.attackers?.find(entry => entry.id === ctx.source)?.target;
      const who = effect.who.k === "defending" ? [game.players[attacked] ? attacked : game.cards[attacked]?.owner].filter(Boolean) : k.playersOf(game, effect.who, ctx);
      ctx.lastExiled = [];
      for (const id of who) {
        const ids = n > 0 ? game.players[id].library.splice(-n).reverse() : [];
        game.players[id].exile.push(...ids);
        ctx.lastExiled.push(...ids);
        for (const card of ids) if (effect.veil) game.cards[card].faceDown = true;
        k.addLog(game, `${game.players[id].name} legt ${effect.veil ? `${ids.length} Karte(n) verdeckt` : ids.map(card => k.nameOf(game, card)).join(", ") || "nichts"} ins Exil (${name}).`);
      }
      return false;
    }
    case "peakSteal": {
      const [id] = k.playersOf(game, effect.who, ctx);
      const holder = game.players[id];
      if (!holder) return false;
      const pool = holder.library.slice(-effect.n);
      const options = pool.filter(card => k.cardFilterOk(k.defOf(game, game.cards[card]), effect.filter ?? {}));
      ctx.lastExiled = [];
      ctx.stealFrom = id;
      if (options.length === 0) return false;
      return ask(options, effect.filter && Object.keys(effect.filter).length ? 0 : 1, 1, `Welche Karte von ${holder.name} geht verdeckt ins Exil?`, { what: "peakSteal", to: effect.to, from: id, pool: effect.n < 999 ? pool : null, mix: effect.who.k === "you" });
    }
    case "shuffleTheirs": {
      const id = ctx.stealFrom ?? ctx.targets?.find(target => game.players[target]);
      if (id && game.players[id]) k.shuffle(game.players[id].library);
      return false;
    }
    case "peakTake": {
      const fits = (ctx.look?.length ? ctx.look : ctx.lastExiled ?? []).filter(id => player.library.includes(id) || player.exile.includes(id)).filter(id => {
        const def = k.defOf(game, game.cards[id]);
        return k.cardFilterOk(def, effect.filter) && !(effect.mvX && (def.manaValue ?? 0) > (ctx.x ?? 0));
      });
      if (fits.length === 0) return false;
      if (effect.all) {
        takeLooked(game, fits, effect, ctx, k);
        return false;
      }
      const max = Math.min(effect.max, fits.length);
      return ask(fits, effect.optional ? 0 : max, max, `Welche Karte(n) kommen ${effect.to === "hand" ? "auf die Hand" : "aufs Schlachtfeld"}?`, { what: "peakTake", to: effect.to, tapped: effect.tapped });
    }
    case "graveMove": {
      const max = effect.max === "X" ? ctx.x ?? 0 : effect.max;
      const from = effect.mine ? [ctx.controller] : game.seats.filter(id => !game.players[id].eliminated && !(effect.opp && id === ctx.controller));
      const options = from.flatMap(id => game.players[id].graveyard).filter(id => id !== ctx.source && k.cardFilterOk(k.defOf(game, game.cards[id]), effect.filter));
      if (options.length === 0 || max <= 0) {
        ctx.lastExiled = [];
        return false;
      }
      return ask(options, 0, Math.min(max, options.length), effect.to === "exile" ? `Welche Karten gehen ins Exil${effect.single ? " (alle aus demselben Friedhof)" : ""}?` : "Welche Karten kommen in die Bibliothek?", { what: "graveMove", to: effect.to, single: effect.single });
    }
    case "flashUntil":
      player.flashUntil = [...(player.flashUntil ?? []), ...effect.words];
      k.addLog(game, `${player.name} darf bis zum nächsten eigenen Zug wie mit Aufblitzen wirken (${name}).`);
      return false;
    case "cantLoseTurn":
      game.turn.cantLose = [...(game.turn.cantLose ?? []), ...k.playersOf(game, effect.who, ctx)];
      k.addLog(game, `${player.name} kann in diesem Zug nicht verlieren (${name}).`);
      return false;
    case "exilePile": {
      const options = player.graveyard.filter(id => id !== ctx.source && k.cardFilterOk(k.defOf(game, game.cards[id]), effect.filter));
      if (options.length < effect.n) {
        ctx.didMay = false;
        return false;
      }
      return ask(options, effect.n, effect.n, "Welche Karte geht ins Exil?", { what: "exilePile" });
    }
    case "stripCounters": {
      const card = game.cards[ctx.targets[effect.t]];
      const marks = card && k.onBattlefield(game, card.id) ? Object.entries(card.counters).filter(([, n]) => n > 0) : [];
      if (marks.length === 0 || effect.max <= 0 || ctx.stripDone === effect.t) return false;
      if (effect.max >= 99) {
        for (const [kind, n] of marks) strip(game, card, kind, n, k);
        return false;
      }
      if (marks.length === 1 && !effect.upTo) {
        strip(game, card, marks[0][0], effect.max, k);
        return false;
      }
      const kinds = marks.map(([kind]) => kind);
      return k.openChoice(game, {
        userId: ctx.controller, kind: "yesno", prompt: `${name}: Welche Marke von ${k.nameOf(game, card.id)} entfernen? (noch ${effect.max})`,
        options: [...kinds, ...(effect.upTo ? ["stop"] : [])], labels: { ...Object.fromEntries(kinds.map(kind => [kind, `${kind}-Marke (${card.counters[kind]})`])), stop: "Fertig" },
        min: 1, max: 1, queue: [{ ...effect, max: effect.max - 1 }, ...rest], ctx, step: { type: "mechanic", what: "stripCounters", id: card.id, t: effect.t }
      });
    }
    case "selfShuffle": {
      if (!source || ctx.isCopy) return false;
      const owner = game.players[source.origOwner ?? source.owner];
      if (k.onBattlefield(game, source.id)) k.leaveTo(game, source, "library");
      for (const zone of ["graveyard", "exile", "hand", "library"]) {
        const at = owner[zone].indexOf(source.id);
        if (at !== -1) owner[zone].splice(at, 1);
      }
      if (!source.token) owner.library.push(source.id);
      k.shuffle(owner.library, k.random?.(game));
      ctx.tucked = source.id;
      k.addLog(game, `${k.nameOf(game, source.id)} wird in die Bibliothek gemischt.`);
      return false;
    }
    case "selfDeep":
      if (!source) return false;
      if (effect.may) return ask(["yes", "no"], 1, 1, `${k.nameOf(game, source.id)} an die ${effect.n}. Stelle der Bibliothek legen?`, { what: "selfDeep", n: effect.n }, { kind: "yesno" });
      tuckDeep(game, source, effect.n, ctx, k);
      return false;
    default: return undefined;
  }
}

/** Wie viele Züge bis zum nächsten eigenen Zug dieses Spielers? */
function roundsToOwn(game, userId, k) {
  const order = k.alive(game);
  const gap = (order.indexOf(userId) - order.indexOf(game.turn.active) + order.length) % order.length;
  return gap === 0 ? order.length : gap;
}

function takeLooked(game, ids, { to, tapped }, ctx, k) {
  const player = game.players[ctx.controller];
  for (const id of ids) {
    const zone = player.library.includes(id) ? player.library : player.exile;
    if (!zone.includes(id)) continue;
    zone.splice(zone.indexOf(id), 1);
    if (to === "hand") player.hand.push(id);
    else {
      k.enterFor(game, game.cards[id], ctx.controller);
      if (tapped && game.cards[id]) game.cards[id].tapped = true;
    }
  }
  ctx.lastGroup = to === "hand" ? [] : [...ids];
  k.addLog(game, `${player.name} nimmt ${ids.map(id => k.nameOf(game, id)).join(", ") || "nichts"} ${to === "hand" ? "auf die Hand" : "aufs Schlachtfeld"}.`);
}

function strip(game, card, kind, n, k) {
  const gone = Math.min(n, card.counters[kind] ?? 0);
  card.counters[kind] = (card.counters[kind] ?? 0) - gone;
  if (card.counters[kind] <= 0) delete card.counters[kind];
  k.addLog(game, `${gone} ${kind}-Marke(n) von ${k.nameOf(game, card.id)} entfernt.`);
}

function tuckDeep(game, card, n, ctx, k) {
  const owner = game.players[card.origOwner ?? card.owner];
  if (k.onBattlefield(game, card.id)) k.leaveTo(game, card, "library");
  for (const zone of ["graveyard", "exile", "hand", "library", "command"]) {
    const at = owner[zone].indexOf(card.id);
    if (at !== -1) owner[zone].splice(at, 1);
  }
  if (card.token) return;
  owner.library.splice(Math.max(0, owner.library.length - n + 1), 0, card.id);
  ctx.tucked = card.id;
  k.addLog(game, `${k.nameOf(game, card.id)} kommt an die ${n}. Stelle der Bibliothek.`);
}

function bringBack(game, ids, { to, tapped }, ctx, k) {
  const player = game.players[ctx.controller];
  for (const id of ids) {
    const at = player.graveyard.indexOf(id);
    if (at === -1) continue;
    player.graveyard.splice(at, 1);
    if (to === "hand") player.hand.push(id);
    else {
      k.enterFor(game, game.cards[id], ctx.controller);
      if (tapped && game.cards[id]) game.cards[id].tapped = true;
    }
  }
  ctx.lastGroup = [...ids];
  ctx.didMay = ids.length > 0;
  k.addLog(game, `${player.name} holt zurück: ${ids.map(id => k.nameOf(game, id)).join(", ") || "nichts"}.`);
}

/** Antworten auf Auswahlen aus `runPeak`. */
export function peakStep(game, step, ids, userId, ctx, k) {
  if (!ctx) return false;
  switch (step.what) {
    case "pileBack": {
      const { limit, distinct } = step.effect;
      const names = new Set();
      let left = limit ?? Infinity;
      const taken = ids.filter(id => {
        const def = k.defOf(game, game.cards[id]);
        if (distinct && names.has(def.name)) return false;
        if (limit !== undefined && (def.manaValue ?? 0) > left) return false;
        names.add(def.name);
        left -= def.manaValue ?? 0;
        return true;
      });
      bringBack(game, taken, step.effect, ctx, k);
      return true;
    }
    case "peakTake":
      takeLooked(game, ids, step, ctx, k);
      return true;
    case "peakSteal": {
      const holder = game.players[step.from];
      if (step.to === "battlefield") {
        for (const id of ids) {
          holder.library.splice(holder.library.indexOf(id), 1);
          k.enterFor(game, game.cards[id], ctx.controller);
          k.addLog(game, `${k.nameOf(game, id)} kommt aus der Bibliothek von ${holder.name} unter die Kontrolle von ${game.players[ctx.controller].name}.`);
        }
        k.shuffle(holder.library);
        return true;
      }
      for (const id of ids) {
        holder.library.splice(holder.library.indexOf(id), 1);
        holder.exile.push(id);
        game.cards[id].faceDown = true;
      }
      ctx.lastExiled = [...ids];
      if (step.pool) {
        const left = step.pool.filter(id => !ids.includes(id));
        holder.library = holder.library.filter(id => !left.includes(id));
        k.shuffle(left);
        holder.library.unshift(...left);
      } else if (step.mix) k.shuffle(holder.library);
      k.addLog(game, `${game.players[ctx.controller].name} schickt ${ids.length} Karte(n) aus der Bibliothek von ${holder.name} verdeckt ins Exil.`);
      return true;
    }
    case "graveMove": {
      const homeOf = id => game.seats.find(seat => game.players[seat].graveyard.includes(id));
      const moved = step.single ? ids.filter(id => homeOf(id) === homeOf(ids[0])) : [...ids];
      const touched = new Set();
      for (const id of moved) {
        const home = game.players[homeOf(id)];
        home.graveyard.splice(home.graveyard.indexOf(id), 1);
        if (step.to === "exile") home.exile.push(id);
        else if (step.to === "bottom") home.library.unshift(id);
        else home.library.push(id);
        touched.add(home);
      }
      if (step.to === "shuffle") for (const home of touched) k.shuffle(home.library);
      if (step.to === "exile") ctx.lastExiled = moved;
      ctx.didMay = moved.length > 0;
      k.addLog(game, `${moved.map(id => k.nameOf(game, id)).join(", ") || "Keine Karte"} ${step.to === "exile" ? "geht ins Exil" : "kommt in die Bibliothek"}.`);
      return true;
    }
    case "exilePile": {
      const mine = game.players[ctx.controller];
      mine.graveyard = mine.graveyard.filter(id => !ids.includes(id));
      mine.exile.push(...ids);
      ctx.lastExiled = [...ids];
      ctx.didMay = ids.length > 0;
      k.addLog(game, `${mine.name} schickt ${ids.map(id => k.nameOf(game, id)).join(", ")} aus dem Friedhof ins Exil.`);
      return true;
    }
    case "stripCounters":
      if (ids[0] === "stop") ctx.stripDone = step.t;
      else strip(game, game.cards[step.id], ids[0], 1, k);
      return true;
    case "selfDeep":
      if (ids[0] === "yes") tuckDeep(game, game.cards[ctx.source], step.n, ctx, k);
      return true;
    default: return false;
  }
}

export function peakAmount(game, ctx, q, k) {
  if (q.kind !== "peak") return undefined;
  const me = game.players[ctx.controller];
  switch (q.what) {
    case "sum": return Math.max(0, q.parts.reduce((sum, part) => sum + k.evalQuantity(game, ctx, part), q.plus));
    case "dealt": return game.dealtTally ?? 0;
    case "destroyed": return q.nontoken ? ctx.destroyedNontoken ?? 0 : ctx.destroyedCount ?? 0;
    case "oppGraveTypes": return typesIn(game, game.seats.filter(id => id !== ctx.controller).flatMap(id => game.players[id].graveyard), k).size;
    case "tokensMade": return game.turn.tokensMade?.[ctx.controller] ?? 0;
    case "graveColor": return me.graveyard.map(id => k.defOf(game, game.cards[id])).filter(def => k.cardFilterOk(def, { colors: [q.color], ...(q.type ? { anyTypes: [q.type] } : {}) })).length;
    case "theirs": {
      const at = game.combat?.attackers?.find(entry => entry.id === ctx.source)?.target;
      const who = q.own ? ctx.controller : ctx.targets?.find(id => game.players[id]) ?? (game.players[ctx.subject] ? ctx.subject : undefined) ?? (game.players[at] ? at : game.cards[at]?.owner);
      return who ? game.players[who].battlefield.filter(id => (q.tapped === undefined || Boolean(game.cards[id].tapped) === q.tapped) && (q.type === "permanent" || k.defOf(game, game.cards[id]).types[q.type])).length : 0;
    }
    default: return 0;
  }
}

/** Zusätzliche Kaskaden durch „… spells you cast have cascade“. */
export function lentCascades(game, userId, def, zone, k) {
  if (!k.gameUses(game, "castCascade", rules => rules.castCascade)) return 0;
  const before = game.players[userId].castDefs?.turn === game.turn.number ? game.players[userId].castDefs.ids : [];
  const fits = (rule, other, from) => !(rule.types && !rule.types.some(type => other.types[type])) && !(rule.min && (other.manaValue ?? 0) < rule.min) && !(rule.zone && from !== rule.zone);
  return game.players[userId].battlefield.flatMap(id => k.defOf(game, game.cards[id]).rules?.castCascade ?? []).filter(rule => fits(rule, def, zone)
    && !(rule.first && (rule.zone ? game.players[userId].exileCastTurn === game.turn.number : before.some(id => game.cards[id] && fits(rule, k.defOf(game, game.cards[id]), null))))).length;
}

export function peakHolds(game, ctx, cond, k) {
  const me = game.players[ctx.controller];
  const source = game.cards[ctx.source] ?? null;
  const it = game.cards[ctx.targets?.[0]] ?? game.cards[ctx.subjectCard] ?? source;
  switch (cond.what) {
    case "life": return me.life >= cond.n;
    case "oppMonarch": return Boolean(game.monarch) && game.monarch !== ctx.controller;
    case "targetMv": {
      const card = game.cards[ctx.targets?.[cond.t]];
      return Boolean(card) && (k.defOf(game, card).manaValue ?? 0) <= cond.n;
    }
    case "hadCounter": {
      const had = ctx.subjectCounters ?? {};
      return cond.counter ? (had[cond.counter] ?? 0) > 0 : Object.values(had).some(n => n > 0);
    }
    case "hadNoKeyword": {
      const card = game.cards[ctx.subjectCard];
      return Boolean(card) && !(k.defOf(game, card).keywords ?? []).includes(cond.word) && !(card.lastKws ?? []).includes(cond.word);
    }
    case "notToken": return Boolean(it) && !it.token;
    case "fewerCounters": return Boolean(source) && k.onBattlefield(game, source.id) && (source.counters[cond.counter] ?? 0) < cond.n;
    case "drawnMore": return me.drawTurn === game.turn.number && (me.drawsThisTurn ?? 0) > cond.n;
    case "theirHandEmpty": {
      const who = game.players[ctx.subject] ? ctx.subject : game.turn.active;
      return game.players[who].hand.length === 0;
    }
    case "toughnessBelow": return (it?.lastStats?.toughness ?? 99) < cond.n;
    default: return false;
  }
}

/** Darf dieser Spieler gerade kein Leben dazugewinnen? */
export function gainBarred(game, userId, k) {
  if (game.turn.noGain?.includes(userId)) return true;
  return k.gameUses(game, "noGain", rules => rules.noGain) && game.seats.some(seat => game.players[seat].battlefield.some(id => {
    const rule = k.defOf(game, game.cards[id]).rules?.noGain;
    return rule && (rule === "any" || (rule === "opp") === (seat !== userId));
  }));
}
