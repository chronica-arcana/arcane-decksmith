/**
 * Bot-Gegner. Er spielt serverseitig mit dem Deck, das der Spieler für ihn gewählt hat (aus der eigenen Sammlung), und nutzt dieselben Regeln
 * wie jeder Spieler: Er sieht nur seine eigene Hand, nie fremde Karten. `nextBotAction` liefert die nächste Aktion für den Bot oder `null`,
 * wenn er gerade nichts tun muss.
 *
 * Spielweise: einfache, solide Heuristiken (Länder legen, teuerste bezahlbare Zauber zuerst, feindliche Zauber auf Gegner, hilfreiche auf eigene
 * Karten, sichere Angriffe, gute Blocks auch zu zweit, Mulligan bei zu wenig oder zu vielen Ländern). Sofortzauber hebt er auf: Removal für
 * Angreifer und große Bedrohungen in fremden Zügen, Konter für Wichtiges, Schutzzauber als Antwort, Kampftricks für den Kampf.
 */
import { _internals, blockExcused, blockersNeeded, legalAttack, mayBlock, missingBlock } from "./gameLogic.js";

const { reading, ownView, affordX, abilitiesOf, subjectMatches, manaSources, defOf, powerOf, toughnessOf, hasKeyword, cannotBlockReason, attackTargetOwner, attackNeedsMet, attackProblem, forcedAttackers } = _internals;

export const BOT_PREFIX = "bot-";
export const isBotId = userId => typeof userId === "string" && userId.startsWith(BOT_PREFIX);

/** Pause vor einer Bot-Aktion: Passen geht schneller, alles andere (Land, Zauber, Angriff, Block) bekommt Zeit zum Nachvollziehen. */
const PASS_DELAY_MS = 1200;
const ACTION_DELAY_MS = 2600;
const UNWATCHED_DELAY_MS = 150;

/** Bei mehreren Bots teilen sie sich die Pause beim Passen, sonst wartet man auf jede Reaktion mehrfach. Ist kein Mensch mehr im Spiel, spielen sie schnell zu Ende. */
export function botDelay(game, action) {
  const living = game.seats.filter(id => !game.players[id].eliminated);
  const bots = living.filter(isBotId).length;
  if (bots === living.length) return UNWATCHED_DELAY_MS;
  return action?.type === "pass" ? Math.round(PASS_DELAY_MS / Math.max(1, bots)) : ACTION_DELAY_MS;
}

const PRESSURE = 6;

/**
 * Wie sehr steht ein Gegner gerade schon unter Druck? Zählt die Angriffe der letzten Runde auf ihn, den eigenen letzten Angriff mit.
 * Bei nur noch einem Gegner gibt es nichts zu verteilen.
 */
function pressureOn(game, botId, target) {
  const living = game.seats.filter(id => !game.players[id].eliminated).length;
  if (living <= 2) return 0;
  const lately = (game.raids ?? []).filter(raid => raid.target === target && game.turn.number - raid.turn <= living);
  return PRESSURE * lately.length;
}

/** Wie bedrohlich ist ein Gegner? Stärke seiner Kreaturen, dazu etwas für weitere Permanents und Lebenspunkte. */
function threatOf(game, id) {
  let sum = game.players[id].life / 10;
  for (const ref of game.players[id].battlefield) {
    const { types } = defOf(game, game.cards[ref]);
    if (types.creature) sum += Math.max(0, powerOf(game, game.cards[ref]));
    else if (!types.land) sum += 1;
  }
  return sum;
}

/** Gegner in Zugreihenfolge ab dem Bot (bei Gleichstand entscheidet sie: nicht alle Bots nehmen denselben). */
function opponentsInOrder(game, botId) {
  const { seats, players } = game;
  const at = seats.indexOf(botId);
  return seats.map((_, i) => seats[(at + i) % seats.length]).slice(1).filter(id => !players[id].eliminated);
}

/** Gegner für Schaden und Ähnliches: der bedrohlichste zuerst, wer gerade erst angegriffen wurde, später. */
export function rankOpponents(game, botId) {
  const order = opponentsInOrder(game, botId);
  const score = new Map(order.map(id => [id, threatOf(game, id) - pressureOn(game, botId, id)]));
  return order.sort((a, b) => score.get(b) - score.get(a));
}

const HOSTILE = new Set(["damage", "destroy", "exile", "bounce", "tap", "counterSpell", "chaosWarp"]);
const FRIENDLY = new Set(["counters", "pump", "untap", "attach", "grantTemp"]);

/** Zauber, die eine Karte des Gegners loswerden. */
const REMOVAL = new Set(["damage", "destroy", "exile", "bounce", "chaosWarp"]);
const TRICKS = new Set(["pump", "pumpAll", "grantTemp", "grantAll", "grantLast", "protectAll", "fog"]);
const SHIELD = /hexproof|indestructible|shroud|protection/;
/** Ab diesem Wert lohnt sich Removal sofort, ein Konter oder ein Zauber im Zug eines anderen. */
const BIG = 10;
const WORTHY = 7;

const value = card => (card.manaValue ?? 0) * 2 + (card.power ?? 0) + (card.toughness ?? 0);

/** Wer muss gerade handeln? (Auswahl, manuelles Fenster, Handkartenlimit, Blocker, Priorität) */
export function waitingPlayer(game) {
  if (game.phase === "ended") return null;
  if (game.phase === "mulligan") return game.seats.find(id => !game.players[id].kept && !game.players[id].eliminated) ?? null;
  if (game.choice) return game.choice.userId;
  if (game.manual) return game.manual.userId;
  if (game.pendingDiscard) return game.pendingDiscard.userId;
  if (game.stack.length > 0) return game.priority;
  if (game.combat?.phaseWaiting) {
    return [...new Set(game.combat.attackers.map(a => attackTargetOwner(game, a.target)))].find(id => !game.combat.done.includes(id) && !game.players[id].eliminated) ?? null;
  }
  return game.priority;
}

// ---------------------------------------------------------------------------
// Ziele
// ---------------------------------------------------------------------------

/** Wofür steht Ziel `index` in den Effekten? */
function intentOf(effects, index) {
  for (const effect of effects) {
    const usesTarget = effect.t === index || (effect.to?.k === "target" && effect.to.t === index) || (effect.who?.k === "target" && effect.who.t === index);
    if (!usesTarget) continue;
    if (HOSTILE.has(effect.type)) return "hostile";
    if (effect.type === "damage") return "hostile";
    if (effect.type === "counters") return effect.kind === "-1/-1" ? "hostile" : "friendly";
    if (effect.type === "pump") return effect.p < 0 || effect.th < 0 ? "hostile" : "friendly";
    if (FRIENDLY.has(effect.type)) return "friendly";
    if (effect.type === "life") return effect.n < 0 || effect.negate ? "hostile" : "friendly";
    if (effect.type === "draw") return "friendly";
    if (effect.type === "mill" || effect.type === "discard") return "hostile";
  }
  return "hostile";
}

function pickTarget(game, botId, options, intent, damage) {
  const mine = id => game.cards[id]?.owner === botId || id === botId;
  const cards = options.filter(id => game.cards[id]);
  const players = options.filter(id => game.players[id]);
  const stack = options.filter(id => game.stack.some(item => item.sid === id));
  if (stack.length > 0) {
    const theirs = stack.filter(sid => game.stack.find(item => item.sid === sid)?.controller !== botId);
    return theirs.length > 0 ? theirs.at(-1) : null; // oberster Zauber des Gegners
  }
  if (intent === "friendly") {
    const own = [...cards.filter(mine), ...players.filter(mine)];
    if (own.length === 0) return null;
    return own.sort((a, b) => (game.cards[b] ? powerOf(game, game.cards[b]) : 0) - (game.cards[a] ? powerOf(game, game.cards[a]) : 0))[0];
  }
  // Karten mit Ward meidet der Bot (der Aufpreis hängt vom Ziel ab und wird nicht vorausberechnet).
  const foeCards = cards.filter(id => !mine(id) && !defOf(game, game.cards[id]).rules?.ward);
  const foePlayers = players.filter(id => !mine(id));
  const kill = damage ? foeCards.filter(id => toughnessOf(game, game.cards[id]) - game.cards[id].damage <= damage) : [];
  const best = list => [...list].sort((a, b) => value(viewOf(game, b)) - value(viewOf(game, a)))[0];
  if (kill.length > 0) return best(kill);
  if (foePlayers.length > 0 && (damage || foeCards.length === 0)) {
    const ranked = rankOpponents(game, botId).filter(id => foePlayers.includes(id));
    return ranked.find(id => damage && game.players[id].life <= damage) ?? ranked[0] ?? foePlayers[0];
  }
  if (foeCards.length > 0) return best(foeCards);
  return foePlayers[0] ?? null;
}

const viewOf = (game, ref) => {
  const card = typeof ref === "string" ? game.cards[ref] : ref;
  const def = defOf(game, card);
  return { manaValue: def.manaValue, power: powerOf(game, card), toughness: toughnessOf(game, card) };
};

/** Wert einer Karte im Spiel: Kosten, Kampfwerte, Kommandant, Ausrüstung und Marken. */
function worth(game, id) {
  const card = game.cards[id];
  const def = defOf(game, card);
  if (def.types.land) return 3;
  return (def.manaValue ?? 0) * 1.5 + (def.types.creature ? powerOf(game, card) + toughnessOf(game, card) / 2 : 1) + (card.cmd ? 4 : 0) + (def.types.planeswalker ? 3 : 0);
}

const removalIndex = effects => effects.findIndex(effect => REMOVAL.has(effect.type) && (effect.t !== undefined || effect.to?.k === "target"));
/** Besteht der Zauber nur aus Kampftricks bzw. Schutz? */
const onlyTricks = effects => effects.length > 0 && effects.every(effect => TRICKS.has(effect.type) || ["counters", "scry", "draw", "noop", "regenerate"].includes(effect.type)) && effects.some(effect => TRICKS.has(effect.type)) && !effects.every(effect => effect.p < 0 || effect.th < 0);
const shields = effects => effects.some(effect => effect.type === "protectAll" || (effect.kws ?? []).some(word => SHIELD.test(word)));

/** Was räumt dieser Effekt ab (Board-Wipe)? `null`, wenn er keiner ist. */
function swept(game, botId, effect, x) {
  const all = game.seats.flatMap(id => game.players[id].battlefield);
  const types = id => defOf(game, game.cards[id]).types;
  const spared = id => hasKeyword(game, game.cards[id], "indestructible");
  const bySpec = spec => all.filter(id => {
    const wanted = spec.kind === "nonland" ? !types(id).land : spec.kind === "permanent" || !(spec.kind in types(id)) || types(id)[spec.kind];
    return wanted && subjectMatches(game, game.cards[id], spec, { owner: botId, id: null });
  });
  switch (effect.type) {
    case "destroyAll":
      return all.filter(id => (effect.what === "permanent" || types(id)[effect.what]) && !(effect.oppOnly && game.cards[id].owner === botId) && !(effect.nonTypes ?? []).some(type => types(id)[type]) && !(effect.mode === "destroy" && spared(id)));
    case "massAct":
      return ["destroy", "exile", "bounce"].includes(effect.act) ? (effect.specs ?? []).flatMap(bySpec).filter(id => effect.act !== "destroy" || !spared(id)) : null;
    case "bounceAll":
      return bySpec(effect.spec ?? { kind: "permanent" });
    case "damage": {
      if (effect.to?.k !== "eachCreature") return null;
      const n = effect.n === "X" ? x : effect.n;
      return all.filter(id => types(id).creature && !spared(id) && toughnessOf(game, game.cards[id]) - game.cards[id].damage <= n);
    }
    case "pumpAll": {
      if (effect.scope !== "all") return null;
      const th = effect.th === "-X" ? -x : effect.th;
      return typeof th === "number" && th < 0 ? all.filter(id => types(id).creature && toughnessOf(game, game.cards[id]) + th <= 0) : null;
    }
    default:
      return null;
  }
}

/** Gewinn eines Board-Wipes: was die Gegner verlieren, abzüglich der eigenen Karten; `null`, wenn der Zauber keiner ist. */
function sweepGain(game, botId, effects, x = 0) {
  const hit = effects.map(effect => swept(game, botId, effect, x)).filter(Boolean);
  if (hit.length === 0) return null;
  const living = game.seats.filter(id => !game.players[id].eliminated).length;
  return [...new Set(hit.flat())].reduce((sum, id) => sum + (game.cards[id].owner === botId ? -1.3 * worth(game, id) : worth(game, id) / Math.max(1, living - 2)), 0);
}

/**
 * Was der Bot zum Bezahlen von Zusatzkosten hergibt (Opfern, Abwerfen …): das Wertloseste zuerst.
 * `null`, wenn es nicht geht oder mehr kostet, als der Zauber einbringt.
 */
function payFor(game, botId, pays, gain) {
  const ids = [];
  let price = 0;
  for (const need of pays ?? []) {
    if (need.n === "X") return null;
    if (need.kind === "life") {
      if (game.players[botId].life - need.n < 8) return null;
      continue;
    }
    if (["energy", "removeCounter", "exertSelf", "ownCounter", "discardRandom", "foeLife", "evidence", "forage", "team"].includes(need.kind)) continue;
    const cost = id => {
      if (!game.cards[id]) return 99;
      if (need.kind === "tap" || need.kind === "untap" || need.kind === "reveal" || need.kind === "behold") return worth(game, id) / 10;
      if (need.kind === "exileGrave") return 0;
      if (need.kind === "discard" || need.kind === "exileHand") return defOf(game, game.cards[id]).types.land && handLands(game, botId) > 1 ? 1 : Math.min(6, 2 + (defOf(game, game.cards[id]).manaValue ?? 0));
      return game.cards[id].token ? worth(game, id) / 2 : worth(game, id);
    };
    const options = need.options.filter(id => !ids.includes(id)).sort((a, b) => cost(a) - cost(b)).slice(0, need.n);
    if (options.length < need.n) return null;
    price += options.reduce((sum, id) => sum + cost(id), 0);
    ids.push(...options);
  }
  return price <= gain ? ids : null;
}

/** Wählt für jedes Ziel einer Zielangabe eines Zaubers/einer Fähigkeit das beste gültige Ziel (oder `null`, wenn keines sinnvoll ist). */
function chooseTargets(game, botId, effects, targetOptions, x = 0) {
  const targets = [];
  for (let i = 0; i < targetOptions.length; i += 1) {
    const intent = intentOf(effects, i);
    const damage = effects.find(effect => effect.type === "damage" && effect.to?.k === "target" && effect.to.t === i)?.n;
    const open = targetOptions[i].options.filter(id => !targets.includes(id));
    const target = pickTarget(game, botId, open, intent, typeof damage === "number" ? damage : damage === "X" ? x : undefined);
    // feindliche Zauber nie auf eigene Karten oder sich selbst
    if (target === null || (intent === "hostile" && (game.cards[target]?.owner === botId || target === botId))) {
      if (!targetOptions[i].optional) return null;
      targets.push("");
      continue;
    }
    targets.push(target);
  }
  return targets.length > 0 && targets.every(id => id === "") ? null : targets;
}

// ---------------------------------------------------------------------------
// Mulligan, Kampf
// ---------------------------------------------------------------------------

function mulliganDecision(game, botId) {
  const player = game.players[botId];
  const lands = player.hand.filter(id => defOf(game, game.cards[id]).types.land).length;
  const free = game.format === "commander" ? 1 : 0;
  const bottomCount = Math.max(0, player.mulligans - free);
  const acceptable = lands >= 2 && lands <= 5;
  if (!acceptable && player.mulligans < 2) return { type: "mulligan" };
  // Karten unter die Bibliothek: überzählige Länder, sonst die teuersten Zauber
  const ranked = [...player.hand].sort((a, b) => {
    const da = defOf(game, game.cards[a]);
    const db = defOf(game, game.cards[b]);
    const score = (def, id) => (def.types.land ? (lands > 3 ? 100 : -100) : def.manaValue) + (id.length ? 0 : 0);
    return score(db, b) - score(da, a);
  });
  return { type: "keep", bottom: ranked.slice(0, bottomCount) };
}

/** Kampfwerte einer Kreatur, einmal nachgeschlagen (die Abwägung unten rechnet viele Aufstellungen durch). */
function fighter(game, card) {
  const has = word => hasKeyword(game, card, word);
  return {
    card, p: Math.max(0, powerOf(game, card)), t: toughnessOf(game, card) - card.damage, v: worth(game, card.id),
    deadly: has("deathtouch"), quick: has("first strike") || has("double strike"), twice: has("double strike"), solid: has("indestructible"), trample: has("trample"), awake: has("vigilance"), link: has("lifelink")
  };
}
const beats = (a, b) => a.p > 0 && !b.solid && (a.p >= b.t || a.deadly);
/** Ausgang eines Zweikampfs: [Angreifer stirbt, Blocker stirbt] */
const duel = (a, b) => {
  const first = beats(a, b);
  const second = beats(b, a);
  if (a.quick && !b.quick && first) return [false, true];
  if (b.quick && !a.quick && second) return [true, false];
  return [second, first];
};

/** Was passiert, wenn genau diese Kreaturen angreifen? Der Verteidiger blockt, wie es ihm am meisten bringt. */
function clash(attackers, foes, life) {
  const used = new Set();
  let damage = 0;
  let lost = 0;
  let killed = 0;
  const open = [];
  for (const a of attackers) {
    let best = null;
    if (a.need === 1) for (const index of a.blockers) {
      if (used.has(index)) continue;
      const [dies, kills] = duel(a, foes[index]);
      if (!dies && kills) continue; // opfert niemand ohne Not
      const gain = (dies ? a.v : 0) - (kills ? foes[index].v : 0) + a.p * 0.5;
      if (gain > 0 && (!best || gain > best.gain)) best = { index, gain, dies, kills };
    }
    if (!best) {
      open.push(a);
      continue;
    }
    used.add(best.index);
    if (best.dies) lost += a.v;
    if (best.kills) killed += foes[best.index].v;
    if (a.trample) damage += Math.max(0, a.p - foes[best.index].t);
  }
  // Zu zweit lässt sich auch ein großer Angreifer besiegen
  for (let i = 0; i < open.length; i += 1) {
    const a = open[i];
    if (a.solid || a.need > 2) continue;
    const pair = a.blockers.filter(index => !used.has(index)).sort((x, y) => foes[y].p - foes[x].p).slice(0, 2);
    if (pair.length < 2 || (foes[pair[0]].p + foes[pair[1]].p < a.t && !pair.some(index => foes[index].deadly))) continue;
    const victims = pair.filter(index => beats(a, foes[index])).map(index => foes[index].v);
    const price = victims.length > 0 ? Math.max(...victims) : 0;
    if (a.v <= price) continue;
    for (const index of pair) used.add(index);
    lost += a.v;
    killed += price;
    open.splice(i, 1);
    i -= 1;
  }
  // Vor dem tödlichen Schaden wird jeder Blocker geopfert
  let through = open.reduce((sum, a) => sum + a.p * (a.twice ? 2 : 1), 0);
  for (const a of open) {
    if (damage + through < life) break;
    const index = a.need === 1 ? a.blockers.find(entry => !used.has(entry)) : undefined;
    if (index === undefined) continue;
    used.add(index);
    if (beats(a, foes[index])) killed += foes[index].v;
    through -= a.p * (a.twice ? 2 : 1) - (a.trample ? Math.max(0, a.p - foes[index].t) : 0);
  }
  return { damage: damage + through, lost, killed };
}

/** Sucht die Aufstellung mit dem besten Saldo aus Schaden, Verlusten und dem Risiko des Gegenangriffs. */
function weighAttack(game, botId, target, ready) {
  const me = game.players[botId];
  const { life } = game.players[target];
  const foes = game.players[target].battlefield.map(id => game.cards[id]).filter(card => mayBlock(game, card)).map(card => fighter(game, card));
  const team = ready.filter(card => powerOf(game, card) > 0).map(card => ({
    ...fighter(game, card), need: blockersNeeded(game, card), blockers: foes.flatMap((foe, index) => (cannotBlockReason(game, card, foe.card) ? [] : [index]))
  })).sort((a, b) => b.p - a.p).slice(0, 24);
  const bodies = id => game.players[id].battlefield.map(cardId => game.cards[cardId]).filter(card => defOf(game, card).types.creature && !card.faceDown).map(card => fighter(game, card));
  const home = bodies(botId);
  // Was die anderen im nächsten Zug angreifen könnten, stärkste zuerst
  const threats = opponentsInOrder(game, botId).map(id => bodies(id).filter(foe => foe.p > 0).sort((a, b) => b.p - a.p));
  /** Erwarteter Schaden im Gegenzug, wenn `away` getappt ist. Daheim hält nur auf, wer den Angreifer überlebt oder mitnimmt. */
  const counter = away => {
    const stay = home.filter(mine => !away.has(mine.card.id));
    const hits = threats.map(list => {
      const free = [...stay];
      let through = list.reduce((sum, foe) => sum + foe.p, 0);
      const rest = [];
      for (const foe of list) {
        const index = free.findIndex(mine => !beats(foe, mine) || beats(mine, foe));
        if (index === -1) rest.push(foe);
        else {
          free.splice(index, 1);
          through -= foe.p;
        }
      }
      // Ums Überleben werden auch die übrigen Kreaturen geopfert
      for (const foe of rest) if (through >= me.life && free.length > 0) {
        free.pop();
        through -= foe.p;
      }
      return through;
    }).sort((a, b) => b - a);
    return (hits[0] ?? 0) + 0.3 * hits.slice(1).reduce((sum, p) => sum + p, 0);
  };
  const calm = counter(new Set());
  const last = opponentsInOrder(game, botId).length === 1;
  // Zieht sich die Partie, wird der Bot von Runde zu Runde mutiger, damit ein Patt nicht ewig steht
  const nerve = 1 + Math.max(0, game.turn.number / game.seats.length - 10) * 0.25;
  const perPoint = (0.5 + 10 / Math.max(1, life)) * nerve;
  const rate = chosen => {
    if (chosen.length === 0) return 0;
    const { damage, lost, killed } = clash(chosen, foes, life);
    if (damage >= life) return last ? 2000 : 1000 + killed - lost;
    const back = counter(new Set(chosen.filter(a => !a.awake).map(a => a.card.id)));
    const risk = back >= me.life ? (calm >= me.life ? 5 : 60) : (back - calm) * (0.3 + 10 / Math.max(1, me.life));
    return damage * perPoint + killed - lost - risk;
  };
  const climb = (chosen, step) => {
    let score = rate(chosen);
    for (;;) {
      let better = null;
      for (const next of step(chosen)) {
        const value = rate(next);
        if (value > score + 1e-9) {
          score = value;
          better = next;
        }
      }
      if (!better) return { chosen, score };
      chosen = better;
    }
  };
  const added = climb([], chosen => team.filter(a => !chosen.includes(a)).map(a => team.filter(b => b === a || chosen.includes(b))));
  const trimmed = climb(team, chosen => chosen.map(a => chosen.filter(b => b !== a)));
  const best = trimmed.score > added.score ? trimmed : added;
  return best.score > 0 ? { chosen: best.chosen.map(a => a.card), score: best.score } : { chosen: [], score: 0 };
}

/** Welche Kreaturen könnten `target` sinnvoll angreifen, und wie gut wäre das? */
function planAttack(game, botId, target) {
  const me = game.players[botId];
  const ready = me.battlefield
    .map(id => game.cards[id])
    .filter(card => {
      const def = defOf(game, card);
      return def.types.creature && !card.tapped && !card.faceDown && !hasKeyword(game, card, "defender") && !hasKeyword(game, card, "cant-attack") && attackNeedsMet(game, card, target) && !((card.counters?.vow ?? 0) > 0 && card.vowTo?.includes(target)) && !(card.sinceSeq > me.turnStartSeq && !hasKeyword(game, card, "haste"));
    });
  const { chosen, score } = weighAttack(game, botId, target, ready);
  return { target, chosen, score: score >= 1000 ? score : score + 0.5 * threatOf(game, target) - pressureOn(game, botId, target) };
}

function declareAttackers(game, botId) {
  const opponents = opponentsInOrder(game, botId);
  if (opponents.length === 0) return { type: "pass" };
  const plans = opponents.map(target => planAttack(game, botId, target));
  const best = plans.filter(plan => plan.chosen.length > 0).sort((a, b) => b.score - a.score)[0];
  // Lohnt sich nur noch ein Angriff auf jemanden, auf den gerade alle losgehen, bleiben die Kreaturen zum Verteidigen daheim
  const plan = best && (best.score > 0 || opponents.length === 1) ? best : { ...(best ?? plans[0]), chosen: [] };
  const { target } = plan;
  const chosen = [...plan.chosen];
  // Pflichtangreifer (Goad, „attacks each combat if able“) kommen immer mit
  for (const id of forcedAttackers(game, botId)) if (!chosen.some(card => card.id === id)) chosen.push(game.cards[id]);
  const wish = chosen.map(card => ({ id: card.id, target: [target, ...opponents].find(id => !attackProblem(game, botId, card, id, chosen.length)) ?? target }));
  const attack = legalAttack(game, botId, wish);
  return attack ? { type: "declareAttackers", attackers: attack } : { type: "pass" };
}

/** Zwei Blocker, die den Angreifer zusammen besiegen, ohne dass es sich für ihn lohnt. */
function pairAgainst(game, attacker, options, desperate) {
  const aPower = powerOf(game, attacker);
  const aToughness = toughnessOf(game, attacker) - attacker.damage;
  const deadly = hasKeyword(game, attacker, "deathtouch");
  const quick = hasKeyword(game, attacker, "first strike") || hasKeyword(game, attacker, "double strike");
  let best = null;
  for (let i = 0; i < options.length; i += 1) for (let j = i + 1; j < options.length; j += 1) {
    const pair = [options[i], options[j]];
    const kills = pair.some(card => hasKeyword(game, card, "deathtouch") && powerOf(game, card) > 0) || powerOf(game, pair[0]) + powerOf(game, pair[1]) >= aToughness;
    if (!kills && !(desperate && blockersNeeded(game, attacker) > 1)) continue;
    // Was geht verloren? Der Angreifer verteilt seinen Schaden auf beide
    const fragile = pair.filter(card => !hasKeyword(game, card, "indestructible")).map(card => ({ need: deadly ? 1 : toughnessOf(game, card) - card.damage, cost: worth(game, card.id) }));
    const both = fragile.length === 2 && fragile[0].need + fragile[1].need <= aPower;
    const loss = both ? fragile[0].cost + fragile[1].cost : Math.max(0, ...fragile.filter(item => item.need <= aPower).map(item => item.cost));
    if (quick && loss > 0 && !desperate) continue;
    const gain = (kills ? worth(game, attacker.id) : 0) - loss;
    if ((gain > 0 || desperate) && (!best || gain > best.gain)) best = { pair, gain };
  }
  return best?.pair ?? null;
}

function declareBlockers(game, botId) {
  const me = game.players[botId];
  const attackers = game.combat.attackers.filter(a => attackTargetOwner(game, a.target) === botId).map(a => game.cards[a.id]).filter(Boolean);
  const blockers = me.battlefield.map(id => game.cards[id]).filter(card => mayBlock(game, card));
  const used = new Set();
  const blocks = [];
  let incoming = attackers.reduce((sum, card) => sum + powerOf(game, card), 0);
  const order = [...attackers].sort((a, b) => powerOf(game, b) - powerOf(game, a));
  for (const attacker of order) {
    if (blockersNeeded(game, attacker) > 1) continue;
    const aPower = powerOf(game, attacker);
    const aToughness = toughnessOf(game, attacker);
    const options = blockers.filter(blocker => {
      if (used.has(blocker.id)) return false;
      return !cannotBlockReason(game, attacker, blocker);
    });
    const safeKill = options.filter(b => powerOf(game, b) >= aToughness && toughnessOf(game, b) > aPower);
    const trade = options.filter(b => powerOf(game, b) >= aToughness && value(viewOf(game, attacker)) >= value(viewOf(game, b)));
    const chump = [...options].sort((a, b) => value(viewOf(game, a)) - value(viewOf(game, b)));
    // Wer den Angriff unbeschadet übersteht, hält den Schaden auf
    const wall = hasKeyword(game, attacker, "deathtouch") ? [] : options.filter(b => toughnessOf(game, b) - b.damage > aPower);
    let pick = safeKill[0] ?? trade[0] ?? wall[0];
    if (!pick && me.life - incoming <= 3 && chump.length > 0) pick = chump[0];
    if (pick) {
      used.add(pick.id);
      blocks.push({ blocker: pick.id, attacker: attacker.id });
      incoming -= aPower;
    }
  }
  // Zu zweit blocken: große oder bedrohliche Angreifer erledigen, wenn dabei höchstens ein billigerer Blocker stirbt
  for (const attacker of order) {
    if (blocks.some(block => block.attacker === attacker.id) || blockersNeeded(game, attacker) > 2 || hasKeyword(game, attacker, "indestructible") || hasKeyword(game, attacker, "one-blocker")) continue;
    const pair = pairAgainst(game, attacker, blockers.filter(blocker => !used.has(blocker.id) && !cannotBlockReason(game, attacker, blocker)), me.life - incoming <= 5);
    if (!pair) continue;
    for (const blocker of pair) {
      used.add(blocker.id);
      blocks.push({ blocker: blocker.id, attacker: attacker.id });
    }
    incoming -= powerOf(game, attacker);
  }
  if (blocks.length === 1 && hasKeyword(game, game.cards[blocks[0].blocker], "no-block-alone")) blocks.pop();
  for (let must = missingBlock(game, botId, blocks); must; must = missingBlock(game, botId, blocks)) {
    if (blockExcused(game, blocks, must)) break;
    for (const blocker of must.blockers) blocks.push({ blocker, attacker: must.attacker });
  }
  return { type: "declareBlockers", blocks };
}

// ---------------------------------------------------------------------------
// Auswahlen
// ---------------------------------------------------------------------------

function handLands(game, botId) {
  return game.players[botId].hand.filter(id => defOf(game, game.cards[id]).types.land).length;
}

/** Schlechteste Karten zuerst (zum Abwerfen oder Unter-die-Bibliothek-Legen). */
function worstFirst(game, botId, ids) {
  const lands = handLands(game, botId);
  const score = id => {
    const def = defOf(game, game.cards[id]);
    return def.types.land ? (lands > 3 ? 100 : -100) : def.manaValue;
  };
  return [...ids].sort((a, b) => score(b) - score(a));
}

function pickChoice(game, botId) {
  const choice = game.choice;
  const options = choice.options;
  const step = choice.step ?? {};
  const clamp = ids => {
    const picked = ids.slice(0, choice.max);
    while (picked.length < choice.min) picked.push(options.find(id => !picked.includes(id)));
    return picked;
  };
  switch (step.type) {
    case "chooseType": {
      // der häufigste Kreaturentyp im eigenen Deck
      const counts = new Map();
      for (const card of Object.values(game.cards)) {
        if (card.owner !== botId) continue;
        const def = defOf(game, card);
        if (!def.types.creature) continue;
        for (const word of String(def.typeLine).split("—")[1]?.split(/\s+/).filter(Boolean) ?? []) counts.set(word, (counts.get(word) ?? 0) + 1);
      }
      const best = options.filter(id => counts.has(id.slice(5))).sort((a, b) => counts.get(b.slice(5)) - counts.get(a.slice(5)))[0];
      return [best ?? options[0]];
    }
    case "shock":
      return [game.players[botId].life > 8 ? "yes" : "no"];
    case "reveal":
      return [options[0]];
    case "trigger": {
      const item = step.item;
      const target = chooseTargets(game, botId, item.effects, [{ options }]);
      return [target?.[0] ?? options[0]];
    }
    case "discard":
      return clamp(worstFirst(game, botId, options));
    case "scry":
    case "surveil": {
      const lands = handLands(game, botId);
      const bad = options.filter(id => {
        const def = defOf(game, game.cards[id]);
        return def.types.land ? lands >= 3 : def.manaValue >= 6;
      });
      return bad.slice(0, choice.max);
    }
    case "gyReturn":
      return clamp([...options].sort((a, b) => defOf(game, game.cards[b]).manaValue - defOf(game, game.cards[a]).manaValue));
    case "bounceLand":
      return clamp([...options].sort((a, b) => Number(game.cards[b].tapped) - Number(game.cards[a].tapped)));
    case "search": {
      // möglichst ein Basic Land einer Farbe, die auf dem Feld noch fehlt
      const owned = new Set(game.players[botId].battlefield.map(id => defOf(game, game.cards[id]).mana?.flat()).flat().filter(Boolean));
      const missing = options.find(id => (defOf(game, game.cards[id]).mana?.flat() ?? []).some(color => !owned.has(color)));
      return clamp([missing ?? options[0]]);
    }
    default:
      return clamp(options);
  }
}

// ---------------------------------------------------------------------------
// Hauptphasen
// ---------------------------------------------------------------------------

const REACTIVE = effects => effects.some(effect => effect.type === "counterSpell");
const hasX = cost => /\{X\}/i.test(cost ?? "");
const isInstant = (game, card) => defOf(game, game.cards[card.id]).types.instant === true;

/** Hebt sich der Bot diesen Sofortzauber für später auf? (Removal ohne großes Ziel, Konter, Tricks, Schutz) */
function holds(game, botId, effects, targets) {
  if (REACTIVE(effects) || onlyTricks(effects)) return true;
  const index = removalIndex(effects);
  if (index === -1) return false;
  const aim = targets.find(id => game.cards[id]);
  return aim ? worth(game, aim) < BIG : game.players[targets[0]]?.life > 8;
}

/** Lohnt sich der Zauber jetzt? Gibt die fertige Aktion zurück oder `null`. */
function castPlan(game, botId, card, { now = false } = {}) {
  const def = defOf(game, game.cards[card.id]);
  const rules = def.rules?.spell;
  const x = hasX(def.manaCost) ? affordX(game, botId, card.id) : 0;
  if (hasX(def.manaCost) && x < 2) return null;
  const instant = isInstant(game, card);
  const plain = !def.types.instant && !def.types.sorcery;
  const gain = Math.max(4, (def.manaValue ?? 0) * 2 + x + (def.power ?? 0));
  const pay = payFor(game, botId, card.play.pays, gain);
  if (!pay) return null;
  const action = (effects, options, extra) => {
    if (REACTIVE(effects) && !now) return null;
    if (!plain && effects.length === 0) return null;
    const sweep = sweepGain(game, botId, effects, x);
    if (sweep !== null && sweep < WORTHY) return null;
    const targets = options.length > 0 ? chooseTargets(game, botId, effects, options, x) : [];
    if (!targets) return null;
    if (!plain && instant && !now && holds(game, botId, effects, targets)) return null;
    // Removal nicht an Kleinkram verschwenden
    const aim = removalIndex(effects) >= 0 ? targets.find(id => game.cards[id]) : undefined;
    if (!plain && aim && worth(game, aim) < 3.5) return null;
    return { type: "cast", id: card.id, ...extra, ...(x > 0 ? { x } : {}), ...(pay.length > 0 ? { pay } : {}), ...(targets.length > 0 ? { targets } : {}) };
  };
  const modes = card.play.modes;
  if (modes?.length) {
    const open = modes.map((mode, index) => ({ mode, index })).filter(({ mode, index }) => !mode.manual && rules.modes[index].effects.length > 0);
    const { min = 1 } = card.play.modeCount ?? {};
    if (min > 1) {
      // „Choose two“: nur Modi ohne Ziel, die etwas bringen
      const free = open.filter(({ mode, index }) => mode.targets.length === 0 && (sweepGain(game, botId, rules.modes[index].effects, x) ?? WORTHY) >= WORTHY);
      return free.length >= min ? { type: "cast", id: card.id, modes: free.slice(0, min).map(item => item.index), ...(pay.length > 0 ? { pay } : {}), ...(x > 0 ? { x } : {}) } : null;
    }
    for (const { mode, index } of open) {
      const found = action(rules.modes[index].effects, mode.targets, card.play.modeCount ? { modes: [index] } : { mode: index });
      if (found) return found;
    }
    return null;
  }
  if (card.play.manual) return null;
  if (def.rules?.aura) {
    const attach = def.rules.attach;
    const intent = attach && (attach.p < 0 || attach.th < 0 || (attach.grants ?? []).some(word => /^cant-/.test(word))) ? "hostile" : "friendly";
    const target = pickTarget(game, botId, card.play.targets?.[0]?.options ?? [], intent);
    return target ? { type: "cast", id: card.id, ...(pay.length > 0 ? { pay } : {}), targets: [target] } : null;
  }
  return action(rules?.effects ?? [], card.play.targets ?? [], {});
}

/** Mana, das der Bot für aufgehobene Sofortzauber offen lässt (erst, wenn er genug Länder hat). */
function reserved(game, botId, me) {
  const mana = manaSources(game, botId).length;
  if (mana < 6) return { mana, keep: 0 };
  const costs = me.hand.filter(card => isInstant(game, card)).filter(card => {
    const spell = defOf(game, game.cards[card.id]).rules?.spell;
    const effects = spell ? [...spell.effects, ...(spell.modes ?? []).flatMap(mode => mode.effects)] : [];
    return REACTIVE(effects) || removalIndex(effects) >= 0;
  }).map(card => defOf(game, game.cards[card.id]).manaValue ?? 0).filter(cost => cost > 0 && cost <= 4);
  return { mana, keep: costs.length > 0 ? Math.min(...costs) : 0 };
}

function mainPhaseAction(game, botId, skip) {
  const me = ownView(game, botId);

  // 1. Land legen
  const land = me.hand.find(card => card.play?.kind === "land" && card.play.ok && !skip.has(card.id));
  if (land) return { type: "playLand", id: land.id };
  // Rückseite als Land, wenn die Vorderseite gerade zu teuer ist
  const back = me.hand.find(card => !skip.has(card.id) && !card.play?.ok && card.faces?.some(face => face.play?.kind === "land" && face.play.ok));
  if (back) return { type: "playLand", id: back.faces.find(face => face.play?.kind === "land").id };

  // 2. Zauber: teuerste bezahlbare zuerst; etwas Mana bleibt für Antworten offen, wenn es noch Günstigeres zu tun gibt
  const castable = [...me.hand, ...me.command]
    .filter(card => card.play?.kind === "spell" && card.play.ok && !skip.has(card.id))
    .sort((a, b) => value(b) - value(a));
  const { mana, keep } = reserved(game, botId, me);
  for (const card of castable) {
    const price = card.manaValue ?? 0;
    if (keep > 0 && mana - price < keep && price <= 4 && !card.cmd) continue;
    const plan = castPlan(game, botId, card);
    if (plan) return plan;
  }

  // 3. Fähigkeiten mit sinnvollem Ziel
  return abilityAction(game, botId, me, skip) ?? { type: "pass" };
}

function abilityAction(game, botId, me, skip) {
  for (const card of me.battlefield) {
    if (skip.has(card.id)) continue;
    for (const ability of card.abilities ?? []) {
      if (!ability.ok || ability.manual) continue;
      const rules = abilitiesOf(game, game.cards[card.id])[ability.index];
      if (!rules || rules.cost.sacrifice || rules.cost.bounceSelf || REACTIVE(rules.effects) || onlyTricks(rules.effects)) continue;
      if (rules.cost.extra && ability.pays.some(need => !["life", "tap", "energy", "removeCounter"].includes(need.kind))) continue;
      const loyal = rules.cost.loyaltyX ? Math.max(0, (card.counters?.loyalty ?? 0) - 1) : 0; // „−X“: Der Planeswalker soll bleiben
      const x = hasX(rules.cost.mana) ? affordX(game, botId, card.id, ability.index) : loyal;
      if ((hasX(rules.cost.mana) && x < 2) || (rules.cost.loyaltyX && x < 1)) continue;
      const pay = payFor(game, botId, ability.pays, 4);
      if (!pay) continue;
      if (rules.effects.some(effect => effect.type === "attach") && card.attachedTo && game.cards[card.attachedTo]?.owner === botId) continue;
      const sweep = sweepGain(game, botId, rules.effects, x);
      if (sweep !== null && sweep < WORTHY) continue;
      let targets = [];
      if (ability.targets.length > 0) {
        targets = chooseTargets(game, botId, rules.effects, ability.targets, x);
        if (!targets) continue;
      }
      return { type: "activate", id: card.id, index: ability.index, ...(x > 0 ? { x } : {}), ...(pay.length > 0 ? { pay } : {}), ...(targets.length ? { targets } : {}) };
    }
  }
  return null;
}

/** Sofortzauber auf der Hand (und im Modus mit Ziel), die gerade gehen: [{ card, effects, options, extra }]. */
function instants(game, me, skip) {
  return me.hand.filter(card => card.play?.kind === "spell" && card.play.ok && !card.play.manual && !skip.has(card.id) && !hasX(card.manaCost)).flatMap(card => {
    const spell = defOf(game, game.cards[card.id]).rules?.spell;
    if (!spell) return [];
    if (!card.play.modes) return [{ card, effects: spell.effects, options: card.play.targets ?? [], extra: {} }];
    if ((card.play.modeCount?.min ?? 1) > 1) return [];
    return card.play.modes.flatMap((mode, index) => (mode.manual ? [] : [{ card, effects: spell.modes[index].effects, options: mode.targets, extra: card.play.modeCount ? { modes: [index] } : { mode: index } }]));
  });
}
const castNow = (game, botId, { card, extra }, targets) => {
  const pay = payFor(game, botId, card.play.pays, 6);
  return pay ? { type: "cast", id: card.id, ...extra, ...(pay.length > 0 ? { pay } : {}), ...(targets.length > 0 ? { targets } : {}) } : null;
};

/** Wie schlimm ist das oberste Objekt auf dem Stapel für den Bot? */
function menace(game, botId, item) {
  const card = item.cardId ? game.cards[item.cardId] : null;
  const def = card ? defOf(game, card) : null;
  const spell = def?.rules?.spell;
  const effects = item.effects ?? (Number.isInteger(item.mode) ? spell?.modes?.[item.mode]?.effects : spell?.effects) ?? [];
  const mine = (item.targets ?? []).filter(id => game.cards[id]?.owner === botId);
  const harm = intentOf(effects, 0) === "hostile" ? mine.reduce((sum, id) => sum + worth(game, id), 0) : 0;
  const face = effects.reduce((sum, effect) => sum + (effect.type === "damage" && typeof effect.n === "number" && (item.targets ?? []).includes(botId) ? effect.n : 0), 0);
  const swept = Math.max(0, -(sweepGain(game, botId, effects, item.x ?? 0) ?? 0));
  const deadly = face >= game.players[botId].life ? 50 : face;
  if (!def) return harm + swept + deadly;
  const body = (def.manaValue ?? 0) * 1.5 + (def.power ?? 0) + (def.types.planeswalker ? 3 : 0) + (card.cmd ? 3 : 0) + (item.x ?? 0);
  return Math.max(body, harm + swept + deadly);
}

function respondAction(game, botId, skip) {
  const top = game.stack.at(-1);
  if (!top || top.controller === botId) return { type: "pass" };
  const me = ownView(game, botId);
  const options = instants(game, me, skip);
  const danger = menace(game, botId, top);
  if (danger >= WORTHY) {
    for (const entry of options) if (REACTIVE(entry.effects) && entry.options[0]?.options.includes(top.sid)) {
      const plan = castNow(game, botId, entry, [top.sid]);
      if (plan) return plan;
    }
  }
  // Schutzzauber, wenn etwas Wertvolles anvisiert oder abgeräumt wird
  const card = top.cardId ? game.cards[top.cardId] : null;
  const spell = card ? defOf(game, card).rules?.spell : null;
  const effects = top.effects ?? (Number.isInteger(top.mode) ? spell?.modes?.[top.mode]?.effects : spell?.effects) ?? [];
  const aimed = intentOf(effects, 0) === "hostile" ? (top.targets ?? []).filter(id => game.cards[id]?.owner === botId && worth(game, id) >= WORTHY) : [];
  const wiped = (sweepGain(game, botId, effects, top.x ?? 0) ?? 0) < -WORTHY;
  if (aimed.length > 0 || wiped) {
    for (const entry of options) {
      if (!shields(entry.effects)) continue;
      const targeted = entry.options.length > 0;
      if (targeted && (aimed.length === 0 || entry.options.length > 1 || !entry.options[0].options.includes(aimed[0]))) continue;
      if (wiped && !entry.effects.some(effect => (effect.kws ?? []).includes("indestructible"))) continue;
      const plan = castNow(game, botId, entry, targeted ? [aimed[0]] : []);
      if (plan) return plan;
    }
  }
  return { type: "pass" };
}

/** Kampfschaden steht bevor: Removal auf gefährliche Angreifer, Tricks für die eigenen Kreaturen, Nebel gegen den tödlichen Angriff. */
function combatInstant(game, botId, options) {
  const { attackers, blocks } = game.combat;
  const mine = game.turn.active === botId;
  const coming = attackers.filter(entry => attackTargetOwner(game, entry.target) === botId && !blocks.some(block => block.attacker === entry.id) && game.cards[entry.id]);
  const incoming = coming.reduce((sum, entry) => sum + powerOf(game, game.cards[entry.id]), 0);
  const doomed = !mine && incoming >= game.players[botId].life;
  if (doomed) {
    const fog = options.find(entry => entry.effects.some(effect => effect.type === "fog"));
    const plan = fog && castNow(game, botId, fog, []);
    if (plan) return plan;
  }
  if (!mine) {
    const foes = coming.map(entry => entry.id).filter(id => doomed || powerOf(game, game.cards[id]) >= 4 || worth(game, id) >= WORTHY);
    for (const entry of options) {
      if (removalIndex(entry.effects) < 0 || entry.options.length === 0) continue;
      const targets = chooseTargets(game, botId, entry.effects, entry.options.map((spec, i) => (i === 0 ? { ...spec, options: spec.options.filter(id => foes.includes(id)) } : spec)));
      const damage = entry.effects.find(effect => effect.type === "damage" && effect.to?.k === "target")?.n;
      if (!targets || (damage !== undefined && !(toughnessOf(game, game.cards[targets[0]]) - game.cards[targets[0]].damage <= damage))) continue;
      const plan = castNow(game, botId, entry, targets);
      if (plan) return plan;
    }
  }
  for (const entry of options) {
    const pump = entry.effects.find(effect => effect.type === "pump" && effect.t === 0 && effect.p >= 0 && effect.th >= 0);
    if (!pump || entry.options.length !== 1) continue;
    const helps = id => {
      const card = game.cards[id];
      if (!card || card.owner !== botId) return false;
      const attack = attackers.find(item => item.id === id);
      const rivals = blocks.filter(block => (attack ? block.attacker === id : block.blocker === id)).map(block => game.cards[attack ? block.blocker : block.attacker]).filter(Boolean);
      if (rivals.length === 0) return Boolean(attack) && (pump.p >= 4 || powerOf(game, card) + pump.p >= (game.players[attackTargetOwner(game, attack.target)]?.life ?? 99));
      const hit = rivals.reduce((sum, rival) => sum + powerOf(game, rival), 0);
      const saves = hit >= toughnessOf(game, card) && hit < toughnessOf(game, card) + pump.th;
      const kills = rivals.some(rival => powerOf(game, card) < toughnessOf(game, rival) && powerOf(game, card) + pump.p >= toughnessOf(game, rival) && worth(game, rival.id) >= 5);
      return saves || (kills && hit < toughnessOf(game, card) + pump.th);
    };
    const target = entry.options[0].options.filter(helps).sort((a, b) => worth(game, b) - worth(game, a))[0];
    const plan = target && castNow(game, botId, entry, [target]);
    if (plan) return plan;
  }
  return null;
}

/** Zauber im Zug eines anderen ohne Stapel: im Kampf und am Zugende, bevor das eigene Mana ohnehin wieder frisch ist. */
function windowAction(game, botId, skip) {
  const me = ownView(game, botId);
  const options = instants(game, me, skip);
  if (game.turn.phase === "damage" && game.combat) return combatInstant(game, botId, options) ?? { type: "pass" };
  if (game.turn.active === botId || game.turn.phase !== "end") return { type: "pass" };
  const next = opponentsInOrder(game, game.turn.active)[0] === botId;
  for (const entry of options) {
    if (REACTIVE(entry.effects) || onlyTricks(entry.effects) || entry.effects.length === 0) continue;
    const removal = removalIndex(entry.effects) >= 0;
    if (!removal && !next) continue;
    const sweep = sweepGain(game, botId, entry.effects);
    if (sweep !== null && sweep < WORTHY) continue;
    const targets = entry.options.length > 0 ? chooseTargets(game, botId, entry.effects, entry.options) : [];
    if (!targets) continue;
    const aim = targets.find(id => game.cards[id]);
    if (removal && (aim ? worth(game, aim) < (next ? WORTHY : BIG) : !next)) continue;
    const plan = castNow(game, botId, entry, targets);
    if (plan) return plan;
  }
  return { type: "pass" };
}

/** Der Bot, der gerade handeln muss (beim Mulligan entscheiden alle gleichzeitig), sonst `null`. */
export function botToAct(game) {
  if (game.phase === "ended") return null;
  if (game.phase === "mulligan") return game.seats.find(id => isBotId(id) && !game.players[id].kept && !game.players[id].eliminated) ?? null;
  const who = waitingPlayer(game);
  return who && isBotId(who) ? who : null;
}

const NOTHING = new Set();
/** Nächste Aktion des Bots oder `null`, wenn er nicht an der Reihe ist. `skip`: Karten, deren Aktion gerade abgelehnt wurde. */
export const nextBotAction = (game, botId, skip = NOTHING) => reading(() => decide(game, botId, skip), true);

/**
 * Lässt den Bot einmal handeln. Lehnt das Spiel seine Aktion ab, versucht er es ohne diese Karte noch einmal, zuletzt passt er.
 * `attempt(action)` führt aus und liefert, ob es ging (bei Misserfolg muss das Spiel unverändert sein).
 */
export function actAsBot(game, botId, attempt, first = nextBotAction(game(), botId)) {
  const skip = new Set();
  let action = first;
  for (let tries = 0; tries < 4 && action; tries += 1) {
    if (attempt(action)) return action;
    if (action.type === "declareAttackers" && action.attackers.length > 1) {
      action = { ...action, attackers: action.attackers.slice(0, Math.floor(action.attackers.length / 2)) }; // z. B. Angriffssteuer: so viele, wie bezahlbar sind
      continue;
    }
    if (action.type === "declareBlockers" && action.blocks.length > 1) {
      action = { ...action, blocks: action.blocks.slice(0, 1) };
      continue;
    }
    if (!["cast", "activate", "playLand"].includes(action.type)) break;
    skip.add(String(action.id).split("#")[0]);
    action = nextBotAction(game(), botId, skip);
  }
  const last = game().combat?.phaseWaiting && game().stack.length === 0 ? { type: "declareBlockers", blocks: [] } : { type: "pass" };
  return attempt(last) ? last : null;
}

function decide(game, botId, skip) {
  const me = game.players[botId];
  if (!me || me.eliminated || game.phase === "ended") return null;
  if (botToAct(game) !== botId && waitingPlayer(game) !== botId) return null;

  if (game.phase === "mulligan") return mulliganDecision(game, botId);
  if (game.choice) return { type: "choose", ids: pickChoice(game, botId) };
  if (game.manual) return { type: "manualDone" };
  if (game.pendingDiscard) {
    return { type: "discard", ids: worstFirst(game, botId, me.hand).slice(0, game.pendingDiscard.count) };
  }
  if (me.prompts.length > 0) return { type: "commanderZone", id: me.prompts[0].id, yes: true };
  if (game.stack.length > 0) return respondAction(game, botId, skip);
  if (game.combat?.phaseWaiting) return declareBlockers(game, botId);
  if (game.turn.active !== botId) return windowAction(game, botId, skip);

  switch (game.turn.phase) {
    case "draw":
      return game.turn.drawBlocked || game.turn.drawn ? { type: "pass" } : { type: "drawStep" };
    case "main1":
    case "main2":
      return mainPhaseAction(game, botId, skip);
    case "attackers":
      return declareAttackers(game, botId);
    case "damage":
      return windowAction(game, botId, skip);
    default:
      return { type: "pass" };
  }
}
