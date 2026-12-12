import { fireEvent, screen } from "@solidjs/testing-library";
import { flush } from "solid-js";

/** What the tooltip says while the pointer rests on `anchor`: an empty string when it has none. */
export async function tipOf(anchor: Element | null | undefined): Promise<string> {
  if (!anchor) throw new Error("nothing to hover");
  fireEvent.pointerEnter(anchor);
  // Longer than the rest before a tooltip shows.
  await new Promise((shown) => setTimeout(shown, 200));
  flush();
  const text = screen.queryByRole("tooltip")?.textContent ?? "";
  fireEvent.pointerLeave(anchor);
  flush();
  return text;
}
