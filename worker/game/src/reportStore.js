/**
 * Ablage der Meldungen „Karte spielt falsch“ (im gemeinsamen Durable Object) samt Abgleich mit GitHub-Issues.
 * Jede Meldung bekommt ein Issue; ist es geschlossen, gilt die Meldung als erledigt.
 */
import { addReport, issueOf, trimReports } from "./reportLogic.js";

const PREFIX = "report:";
const SYNC_PAUSE_MS = 30_000;
const SYNC_OVERLAP_MS = 5 * 60_000;
const SYNC_PAGES = 5;
const TIMEOUT_MS = 10_000;

export class ReportStore {
  constructor(storage, { token = "", repo = "", base = "https://api.github.com", fetchImpl = (...args) => fetch(...args), now = Date.now } = {}) {
    Object.assign(this, { storage, token, repo, base: base.replace(/\/+$/, ""), fetchImpl, now });
    this.opening = new Map();
    this.syncedAt = 0;
  }

  get linked() {
    return Boolean(this.token) && /^[\w.-]+\/[\w.-]+$/.test(this.repo);
  }

  /** Alle Meldungen, neueste zuerst. Ältere Fassungen lagen als eine Liste unter `reports`. */
  async all() {
    const old = await this.storage.get("reports");
    if (old) {
      for (const entry of old) await this.storage.put(PREFIX + entry.id, entry);
      await this.storage.delete("reports");
    }
    return [...(await this.storage.list({ prefix: PREFIX })).values()].sort((a, b) => b.at - a.at);
  }

  get(id) {
    return this.storage.get(PREFIX + id);
  }

  /** Ändert eine Meldung anhand ihres gespeicherten Stands (während einer Anfrage an GitHub kann sie sich geändert haben). */
  async patch(id, change) {
    const entry = await this.get(id);
    if (entry) await this.storage.put(PREFIX + id, { ...entry, ...change });
  }

  async add(entry) {
    const result = addReport(await this.all(), { ...entry, done: false });
    if (!result.ok) return result;
    await this.storage.put(PREFIX + entry.id, result.reports.find(item => item.id === entry.id));
    for (const old of trimReports(result.reports).dropped) await this.storage.delete(PREFIX + old.id);
    return { ok: true };
  }

  /** `userId`: nur die Meldungen dieses Kontos; `null`: alle (Betreiber). */
  async list(userId) {
    await this.sync();
    return (await this.all())
      .filter(entry => userId === null || entry.by === userId)
      .map(({ by: _by, details: _details, ...entry }) => ({ ...entry, done: Boolean(entry.done) }));
  }

  async github(method, path, body) {
    const response = await this.fetchImpl(`${this.base}/repos/${this.repo}${path}`, {
      method,
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${this.token}`,
        "User-Agent": "arcane-decksmith-game",
        "X-GitHub-Api-Version": "2022-11-28",
        ...(body ? { "Content-Type": "application/json" } : {})
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
    if (!response.ok) throw new Error(`GitHub antwortet mit ${response.status}`);
    return response.json();
  }

  /** Legt das Issue an, falls es noch keins gibt. Gleichzeitige Aufrufe teilen sich dieselbe Anfrage. */
  openIssue(id) {
    if (!this.opening.has(id)) this.opening.set(id, this.createIssue(id).finally(() => this.opening.delete(id)));
    return this.opening.get(id);
  }

  async createIssue(id) {
    const entry = await this.get(id);
    if (!entry) return { ok: false, error: "Diese Meldung gibt es nicht mehr." };
    if (entry.issue) return { ok: true };
    if (!this.linked) return { ok: false, error: "GitHub ist noch nicht eingerichtet (Secret GAME_ISSUES_TOKEN)." };
    try {
      const issue = await this.github("POST", "/issues", issueOf(entry));
      await this.patch(id, { issue: { number: issue.number, url: issue.html_url } });
      return { ok: true };
    } catch (error) {
      console.error("Issue nicht angelegt:", error.message);
      return { ok: false, error: `Das Issue konnte nicht angelegt werden (${error.message}).` };
    }
  }

  /** Setzt den Status; ein vorhandenes Issue wird mit geschlossen oder wieder geöffnet. */
  async setDone(id, done) {
    const entry = await this.get(id);
    if (!entry) return { ok: false, error: "Diese Meldung gibt es nicht mehr." };
    if (entry.issue && this.linked) {
      try {
        await this.github("PATCH", `/issues/${entry.issue.number}`, done ? { state: "closed", state_reason: "completed" } : { state: "open" });
      } catch (error) {
        console.error("Issue nicht geändert:", error.message);
        return { ok: false, error: `Das Issue konnte nicht geändert werden (${error.message}).` };
      }
    }
    await this.patch(id, { done });
    return { ok: true };
  }

  /** Übernimmt, was auf GitHub geschlossen oder wieder geöffnet wurde (höchstens alle 30 Sekunden). */
  async sync() {
    const now = this.now();
    if (!this.linked || now - this.syncedAt < SYNC_PAUSE_MS) return;
    const known = new Map((await this.all()).filter(entry => entry.issue).map(entry => [entry.issue.number, entry]));
    if (known.size === 0) return;
    this.syncedAt = now;
    try {
      const since = (await this.storage.get("issuesSince")) ?? Math.min(...[...known.values()].map(entry => entry.at));
      for (let page = 1; page <= SYNC_PAGES; page += 1) {
        const issues = await this.github("GET", `/issues?state=all&sort=updated&direction=asc&per_page=100&page=${page}&since=${new Date(since - SYNC_OVERLAP_MS).toISOString()}`);
        for (const issue of issues) {
          const entry = known.get(issue.number);
          if (entry && Boolean(entry.done) !== (issue.state === "closed")) await this.patch(entry.id, { done: issue.state === "closed" });
        }
        if (issues.length < 100) {
          await this.storage.put("issuesSince", now);
          return;
        }
        // noch mehr Änderungen: beim nächsten Abruf dort weitermachen
        if (page === SYNC_PAGES) await this.storage.put("issuesSince", Date.parse(issues.at(-1).updated_at));
      }
    } catch (error) {
      console.error("Issues nicht abgeglichen:", error.message);
    }
  }
}
