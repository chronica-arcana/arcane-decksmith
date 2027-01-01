import { simulateGame, slotsOf, type SimResult } from "../../worker/game/src/simulate.js";
import type { Setup } from "./prepare";

export type WorkerRequest = { type: "setup"; setup: Setup } | { type: "play"; seed: number; version: "a" | "b" };
export type WorkerReply = { seed: number; version: "a" | "b"; result: SimResult };

let setup: Setup | null = null;
let slots: string[] | null = null;
const defCache = new Map<string, unknown>();

// Eigener Thread: Eine Partie mit vier Bots rechnet etwa eine Sekunde
self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const message = event.data;
  if (message.type === "setup") {
    setup = message.setup;
    slots = slotsOf(setup.deck);
    return;
  }
  if (!setup) return;
  const { deck, other, opponents, facts } = setup;
  // Beide Versionen nutzen die Plätze der ersten: Gemeinsame Karten liegen so an derselben Stelle der Bibliothek
  const result = simulateGame({ deck: message.version === "b" && other ? { ...other, deckId: deck.deckId } : deck, opponents, facts, seed: message.seed, defCache, slots });
  self.postMessage({ seed: message.seed, version: message.version, result } satisfies WorkerReply);
};
