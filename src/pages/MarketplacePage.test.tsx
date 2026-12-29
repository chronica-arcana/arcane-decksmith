// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { MarketListing } from "../marketplace";
import type { CardRecord } from "../types";

const load = vi.fn();
vi.mock("../marketDb", () => ({ marketplaceSupported: true, loadFilteredMarketPage: (options: unknown) => load(options) }));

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
    <MarketplacePage uid="u" collection={collection} myListings={[]} displayName="Ich" loadError=""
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
