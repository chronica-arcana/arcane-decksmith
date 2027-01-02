/**
 * „Karte spielt falsch“: Meldung mit der Spielsituation. Gespeichert wird nur, was die meldende Person selbst sieht;
 * Namen werden durch „Ich“, „Gegner 1“, „Bot 1“ … ersetzt.
 */
export const REPORT_NOTE_MAX = 500;
export const REPORTS_MAX = 300;
export const REPORTS_PER_DAY = 30;
const LOG_LINES = 15;

const oneCard = card => {
  if (card.faceDown && !card.name) return "verdeckte Karte";
  const marks = Object.entries(card.counters ?? {}).filter(([, n]) => n).map(([kind, n]) => `${n}× ${kind}`);
  const details = [
    card.power !== undefined && card.power !== null ? `${card.power}/${card.toughness}` : "",
    card.tapped ? "getappt" : "",
    card.token ? "Spielstein" : "",
    card.cmd ? "Kommandant" : "",
    card.damage ? `${card.damage} Schaden` : "",
    card.attachedName ? `an ${card.attachedName}` : "",
    ...marks
  ].filter(Boolean);
  return `${card.name ?? "?"}${details.length ? ` (${details.join(", ")})` : ""}`;
};
const list = cards => (cards.length ? cards.map(oneCard).join("; ") : "–");

/** Beschreibt die Situation aus Sicht der meldenden Person als Text (`view` = gameView dieser Person). */
export function describeSituation(view, isBot = () => false) {
  const labels = new Map();
  let foes = 0;
  let bots = 0;
  for (const player of view.players) labels.set(player.userId, player.userId === view.you ? "Ich" : isBot(player.userId) ? `Bot ${(bots += 1)}` : `Gegner ${(foes += 1)}`);
  // Längere Namen zuerst, damit „Bot 1“ nicht in „Bot 10“ greift
  const names = [...view.players].filter(player => player.name).sort((a, b) => b.name.length - a.name.length);
  const anonymous = line => names.reduce((out, player) => out.split(player.name).join(labels.get(player.userId)), line);
  const cards = new Map(view.players.flatMap(player => [...player.battlefield, ...player.graveyard, ...player.exile, ...player.command]).map(card => [card.id, card.name ?? "verdeckte Karte"]));
  for (const item of view.stack) cards.set(item.sid, item.card?.name ?? item.sourceName);
  const nameOf = id => labels.get(id) ?? cards.get(id) ?? "?";
  const lines = [`Zug ${view.turn.number}, ${nameOf(view.turn.active)} am Zug, Phase ${view.turn.phase}, Priorität: ${view.priority ? nameOf(view.priority) : "–"}`];
  for (const item of view.stack) {
    lines.push(`Stapel: ${item.card?.name ?? item.sourceName ?? "Effekt"} von ${nameOf(item.controller)}${item.targets?.length ? ` → ${item.targets.map(nameOf).join(", ")}` : ""}`);
  }
  for (const entry of view.combat?.attackers ?? []) {
    const blockers = view.combat.blocks.filter(block => block.attacker === entry.id).map(block => nameOf(block.blocker));
    lines.push(`Angriff: ${nameOf(entry.id)} → ${nameOf(entry.target)}${blockers.length ? `, geblockt von ${blockers.join(", ")}` : ""}`);
  }
  for (const player of view.players) {
    lines.push(`${labels.get(player.userId)}: ${player.life} Leben, ${player.counts.hand} Handkarten${player.eliminated ? `, ausgeschieden (${player.eliminated})` : ""}`);
    lines.push(`  Schlachtfeld: ${list(player.battlefield)}`);
    if (player.graveyard.length) lines.push(`  Friedhof: ${player.graveyard.map(card => card.name).join("; ")}`);
    if (player.command.length) lines.push(`  Kommandozone: ${list(player.command)}`);
    if (player.userId === view.you) lines.push(`  Hand: ${list(player.hand)}`);
  }
  lines.push("Verlauf:", ...view.log.slice(-LOG_LINES).map(entry => `  ${anonymous(typeof entry === "string" ? entry : entry.text ?? "")}`));
  return lines.join("\n").slice(0, 12_000);
}

/** Findet die gemeldete Karte in der Sicht der meldenden Person; fremde verdeckte Karten haben dort keinen Namen. */
export function reportedCard(view, cardId) {
  for (const player of view.players) {
    for (const zone of ["hand", "battlefield", "graveyard", "exile", "command"]) {
      const card = player[zone].find(entry => entry.id === cardId);
      if (card?.name) return card.name;
    }
  }
  return view.stack.find(item => item.card?.id === cardId)?.card?.name ?? null;
}

/** Fügt eine Meldung an (neueste zuerst) oder nennt den Grund, warum nicht. */
export function addReport(reports, entry) {
  const today = reports.filter(item => item.by === entry.by && entry.at - item.at < 24 * 3600_000);
  if (today.length >= REPORTS_PER_DAY) return { ok: false, error: "Du hast heute schon sehr viele Karten gemeldet. Bitte morgen weitermachen." };
  return { ok: true, reports: [entry, ...reports] };
}

/** Über der Obergrenze fallen zuerst die ältesten erledigten Meldungen weg, dann die ältesten offenen (`reports`: neueste zuerst). */
export function trimReports(reports, max = REPORTS_MAX) {
  const extra = Math.max(0, reports.length - max);
  const oldest = [...reports].reverse();
  const dropped = [...oldest.filter(entry => entry.done), ...oldest.filter(entry => !entry.done)].slice(0, extra);
  return { dropped, kept: reports.filter(entry => !dropped.includes(entry)) };
}

/** Kennungen und Regeltext der gemeldeten Karte; Spielsteine haben keine Scryfall-ID. */
export function reportDetails(game, room, cardId) {
  const [owner, id] = String(game.cards[cardId]?.def ?? "").split(":");
  const deck = room?.players?.[owner]?.deck;
  const card = [...(deck?.commanders ?? []), ...(deck?.main ?? [])].find(entry => entry.id === id);
  const format = room?.format ?? game.format ?? null;
  return card ? { scryfallId: id, oracleId: card.oracleId ?? null, typeLine: card.typeLine ?? "", oracleText: card.oracleText ?? "", format } : { token: Boolean(game.cards[cardId]?.token), format };
}

/** Im Codeblock lösen @-Namen, #-Verweise und Markdown nichts aus. */
const block = text => `~~~text\n${String(text).replace(/~{3,}/g, "~~")}\n~~~`;

/** Titel und Text des GitHub-Issues zu einer Meldung (ohne Konto und ohne Spielernamen). */
export function issueOf(entry) {
  const info = entry.details ?? {};
  const uuid = /^[0-9a-f-]{36}$/i;
  const facts = [
    `**Karte:** \`${entry.card.replace(/`/g, "'")}\`${info.token ? " (Spielstein)" : ""}`,
    uuid.test(info.scryfallId ?? "") ? `**Scryfall-ID:** [\`${info.scryfallId}\`](https://api.scryfall.com/cards/${info.scryfallId}?format=text)` : "",
    uuid.test(info.oracleId ?? "") ? `**Oracle-ID:** \`${info.oracleId}\`` : "",
    info.format ? `**Format:** ${info.format}` : "",
    `**Gemeldet am:** ${new Date(entry.at).toISOString()}`,
    `**Meldungs-ID:** \`${entry.id}\``
  ].filter(Boolean).map(line => `- ${line}`);
  const rules = [info.typeLine, info.oracleText].filter(Boolean).join("\n");
  return {
    title: `Karte spielt falsch: ${entry.card}`.slice(0, 200),
    labels: ["karte-spielt-falsch"],
    body: [
      facts.join("\n"),
      "### Fehlermeldung",
      entry.note ? block(entry.note) : "_Kein Hinweis angegeben._",
      ...(rules ? ["### Kartentext", block(rules)] : []),
      "### Spielsituation",
      block(entry.situation),
      "_Automatisch aus dem Spiel angelegt. Wird das Issue geschlossen, gilt die Meldung im Spiel als erledigt._"
    ].join("\n\n")
  };
}

/** Kontokennungen der Betreiber (`OWNER_USER_IDS`, kommagetrennt): Sie sehen alle Meldungen, alle anderen nur die eigenen. */
export const isOwner = (env, userId) => String(env?.OWNER_USER_IDS ?? "").split(",").map(id => id.trim()).filter(Boolean).includes(userId);
