import { describe, expect, it, vi } from "vitest";
import {
  APP_NAV_ITEMS,
  APP_PAGE_HASHES,
  appLocationFromHash,
  appPageFromHash,
  appPageHref,
  BINDER_HASH, deckHref, openBinderWindow, synergyDeckIdFromHash, synergyHref } from "./navigation";

describe("navigation", () => {
  it("maps every app page to its hash", () => {
    for (const [page, hash] of Object.entries(APP_PAGE_HASHES)) {
      expect(appPageHref(page as keyof typeof APP_PAGE_HASHES)).toBe(hash);
      expect(appPageFromHash(hash)).toBe(page);
    }
  });

  it("lists the game page in the navigation", () => {
    expect(APP_NAV_ITEMS).toContainEqual({ page: "game", label: "Spielen" });
  });

  it("nennt den Marktplatz deutsch und behält die Adresse", () => {
    expect(APP_NAV_ITEMS).toContainEqual({ page: "marketplace", label: "Marktplatz" });
    expect(appPageHref("marketplace")).toBe("#/marketplace");
  });

  it("öffnet den Sammelordner in einem eigenen Fenster und meldet blockierte Fenster", () => {
    const focus = vi.fn();
    const open = vi.fn((): unknown => ({ focus }));
    vi.stubGlobal("window", { location: { pathname: "/", search: "" }, open });
    expect(openBinderWindow()).toBe(true);
    expect(open).toHaveBeenCalledWith(`/${BINDER_HASH}`, "arcane-binder", expect.any(String));
    expect(focus).toHaveBeenCalled();
    open.mockReturnValue(null);
    expect(openBinderWindow()).toBe(false);
    vi.unstubAllGlobals();
  });

  it("recognizes home aliases", () => {
    expect(appPageFromHash("")).toBe("home");
    expect(appPageFromHash("#")).toBe("home");
    expect(appPageFromHash("#/home")).toBe("home");
  });

  it("recognizes deck detail routes", () => {
    const id = "deck id/with symbols";
    const hash = deckHref(id);
    expect(hash).toBe("#/decks/deck%20id%2Fwith%20symbols");
    expect(appLocationFromHash(hash)).toEqual({
      page: "decks",
      deckId: id
    });
    expect(appPageFromHash(hash)).toBe("decks");
  });

  it("rejects unknown routes", () => {
    expect(appLocationFromHash("#/unknown")).toBeNull();
  });
});

describe("Synergie-Fenster", () => {
  it("überträgt die Deck-ID verlustfrei im Hash", () => {
    for (const id of ["abc-123", "deck mit/ä#?"]) expect(synergyDeckIdFromHash(synergyHref(id))).toBe(id);
  });
  it("erkennt nur die eigene Route", () => {
    for (const hash of ["", "#/decks", "#/synergie", "#/synergie/", "#/synergie/a/b", "#/synergie/%E0%A4%A"]) expect(synergyDeckIdFromHash(hash)).toBeNull();
  });
});
