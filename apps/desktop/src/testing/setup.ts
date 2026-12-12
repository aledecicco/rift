// Fails any test during which Solid's dev build reports a diagnostic. Each one is a real defect
// (a read that never updates, a write in the wrong scope), and vitest hides the console output of
// passing tests, so a warning alone goes unseen.
import { afterEach } from "vitest";
import diagnostics from "../../node_modules/solid-js/diagnostics.json";
import { clearToasts } from "../Toast";

const diagnostic = new RegExp(`\\[(${diagnostics.map((d) => d.code).join("|")})\\]`);

const reported: string[] = [];
for (const level of ["error", "warn", "info", "log", "debug"] as const) {
  const original = console[level];
  console[level] = (...args: unknown[]) => {
    const first = String(args[0] ?? "");
    if (diagnostic.test(first)) reported.push(first.split("\n")[0] ?? first);
    original(...args);
  };
}

afterEach(() => {
  if (reported.length === 0) return;
  const found = reported.splice(0);
  throw new Error(`Solid reported ${found.length} diagnostic(s):\n${[...new Set(found)].join("\n")}`);
});

// A toast outlives the test that raised it unless it is put away.
afterEach(clearToasts);
