/** Wirkungen zu tapText.js: Tappen, Enttappen, „enttappt im nächsten Enttappsegment nicht“, Segment überspringen. */

const OF = { defending: "defending", subject: "subject" };
/** Wessen Permanents gemeint sind; `null` = keine Einschränkung. */
function ownersOf(game, of, ctx, k) {
  if (!of) return null;
  if (of.k === "active") return [game.turn.active];
  if (of.k === "of") {
    const id = ctx.targets[of.t];
    const owner = game.players[id] ? id : ctx.snap?.[id]?.controller ?? game.cards[id]?.owner;
    return owner ? [owner] : [];
  }
  if (of.k === "subject") return [ctx.subject ?? (ctx.subjectCard ? game.cards[ctx.subjectCard]?.owner : null)].filter(id => game.players[id]);
  return k.playersOf(game, OF[of.k] ? of : of, ctx);
}

function cardsOf(game, who, ctx, k) {
  const there = ids => ids.filter(id => id && k.onBattlefield(game, id)).map(id => game.cards[id]);
  if (who.t !== undefined) return there([ctx.targets[who.t]]);
  if (who.self) return there([ctx.source]);
  if (who.host) return there([game.cards[ctx.source]?.attachedTo ?? ctx.hostId]);
  if (who.last) {
    const ids = who.many && ctx.lastGroup?.length ? ctx.lastGroup : k.lastCards(ctx);
    return there(ids.length > 0 || !who.orSelf ? ids : [ctx.source]);
  }
  const owners = ownersOf(game, who.of, ctx, k);
  return k.permanents(game).filter(card => (!owners || owners.includes(card.owner)) && k.inGroup(game, who.group, card.id, ctx.controller, game.cards[ctx.source] ?? null));
}

/** Dauer „for as long as ~ remains tapped / you control ~“ noch erfüllt? */
export function whileHolds(game, entry, k) {
  const source = game.cards[entry.source];
  if (!source || !k.onBattlefield(game, source.id)) return false;
  if (entry.until === "tapped") return source.tapped && (!entry.by || source.owner === entry.by || !entry.control);
  return source.owner === entry.by;
}

/** Beendet Veränderungen, deren „for as long as …“ nicht mehr gilt. */
export function sweepWhile(game, k) {
  const bound = entry => entry.until === "tapped" || entry.until === "while";
  let changed = false;
  for (const card of k.permanents(game)) {
    for (const key of ["timed", "layers"]) {
      if (!card[key]?.some(bound)) continue;
      const rest = card[key].filter(entry => !bound(entry) || whileHolds(game, entry, k));
      if (rest.length === card[key].length) continue;
      changed = true;
      if (rest.length > 0) card[key] = rest;
      else delete card[key];
    }
  }
  return changed;
}

export function runTap(game, effect, ctx, rest, k) {
  const name = ctx.sourceName ?? "Effekt";
  switch (effect.type) {
    case "tapSet": {
      const cards = cardsOf(game, effect.who, ctx, k);
      if (cards.length === 0) return false;
      if (effect.act === "either") {
        const [card] = cards;
        return k.openChoice(game, {
          userId: ctx.controller, kind: "yesno", prompt: `${name}: ${k.nameOf(game, card.id)} tappen oder enttappen?`, options: ["yes", "no", ...(effect.may ? ["none"] : [])],
          labels: { yes: "Tappen", no: "Enttappen", none: "Nichts tun" }, min: 1, max: 1, queue: rest, ctx, step: { type: "mechanic", what: "tapEither", id: card.id }
        });
      }
      ctx.lastGroup = cards.map(card => card.id);
      if (cards.length === 1) [ctx.lastControlled] = ctx.lastGroup;
      for (const card of cards) {
        if (effect.act === "tap") k.tapCard(game, card, ctx.controller);
        else if (effect.act === "untap") k.untapCard(game, card);
        else if (effect.act === "freeze") {
          card.frozen = true;
          if (effect.times > 1) card.frozenMore = effect.times - 1;
        } else if (effect.act === "goad") card.goadedBy = [...new Set([...(card.goadedBy ?? []), ctx.controller])];
        else if (effect.act === "free" && game.combat) {
          game.combat.attackers = game.combat.attackers.filter(entry => entry.id !== card.id);
          game.combat.blocks = game.combat.blocks.filter(entry => entry.blocker !== card.id && entry.attacker !== card.id);
        }
      }
      const verb = { tap: "getappt", untap: "enttappt", freeze: "enttappt im nächsten Enttappsegment nicht", goad: "aufgestachelt", free: "aus dem Kampf entfernt" }[effect.act];
      k.addLog(game, `${name}: ${cards.length > 4 ? `${cards.length} Karten` : cards.map(card => k.nameOf(game, card.id)).join(", ")} ${verb}.`);
      return false;
    }
    case "tapPick": {
      const by = effect.by === "subject" ? ctx.subject : ctx.controller;
      if (!game.players[by]) return false;
      const source = game.cards[ctx.source] ?? null;
      const options = k.permanents(game).filter(card => card.tapped && (effect.group ? (effect.by ? card.owner === by : true) && k.inGroup(game, effect.group, card.id, by, source) : card.owner === by && (effect.what === "permanent" || k.defOf(game, card).types[effect.what]))).map(card => card.id);
      const max = Math.min(options.length, effect.n === "X" ? ctx.x ?? 0 : effect.n);
      if (max <= 0) return false;
      return k.openChoice(game, { userId: by, kind: "cards", prompt: `${name}: Was enttappen?${max > 1 ? ` (bis zu ${max})` : ""}`, options, min: effect.exact ? 1 : 0, max, queue: rest, ctx, step: { type: "mechanic", what: "untapPick" } });
    }
    case "skipUntap": {
      for (const id of ownersOf(game, effect.who.k === "all" ? null : effect.who, ctx, k) ?? game.seats) {
        game.players[id].skipUntap = (game.players[id].skipUntap ?? 0) + 1;
        k.addLog(game, `${game.players[id].name} überspringt das nächste Enttappsegment (${name}).`);
      }
      return false;
    }
    default: return undefined;
  }
}

export function tapStep(game, step, ids, k) {
  if (step.what !== "tapEither") return false;
  const card = game.cards[step.id];
  if (card && ids[0] === "yes") k.tapCard(game, card);
  else if (card && ids[0] === "no") k.untapCard(game, card);
  return true;
}

const DE = { tap: "Tappt", untap: "Enttappt", freeze: "Enttappt im nächsten Enttappsegment nicht:", either: "Tappt oder enttappt", goad: "Stachelt auf:", free: "Nimmt aus dem Kampf:" };
export function describeTap(effect) {
  if (effect.type === "skipUntap") return "Das nächste Enttappsegment wird übersprungen.";
  if (effect.type === "tapPick") return `Enttappt bis zu ${effect.n} Permanents.`;
  if (effect.type !== "tapSet") return null;
  const { who } = effect;
  return `${DE[effect.act]} ${who.t !== undefined ? "das Ziel" : who.self ? "diese Karte" : who.host ? "die angelegte Kreatur" : who.last ? "die betroffenen Karten" : "alle passenden Permanents"}.`;
}
