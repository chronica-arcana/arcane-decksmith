// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CardRecord } from "../types";
import { listToDiff, nameKey, parseDeckList } from "./deckList";
import { restoreSim, toSavedChanges } from "./savedSims";
import { applyChanges, NO_CHANGES, type SimChanges } from "./simulation";
import type { SynergyCard } from "./types";
import ImportDialog from "./ui/ImportDialog";

const getCardsByNames = vi.hoisted(() => vi.fn());
const englishNamesFor = vi.hoisted(() => vi.fn());
vi.mock("../scryfall", async load => ({ ...(await load<object>()), getCardsByNames, englishNamesFor }));
beforeEach(() => { englishNamesFor.mockResolvedValue([]); });
afterEach(() => { cleanup(); vi.resetAllMocks(); });

const card = (name: string, extra: Partial<SynergyCard> = {}): SynergyCard => ({
  id: name.split(" // ")[0].toLowerCase(), name, typeLine: "Creature", oracleText: "", count: 1, manaCost: "", cmc: 2, colorIdentity: [],
  isCommander: false, isBasicLand: false, isOwned: true, isSimulated: false, gameChanger: false, ...extra
});
const base = [card("Boss", { isCommander: true }), card("Krenko, Mob Boss"), card("Sol Ring"), card("Swamp", { count: 5, isBasicLand: true, typeLine: "Basic Land — Swamp" })];
const names = (text: string) => parseDeckList(text)?.cards.map(item => `${item.count} ${item.name}`);

describe("parseDeckList", () => {
  it("liest eine Karte je Zeile, mit und ohne Anzahl oder Druckversion", () => {
    expect(names("Sol Ring\n1 Krenko, Mob Boss\n2x Swamp\n- 3 Swamp\n1x Arcane Signet (C21) 234 *F*\n1x Rampant Growth (m12) 187 [Ramp]\n1 Fire // Ice\nWear/Tear\nSP//dr, Piloted by Peni\nUrza’s Saga"))
      .toEqual(["1 Sol Ring", "1 Krenko, Mob Boss", "5 Swamp", "1 Arcane Signet", "1 Rampant Growth", "1 Fire", "1 Wear", "1 SP//dr, Piloted by Peni", "1 Urza's Saga"]);
  });
  it("kommt mit Überschriften, Arena-Kopf und Sideboard zurecht", () => {
    const list = parseDeckList("About\nName Mein Deck\n\nCommander\n1 Boss\n\nDeck\nCreatures (1)\n1 Krenko, Mob Boss\nLands:\n5 Swamp\n\nSideboard\n2 Duress")!;
    expect(list).toMatchObject({ commanders: ["Boss"], sideboard: 2 });
    expect(list.cards.map(item => item.name)).toEqual(["Boss", "Krenko, Mob Boss", "Swamp"]);
  });
  it("erkennt markierte Kommandanten", () => {
    expect(parseDeckList("1 Sol Ring\n1 Boss (ABC) 12 *CMDR*")?.commanders).toEqual(["Boss"]);
    expect(parseDeckList("1x Boss (abc) 12 [Commander{top}]\n1x Sol Ring (c21) 263 [Ramp]")).toMatchObject({ commanders: ["Boss"], cards: [{ name: "Boss" }, { name: "Sol Ring" }] });
  });
  it("meldet leere Eingaben und unmögliche Anzahlen", () => {
    expect(parseDeckList(" \n ")).toBeNull();
    expect(parseDeckList("0 Sol Ring\n1 Swamp")?.skipped).toEqual(["Sol Ring: Ungültige Anzahl „0“"]);
    expect(names("100000 Swamp")).toEqual(["99 Swamp"]);
  });
  it("vergleicht Namen ohne Akzente und Satzzeichen", () => {
    expect(nameKey("Lim-Dûl’s Vault")).toBe(nameKey("lim-dul's vault"));
  });
});

describe("listToDiff", () => {
  const find = (key: string) => base.find(item => nameKey(item.name) === key);
  it("behält den Kommandanten, wenn die Liste keinen nennt", () => {
    const { diff, commanders } = listToDiff(parseDeckList("3 Swamp")!, base, find, "replace");
    expect(diff.removed).toEqual([{ name: "Krenko, Mob Boss", count: 1 }, { name: "Sol Ring", count: 1 }, { name: "Swamp", count: 2 }]);
    expect(commanders).toBeNull();
  });
});

describe("Deckliste im Dialog", () => {
  const record = (name: string) => ({ id: name, name, oracleText: "", typeLine: "Artifact", colorIdentity: [], count: 1 }) as unknown as CardRecord;
  const setup = (text: string, changes: SimChanges = NO_CHANGES) => {
    const onImport = vi.fn();
    const onClose = vi.fn();
    render(<ImportDialog deck={{ name: "Mein Deck", format: "commander" }} base={base} pool={[]} owned={new Set()} changes={changes} replaces={changes !== NO_CHANGES} onImport={onImport} onClose={onClose} />);
    fireEvent.change(screen.getByLabelText("Deckliste oder Export"), { target: { value: text } });
    const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
    const changesOf = () => onImport.mock.calls[0][0].changes as SimChanges;
    const result = () => applyChanges(base, changesOf()).map(item => `${item.count} ${item.name}${item.isCommander ? " *" : ""}`).sort();
    return { onImport, onClose, click, result, changesOf };
  };

  it("ersetzt das Deck samt Kommandant und übersteht Speichern und Laden", async () => {
    getCardsByNames.mockResolvedValue([record("Fire // Ice")]);
    const { onClose, click, result, changesOf } = setup("Commander\nKrenko, Mob Boss\n\nDeck\n1 Fire // Ice\n7 Swamp\n1 Boss");
    click("Laden");
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(getCardsByNames).toHaveBeenCalledWith(["Fire"]);
    const expected = ["1 Boss", "1 Fire // Ice", "1 Krenko, Mob Boss *", "7 Swamp"];
    expect(result()).toEqual(expected);
    const stored = JSON.parse(JSON.stringify(toSavedChanges(base, changesOf(), 50)));
    const { changes, skipped } = restoreSim({ name: "A", updatedAt: 1, data: stored }, base, new Set(), "commander");
    expect(skipped).toEqual([]);
    expect(applyChanges(base, changes).map(item => `${item.count} ${item.name}${item.isCommander ? " *" : ""}`).sort()).toEqual(expected);
  });
  it("fügt zu laufenden Änderungen hinzu und meldet, was nicht geht", async () => {
    getCardsByNames.mockResolvedValue([record("Arcane Signet")]);
    const { click, result } = setup("Arcane Signet\nSol Ring\nGibt es nicht", { added: [], removed: { "krenko, mob boss": 1 }, swaps: [] });
    click("Zum Deck hinzufügen");
    click("Laden");
    expect(await screen.findByText("Gibt es nicht: Karte nicht gefunden")).toBeTruthy();
    expect(screen.getByText("Sol Ring: schon so oft wie erlaubt im Deck")).toBeTruthy();
    expect(result()).toEqual(["1 Arcane Signet", "1 Boss *", "1 Sol Ring", "5 Swamp"]);
  });
  it("versteht deutsche Kartennamen", async () => {
    getCardsByNames.mockResolvedValueOnce([]).mockResolvedValueOnce([record("Lightning Bolt")]);
    englishNamesFor.mockResolvedValue([{ printed: "Blitzschlag", name: "Lightning Bolt" }, { printed: "Sumpf", name: "Swamp" }]);
    const { onClose, click, result } = setup("Kommandant:\n1 Boss\nHauptdeck\n1 Blitzschlag\n3 Sumpf");
    click("Laden");
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(getCardsByNames).toHaveBeenLastCalledWith(["Lightning Bolt"]);
    expect(result()).toEqual(["1 Boss *", "1 Lightning Bolt", "3 Swamp"]);
  });
  it("leert das Deck nicht, wenn keine Karte erkannt wurde", async () => {
    getCardsByNames.mockResolvedValue([]);
    const { onImport, click } = setup("Hallo Welt");
    click("Laden");
    expect(await screen.findByText(/Nichts übernommen/)).toBeTruthy();
    expect(onImport).not.toHaveBeenCalled();
  });
});
