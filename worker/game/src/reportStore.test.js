import { describe, expect, it } from "vitest";
import { issueOf, reportDetails, REPORTS_MAX, trimReports } from "./reportLogic.js";
import { ReportStore } from "./reportStore.js";

const SCRYFALL = "11111111-1111-1111-1111-111111111111";
const ORACLE = "22222222-2222-2222-2222-222222222222";
const entry = (id, extra = {}) => ({ id, by: "konto-1", at: 1000, card: "Sol Ring", note: "Kein Mana", situation: "Zug 3", details: { scryfallId: SCRYFALL, oracleId: ORACLE, typeLine: "Artifact", oracleText: "{T}: Add {C}{C}.", format: "commander" }, ...extra });

const memory = () => {
  const map = new Map();
  return {
    map,
    get: async key => structuredClone(map.get(key)),
    put: async (key, value) => void map.set(key, structuredClone(value)),
    delete: async key => map.delete(key),
    list: async ({ prefix }) => new Map([...map].filter(([key]) => key.startsWith(prefix)))
  };
};
/** Nachgebautes GitHub: merkt sich Issues und alle Anfragen. */
const github = () => {
  const issues = [];
  const calls = [];
  const state = { down: false };
  const fetchImpl = async (url, { method, body, headers }) => {
    calls.push({ method, url, headers });
    if (state.down) return new Response("{}", { status: 503 });
    const data = body ? JSON.parse(body) : null;
    if (method === "POST") {
      const issue = { ...data, number: issues.length + 1, state: "open", updated_at: new Date(5000).toISOString() };
      issue.html_url = `https://github.com/x/y/issues/${issue.number}`;
      issues.push(issue);
      return Response.json(issue, { status: 201 });
    }
    if (method === "PATCH") return Response.json(Object.assign(issues[Number(url.split("/").at(-1)) - 1], data));
    return Response.json(issues);
  };
  return { issues, calls, state, fetchImpl };
};
const setup = (options = {}) => {
  const hub = github();
  const storage = memory();
  const clock = { now: 1_000_000 };
  const store = new ReportStore(storage, { token: "geheim", repo: "x/y", fetchImpl: hub.fetchImpl, now: () => clock.now, ...options });
  return { hub, storage, store, clock };
};

describe("Meldungen als GitHub-Issues", () => {
  it("legt genau ein Issue mit Karte, Kennungen und Fehlermeldung an, ohne Konto", async () => {
    const { hub, store } = setup();
    await store.add(entry("a"));
    await Promise.all([store.openIssue("a"), store.openIssue("a")]);
    await store.openIssue("a");
    expect(hub.issues).toHaveLength(1);
    const [issue] = hub.issues;
    expect(issue.title).toBe("Karte spielt falsch: Sol Ring");
    for (const part of [SCRYFALL, ORACLE, "Kein Mana", "Zug 3", "commander", "{T}: Add {C}{C}."]) expect(issue.body).toContain(part);
    expect(JSON.stringify(issue)).not.toContain("konto-1");
    const [seen] = await store.list("konto-1");
    expect(seen).toMatchObject({ card: "Sol Ring", done: false, issue: { number: 1, url: "https://github.com/x/y/issues/1" } });
    expect(seen).not.toHaveProperty("by");
    expect(await store.list("konto-2")).toEqual([]);
    expect(await store.list(null)).toHaveLength(1);
  });

  it("hält Status und Issue in beide Richtungen gleich", async () => {
    const { hub, store, clock } = setup();
    await store.add(entry("a"));
    await store.openIssue("a");
    expect(await store.setDone("a", true)).toEqual({ ok: true });
    expect(hub.issues[0].state).toBe("closed");
    hub.issues[0].state = "open";
    expect((await store.list(null))[0].done).toBe(false);
    hub.issues[0].state = "closed";
    expect((await store.list(null))[0].done).toBe(false); // höchstens alle 30 Sekunden
    clock.now += 31_000;
    expect((await store.list(null))[0].done).toBe(true);
  });

  it("verliert bei einem Ausfall von GitHub nichts und holt das Issue nach", async () => {
    const { hub, store, clock } = setup();
    hub.state.down = true;
    await store.add(entry("a"));
    expect((await store.openIssue("a")).error).toMatch(/503/);
    expect(await store.list(null)).toHaveLength(1);
    hub.state.down = false;
    expect(await store.openIssue("a")).toEqual({ ok: true });
    hub.state.down = true;
    clock.now += 60_000;
    expect((await store.setDone("a", true)).ok).toBe(false);
    expect((await store.list(null))[0].done).toBe(false);
  });

  it("funktioniert ohne Token nur mit eigenem Status", async () => {
    const { hub, store } = setup({ token: "" });
    await store.add(entry("a"));
    expect((await store.openIssue("a")).error).toMatch(/GAME_ISSUES_TOKEN/);
    await store.setDone("a", true);
    expect((await store.list(null))[0].done).toBe(true);
    expect(hub.calls).toHaveLength(0);
    expect((await store.setDone("fehlt", true)).ok).toBe(false);
  });

  it("übernimmt ältere Meldungen, ohne sie von selbst zu veröffentlichen", async () => {
    const { hub, storage, store } = setup();
    await storage.put("reports", [{ id: "alt", by: "konto-1", at: 5, card: "Opt", note: "", situation: "Zug 1" }]);
    expect(await store.list("konto-1")).toMatchObject([{ id: "alt", done: false }]);
    expect(storage.map.has("reports")).toBe(false);
    expect(hub.issues).toHaveLength(0);
    await store.openIssue("alt");
    expect(hub.issues[0].body).toContain("Kein Hinweis angegeben");
  });

  it("wirft zuerst erledigte Meldungen weg und macht Eingaben harmlos", () => {
    const reports = [...Array(REPORTS_MAX + 2)].map((_, index) => ({ id: `${index}`, done: index === 5 }));
    expect(trimReports(reports).dropped.map(item => item.id)).toEqual(["5", `${REPORTS_MAX + 1}`]);
    const body = issueOf(entry("a", { note: "~~~\n@jemand #1", details: undefined })).body;
    expect(body).toContain("~~~text\n~~\n@jemand #1\n~~~");
    expect(body).not.toContain("Scryfall-ID");
  });

  it("findet die Kennungen der Karte im Deck, auch bei fremden Besitzern", () => {
    const game = { cards: { c1: { def: `u1:${SCRYFALL}` }, t1: { def: "token:t1", token: true } } };
    const room = { format: "standard", players: { u1: { deck: { main: [{ id: SCRYFALL, oracleId: ORACLE, typeLine: "Artifact", oracleText: "Text" }] } } } };
    expect(reportDetails(game, room, "c1")).toEqual({ scryfallId: SCRYFALL, oracleId: ORACLE, typeLine: "Artifact", oracleText: "Text", format: "standard" });
    expect(reportDetails(game, room, "t1")).toEqual({ token: true, format: "standard" });
  });
});
