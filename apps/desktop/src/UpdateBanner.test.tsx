import { cleanup, render, screen } from "@solidjs/testing-library";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test } from "vitest";
import { UpdateBanner } from "./UpdateBanner";

afterEach(() => {
  cleanup();
  clearMocks();
});

function serve(update: string | null | Error, install: () => Promise<void> = async () => {}) {
  const calls: string[] = [];
  mockIPC(async (cmd) => {
    calls.push(cmd);
    if (cmd === "check_update") {
      if (update instanceof Error) throw update.message;
      return update;
    }
    if (cmd === "install_update") return install();
    throw new Error(`unexpected command ${cmd}`);
  });
  return calls;
}

describe("UpdateBanner", () => {
  test("offers a newer version", async () => {
    serve("0.2.0");
    render(() => <UpdateBanner />);
    expect(await screen.findByText("Rift 0.2.0 is available.")).toBeTruthy();
  });

  test("shows nothing when the app is current", async () => {
    const calls = serve(null);
    render(() => <UpdateBanner />);
    await expect.poll(() => calls).toContain("check_update");
    expect(screen.queryByRole("status")).toBeNull();
  });

  test("shows nothing when the check fails, so the app stays usable offline", async () => {
    const calls = serve(new Error("update: network unreachable"));
    render(() => <UpdateBanner />);
    await expect.poll(() => calls).toContain("check_update");
    expect(screen.queryByRole("status")).toBeNull();
  });

  test("installs on click and disables the button meanwhile", async () => {
    let finish = () => {};
    const calls = serve("0.2.0", () => new Promise<void>((resolve) => (finish = resolve)));
    const user = userEvent.setup();
    render(() => <UpdateBanner />);

    await user.click(await screen.findByRole("button", { name: "Update and restart" }));
    const button = await screen.findByRole("button", { name: "Installing…" });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    expect(calls).toContain("install_update");
    finish();
  });

  test("says so when the install fails", async () => {
    serve("0.2.0", async () => {
      throw "update: signature mismatch";
    });
    const user = userEvent.setup();
    render(() => <UpdateBanner />);

    await user.click(await screen.findByRole("button", { name: "Update and restart" }));
    expect(await screen.findByText("The update failed. Try again later.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Update and restart" })).toBeTruthy();
  });
});
