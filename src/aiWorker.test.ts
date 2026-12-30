import { afterEach, expect, it, vi } from "vitest";
import { postAiWorker } from "./aiWorker";

vi.mock("./auth", () => ({ getSession: async () => ({ user: { uid: "u", email: null }, accessToken: "tok" }) }));
afterEach(() => vi.unstubAllGlobals());
const answer = (status: number, body: unknown) => {
  const mock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () => new Response(JSON.stringify(body), { status }));
  vi.stubGlobal("fetch", mock);
  return mock;
};

it("sendet Pfad und Anmeldung", async () => {
  const mock = answer(200, { ok: 1 });
  expect(await postAiWorker("/card-advice", { a: 1 })).toEqual({ ok: 1 });
  expect(mock.mock.calls[0][0]).toMatch(/[^/]\/card-advice$/);
  expect(mock.mock.calls[0][1].headers).toMatchObject({ Authorization: "Bearer tok" });
});
it("erklärt einen veralteten Worker und reicht Fehlertexte durch", async () => {
  answer(404, { error: "Endpunkt nicht gefunden." });
  await expect(postAiWorker("/card-advice", {})).rejects.toThrow("KI-Worker muss aktualisiert werden");
  answer(429, { error: "Limit." });
  await expect(postAiWorker("/card-advice", {})).rejects.toThrow("Limit.");
});
