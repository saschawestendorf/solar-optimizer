import { prepare } from "@/lib/sim/engine";
import { optimize } from "@/lib/sim/optimize";
import type { Scenario, Weather } from "@/lib/sim/types";

/** Rechnet die Rastersuche im Hintergrund, damit die Oberfläche bedienbar bleibt. */
self.onmessage = (event: MessageEvent<{ scenario: Scenario; weather: Weather }>) => {
  try {
    const { scenario, weather } = event.data;
    const prepared = prepare(scenario, weather);
    const result = optimize(prepared, scenario, (done, total) => self.postMessage({ type: "progress", done, total }));
    self.postMessage({ type: "done", result });
  } catch (e) {
    self.postMessage({ type: "error", message: e instanceof Error ? e.message : "Optimierung fehlgeschlagen" });
  }
};
