import type { JSX } from "@solidjs/web";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { createSignal, For, onCleanup, Show } from "solid-js";
import { fetchSettings, onOverlay, onOverlayHeld, onSettings } from "./api";
import { maxOrder } from "./BuildPanel";
import { FULL_CLEAR, preciseClock } from "./clear";
import { clock, whole } from "./format";
import { ItemIcon } from "./GameIcons";
import { progressParts, STATE_LABEL } from "./goals";
import { Icon } from "./icons";
import { causes } from "./review";
import { DEFAULT_PREFS, REST_OPACITY } from "./settings";
import type { GoalProgress, Overlay as OverlayData } from "./types";

/**
 * The overlay's widgets, each a window of its own over the game (`overlay-pace`, `overlay-lane`,
 * `overlay-jungle`, `overlay-build`, `overlay-death`, `overlay-spikes`), so the player puts each
 * where they look for it. Each always shows the same kind of thing, in the same rows.
 */
export const WIDGETS = {
  pace: "Your numbers",
  lane: "Lane",
  jungle: "Jungle",
  build: "Build",
  death: "Death recap",
  spikes: "Power spikes",
} as const;
export type Widget = keyof typeof WIDGETS;

/**
 * One widget of the in-game overlay. Together they only repeat the build picked before the game,
 * the player's own numbers and what the Tab scoreboard shows of the lane opponent. Each stays faint
 * and lets the mouse through, until Tab holds it forward and it can be dragged. A widget with
 * nothing to say shows nothing, and only its name while Tab is held, so it can still be placed.
 * How faint it stays is the player's setting.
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
    pace: Pace,
    lane: Lane,
    jungle: Jungle,
    build: Build,
    spikes: Spikes,
    // The recap is the player's to turn off.
    death: (p: { o: OverlayData }) => (
      <Show when={prefs().death_recap}>
        <Death o={p.o} />
      </Show>
    ),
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
 * The player's own numbers, the same rows all game: CS a minute, the focus goal when one is set,
 * CS (against the usual while there is one to stand against) and vision (against their own usual
 * once lanes settle).
 */
function Pace(props: { o: OverlayData }) {
  return (
    <>
      <Line class="cs" label="CS/min">
        <b>{props.o.cs_per_minute.toFixed(1)}</b>
      </Line>
      <Show when={props.o.goal}>{(goal) => <GoalLine goal={goal()} />}</Show>
      <Show
        when={props.o.pace}
        fallback={
          <Line class="pace" label="CS">
            <b>{props.o.cs}</b>
          </Line>
        }
      >
        {(pace) => {
          const expected = () => Math.round(pace().typical.mid);
          return (
            <Line class="pace" label="CS">
              <b>{pace().cs}</b> <Gap by={pace().cs - expected()} side={pace().standing} />{" "}
              <span class="dim">expected {expected()}</span>
            </Line>
          );
        }}
      </Show>
      <Show when={props.o.vision}>
        {(vision) => (
          <Line class="vision" label="Vision">
            <b>{vision().score}</b>
            <Show when={vision().usual}>
              {(usual) => {
                const mark = () => Math.round(usual().typical.mid);
                return (
                  <>
                    {" "}
                    <Gap by={vision().score - mark()} side={usual().standing} /> <span class="dim">usual {mark()}</span>
                  </>
                );
              }}
            </Show>
          </Line>
        )}
      </Show>
    </>
  );
}

/**
 * The death recap, a widget of its own that is only there while the player is dead: the respawn,
 * who killed them and what the scoreboard showed around it.
 */
function Death(props: { o: OverlayData }) {
  return (
    <Show when={props.o.dead}>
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
                      <Line class="levels" label="Level">
                        <b>{death().level}</b> <Gap by={death().level - killer()} side="behind" />{" "}
                        <span class="dim">killer {killer()}</span>
                      </Line>
                    )}
                  </Show>
                  <Show when={found().has("unspent")}>
                    <Line class="unspent" label="Unspent">
                      <b>{whole(death().unspent_gold)}</b> <span class="dim">gold</span>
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
 * The lane, the same two rows all game: the player's level and CS against the lane opponent's, as
 * the Tab scoreboard shows them. Nothing else ever takes a row here.
 */
function Lane(props: { o: OverlayData }) {
  return (
    <Show when={props.o.opponent}>
      {(rival) => {
        const levels = () => props.o.level - rival().level;
        return (
          <>
            <Line class="rival" label="Level">
              <b>{props.o.level}</b> <Gap by={levels()} side={sideOf(levels())} />{" "}
              <span class="dim">
                <span>{rival().champion}</span> {rival().level}
              </span>
            </Line>
            {/* The game tells only part of an enemy jungler's CS, so a jungler's CS stands against its target instead. */}
            <Show when={rival().cs} fallback={<Target o={props.o} />}>
              {(theirs) => {
                const cs = () => props.o.cs - theirs();
                return (
                  <Line class="rival-cs" label="Lane CS">
                    {/* The game counts CS in tens and Crit counts on between them: a gap under ten says neither is ahead. */}
                    <b>{props.o.cs}</b> <Gap by={cs()} side={Math.abs(cs()) < 10 ? "even" : sideOf(cs())} />{" "}
                    <span class="dim">
                      <span>{rival().champion}</span> {theirs()}
                    </span>
                  </Line>
                );
              }}
            </Show>
          </>
        );
      }}
    </Show>
  );
}

/**
 * The jungle, for junglers only, the same three rows all game: the first clear (each camp's time
 * as it falls, then the clear's own time, which stays), the next camp back and the next buff back,
 * a dash while none is due.
 */
function Jungle(props: { o: OverlayData }) {
  return (
    <Show when={props.o.clear}>
      {(split) => (
        <>
          <Line class="clear" label="First clear">
            <Show
              when={split().camp > 0}
              fallback={
                <Show when={!split().over} fallback={<b class="none">–</b>}>
                  <b>0/{FULL_CLEAR}</b>
                  <Show when={split().goal}>
                    {(goal) => (
                      <>
                        {" "}
                        <span class="dim">best {preciseClock(goal())}</span>
                      </>
                    )}
                  </Show>
                </Show>
              }
            >
              <b>{preciseClock(split().at)}</b>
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
              <Show when={split().camp < FULL_CLEAR}>
                {" "}
                <span class="dim">
                  {split().camp}/{FULL_CLEAR}
                </span>
              </Show>
            </Show>
          </Line>
          <For each={RESPAWN_LINES}>
            {(line) => {
              const due = () => props.o.respawns.filter((r) => r.buff === line.buff);
              return (
                <Line class="respawns" label={line.label}>
                  <Show when={due()[0]} fallback={<b class="none">–</b>}>
                    {(soonest) => (
                      <>
                        <b>in {clock(Math.max(0, soonest().at - props.o.time))}</b>
                        <Show when={due().length > 1}>
                          {" "}
                          <span class="dim">then {due().length - 1} more</span>
                        </Show>
                      </>
                    )}
                  </Show>
                </Line>
              );
            }}
          </For>
        </>
      )}
    </Show>
  );
}

/**
 * Power spikes, and only those: for a few seconds after the lane opponent finishes a legendary
 * item or reaches a level their ultimate comes or grows at, who, then what, each on a labelled
 * line. Empty the rest of the game.
 */
function Spikes(props: { o: OverlayData }) {
  return (
    <For each={props.o.spikes}>
      {(spike) => (
        <>
          <Line class="spike" label="Spike">
            <b>{spike.champion}</b>
          </Line>
          {spike.kind === "item" ? (
            <Line class="spike-what" label="Finished">
              <ItemIcon item={spike.item} version={props.o.version} size={20} decorative tip={false} />
              <b>{spike.item.name}</b>
            </Line>
          ) : (
            <Line class="spike-what" label="Reached">
              <b>Level {spike.level}</b> <span class="dim">{spike.level === 6 ? "ultimate" : "ultimate up"}</span>
            </Line>
          )}
        </>
      )}
    </For>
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
                  <ItemIcon item={entry().item} version={props.o.version} size={24} decorative tip={false} />
                  <b>{entry().item.name}</b>
                </Line>
              )}
            </Show>
            <Line class={next().gold ? "gold" : "gold ready"} label="Gold">
              {next().gold ? (
                <>
                  <b>{whole(next().gold)}</b> <span class="dim">to go</span>
                </>
              ) : (
                <b>In hand</b>
              )}
            </Line>
            <Show when={next().parts.length > 0}>
              <ol class="parts" aria-label="Its parts">
                <For each={next().parts}>
                  {(part) => (
                    <li class={{ held: part.price === null, affordable: part.affordable }}>
                      <ItemIcon item={part.item} version={props.o.version} size={20} />
                      <Show when={part.price}>{(price) => <b>{whole(price())}</b>}</Show>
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
            <li class={{ owned: entry.owned, next: entry.item.id === nextItem() }}>
              <ItemIcon item={entry.item} version={props.o.version} size={28} />
            </li>
          )}
        </For>
      </ol>
    </>
  );
}

/** Focus goals about deaths, which the death recap keeps. */
const DEATH_GOALS = new Set<GoalProgress["goal"]["kind"] | undefined>(["deaths", "deaths_before_ten"]);

/**
 * Small camps and buffs come back on lines of their own, a buff taking five minutes and the rest
 * 2:15. Each line counts down to the soonest and says how many follow: one number to read.
 */
const RESPAWN_LINES = [
  { label: "Next camp", buff: false },
  { label: "Next buff", buff: true },
] as const;

/**
 * One line of the overlay, read in a glance: a label in the fixed first column, then a hero in Saira
 * caps, then at most a gap and a short dim detail.
 */
function Line(props: { class: string; label: string; children: JSX.Element }) {
  return (
    <p class={props.class}>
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

/** The player's CS against the expected CS for the champion and role at this second; their CS alone without one. */
function Target(props: { o: OverlayData }) {
  return (
    <Line class="rival-cs" label="CS">
      <Show when={props.o.pace} fallback={<b>{props.o.cs}</b>}>
        {(pace) => {
          const target = () => Math.round(pace().typical.mid);
          return (
            <>
              <b>{pace().cs}</b> <Gap by={pace().cs - target()} side={pace().standing} />{" "}
              <span class="dim">target {target()}</span>
            </>
          );
        }}
      </Show>
    </Line>
  );
}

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
