import { Show } from "solid-js";
import { ROLE_LABEL } from "./tier";
import type { Role } from "./types";

// Icons drawn for Rift on a 24 grid with a 2px stroke, so they share one weight. Each is a function:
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
  alert: () => <path d="M12 3 2 20h20zM12 10v4M12 17v1" />,
  // The lanes. Top, Mid and Bot are the map: its corner or its diagonal drawn solid, the rest faint.
  top: () => (
    <>
      <path d="M4 16V4h12" />
      <path d="M8 8h5v5H8z" fill="currentColor" stroke="none" />
      <path d="M20 8v12H8" opacity="0.4" />
    </>
  ),
  jungle: () => (
    <>
      <path d="M12 21V10" />
      <path d="M12 21C8 17 6 13 6 4c3 3 5 6 6 10M12 21c4-4 6-8 6-17-3 3-5 6-6 10" />
    </>
  ),
  mid: () => (
    <>
      <path d="M6 18 18 6" />
      <path d="M4 13V4h9M20 11v9h-9" opacity="0.4" />
    </>
  ),
  bot: () => (
    <>
      <path d="M20 8v12H8" />
      <path d="M11 11h5v5h-5z" fill="currentColor" stroke="none" />
      <path d="M4 16V4h12" opacity="0.4" />
    </>
  ),
  support: () => <path d="m3 6 6 2 3 3 3-3 6-2-3 6h-4l-2 9-2-9H6z" />,
} as const;

/** Each role's lane icon. */
export const LANE_ICON: Record<Role, IconName> = {
  TOP: "top",
  JUNGLE: "jungle",
  MIDDLE: "mid",
  BOTTOM: "bot",
  UTILITY: "support",
};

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

/** A player's lane in a lineup: its icon, named for the role. Empty where the game hides it. */
export function LaneMark(props: { role: Role | null }) {
  return (
    <span class="position" title={props.role ? ROLE_LABEL[props.role] : undefined}>
      <Show when={props.role}>{(r) => <Icon name={LANE_ICON[r()]} size={20} label={ROLE_LABEL[r()]} />}</Show>
    </span>
  );
}
