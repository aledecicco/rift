// Drives the built app through tauri-driver, which forwards WebDriver to msedgedriver and WebView2.
// RIFT_APP is the app binary; TAURI_DRIVER and MSEDGEDRIVER point at the two drivers.
import { type ChildProcess, spawn } from "node:child_process";

let driver: ChildProcess | undefined;

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

export const config: WebdriverIO.Config = {
  runner: "local",
  specs: ["./specs/**/*.ts"],
  maxInstances: 1,
  hostname: "127.0.0.1",
  port: 4444,
  capabilities: [{ "tauri:options": { application: required("RIFT_APP") } } as WebdriverIO.Capabilities],
  logLevel: "warn",
  framework: "mocha",
  reporters: ["spec"],
  // Data Dragon is fetched live, so allow for a slow first load.
  waitforTimeout: 20_000,
  mochaOpts: { ui: "bdd", timeout: 90_000 },

  onPrepare() {
    driver = spawn(required("TAURI_DRIVER"), ["--native-driver", required("MSEDGEDRIVER")], {
      stdio: ["ignore", "inherit", "inherit"],
    });
  },
  onComplete() {
    driver?.kill();
  },
};
