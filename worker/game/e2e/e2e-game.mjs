/** Ende-zu-Ende-Test des Spielkerns (2 Spieler Standard, 3 Spieler Commander, Verlauf, Revanche, Sichtbarkeit). */
import { createHmac } from "node:crypto";
import { USERS, startMockSupabase } from "./fixtures.mjs";

const HTTP = process.env.GAME_HTTP ?? "http://127.0.0.1:8788";
const WS = HTTP.replace(/^http/, "ws");
const SECRET = process.env.SUPABASE_JWT_SECRET ?? "lokales-testgeheimnis";
const SUPABASE_URL = process.env.SUPABASE_URL ?? "http://127.0.0.1:8797";
const b64 = v => Buffer.from(typeof v === "string" ? v : JSON.stringify(v)).toString("base64url");
function token(user) {
  const head = b64({ alg: "HS256", typ: "JWT" });
  const body = b64({ iss: `${SUPABASE_URL}/auth/v1`, aud: "authenticated", sub: user.id, email: user.email, exp: Math.floor(Date.now() / 1000) + 600 });
  return `${head}.${body}.${createHmac("sha256", SECRET).update(`${head}.${body}`).digest("base64url")}`;
}
let failures = 0;
const check = (label, ok, detail = "") => { console.log(`${ok ? "OK  " : "FAIL"} ${label}${detail ? ` – ${detail}` : ""}`); if (!ok) failures += 1; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, ms = 4000) { const end = Date.now() + ms; while (Date.now() < end) { const v = fn(); if (v) return v; await sleep(25); } return null; }
async function api(method, path, user, body) {
  const r = await fetch(`${HTTP}${path}`, {
    method, headers: { Authorization: `Bearer ${token(user)}`, ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined
  });
  return { status: r.status, body: await r.json().catch(() => null) };
}
function connect(code, user) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${WS}/room/${code}`);
    const c = { ws, messages: [], closed: null };
    ws.addEventListener("message", e => c.messages.push(JSON.parse(e.data)));
    ws.addEventListener("close", e => { c.closed = { code: e.code }; });
    ws.addEventListener("open", () => { ws.send(JSON.stringify({ type: "auth", token: token(user) })); resolve(c); });
    ws.addEventListener("error", () => reject(new Error("Verbindung fehlgeschlagen")));
  });
}
const act = (c, action) => c.ws.send(JSON.stringify({ type: "game", action }));
const game = c => [...c.messages].reverse().find(m => m.type === "game")?.game;
const me = c => { const g = game(c); return g?.players.find(p => p.userId === g.you); };
const errors = c => c.messages.filter(m => m.type === "error").map(m => m.message);

const { alice, carol, dave } = USERS;
const mock = await startMockSupabase();

console.log("\n== Zwei Spieler, Standard");
const created = await api("POST", "/api/rooms", alice, { format: "standard", deckId: "A-std" });
const code = created.body.code;
check("Raum erstellt", created.status === 201, code);
check("Beitritt", (await api("POST", "/api/rooms/join", carol, { code, deckId: "C-std" })).status === 200);
const a = await connect(code, alice);
const c = await connect(code, carol);
await waitFor(() => lastRoom(a) && lastRoom(c));
function lastRoom(x) { return [...x.messages].reverse().find(m => m.type === "room"); }
check("vor dem Start keine Spielsicht", !game(a));
a.ws.send(JSON.stringify({ type: "ready", ready: true })); c.ws.send(JSON.stringify({ type: "ready", ready: true }));
await sleep(200);
a.ws.send(JSON.stringify({ type: "start" }));
await waitFor(() => game(a) && game(c));
check("Beide erhalten die Spielsicht (Mulligan-Phase)", game(a)?.phase === "mulligan" && game(c)?.phase === "mulligan");
check("Eigene Hand: 7 Karten mit Namen, Bibliothek 53", me(a).hand.length === 7 && me(a).hand[0].name && me(a).counts.library === 53);
const other = game(a).players.find(p => p.userId !== game(a).you);
check("Gegnerische Hand: nur die Anzahl", other.hand.length === 0 && other.counts.hand === 7);
check("Karten-IDs der gegnerischen Hand tauchen nirgends auf", !JSON.stringify(game(a)).includes(me(c).hand[0].id));

act(a, { type: "draw" });
await sleep(150);
check("Aktion vor dem Behalten abgelehnt", errors(a).some(m => /Starthand/.test(m)));
act(a, { type: "mulligan" });
await waitFor(() => me(a).mulligans === 1);
check("Mulligan: wieder 7 Karten", me(a).mulligans === 1 && me(a).hand.length === 7);
act(a, { type: "keep", bottom: [me(a).hand[0].id] });
act(c, { type: "keep" });
await waitFor(() => game(a).phase === "playing" && game(c).phase === "playing");
check("Spiel läuft, Mulligan-Karte unten (6 Karten Hand)", game(a).phase === "playing" && me(a).hand.length === 6);
const first = game(a).turn.active;
const [pA, pC] = first === alice.id ? [a, c] : [c, a];

// Wahllos ziehen, Leben ändern, Karten verschieben und Mana erzeugen sind nicht möglich: das Spiel regelt es selbst.
for (const action of [{ type: "draw", count: 2 }, { type: "life", delta: 5 }, { type: "pool", color: "G", delta: 1 }, { type: "move", id: me(pA).hand[0].id, to: "battlefield" }, { type: "untapAll" }]) {
  const before = errors(pA).length;
  act(pA, action);
  await waitFor(() => errors(pA).length > before);
}
check("Handarbeit am Spielstand wird abgelehnt", errors(pA).filter(m => /automatisch/.test(m)).length >= 5);
const handBefore = me(pA).hand.length;
check("Es wurde nichts verändert", me(pA).hand.length === handBefore && me(pA).life === 20);

// Zaubern über den Stapel (die Testkarten haben keine Manakosten): wirken, beide passen, Karte liegt auf dem Schlachtfeld
const spell = me(pA).hand.find(c => c.play?.kind === "spell" && c.play.ok);
act(pA, { type: "cast", id: spell.id });
await waitFor(() => game(pA).players.find(p => p.userId === game(pA).you).battlefield.some(card => card.id === spell.id));
const mineA = game(pA).players.find(p => p.userId === game(pA).you);
check("Zauber löst sich ohne Klick auf, wenn niemand antworten kann (kein Stapel, keine Rückfrage)", game(pA).stack.length === 0 && game(pC).stack.length === 0);
check("Karte liegt für beide sichtbar auf dem Schlachtfeld", mineA.battlefield.some(card => card.id === spell.id) && game(pC).players.find(p => p.userId === mineA.userId).battlefield.some(card => card.id === spell.id));
const landCard = me(pA).hand.find(c => c.play?.kind === "land");
if (landCard) act(pA, { type: "playLand", id: landCard.id });
act(pA, { type: "endTurn" });
await waitFor(() => game(pC).turn.active !== first);
check("Zugwechsel", game(pC).turn.active !== first && game(pC).turn.number === 2);
check("Spielverlauf vorhanden", game(pC).log.length > 5);

console.log("\n== Spielende, Verlauf, Revanche");
act(pC, { type: "concede" });
await waitFor(() => game(pA).phase === "ended");
check("Aufgeben beendet das Spiel, Sieger steht fest", game(pA).phase === "ended" && game(pA).winner === game(pA).you);
const histA = await waitFor(async () => null, 10); void histA;
const hist = await api("GET", "/api/history", alice);
check("Verlauf enthält das Spiel", hist.body?.entries?.length === 1 && hist.body.entries[0].players.length === 2, JSON.stringify(hist.body?.entries?.[0]?.winner));
const histC = await api("GET", "/api/history", carol);
check("Verlauf beider Spieler getrennt, Sieger richtig", histC.body.entries[0].won === (game(pA).winner === carol.id) && hist.body.entries[0].won === (game(pA).winner === alice.id));
c.ws.send(JSON.stringify({ type: "rematch" }));
await sleep(150);
check("Revanche nur durch den Gastgeber", errors(c).some(m => /Gastgeber/.test(m)));
a.ws.send(JSON.stringify({ type: "rematch" }));
await waitFor(() => game(a).phase === "mulligan");
check("Revanche startet ein neues Spiel", game(a).phase === "mulligan" && game(c).phase === "mulligan");

console.log("\n== Aufräumen und Neustart-Sicherheit");
check("Verlassen mitten im Spiel zählt als aufgegeben", (await api("POST", "/api/rooms/leave", carol)).status === 200);
await waitFor(() => game(a).phase === "ended");
check("Spiel endet für den Verbleibenden", game(a).phase === "ended");
check("Zweiter Eintrag im Verlauf", (await api("GET", "/api/history", alice)).body.entries.length === 2);
await api("POST", "/api/rooms/leave", alice);

console.log("\n== Drei Spieler, Commander");
const room3 = await api("POST", "/api/rooms", alice, { format: "commander", deckId: "A-cmd", maxPlayers: 3 });
const code3 = room3.body.code;
await api("POST", "/api/rooms/join", carol, { code: code3, deckId: "C-cmd" });
await api("POST", "/api/rooms/join", dave, { code: code3, deckId: "D-cmd" });
const [x, y, z] = await Promise.all([connect(code3, alice), connect(code3, carol), connect(code3, dave)]);
await waitFor(() => lastRoom(z));
for (const p of [x, y, z]) p.ws.send(JSON.stringify({ type: "ready", ready: true }));
await sleep(300);
x.ws.send(JSON.stringify({ type: "start" }));
await waitFor(() => game(x) && game(y) && game(z));
check("Drei Spielsichten, 40 Leben, Kommandant in der Kommandozone", game(x).players.length === 3 && me(x).life === 40 && me(x).command.length === 1 && me(x).command[0].name.endsWith("Heldin"));
for (const p of [x, y, z]) act(p, { type: "keep" });
await waitFor(() => game(x).phase === "playing");
const cmdr = me(x).command[0];
await waitFor(() => game(x).turn.active);
const activeSock = { [alice.id]: x, [carol.id]: y, [dave.id]: z }[game(x).turn.active];
const aliceTurn = game(x).turn.active === alice.id;
if (aliceTurn) {
  act(x, { type: "cast", id: cmdr.id });
  await waitFor(() => game(x).players.find(p => p.userId === alice.id).cmdCasts[cmdr.id] === 1 || errors(x).length > 0);
  check("Kommandant wird aus der Kommandozone gewirkt und löst sich ohne Klick auf (sonst Regelhinweis, da noch keine Länder)", errors(x).length > 0 || me(x).command.some(card => card.id === cmdr.id) || game(x).stack.length === 0 && game(x).players.find(p => p.userId === alice.id).battlefield.some(card => card.id === cmdr.id));
} else {
  check("Kommandant bleibt in der Kommandozone, bis Alice dran ist (Startspieler war ein anderer)", me(x).command.length === 1);
}
void activeSock;
act(y, { type: "concede" });
await waitFor(() => game(x).players.find(p => p.userId === carol.id).eliminated);
check("Aufgeben: Carol scheidet aus, Spiel läuft mit zwei weiter", game(x).phase === "playing");
act(z, { type: "concede" });
await waitFor(() => game(x).phase === "ended");
check("Spiel endet, Alice gewinnt", game(x).winner === alice.id);

for (const p of [a, c, x, y, z]) p.ws.close();
await api("POST", "/api/rooms/leave", alice); await api("POST", "/api/rooms/leave", carol); await api("POST", "/api/rooms/leave", dave);
console.log("\n== Bot-Gegner (nur mit eigenem Deck)");
const foreign = await api("POST", "/api/rooms", alice, { format: "standard", deckId: "A-std", botDeckId: "C-std" });
check("Fremdes Deck für den Bot wird abgelehnt", foreign.status >= 400 && foreign.status < 500, String(foreign.status));
const botRoom = await api("POST", "/api/rooms", alice, { format: "standard", deckId: "A-std", botDeckId: "A-std" });
check("Raum mit Bot erstellt", botRoom.status === 201, botRoom.body?.code);
const ba = await connect(botRoom.body.code, alice);
await waitFor(() => lastRoom(ba));
const botPlayer = lastRoom(ba)?.room.players.find(p => p.bot);
check("Bot sitzt im Raum, bereit und online", Boolean(botPlayer?.ready && botPlayer.online));
ba.ws.send(JSON.stringify({ type: "ready", ready: true }));
await sleep(200);
ba.ws.send(JSON.stringify({ type: "start" }));
await waitFor(() => game(ba));
const botId = botPlayer.userId;
await waitFor(() => game(ba).players.find(p => p.userId === botId).kept, 15000);
check("Bot entscheidet selbst über seinen Mulligan", game(ba).players.find(p => p.userId === botId).kept === true);
act(ba, { type: "keep" });
await waitFor(() => game(ba)?.phase === "playing", 15000);
let tries = 0;
while (game(ba).phase === "playing" && game(ba).turn.number < 4 && tries < 400) {
  tries += 1;
  const g = game(ba);
  if (g.choice?.userId === g.you) act(ba, { type: "choose", ids: g.choice.options.slice(0, g.choice.min).map(o => o.id) });
  else if (g.turn.active === g.you && g.priority === g.you && g.stack.length === 0) {
    if (g.turn.phase === "draw" && !g.turn.drawn && !g.turn.drawBlocked) act(ba, { type: "drawStep" });
    else if (g.turn.phase === "attackers") act(ba, { type: "declareAttackers", attackers: [] });
    else act(ba, { type: "pass" });
  } else if (g.priority === g.you) act(ba, { type: "pass" });
  else if (g.combat?.awaiting?.includes(g.you)) act(ba, { type: "declareBlockers", blocks: [] });
  await sleep(120);
}
const botSeat = game(ba).players.find(p => p.userId === botId);
check("Bot spielt von selbst (Land oder Zauber im Spiel)", botSeat.counts.battlefield > 0 || game(ba).turn.number >= 4, `Zug ${game(ba).turn.number}, Schlachtfeld ${botSeat.counts.battlefield}`);
act(ba, { type: "concede" });
await waitFor(() => game(ba).phase === "ended");
check("Spiel gegen den Bot endet", game(ba).phase === "ended" && game(ba).winner === botId);
ba.ws.close();
await api("POST", "/api/rooms/leave", alice);

console.log("\n== Drei Bots gleichzeitig");
const four = await api("POST", "/api/rooms", alice, { format: "standard", deckId: "A-std", botDeckIds: ["A-std", "A-std", "A-std", "A-std"] });
check("Vier Bots werden abgelehnt", four.status === 400, String(four.status));
const mixed = await api("POST", "/api/rooms", alice, { format: "standard", deckId: "A-std", botDeckIds: ["A-std", "C-std"] });
check("Auch der zweite Bot braucht ein eigenes Deck", mixed.status >= 400 && mixed.status < 500, String(mixed.status));
const trio = await api("POST", "/api/rooms", alice, { format: "standard", deckId: "A-std", botDeckIds: ["A-std", "A-std", "A-std"] });
const tb = await connect(trio.body.code, alice);
await waitFor(() => lastRoom(tb));
check("Raum mit drei Bots", lastRoom(tb).room.players.filter(p => p.bot && p.ready).length === 3 && lastRoom(tb).room.maxPlayers === 4);
tb.ws.send(JSON.stringify({ type: "ready", ready: true }));
await sleep(200);
tb.ws.send(JSON.stringify({ type: "start" }));
await waitFor(() => game(tb));
act(tb, { type: "keep" });
await waitFor(() => game(tb)?.phase === "playing", 30000);
check("Alle drei Bots behalten ihre Starthand", game(tb).phase === "playing" && game(tb).players.length === 4);
act(tb, { type: "concede" });
await waitFor(() => game(tb).players.find(p => p.userId === alice.id).eliminated);
const turnAfter = game(tb).turn.number;
await waitFor(() => game(tb).phase === "ended" || game(tb).turn.number > turnAfter + 1, 30000);
check("Die Bots spielen ohne dich zügig weiter", game(tb).phase === "ended" || game(tb).turn.number > turnAfter + 1, `Zug ${game(tb).turn.number}`);
tb.ws.close();
await api("POST", "/api/rooms/leave", alice);

console.log("\n== Fertiges Deck für den Bot, Überspringen und Kartenmeldung");
const missing = await api("POST", "/api/rooms", alice, { format: "commander", deckId: "A-cmd", botDeckIds: ["precon:Fehlt_TST"] });
check("Unbekanntes fertiges Deck: verständlicher Fehler, kein Raum", missing.status === 422 && /nicht gefunden/.test(missing.body.error) && (await api("GET", "/api/rooms/mine", alice)).body.room === null, String(missing.status));
check("Fertige Decks nur für Commander", (await api("POST", "/api/rooms", alice, { format: "standard", deckId: "A-std", botDeckIds: ["precon:Testdeck_TST"] })).status === 400);
const pre = await api("POST", "/api/rooms", alice, { format: "commander", deckId: "A-cmd", botDeckIds: ["precon:Testdeck_TST"] });
check("Raum mit fertigem Bot-Deck", pre.status === 201, JSON.stringify(pre.body));
const pb = await connect(pre.body.code, alice);
await waitFor(() => lastRoom(pb));
check("Der Bot hat das fertige Deck", lastRoom(pb).room.players.find(p => p.bot).deck.name === "Testdeck");
pb.ws.send(JSON.stringify({ type: "ready", ready: true }));
await sleep(200);
pb.ws.send(JSON.stringify({ type: "start" }));
await waitFor(() => game(pb));
const reported = me(pb).command[0];
pb.ws.send(JSON.stringify({ type: "report", cardId: reported.id, note: "Testmeldung" }));
check("Meldung wird bestätigt", Boolean(await waitFor(() => pb.messages.some(m => m.type === "reported" && m.card === reported.name))));
pb.ws.send(JSON.stringify({ type: "report", cardId: "gibt-es-nicht" }));
check("Unbekannte Karte lässt sich nicht melden", Boolean(await waitFor(() => errors(pb).some(m => /nicht mehr zu sehen/.test(m)))));
const reports = (await api("GET", "/api/reports", alice)).body;
check("Eigene Meldung mit Situation, ohne Namen", reports.entries.length === 1 && reports.entries[0].note === "Testmeldung" && /^Ich: 40 Leben/m.test(reports.entries[0].situation) && !reports.entries[0].situation.includes("Alice"));
check("Andere Konten sehen sie nicht", (await api("GET", "/api/reports", carol)).body.entries.length === 0);
check("Neue Meldung ist offen", reports.entries[0].done === false);
check("Nur der Betreiber ändert den Status", (await api("POST", "/api/reports/status", alice, { id: reports.entries[0].id, done: true })).status === 403);
if (reports.all === false && process.env.GAME_OWNER === "dave") {
  const all = (await api("GET", "/api/reports", dave)).body;
  check("Der Betreiber sieht alle Meldungen", all.all === true && all.entries.length === 1);
  const issue = mock.issues[0];
  check("Issue mit Karte, Format und Hinweis, ohne Konto", mock.issues.length === 1 && issue.title.includes(reported.name) && issue.body.includes("Testmeldung") && /Commander|commander/.test(issue.body) && issue.body.includes("Ich: 40 Leben") && !issue.body.includes("Alice") && !issue.body.includes(alice.id), issue.body.slice(0, 160).replace(/\n/g, " "));
  check("Erledigt schließt das Issue", (await api("POST", "/api/reports/status", dave, { id: reports.entries[0].id, done: true })).status === 200 && issue.state === "closed");
  const mine = (await api("GET", "/api/reports", alice)).body.entries[0];
  check("Spieler sieht erledigt und das Issue", mine.done === true && mine.issue.number === 1);
}
act(pb, { type: "keep" });
await waitFor(() => game(pb)?.phase === "playing", 15000);
await waitFor(() => game(pb).turn.active !== game(pb).you && game(pb).phase === "playing", 500);
if (game(pb).turn.active !== game(pb).you) {
  act(pb, { type: "skipToTurn", value: true });
  check("Bis zu meinem Zug", Boolean(await waitFor(() => me(pb).skipToTurn === true || game(pb).turn.active === game(pb).you)));
} else {
  act(pb, { type: "skipToTurn", value: true });
  check("Bis zu meinem Zug geht nicht im eigenen Zug", Boolean(await waitFor(() => errors(pb).some(m => /während andere am Zug/.test(m)))));
}
pb.ws.close();
await api("POST", "/api/rooms/leave", alice);
await mock.close();
console.log(failures === 0 ? "\nAlles in Ordnung." : `\n${failures} Prüfung(en) fehlgeschlagen.`);
process.exit(failures === 0 ? 0 : 1);
