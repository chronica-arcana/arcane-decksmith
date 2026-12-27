import { useEffect, useState } from "react";
import type { GoldfishInput, GoldfishResult } from "./goldfish";

type Listener = (result: GoldfishResult | null | undefined) => void;

let worker: Worker | null = null;
let nextId = 1;
const waiting = new Map<number, Listener>();

function startWorker(): Worker | null {
  if (worker || typeof Worker === "undefined") return worker;
  worker = new Worker(new URL("./goldfish.worker.ts", import.meta.url), { type: "module" });
  worker.onmessage = (event: MessageEvent<{ id: number; result: GoldfishResult | null }>) => {
    waiting.get(event.data.id)?.(event.data.result);
    waiting.delete(event.data.id);
  };
  worker.onerror = () => {
    for (const listener of waiting.values()) listener(undefined);
    waiting.clear();
    worker?.terminate();
    worker = null;
  };
  return worker;
}

/** Kurz warten, damit schnelle Änderungen hintereinander nur einmal gerechnet werden. */
const DELAY = 200;

export interface GoldfishState {
  /** Zuletzt berechnetes Ergebnis; `null`, wenn sich das Deck nicht durchspielen lässt. */
  result: GoldfishResult | null;
  status: "pending" | "ready" | "failed";
}

/** Spielt das Deck im Hintergrund durch. Bei Änderungen bleibt das alte Ergebnis bis zum neuen stehen. */
export function useGoldfish(input: GoldfishInput | null): GoldfishState {
  const [done, setDone] = useState<{ input: GoldfishInput; result: GoldfishResult | null; failed: boolean } | null>(null);
  useEffect(() => {
    if (!input) return;
    const id = nextId++;
    const timer = setTimeout(() => {
      const target = startWorker();
      const finish: Listener = result => setDone({ input, result: result ?? null, failed: result === undefined });
      if (!target) return finish(undefined);
      waiting.set(id, finish);
      target.postMessage({ id, input });
    }, DELAY);
    return () => {
      clearTimeout(timer);
      waiting.delete(id);
    };
  }, [input]);
  return { result: done?.result ?? null, status: !done || done.input !== input ? "pending" : done.failed ? "failed" : "ready" };
}
