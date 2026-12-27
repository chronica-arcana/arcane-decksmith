// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CardRecord } from "../types";
import { exportDiff, type ExportFormat } from "./exportDiff";
import { parseDiff, planImport } from "./importDiff";
import { applyChanges, diffChanges, INITIAL_SIM, NO_CHANGES, simReducer, type SimAction } from "./simulation";
import type { SynergyCard } from "./types";
import ImportDialog from "./ui/ImportDialog";

const getCardsByNames = vi.hoisted(() => vi.fn());
vi.mock("../scryfall", async load => ({ ...(await load<object>()), getCardsByNames }));
afterEach(() => { cleanup(); vi.resetAllMocks(); });

const card = (name: string, extra: Partial<SynergyCard> = {}): SynergyCard => ({
  id: name.split(" // ")[0].toLowerCase(), name, typeLine: "Creature", oracleText: "", count: 1, manaCost: "", cmc: 2, colorIdentity: [],
  isCommander: false, isBasicLand: false, isOwned: true, isSimulated: false, gameChanger: false, ...extra
});
const base = [card("Boss", { isCommander: true }), card("Ashnod's Altar"), card("Blood Artist"), card("Swamp", { count: 5, isBasicLand: true, typeLine: "Basic Land — Swamp" })];
const extras = [card("Fire // Ice", { isOwned: false }), card("Sol Ring"), card("Neuer Boss"), card("Forest", { isBasicLand: true, typeLine: "Basic Land — Forest" })];
const find = (id: string) => [...base, ...extras].find(item => item.id === id);
const run = (...actions: SimAction[]) => actions.reduce(simReducer, simReducer(INITIAL_SIM, { type: "start" })).present;
const report = (format: ExportFormat, changes = run(
  { type: "replace", id: "ashnod's altar", card: extras[0] },
  { type: "add", card: extras[3] }, { type: "add", card: extras[3] },
  { type: "remove", id: "swamp" }, { type: "remove", id: "swamp" }
)) => exportDiff({ deckName: "Mein Deck", diff: diffChanges(base, changes), scoreBefore: 60, scoreAfter: 70, bracketBefore: "Bracket 2", bracketAfter: "Bracket 3" }, format);

describe("Export wieder einlesen", () => {
  it.each(["text", "markdown", "csv"] as const)("%s: ergibt dieselbe Simulation wie vor dem Export", format => {
    const parsed = parseDiff(report(format))!;
    expect(parsed.deckName).toBe(format === "csv" ? null : "Mein Deck");
    const { changes, skipped } = planImport(parsed, base, find, "commander");
    expect(skipped).toEqual([]);
    expect(diffChanges(base, changes)).toEqual(diffChanges(base, parsed && run(
      { type: "replace", id: "ashnod's altar", card: extras[0] },
      { type: "add", card: extras[3] }, { type: "add", card: extras[3] },
      { type: "remove", id: "swamp" }, { type: "remove", id: "swamp" }
    )));
  });

  it("liest auch CSV, die Excel mit Semikolon gespeichert hat", () => {
    expect(parseDiff("Aktion;Anzahl;Karte;Ersetzt durch;Im Besitz\r\nHinzugefügt;2;Forest;;ja")).toMatchObject({ added: [{ name: "Forest", count: 2 }] });
  });

  it("erkennt Texte ohne Änderungen", () => {
    for (const text of ["", "Hallo Welt", "Simulation: Leer\n\nScore: 60 → 60 (±0)"]) expect(parseDiff(text)).toBeNull();
  });

  it("lässt aus, was nicht mehr passt, und sagt warum", () => {
    const { changes, skipped } = planImport(parseDiff("+ 1 Blood Artist\n+ 1 Unbekannt\n+ 1 Sol Ring\n− 1 Weg\n− 7 Swamp")!, base, find, "commander");
    expect(diffChanges(base, changes)).toMatchObject({ added: [{ name: "Sol Ring" }], removed: [{ name: "Swamp", count: 5 }] });
    expect(skipped).toEqual([
      "Weg: nicht mehr im Deck, daher nichts zu entfernen",
      "2× Swamp: nicht mehr im Deck, daher nichts zu entfernen",
      "Blood Artist: schon so oft wie erlaubt im Deck",
      "Unbekannt: Karte nicht gefunden"
    ]);
  });

  it("ein getauschter Kommandant bleibt Kommandant", () => {
    const text = report("text", run({ type: "replace", id: "boss", card: extras[2], commander: true }));
    const { changes } = planImport(parseDiff(text)!, base, find, "commander");
    expect(applyChanges(base, changes).filter(item => item.isCommander).map(item => item.name)).toEqual(["Neuer Boss"]);
  });

  it("startet die Simulation und ist ein einziger rückgängig machbarer Schritt", () => {
    const changes = run({ type: "add", card: extras[1] });
    const started = simReducer(INITIAL_SIM, { type: "import", changes });
    expect(started).toMatchObject({ active: true, present: changes });
    expect(diffChanges(base, simReducer(started, { type: "undo" }).present).added).toEqual([]);
    const other = simReducer(simReducer(INITIAL_SIM, { type: "start" }), { type: "remove", id: "boss" });
    expect(simReducer(simReducer(other, { type: "import", changes }), { type: "undo" }).present).toBe(other.present);
  });
});

describe("Dialog „Deckliste importieren“ mit einem Export", () => {
  const record = (name: string) => ({ id: name, name, oracleText: "", typeLine: "Artifact", colorIdentity: [], count: 1 }) as unknown as CardRecord;
  const setup = (pool: CardRecord[] = []) => {
    const onImport = vi.fn();
    const onClose = vi.fn();
    render(<ImportDialog deck={{ name: "Mein Deck", format: "commander" }} base={base} pool={pool} owned={new Set()} changes={NO_CHANGES} replaces={false} onImport={onImport} onClose={onClose} />);
    const paste = (text: string) => fireEvent.change(screen.getByLabelText("Deckliste oder Export"), { target: { value: text } });
    return { onImport, onClose, paste, load: () => fireEvent.click(screen.getByRole("button", { name: "Laden" })) };
  };

  it("lädt eine Datei und holt nur unbekannte Karten von Scryfall", async () => {
    getCardsByNames.mockResolvedValue([record("Fire // Ice")]);
    const { onImport, onClose, load } = setup([record("Sol Ring")]);
    const file = new File(["Simulation: Anderes Deck\n+ 1 Sol Ring\n+ 1 Fire // Ice"], "x.txt");
    file.text = async () => "Simulation: Anderes Deck\n+ 1 Sol Ring\n+ 1 Fire // Ice";
    fireEvent.change(screen.getByLabelText("Datei wählen"), { target: { files: [file] } });
    expect(await screen.findByText("Erkannt: 2 hinzugefügt, 0 entfernt.")).toBeTruthy();
    expect(screen.getByText(/stammt vom Deck „Anderes Deck“/)).toBeTruthy();
    load();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(getCardsByNames).toHaveBeenCalledWith(["Fire // Ice"]);
    expect(onImport.mock.calls[0][0].changes.added.map((item: SynergyCard) => item.name)).toEqual(["Sol Ring", "Fire // Ice"]);
  });

  it("übernimmt bei Netzfehlern nichts und lässt laufende Änderungen in Ruhe, wenn nichts passt", async () => {
    getCardsByNames.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce([]);
    const { onImport, onClose, paste, load } = setup();
    paste("+ 1 Unbekannt");
    load();
    expect(await screen.findByText(/Scryfall ist gerade nicht erreichbar/)).toBeTruthy();
    load();
    expect(await screen.findByText("Unbekannt: Karte nicht gefunden")).toBeTruthy();
    expect(onImport).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });
});
