import { For, Show } from "solid-js";
import { effectLines, mostForGold } from "./against";
import { championArt, itemIcon } from "./api";
import { BadgePlate } from "./BadgePlates";
import type { Rarity } from "./badges";
import { Icon, type IconName } from "./icons";
import { type Against, against, type Entry, lines, OBJECTIVE_ICON, timeline } from "./liveMoments";
import { clock } from "./PacePanel";
import { causes } from "./review";
import type { LiveTrack, LiveView } from "./types";

const whole = (n: number) => n.toLocaleString("en-US");

/**
 * The player's numbers now, as lower thirds on the in-game stage: the respawn countdown first while
 * dead. No game clock: the game shows its own, and the timeline carries the times that matter.
 */
export function LiveThirds(props: { view: LiveView }) {
  const s = () => props.view.score;
  return (
    <section class="thirds live-thirds" aria-label="Your numbers">
      <Show when={props.view.respawn}>
        {(respawn) => (
          <span class="third respawn">
            <b>Respawn</b>
            <span>{clock(respawn())}</span>
          </span>
        )}
      </Show>
      <span class="third">
        <b>K / D / A</b>
        <span>
          {s().kills} / {s().deaths} / {s().assists}
        </span>
      </span>
      <span class="third">
        <b>CS</b>
        <span>{s().cs}</span>
      </span>
      <span class="third">
        <b>Gold</b>
        <span>{whole(s().gold)}</span>
      </span>
      <span class="third">
        <b>Vision</b>
        <span>{s().vision}</span>
      </span>
      <span class="third">
        <b>Level</b>
        <span>{s().level}</span>
      </span>
    </section>
  );
}

/** A gap to the middle of players, as the overlay draws it: an arrow and a number outside the middle half. */
function Gap(props: { by: number; standing: NonNullable<LiveTrack["standing"]> }) {
  return (
    <b class={["gap", props.standing]}>
      <Show
        when={props.standing !== "even"}
        fallback={props.by === 0 ? "Even" : `${props.by > 0 ? "+" : "−"}${whole(Math.abs(props.by))}`}
      >
        <Icon name={props.standing === "ahead" ? "up" : "down"} size={14} label={props.standing} />
        {whole(Math.abs(props.by))}
      </Show>
    </b>
  );
}

const CHART = { width: 300, height: 72 };

/** One number over the game so far: yours now against the usual now, then both as lines from the first minute. */
function PaceTrack(props: { label: string; title: string; track: LiveTrack }) {
  const now = (): Against | null => against(props.track);
  const drawn = () => lines(props.track, CHART.width, CHART.height);
  return (
    <figure class="pace-track" title={props.title}>
      <figcaption class="pace-now">
        <span class="third">
          <b>{props.label}</b>
          <span>{whole(now()?.you ?? 0)}</span>
        </span>
        <Show when={now()?.usual != null && now()?.standing}>
          {(standing) => <Gap by={(now()?.you ?? 0) - (now()?.usual ?? 0)} standing={standing()} />}
        </Show>
        <Show when={now()?.usual}>{(usual) => <span class="dim expected">Expected {whole(usual())}</span>}</Show>
      </figcaption>
      <Show when={props.track.you.length > 1}>
        <svg
          class="pace-lines"
          viewBox={`0 0 ${CHART.width} ${CHART.height}`}
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <polyline class="usual" points={drawn().usual} />
          <polyline class="you" points={drawn().you} />
        </svg>
      </Show>
    </figure>
  );
}

/** CS and gold earned over the game so far, against players on the champion and role this patch. */
export function LivePace(props: { pace: LiveView["pace"] }) {
  return (
    <section class="live-pace" aria-label="Pace">
      <PaceTrack
        label="CS"
        title="Your CS against what players on this champion and role have by now, this patch"
        track={props.pace.cs}
      />
      <PaceTrack
        label="Gold"
        title="Gold you earned against what players on this champion and role have earned by now, this patch"
        track={props.pace.gold}
      />
    </section>
  );
}

/** The mark of one timeline line: a champion in the skin they wear, an item, or an objective's glyph. */
function EntryMark(props: { entry: Entry; version: string; skin: (slug: string) => number | null }) {
  const image = () => {
    const m = props.entry.mark;
    if (m.kind === "champion") return championArt("tiles", m.slug, props.skin(m.slug));
    return m.kind === "item" ? itemIcon(props.version, m.item.id) : null;
  };
  const glyph = (): IconName => {
    const m = props.entry.mark;
    return m.kind === "objective" ? OBJECTIVE_ICON[m.objective] : "close";
  };
  return (
    <span class="mark">
      <Show when={image()} fallback={<Icon name={glyph()} size={20} />}>
        {(src) => <img src={src()} alt="" width="28" height="28" />}
      </Show>
    </span>
  );
}

/** The game so far, newest first: the player's takedowns and deaths, every objective, each item finished. */
export function LiveTimeline(props: {
  view: LiveView;
  version: string;
  name: (slug: string) => string;
  skin: (slug: string) => number | null;
}) {
  const entries = () => timeline(props.view, props.name);
  return (
    <section class="live-timeline" aria-label="Timeline">
      <h3>Timeline</h3>
      <Show
        when={entries().length > 0}
        fallback={<p class="meta">Takedowns, deaths, objectives and items show here.</p>}
      >
        <ol class="feed">
          <For each={entries()} keyed={(e) => e.key}>
            {(e) => (
              <li class={e().tone}>
                <span class="time">{clock(e().at)}</span>
                <EntryMark entry={e()} version={props.version} skin={props.skin} />
                <span class="what">{e().text}</span>
                <For each={e().calls}>{(call) => <span class="call">{call}</span>}</For>
              </li>
            )}
          </For>
        </ol>
      </Show>
    </section>
  );
}

/** The build path the overlay follows, with when each item came, then the next item's parts as the shop prices them. */
export function LiveItems(props: { view: LiveView; version: string }) {
  const next = () => props.view.path.find((s) => !s.owned);
  /** Owned, the next to buy, or one after it. */
  const state = (step: LiveView["path"][number]) =>
    step.owned ? "owned" : step.item.id === next()?.item.id ? "next" : "later";
  return (
    <Show when={props.view.path.length > 0}>
      <section class="live-items" aria-label="Items">
        <h3>Items</h3>
        <ol class="live-path" aria-label="Build path">
          <For each={props.view.path} keyed={(s) => s.item.id}>
            {(step, i) => (
              <li class={state(step())}>
                <span class="step">{i() + 1}</span>
                <img src={itemIcon(props.version, step().item.id)} alt="" width="40" height="40" />
                <span class="name">{step().item.name}</span>
                <span class="when">{step().at === null ? (step().owned ? "Held" : "–") : clock(step().at ?? 0)}</span>
              </li>
            )}
          </For>
        </ol>
        <Show when={next() && props.view.next}>
          {(priced) => (
            <div class="live-next">
              <span class="third">
                <b>Next</b>
                <span>{next()?.item.name}</span>
              </span>
              <span class="dim">{priced().gold ? `${whole(priced().gold)} gold to go` : "Gold in hand"}</span>
              <ul class="live-parts" aria-label="Its parts">
                <For each={priced().parts}>
                  {(part) => (
                    <li class={{ affordable: part.affordable, held: part.price === null }} title={part.item.name}>
                      <img src={itemIcon(props.version, part.item.id)} alt={part.item.name} width="28" height="28" />
                      {part.price === null ? "Held" : whole(part.price)}
                    </li>
                  )}
                </For>
              </ul>
            </div>
          )}
        </Show>
      </section>
    </Show>
  );
}

/** Each of the player's deaths so far, newest first, with what the scoreboard showed around it. */
export function LiveDeaths(props: { view: LiveView; name: (slug: string) => string }) {
  const newestFirst = () => props.view.deaths.toReversed();
  return (
    <Show when={props.view.deaths.length > 0}>
      <section class="live-deaths" aria-label="Deaths">
        <h3>
          Deaths <span class="count">{props.view.deaths.length}</span>
        </h3>
        <ol class="deaths">
          <For each={newestFirst()} keyed={(d) => d.at}>
            {(death) => (
              <li>
                <span class="time">{clock(death().at)}</span>
                <span>{death().killer ? `Killed by ${props.name(death().killer ?? "")}` : "Executed"}</span>
                <ul class="causes">
                  <For each={causes(death(), props.name)}>{(c) => <li class={c.cause}>{c.text}</li>}</For>
                </ul>
              </li>
            )}
          </For>
        </ol>
      </section>
    </Show>
  );
}

/** The badges the game has proven for good so far: each plate comes onto the shelf the second it is proven. */
export function LiveBadges(props: { view: LiveView; rarity: Map<string, Rarity> }) {
  return (
    <Show when={props.view.badges.length > 0}>
      <ul class="shelf live-badges" aria-label="Badges this game">
        <For each={props.view.badges} keyed={(b) => b.id}>
          {(b) => <BadgePlate badge={b()} rarity={props.rarity.get(b().id)} />}
        </For>
      </ul>
    </Show>
  );
}

/**
 * The live screen, for a second monitor beside the game: pace across the top, the timeline down one
 * side, and the badges, items and deaths down the other.
 */
/**
 * The build's items the player does not hold, each with what it changes against the enemy team as
 * it stands: the player's attack damage and ability power after their armor and magic resist, theirs
 * after the player's, and health. Worked out from every player's level and items as the Tab
 * scoreboard shows them. Facts beside each choice, in the build's order; never one to buy.
 */
export function LiveAgainst(props: { view: LiveView; version: string }) {
  return (
    <Show when={props.view.against}>
      {(against) => (
        <section class="live-against" aria-label="Against their five">
          <h3>Against their five</h3>
          <p class="dim">
            Their five have {against().armor} armor and {against().magic_resist} magic resist each, from level and
            items.
          </p>
          <ul class="against-options">
            <For each={against().options} keyed={(o) => o.item.id}>
              {(option) => (
                <li>
                  <img src={itemIcon(props.version, option().item.id)} alt="" width="40" height="40" />
                  <span class="name">{option().item.name}</span>
                  <span class="dim">{whole(option().item.gold)} gold</span>
                  <For each={mostForGold(against().options).get(option().item.id) ?? []}>
                    {(mark) => <span class="mark">{mark}</span>}
                  </For>
                  <dl>
                    <For each={effectLines(option().effect)}>
                      {(line) => (
                        <div class={line.kind}>
                          <dt>{line.label}</dt>
                          <dd>{line.text}</dd>
                        </div>
                      )}
                    </For>
                  </dl>
                </li>
              )}
            </For>
          </ul>
        </section>
      )}
    </Show>
  );
}

export function LiveBoard(props: {
  view: LiveView;
  version: string;
  rarity: Map<string, Rarity>;
  name: (slug: string) => string;
  skin: (slug: string) => number | null;
}) {
  return (
    <div class="live-board">
      <LivePace pace={props.view.pace} />
      <LiveTimeline view={props.view} version={props.version} name={props.name} skin={props.skin} />
      <div class="live-side">
        <LiveBadges view={props.view} rarity={props.rarity} />
        <LiveItems view={props.view} version={props.version} />
        <LiveAgainst view={props.view} version={props.version} />
        <LiveDeaths view={props.view} name={props.name} />
      </div>
    </div>
  );
}
