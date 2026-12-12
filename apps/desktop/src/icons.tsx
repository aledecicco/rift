import { Show } from "solid-js";
import { tip } from "./Tooltip";
import { ROLE_LABEL } from "./tier";
import type { Role } from "./types";

// Icons drawn for Crit on a 24 grid with a 2px stroke, so they share one weight. Each is a function:
// a JSX element is one DOM node, and a second icon of the same name would take it from the first.
const PATHS = {
  play: () => <path d="M7 4.5v15l12-7.5z" fill="currentColor" stroke="none" />,
  search: () => (
    <>
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="m15.5 15.5 5 5" />
    </>
  ),
  up: () => <path d="m6 14 6-6 6 6" />,
  down: () => <path d="m6 10 6 6 6-6" />,
  right: () => <path d="m9 6 6 6-6 6" />,
  back: () => <path d="m15 6-6 6 6 6" />,
  close: () => <path d="m6 6 12 12M18 6 6 18" />,
  replay: () => (
    <>
      <path d="M4 12a8 8 0 1 0 2.4-5.7" />
      <path d="M4 4v4h4" />
    </>
  ),
  chart: () => <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />,
  trophy: () => (
    <>
      <path d="M8 4h8v5a4 4 0 0 1-8 0z" />
      <path d="M8 6H4a3 3 0 0 0 4 4M16 6h4a3 3 0 0 1-4 4M12 13v4M8 20h8" />
    </>
  ),
  calendar: () => (
    <>
      <rect x="4" y="5" width="16" height="15" />
      <path d="M4 10h16M9 3v4M15 3v4" />
    </>
  ),
  film: () => (
    <>
      <rect x="3" y="5" width="18" height="14" />
      <path d="M7 5v14M17 5v14M3 12h4M17 12h4" />
    </>
  ),
  note: () => <path d="M5 4h14v12l-4 4H5zM15 20v-4h4" />,
  settings: () => (
    <>
      <path d="M3 7h10M19 7h2M3 17h2M11 17h10" />
      <rect x="13" y="4.5" width="5" height="5" />
      <rect x="5" y="14.5" width="5" height="5" />
    </>
  ),
  user: () => (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1" />
    </>
  ),
  alert: () => <path d="M12 3 2 20h20zM12 10v4M12 17v1" />,
  tower: () => <path d="M6 21h12M8 21V10h8v11M6 10h12V4h-3v2h-2V4h-2v2H9V4H6z" />,
  inhibitor: () => <path d="m12 3 6 9-6 9-6-9zM9 12h6" />,
  monster: () => <path d="m4 4 4 5h8l4-5M8 9v5l4 6 4-6V9M10 13h.01M14 13h.01" />,
} as const;

export type IconName = keyof typeof PATHS;

/** An icon is decoration beside its words; with a `label` it stands alone and is named by it. */
export function Icon(props: { name: IconName; size?: number; label?: string }) {
  return (
    <svg
      class="icon"
      viewBox="0 0 24 24"
      width={props.size ?? 16}
      height={props.size ?? 16}
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="square"
      role={props.label ? "img" : undefined}
      aria-label={props.label}
      aria-hidden={props.label ? undefined : "true"}
    >
      {PATHS[props.name]()}
    </svg>
  );
}

/**
 * Riot's own position icons, as the League client draws them (CommunityDragon,
 * plugins/rcp-fe-lol-static-assets/global/default/svg/position-*.svg), filled with currentColor so
 * they take the colour of what holds them. Top, Mid and Bot keep the rest of the map at Riot's half strength.
 */
const LANES: Record<Role, { solid: string; faint?: string }> = {
  TOP: {
    solid: "M4 4 4.003 28.045 9 23 9 9 23 9 28.045 4.003Z",
    faint: "M21,14H14v7h7V14Zm5-3V26L11.014,26l-4,4H30V7.016Z",
  },
  JUNGLE: {
    solid:
      "M25,3c-2.128,3.3-5.147,6.851-6.966,11.469A42.373,42.373,0,0,1,20,20a27.7,27.7,0,0,1,1-3C21,12.023,22.856,8.277,25,3ZM13,20c-1.488-4.487-4.76-6.966-9-9,3.868,3.136,4.422,7.52,5,12l3.743,3.312C14.215,27.917,16.527,30.451,17,31c4.555-9.445-3.366-20.8-8-28C11.67,9.573,13.717,13.342,13,20Zm8,5a15.271,15.271,0,0,1,0,2l4-4c0.578-4.48,1.132-8.864,5-12C24.712,13.537,22.134,18.854,21,25Z",
  },
  MIDDLE: {
    solid: "M25 4 4 25 4 30 9 30 30 9 30 4Z",
    faint: "M30,12.968l-4.008,4L26,26H17l-4,4H30ZM16.979,8L21,4H4V20.977L8,17,8,8h8.981Z",
  },
  BOTTOM: {
    solid: "M29.997 5.955 25 11 25 25 11 25 5.955 29.997 30 30Z",
    faint: "M13,20h7V13H13v7ZM4,4V26.984l3.955-4L8,8,22.986,8l4-4H4Z",
  },
  UTILITY: {
    solid:
      "M26,13c3.535,0,8-4,8-4H23l-3,3,2,7,5-2-3-4h2ZM22,5L20.827,3H13.062L12,5l5,6Zm-5,9-1-1L13,28l4,3,4-3L18,13ZM11,9H0s4.465,4,8,4h2L7,17l5,2,2-7Z",
  },
};

/** A lane's icon: decoration beside its word; with a `label` it stands alone and is named by it. */
export function LaneIcon(props: { lane: Role; size?: number; label?: string }) {
  return (
    <svg
      class="icon"
      viewBox="0 0 34 34"
      width={props.size ?? 16}
      height={props.size ?? 16}
      fill="currentColor"
      fill-rule="evenodd"
      role={props.label ? "img" : undefined}
      aria-label={props.label}
      aria-hidden={props.label ? undefined : "true"}
    >
      <Show when={LANES[props.lane].faint}>{(d) => <path d={d()} opacity="0.5" />}</Show>
      <path d={LANES[props.lane].solid} />
    </svg>
  );
}

/** A player's lane in a lineup: its icon, named for the role. Empty where the game hides it. */
export function LaneMark(props: { lane: Role | null }) {
  return (
    <span class="position" ref={tip(() => (props.lane ? ROLE_LABEL[props.lane] : undefined))}>
      <Show when={props.lane}>{(r) => <LaneIcon lane={r()} size={20} label={ROLE_LABEL[r()]} />}</Show>
    </span>
  );
}
