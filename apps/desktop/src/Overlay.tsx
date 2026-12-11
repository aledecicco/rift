import type { JSX } from "@solidjs/web";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { createSignal, For, onCleanup, Show } from "solid-js";
import { fetchSettings, itemIcon, onOverlay, onOverlayHeld, onSettings } from "./api";
import { maxOrder } from "./BuildPanel";
import { FULL_CLEAR, preciseClock } from "./clear";
import { progressParts, STATE_LABEL } from "./goals";
import { Icon } from "./icons";
import { clock } from "./PacePanel";
import { causes } from "./review";
import { DEFAULT_PREFS, REST_OPACITY } from "./settings";
import type { GoalProgress, Overlay as OverlayData } from "./types";

/**
 * The overlay's widgets, each a window of its own over the game (`overlay-pace`, `overlay-lane`,
 * `overlay-build`), so the player puts each where they look for it.
 */
export const WIDGETS = {
  pace: "Your numbers",
  lane: "Lane and jungle",
  build: "Build",
} as const;
export type Widget = keyof typeof WIDGETS;

/**
 * One widget of the in-game overlay. Together they only repeat the build picked before the game,
 * the player's own numbers and what the Tab scoreboard shows of the lane opponent. Each stays faint
 * and lets the mouse through, until Tab holds it forward and it can be dragged. A widget with
 * nothing to say shows nothing, and only its name while Tab is held, so it can still be placed.
 * How faint it stays, and whether the death recap shows, are the player's settings.
 */
export function Overlay(props: { widget: Widget }) {
  const [overlay, setOverlay] = createSignal<OverlayData | null>(null);
  const [held, setHeld] = createSignal(false);
  const [prefs, setPrefs] = createSignal(DEFAULT_PREFS);
  const stops = [onOverlay(setOverlay), onOverlayHeld(setHeld), onSettings(setPrefs)];
  fetchSettings().then(
    (p) => p && setPrefs(p),
    () => {},
  );
  onCleanup(() => stops.forEach((stop) => void stop.then((unlisten) => unlisten())));

  const drag = (event: MouseEvent) => {
    if (held() && event.button === 0) void getCurrentWindow().startDragging();
  };
  const Lines = {
    pace: (p: { o: OverlayData }) => <Pace o={p.o} recap={prefs().death_recap} />,
    lane: Lane,
    build: Build,
  }[props.widget];

  return (
    <Show when={overlay()}>
      {(o) => (
        <section
          class={{ overlay: true, held: held() }}
          style={{ "--rest": String(REST_OPACITY[prefs().overlay_rest]) }}
          aria-label={WIDGETS[props.widget]}
          onMouseDown={drag}
        >
          <Lines o={o()} />
        </section>
      )}
    </Show>
  );
}

/**
 * The player's own numbers. While the player is dead, the death recap takes their place until the
 * respawn, unless the player turned the recap off.
 */
function Pace(props: { o: OverlayData; recap: boolean }) {
  return (
    <Show
      when={props.recap && props.o.dead}
      fallback={
        <>
          <Line class="cs" label="CS/min">
            <b>{props.o.cs_per_minute.toFixed(1)}</b>
          </Line>
          <Show when={props.o.goal}>{(goal) => <GoalLine goal={goal()} />}</Show>
          <Show when={props.o.pace}>
            {(pace) => {
              const expected = () => Math.round(pace().typical.mid);
              return (
                <Line
                  class="pace"
                  label="CS"
                  title="Your CS against what players on this champion and role have by now, this patch"
                >
                  <b>{pace().cs}</b> <Gap by={pace().cs - expected()} side={pace().standing} />{" "}
                  <span class="dim">expected {expected()}</span>
                </Line>
              );
            }}
          </Show>
          <Show when={props.o.vision}>
            {(vision) => (
              <Line class="vision" label="Vision" title="Your vision score against your own usual by now in this role">
                <b>{vision().score}</b>
                <Show when={vision().usual}>
                  {(usual) => {
                    const mark = () => Math.round(usual().typical.mid);
                    return (
                      <>
                        {" "}
                        <Gap by={vision().score - mark()} side={usual().standing} />{" "}
                        <span class="dim">usual {mark()}</span>
                      </>
                    );
                  }}
                </Show>
              </Line>
            )}
          </Show>
        </>
      }
    >
      {(dead) => (
        <>
          <Line class="respawn" label="Respawn">
            <b>{clock(Math.ceil(dead().respawn))}</b>
          </Line>
          <Show when={dead().death}>
            {(death) => {
              // The review's own reading of the death, so the overlay and the review never disagree.
              const found = () => new Set(causes(death(), () => dead().killer ?? "").map((c) => c.cause));
              return (
                <>
                  <Line class="killer" label="Killed by">
                    <b>{dead().killer ?? "Turret or monster"}</b>
                  </Line>
                  <Show when={found().has("outnumbered") || found().has("duel")}>
                    <Line class="enemies" label="Enemies">
                      <b>{death().enemies}</b>
                    </Line>
                  </Show>
                  <Show when={found().has("levels") && death().killer_level}>
                    {(killer) => (
                      <Line class="levels" label="Level" title="Your level against your killer's">
                        <b>{death().level}</b> <Gap by={death().level - killer()} side="behind" />{" "}
                        <span class="dim">killer {killer()}</span>
                      </Line>
                    )}
                  </Show>
                  <Show when={found().has("unspent")}>
                    <Line class="unspent" label="Unspent">
                      <b>{gold(death().unspent_gold)}</b> <span class="dim">gold</span>
                    </Line>
                  </Show>
                </>
              );
            }}
          </Show>
          <Show when={DEATH_GOALS.has(props.o.goal?.goal.kind) && props.o.goal}>
            {(goal) => <GoalLine goal={goal()} />}
          </Show>
        </>
      )}
    </Show>
  );
}

/**
 * What is around the player: the jungler's first clear and when its camps are back, and the lane
 * opponent as the Tab scoreboard shows them. Most of the game it has nothing to say.
 */
function Lane(props: { o: OverlayData }) {
  return (
    <>
      <Show when={!props.o.dead && props.o.clear}>
        {(split) => (
          <Line
            class="clear"
            label="First clear"
            title="Your first jungle clear against your fastest full clear on this champion"
          >
            <b>{split().camp < FULL_CLEAR ? `Camp ${split().camp}/${FULL_CLEAR}` : preciseClock(split().at)}</b>
            <Show when={split().best}>
              {(best) => {
                const ahead = () => Math.round((best() - split().at) * 10) / 10;
                return (
                  <>
                    {" "}
                    <Gap by={ahead()} side={sideOf(ahead())} unit="s" />
                  </>
                );
              }}
            </Show>
          </Line>
        )}
      </Show>
      <Show when={props.o.opponent}>
        {(rival) => (
          <>
            {/* While dead, the recap's own level line speaks for the fight. */}
            <Show when={!props.o.dead && rival().level > props.o.level}>
              <Line
                class="rival"
                label="Level"
                title="Your level against your lane opponent's, as the Tab scoreboard shows them"
              >
                <b>{props.o.level}</b> <Gap by={props.o.level - rival().level} side="behind" />{" "}
                <span class="dim">
                  <span>{rival().champion}</span> {rival().level}
                </span>
              </Line>
            </Show>
            <Show when={rival().finished}>
              {(item) => (
                <Line
                  class="finished"
                  label={rival().champion}
                  title={`${rival().champion} just finished ${item().name}, as the Tab scoreboard shows`}
                >
                  <img src={itemIcon(props.o.version, item().id)} alt="" width="20" height="20" />
                  <b>{item().name}</b>
                </Line>
              )}
            </Show>
          </>
        )}
      </Show>
      <For each={RESPAWN_LINES}>
        {(line) => {
          const due = () => props.o.respawns.filter((r) => r.buff === line.buff);
          return (
            <Show when={due()[0]}>
              {(soonest) => (
                <Line class="respawns" label={line.label} title={line.title}>
                  <b>in {clock(Math.max(0, soonest().at - props.o.time))}</b>
                  <Show when={due().length > 1}>
                    {" "}
                    <span class="dim">then {due().length - 1} more</span>
                  </Show>
                </Line>
              )}
            </Show>
          );
        }}
      </For>
    </>
  );
}

/** The build picked before the game: the skill to level, the next item as the shop prices it, the path. */
function Build(props: { o: OverlayData }) {
  const nextItem = () => props.o.items.find((i) => !i.owned)?.item.id;
  return (
    <>
      <Show when={props.o.next_skill}>
        {(skill) => (
          <>
            <Line class={skill().now ? "skill now" : "skill"} label={skill().now ? "Level up" : "Next level"}>
              <kbd>{skill().ability}</kbd>
            </Line>
            <Line class="max" label="Max">
              <b>{maxOrder(props.o.skill_order).join(" › ")}</b>
            </Line>
          </>
        )}
      </Show>
      <Show when={props.o.next_item}>
        {(next) => (
          <>
            <Show when={props.o.items.find((i) => !i.owned)}>
              {(entry) => (
                <Line class="next-item" label="Next item">
                  <img src={itemIcon(props.o.version, entry().item.id)} alt="" width="24" height="24" />
                  <b>{entry().item.name}</b>
                </Line>
              )}
            </Show>
            <Line class={next().gold ? "gold" : "gold ready"} label="Gold">
              {next().gold ? (
                <>
                  <b>{gold(next().gold)}</b> <span class="dim">to go</span>
                </>
              ) : (
                <b>In hand</b>
              )}
            </Line>
            <Show when={next().parts.length > 0}>
              <ol class="parts" aria-label="Its parts">
                <For each={next().parts}>
                  {(part) => (
                    <li class={{ held: part.price === null, affordable: part.affordable }} title={part.item.name}>
                      <img src={itemIcon(props.o.version, part.item.id)} alt={part.item.name} width="20" height="20" />
                      <Show when={part.price}>{(price) => <b>{gold(price())}</b>}</Show>
                    </li>
                  )}
                </For>
              </ol>
            </Show>
          </>
        )}
      </Show>
      <ol class="path" aria-label="Build path">
        <For each={props.o.items}>
          {(entry) => (
            <li class={{ owned: entry.owned, next: entry.item.id === nextItem() }} title={entry.item.name}>
              <img src={itemIcon(props.o.version, entry.item.id)} alt={entry.item.name} width="28" height="28" />
            </li>
          )}
        </For>
      </ol>
    </>
  );
}

const gold = (n: number) => n.toLocaleString("en-US");

/** Focus goals about deaths, which the death recap keeps. */
const DEATH_GOALS = new Set<GoalProgress["goal"]["kind"] | undefined>(["deaths", "deaths_before_ten"]);

/**
 * Small camps and buffs come back on lines of their own, a buff taking five minutes and the rest
 * 2:15. Each line counts down to the soonest and says how many follow: one number to read.
 */
const RESPAWN_LINES = [
  { label: "Next camp", buff: false, title: "Until the next camp of your first clear is back" },
  { label: "Next buff", buff: true, title: "Until the next buff of your first clear is back" },
] as const;

/**
 * One line of the overlay, read in a glance: a label in the fixed first column, then a hero in Saira
 * caps, then at most a gap and a short dim detail.
 */
function Line(props: { class: string; label: string; title?: string; children: JSX.Element }) {
  return (
    <p class={props.class} title={props.title}>
      <span class="label">{props.label}</span> {props.children}
    </p>
  );
}

/** The focus goal, its state as the label in the side colours. */
function GoalLine(props: { goal: GoalProgress }) {
  const parts = () => progressParts(props.goal);
  return (
    <Line class={`goal ${props.goal.state}`} label={STATE_LABEL[props.goal.state]}>
      <b>{parts().value}</b>
      <Show when={parts().detail}>
        {(detail) => (
          <>
            {" "}
            <span class="dim">{detail()}</span>
          </>
        )}
      </Show>
    </Line>
  );
}

type Side = "ahead" | "behind" | "even";

/** The side a gap falls on by its sign alone. */
const sideOf = (by: number): Side => (by > 0 ? "ahead" : by < 0 ? "behind" : "even");

/**
 * How far the player is from a mark, `by` above it or below: ahead with an up arrow, behind with a
 * down arrow, in the side colours; even signed and uncoloured, or "Even" when level. Colour is never
 * the only signal.
 */
function Gap(props: { by: number; side: Side; unit?: "s" }) {
  const amount = () => {
    const n = Math.abs(props.by);
    return props.unit === "s" ? `${n.toFixed(1)} s` : `${n}`;
  };
  return (
    <b class={["gap", props.side]}>
      <Show when={props.side !== "even"} fallback={props.by === 0 ? "Even" : `${props.by > 0 ? "+" : "−"}${amount()}`}>
        <Icon name={props.side === "ahead" ? "up" : "down"} size={12} label={props.side} />
        {amount()}
      </Show>
    </b>
  );
}
