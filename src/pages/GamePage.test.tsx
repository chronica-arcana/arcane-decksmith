// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RoomView, ServerMessage } from "../gameClient";
import type { DeckRecord } from "../types";

const api = vi.hoisted(() => ({ getMyRoom: vi.fn(), getHistory: vi.fn(), checkDeck: vi.fn(), createRoom: vi.fn(), joinRoom: vi.fn(), getRoomInfo: vi.fn(), kickPlayer: vi.fn(), leaveRoom: vi.fn(), leaveRoomOnUnload: vi.fn(), getReports: vi.fn(), setReportDone: vi.fn(), openReportIssue: vi.fn() }));
const socket = vi.hoisted(() => ({ send: vi.fn(), message: (() => undefined) as (message: unknown) => void, status: (() => undefined) as (status: unknown) => void }));
vi.mock("../gameClient", async original => ({
  ...(await original<typeof import("../gameClient")>()),
  createGameApi: () => api,
  connectGame: (options: { onMessage: (message: unknown) => void; onStatus: (status: unknown) => void }) => {
    socket.message = options.onMessage;
    socket.status = options.onStatus;
    return { send: socket.send, close: () => undefined };
  }
}));
vi.mock("../precons", async original => ({
  ...(await original<typeof import("../precons")>()),
  loadPreconDeckList: () => Promise.resolve([
    { fileName: "Blink_MOC", name: "Blink", code: "MOC", type: "Commander Deck", releaseDate: "2023-04-21" },
    { fileName: "BlinkCollector_MOC", name: "Blink Collector's Edition", code: "MOC", type: "Commander Deck", releaseDate: "2023-04-21" },
    { fileName: "Start_M21", name: "Start", code: "M21", type: "Theme Deck", releaseDate: "2020-07-03" }
  ])
}));
vi.mock("../auth", () => ({ getSession: () => Promise.resolve({ accessToken: "t" }) }));
vi.mock("../db", () => ({ loadDecks: () => Promise.resolve([{ id: "z", name: "Zombies", format: "commander" }, { id: "e", name: "Elfen", format: "commander" }, { id: "s", name: "Sturm", format: "standard" }] as DeckRecord[]) }));

import GamePage from "./GamePage";

const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const tab = (name: RegExp) => fireEvent.click(screen.getByRole("tab", { name }));
const pick = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const ownBotDeck = (label: string) => fireEvent.click(within(screen.getByRole("group", { name: label })).getByRole("button", { name: "Eigenes Deck" }));
const enabled = (name: string) => waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name }).disabled).toBe(false));

beforeEach(() => {
  vi.clearAllMocks();
  api.getMyRoom.mockResolvedValue(null);
  api.getHistory.mockResolvedValue([]);
  api.getReports.mockResolvedValue({ all: false, you: "u", entries: [] });
  api.setReportDone.mockResolvedValue({ ok: true });
  api.openReportIssue.mockResolvedValue({ ok: true });
  api.checkDeck.mockResolvedValue({ ok: true, errors: [], summary: { totalCards: 100 } });
  api.createRoom.mockResolvedValue({ code: "ABC123" });
  api.joinRoom.mockResolvedValue({ code: "XYZ999" });
});
afterEach(() => cleanup());

describe("Spielen: Auswahl", () => {
  it("erstellt einen Raum mit gewählter Spielerzahl", async () => {
    render(<GamePage uid="u" />);
    expect((await screen.findByLabelText("Dein Deck")).textContent).toMatch(/Elfen.*Zombies/);
    click("3");
    pick("Dein Deck", "e");
    await enabled("Raum erstellen");
    click("Raum erstellen");
    await screen.findByText("Dein Spielraum");
    expect(api.createRoom).toHaveBeenCalledWith({ format: "commander", deckId: "e", maxPlayers: 3 });
  });
  it("braucht gegen den Bot zwei Decks und vergisst die Auswahl beim Wechsel", async () => {
    render(<GamePage uid="u" />);
    await screen.findByLabelText("Dein Deck");
    pick("Dein Deck", "e");
    await enabled("Raum erstellen");
    tab(/Gegen Bots/);
    expect(screen.queryByRole("group", { name: "Spieler" })).toBeNull();
    const go = screen.getByRole<HTMLButtonElement>("button", { name: "Weiter zum Spielraum" });
    ownBotDeck("Deck des Bots");
    pick("Deck des Bots: eigenes Deck", "z");
    await waitFor(() => expect(screen.getAllByText(/Spielbereit/)).toHaveLength(1));
    expect(go.disabled).toBe(true);
    pick("Dein Deck", "e");
    await enabled("Weiter zum Spielraum");
    fireEvent.click(go);
    await waitFor(() => expect(api.createRoom).toHaveBeenCalledWith({ format: "commander", deckId: "e", botDeckId: "z", botDeckIds: ["z"] }));
  });
  it("stellt bis zu drei Bots auf, jeden mit eigenem Deck", async () => {
    render(<GamePage uid="u" />);
    await screen.findByLabelText("Dein Deck");
    tab(/Gegen Bots/);
    click("3");
    pick("Dein Deck", "e");
    for (const bot of [1, 2, 3]) ownBotDeck(`Deck von Bot ${bot}`);
    pick("Deck von Bot 1: eigenes Deck", "z");
    pick("Deck von Bot 2: eigenes Deck", "e");
    await waitFor(() => expect(screen.getAllByText(/Spielbereit/)).toHaveLength(3));
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Weiter zum Spielraum" }).disabled).toBe(true);
    pick("Deck von Bot 3: eigenes Deck", "z");
    await enabled("Weiter zum Spielraum");
    click("2"); // weniger Bots: das dritte Deck zählt nicht mehr
    click("Weiter zum Spielraum");
    await waitFor(() => expect(api.createRoom).toHaveBeenCalledWith({ format: "commander", deckId: "e", botDeckId: "z", botDeckIds: ["z", "e"] }));
  });
  it("gibt Bots ohne weitere Auswahl ein zufälliges fertiges Deck oder ein gewähltes", async () => {
    render(<GamePage uid="u" />);
    await screen.findByLabelText("Dein Deck");
    tab(/Gegen Bots/);
    pick("Dein Deck", "e");
    await enabled("Weiter zum Spielraum");
    click("Weiter zum Spielraum");
    await waitFor(() => expect(api.createRoom).toHaveBeenCalledWith({ format: "commander", deckId: "e", botDeckId: "precon:Blink_MOC", botDeckIds: ["precon:Blink_MOC"] }));
  });
  it("bietet nur vollständige Commander-Precons an, im Standard-Format keine", async () => {
    render(<GamePage uid="u" />);
    await screen.findByLabelText("Dein Deck");
    tab(/Gegen Bots/);
    click("Fertiges Deck");
    const select = screen.getByLabelText<HTMLSelectElement>("Deck des Bots: fertiges Deck");
    await waitFor(() => expect([...select.options].map(option => option.text)).toEqual(["Fertiges Deck wählen …", "Blink (2023)"]));
    click("Standard");
    expect(screen.queryByRole("button", { name: "Zufällig" })).toBeNull();
    expect(screen.getByLabelText("Deck des Bots").textContent).toMatch(/Sturm/);
  });
  const REPORTS = [
    { id: "r1", at: 2, card: "Sol Ring", note: "Kein Mana", situation: "Zug 3", done: false },
    { id: "r2", at: 1, card: "Opt", note: "", situation: "Zug 4", done: true, issue: { number: 7, url: "https://github.com/x/y/issues/7" } }
  ];
  it("zeigt Spielern ihre Meldungen mit Status, aber ohne ihn ändern zu können", async () => {
    api.getReports.mockResolvedValue({ all: false, you: "u-1", entries: REPORTS });
    render(<GamePage uid="u" />);
    expect((await screen.findByText("Sol Ring")).closest("li")!.textContent).toMatch(/Offen/);
    expect(screen.getByText("Opt").closest("li")!.textContent).toMatch(/Erledigt/);
    expect(screen.queryByText("Issue #7")).toBeNull(); // das Repository ist privat
    expect(screen.getByText("Deine Konto-ID: u-1")).toBeTruthy();
    expect(screen.getByText(/1 offen, 1 erledigt · von dir/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Als erledigt markieren", hidden: true })).toBeNull();
    expect(screen.queryByRole("button", { name: "Issue anlegen", hidden: true })).toBeNull();
    fireEvent.click(screen.getByLabelText("Erledigte anzeigen"));
    expect(screen.queryByText("Opt")).toBeNull();
  });
  it("lässt den Betreiber Status ändern und Issues nachholen", async () => {
    api.getReports.mockResolvedValueOnce({ all: true, you: "u-1", entries: REPORTS }).mockResolvedValue({ all: true, you: "u-1", entries: REPORTS.map(entry => ({ ...entry, done: true })) });
    render(<GamePage uid="u" />);
    await screen.findByText("Sol Ring");
    expect(screen.getByText("Issue #7").getAttribute("href")).toBe("https://github.com/x/y/issues/7");
    click("Als erledigt markieren");
    await waitFor(() => expect(screen.getByText(/0 offen, 2 erledigt · von allen Spielern/)).toBeTruthy());
    expect(api.setReportDone).toHaveBeenCalledWith("r1", true);
    api.openReportIssue.mockRejectedValueOnce(new Error("GitHub antwortet mit 401"));
    click("Issue anlegen");
    expect((await screen.findByRole("alert")).textContent).toBe("GitHub antwortet mit 401");
  });
  it("tritt einem Raum bei; volle Räume bieten kein Beitreten an", async () => {
    api.getRoomInfo.mockResolvedValueOnce({ code: "XYZ999", format: "standard", hostName: "Ana", status: "open", playerCount: 2, maxPlayers: 2 });
    render(<GamePage uid="u" />);
    await screen.findByLabelText("Dein Deck");
    tab(/Raum beitreten/);
    fireEvent.change(screen.getByLabelText("Einladungscode"), { target: { value: "xyz999" } });
    click("Raum suchen");
    expect((await screen.findByRole("alert")).textContent).toBe("Der Raum ist voll.");
    expect(screen.queryByRole("button", { name: "Beitreten" })).toBeNull();
    api.getRoomInfo.mockResolvedValueOnce({ code: "XYZ999", format: "standard", hostName: "Ana", status: "open", playerCount: 1, maxPlayers: 2 });
    click("Raum suchen");
    await screen.findByLabelText("Dein Deck");
    pick("Dein Deck", "s");
    await enabled("Beitreten");
    click("Beitreten");
    await waitFor(() => expect(api.joinRoom).toHaveBeenCalledWith({ code: "XYZ999", deckId: "s" }));
  });
});

describe("Spielraum", () => {
  const player = (userId: string, name: string, ready: boolean, isHost = false) => ({ userId, name, seat: 0, ready, online: true, isHost, deck: { id: "d", name: `Deck ${name}`, cardCount: 100 } });
  const room = (readyBo: boolean): RoomView => ({ code: "ABC123", format: "commander", status: "open", maxPlayers: 4, expiresAt: Date.now(), hostId: "u", you: "u", players: [player("u", "Ana", true, true), player("b", "Bo", readyBo)] });
  const show = async (readyBo: boolean) => {
    api.getMyRoom.mockResolvedValue({ code: "ABC123" });
    render(<GamePage uid="u" />);
    await screen.findByText("Dein Spielraum");
    await waitFor(() => socket.status({ state: "open" }));
    socket.message({ type: "room", room: room(readyBo) } satisfies ServerMessage);
    await screen.findByText("Bo");
  };
  it("zeigt Plätze, startet erst wenn alle bereit sind und kommt ohne Chat aus", async () => {
    await show(false);
    expect(screen.getAllByText("Freier Platz")).toHaveLength(2);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Spiel starten" }).disabled).toBe(true);
    expect(screen.queryByText("Chat")).toBeNull();
    socket.message({ type: "room", room: room(true) } satisfies ServerMessage);
    await enabled("Spiel starten");
    click("Spiel starten");
    expect(socket.send).toHaveBeenCalledWith({ type: "start" });
    click("Bo entfernen");
    expect(api.kickPlayer).toHaveBeenCalledWith("b");
  });
});
