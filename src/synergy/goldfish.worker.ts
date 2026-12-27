import { goldfish, type GoldfishInput } from "./goldfish";

// Eigener Thread: Tausende Testspiele würden sonst die 3D-Ansicht anhalten
self.onmessage = (event: MessageEvent<{ id: number; input: GoldfishInput }>) => {
  self.postMessage({ id: event.data.id, result: goldfish(event.data.input) });
};
