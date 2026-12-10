import { createSignal, For, Show } from "solid-js";
import { Icon } from "./icons";
import { REGIONS, type Region } from "./types";

/** The names players use for each platform. */
export const REGION_LABEL: Record<Region, string> = {
  BR1: "BR",
  EUN1: "EUNE",
  EUW1: "EUW",
  JP1: "JP",
  KR: "KR",
  LA1: "LAN",
  LA2: "LAS",
  ME1: "ME",
  NA1: "NA",
  OC1: "OCE",
  RU: "RU",
  SG2: "SEA",
  TR1: "TR",
  TW2: "TW",
  VN2: "VN",
};

/** The tag Riot gives a new Riot ID on each platform; most players keep it. */
export const DEFAULT_TAG: Record<Region, string> = {
  BR1: "BR1",
  EUN1: "EUNE",
  EUW1: "EUW",
  JP1: "JP1",
  KR: "KR1",
  LA1: "LAN",
  LA2: "LAS",
  ME1: "ME1",
  NA1: "NA1",
  OC1: "OCE",
  RU: "RU",
  SG2: "SG2",
  TR1: "TR1",
  TW2: "TW2",
  VN2: "VN2",
};

/** A Riot ID as typed: a name alone takes the platform's default tag. */
export const withTag = (typed: string, region: Region) =>
  typed.includes("#") ? typed : `${typed}#${DEFAULT_TAG[region]}`;

/**
 * Finds a player by Riot ID. It looks on the player's own region until they pick another from the
 * tag in the field, which shows every region at once.
 */
export function PlayerSearch(props: { region: Region; onFind: (region: Region, riotId: string) => void }) {
  const [chosen, setChosen] = createSignal<Region | null>(null);
  const region = () => chosen() ?? props.region;
  const [riotId, setRiotId] = createSignal("");
  const [picking, setPicking] = createSignal(false);
  let input: HTMLInputElement | undefined;

  const submit = (e: SubmitEvent) => {
    e.preventDefault();
    const id = riotId().trim();
    if (id) props.onFind(region(), withTag(id, region()));
  };
  const pick = (r: Region) => {
    setChosen(r);
    setPicking(false);
    input?.focus();
  };

  return (
    <form
      class="player-search"
      aria-label="Find a player"
      onSubmit={submit}
      onKeyDown={(e) => e.key === "Escape" && setPicking(false)}
      onFocusOut={(e) => e.currentTarget.contains(e.relatedTarget as Node | null) || setPicking(false)}
    >
      <button
        type="button"
        class="region-tag"
        aria-label={`Region: ${REGION_LABEL[region()]}`}
        aria-expanded={picking() ? "true" : "false"}
        onClick={() => setPicking(!picking())}
      >
        {REGION_LABEL[region()]}
        <Icon name="down" size={14} />
      </button>
      <input
        ref={input}
        type="search"
        aria-label="Riot ID"
        placeholder="Name#TAG"
        value={riotId()}
        onInput={(e) => setRiotId(e.currentTarget.value)}
      />
      <button type="submit" aria-label="Find player">
        <Icon name="search" />
      </button>
      <Show when={picking()}>
        <fieldset class="segmented region-grid" aria-label="Region">
          <For each={REGIONS}>
            {(r) => (
              <button type="button" aria-pressed={r === region() ? "true" : "false"} onClick={() => pick(r)}>
                {REGION_LABEL[r]}
              </button>
            )}
          </For>
        </fieldset>
      </Show>
    </form>
  );
}
