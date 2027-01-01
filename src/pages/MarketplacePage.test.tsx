// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { MarketListing } from "../marketplace";
import type { CardRecord, DeckRecord } from "../types";

const load = vi.fn();
const getCards = vi.fn();
vi.mock("../marketDb", () => ({
  marketplaceSupported: true,
  loadFilteredMarketPage: (options: unknown) => load(options),
  loadMarketSets: () => Promise.resolve([{ set: "cmm", setName: "Commander Masters" }, { set: "neo", setName: "Kamigawa" }])
}));
vi.mock("../scryfall", () => ({ getCards: (ids: string[]) => getCards(ids) }));

import MarketplacePage from "./MarketplacePage";

const offer = (name: string, set: string, collectorNumber: string) =>
  ({ id: name, ownerId: "x", ownerName: "Mox", cardId: name, name, set, collectorNumber, lang: "en", offered: { nonfoil: 1, foil: 0 } }) as MarketListing;
const offers = [offer("Sol Ring", "cmm", "396"), offer("Mana Crypt", "cmm", "400"), offer("Bär", "neo", "5")];
const collection = [{ id: "1", name: "Sol Ring", set: "cmm", collectorNumber: "396", count: 1 } as CardRecord];

afterEach(() => cleanup());

it("filtert Angebote nach fehlenden Karten eigener Sets und nach Dubletten", async () => {
  load.mockImplementation(async ({ accept }: { accept: ((listing: MarketListing) => boolean) | null }) =>
    ({ listings: accept ? offers.filter(accept) : offers, cursor: null, hasMore: false }));
  render(
    <MarketplacePage uid="u" collection={collection} decks={[]} myListings={[]} displayName="Ich" loadError=""
      onRetryLoad={vi.fn()} onSaveOffers={vi.fn()} onRemoveListing={vi.fn()} />
  );
  const names = () => screen.queryAllByRole("heading", { level: 3 }).map(heading => heading.textContent);
  await waitFor(() => expect(names()).toEqual(["Sol Ring", "Mana Crypt", "Bär"]));

  fireEvent.click(screen.getByLabelText("Dubletten ausblenden"));
  await waitFor(() => expect(names()).toEqual(["Mana Crypt", "Bär"]));
  fireEvent.click(screen.getByLabelText("Nur fehlende aus meinen Sets"));
  await waitFor(() => expect(names()).toEqual(["Mana Crypt"]));

  load.mockResolvedValue({ listings: [], cursor: { offset: 1000 }, hasMore: true });
  fireEvent.click(screen.getByLabelText("Dubletten ausblenden"));
  fireEvent.click(await screen.findByRole("button", { name: "Weitersuchen" }));
  await waitFor(() => expect(load).toHaveBeenLastCalledWith(expect.objectContaining({ cursor: { offset: 1000 } })));
});

type Options = { accept: ((listing: MarketListing) => boolean) | null; refine: ((listings: MarketListing[]) => Promise<MarketListing[]>) | null };
const names = () => screen.queryAllByRole("heading", { level: 3 }).map(heading => heading.textContent);
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));

it("filtert Angebote nach Typ, Set, Farbe und Mana Value und schlägt Fehlendes nur einmal nach", async () => {
  const listings = [
    { ...offer("Bolt", "cmm", "1"), typeLine: "Instant" },
    { ...offer("Counterspell", "cmm", "2"), typeLine: "Instant" },
    { ...offer("Ork", "neo", "3"), typeLine: "Creature — Orc" }
  ];
  const facts = { Bolt: { colors: ["R"], manaValue: 1 }, Counterspell: { colors: ["U"], manaValue: 2 }, Ork: { colors: ["R"], manaValue: 4 } };
  getCards.mockImplementation(async (ids: string[]) => ids.map(id => ({ id, ...facts[id as keyof typeof facts] })));
  load.mockImplementation(async ({ accept, refine }: Options) => {
    const passed = accept ? listings.filter(accept) : listings;
    return { listings: refine ? await refine(passed) : passed, cursor: null, hasMore: false };
  });
  render(
    <MarketplacePage uid="u" collection={[]} decks={[]} myListings={[]} displayName="Ich" loadError=""
      onRetryLoad={vi.fn()} onSaveOffers={vi.fn()} onRemoveListing={vi.fn()} />
  );
  await waitFor(() => expect(names()).toHaveLength(3));
  click("Suche und Filter");
  click("Rot");
  await waitFor(() => expect(names()).toEqual(["Bolt", "Ork"]));
  click("Spontanzauber");
  await waitFor(() => expect(names()).toEqual(["Bolt"]));
  click("Rot");
  click("2");
  await waitFor(() => expect(names()).toEqual(["Counterspell"]));
  expect(getCards).toHaveBeenCalledOnce();
  click("2");
  click("Spontanzauber");
  fireEvent.click(await screen.findByLabelText(/Kamigawa/));
  click("Fertig");
  await waitFor(() => expect(names()).toEqual(["Ork"]));
  expect(screen.getByRole("button", { name: "Suche und Filter (1 aktiv)" })).toBeTruthy();
  click("Filter zurücksetzen");
  await waitFor(() => expect(names()).toHaveLength(3));
});

it("bietet beim Hinzufügen und bei eigenen Angeboten dieselben Filter wie die Sammlung", async () => {
  load.mockResolvedValue({ listings: [], cursor: null, hasMore: false });
  const own = (id: string, name: string, more: Partial<CardRecord>) =>
    ({ id, name, set: "cmm", collectorNumber: id, lang: "en", foil: false, count: 1, colors: [], colorIdentity: [], manaValue: 1, typeLine: "Artifact", ...more }) as CardRecord;
  const cards = [own("a", "Ring", { count: 3 }), own("b", "Bolt", { colors: ["R"], typeLine: "Instant", priceEur: 9 }), own("c", "Weg", { typeLine: "Land", count: 0 })];
  const decks = [{ id: "d", name: "Deck", commanderIds: [], cards: [{ id: "a", name: "Ring", count: 1 }], sideboard: [] }] as unknown as DeckRecord[];
  const save = vi.fn().mockResolvedValue(undefined);
  render(
    <MarketplacePage uid="u" collection={cards} decks={decks} myListings={[{ ...offer("Ring", "cmm", "a"), cardId: "a" }, { ...offer("Alt", "neo", "9"), typeLine: "Land" }]} displayName="Ich" loadError=""
      onRetryLoad={vi.fn()} onSaveOffers={save} onRemoveListing={vi.fn()} />
  );
  fireEvent.click(screen.getByRole("tab", { name: "Karten hinzufügen" }));
  expect(names()).toEqual(["Bolt", "Ring"]);
  click("Suche und Filter");
  fireEvent.change(screen.getByLabelText("Sortierung"), { target: { value: "count" } });
  expect(names()).toEqual(["Ring", "Bolt"]);
  fireEvent.change(screen.getByLabelText("Gruppierung"), { target: { value: "type" } });
  expect(names()).toEqual(["Spontanzauber", "Bolt", "Artefakt", "Ring"]);
  fireEvent.change(screen.getByLabelText("Deck-Nutzung"), { target: { value: "unused" } });
  expect(names()).toEqual(["Spontanzauber", "Bolt"]);
  click("Fertig");
  click("Im Marktplatz anbieten");
  await waitFor(() => expect(save).toHaveBeenCalledWith([{ card: cards[1], nonfoil: 1, foil: 0 }], "Ich"));

  fireEvent.click(screen.getByRole("tab", { name: /Meine Angebote/ }));
  expect(screen.getByText("Alt")).toBeTruthy();
  click("Suche und Filter");
  click("Artefakt");
  expect(screen.queryByText("Alt")).toBeNull();
  expect(screen.getByText("Ring")).toBeTruthy();
  expect(within(screen.getByRole("dialog")).getByText("1 Karten · 1 Exemplare im Marktplatz")).toBeTruthy();
});
