import { cleanup, fireEvent, render, screen } from "@solidjs/testing-library";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, describe, expect, test } from "vitest";
import { SignIn } from "./SignIn";

afterEach(async () => {
  cleanup();
  await new Promise((resolve) => setTimeout(resolve, 0));
  clearMocks();
});

const caps = { puuid: "p", riot_id: { game_name: "Caps", tag_line: "EUW" } };

function serve(answers: Record<string, () => unknown>) {
  const calls: string[] = [];
  mockIPC((cmd) => {
    calls.push(cmd);
    const answer = answers[cmd];
    if (!answer) throw new Error(`unexpected ${cmd}`);
    return answer();
  });
  return calls;
}

describe("SignIn", () => {
  test("signs in through the browser and out again", async () => {
    let finish: (a: typeof caps) => void = () => {};
    const calls = serve({
      account: () => null,
      sign_in: () => new Promise((resolve) => (finish = resolve)),
      sign_out: () => null,
    });
    render(() => <SignIn />);
    fireEvent.click(await screen.findByRole("button", { name: "Sign in with Riot" }));
    expect(await screen.findByText("Finish signing in in your browser…")).toBeTruthy();
    finish(caps);
    expect((await screen.findByText("Caps")).textContent).toBe("Caps#EUW");

    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(await screen.findByRole("button", { name: "Sign in with Riot" })).toBeTruthy();
    expect(calls).toEqual(["account", "sign_in", "sign_out"]);
  });

  test("stays off while the boards are not open", async () => {
    const calls = serve({ account: () => null });
    render(() => <SignIn online={false} />);
    const button = (await screen.findByRole("button", { name: "Sign in with Riot" })) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(button.title).toBe("Not open yet");
    fireEvent.click(button);
    expect(calls).toEqual(["account"]);
  });

  test("starts signed in, and says what went wrong", async () => {
    serve({
      account: () => caps,
      sign_out: () => {
        throw "the server is down";
      },
    });
    const { unmount } = render(() => <SignIn />);
    fireEvent.click(await screen.findByRole("button", { name: "Sign out" }));
    expect((await screen.findByRole("alert")).textContent?.trim()).toBe("Could not sign out. the server is down");
    unmount();

    serve({
      account: () => {
        throw "no state";
      },
      sign_in: () => {
        throw "Sign in with Riot is not available yet";
      },
    });
    render(() => <SignIn />);
    fireEvent.click(await screen.findByRole("button", { name: "Sign in with Riot" }));
    expect((await screen.findByRole("alert")).textContent?.trim()).toBe(
      "Could not sign in. Sign in with Riot is not available yet",
    );
    expect(screen.getByRole("button", { name: "Sign in with Riot" })).toBeTruthy();
  });
});
