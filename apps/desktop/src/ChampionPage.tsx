import { createMemo, createSignal, Errored, For, flush, Loading, onCleanup, Show } from "solid-js";
import { abilityClip, championArt, fetchChampion, passiveIcon, spellIcon } from "./api";
import { BuildPanel } from "./BuildPanel";
import { Icon } from "./icons";
import { PacePanel } from "./PacePanel";
import { percent, ROLE_LABEL, type TierRow } from "./tier";
import type { Ability, ChampionDetail, LengthStats, RankFilter, Role } from "./types";

interface Props {
  slug: string;
  version: string;
  rank: RankFilter;
  /** This champion's rows from the current stats snapshot, one per role. */
  roles: TierRow[];
  /** The snapshot's games by game length, for every champion and role. */
  lengths?: LengthStats[];
  /** True during champion select, so the build offers its imports. */
  canImport: boolean;
  onBack: () => void;
}

export function ChampionPage(props: Props) {
  const champion = createMemo(() => fetchChampion(props.slug));
  const byGames = () => [...props.roles].sort((a, b) => b.games - a.games);
  // The build and the pace follow one role: the most played until the player picks another.
  const [chosen, setChosen] = createSignal<Role | null>(null);
  const role = () => chosen() ?? byGames()[0]?.role;

  return (
    <article class="champion">
      <Errored
        fallback={(err) => (
          <>
            <button type="button" class="back" onClick={() => props.onBack()}>
              <Icon name="back" /> Back
            </button>
            <p class="error">Could not load this champion: {String(err())}</p>
          </>
        )}
      >
        <Loading fallback={<p class="meta">Loading…</p>}>
          <header class="stage champion-stage">
            <img class="stage-art" src={championArt("splash", props.slug)} alt="" />
            <div class="stage-body">
              <button type="button" class="back" onClick={() => props.onBack()}>
                <Icon name="back" /> Back
              </button>
              <h1 class="stage-title">{champion().name}</h1>
              <p class="meta">
                {champion().title} · {champion().tags.join(", ")}
              </p>
              <Roles rows={byGames()} role={role()} onRole={setChosen} />
            </div>
          </header>

          <Show when={role()}>
            {(shown) => (
              <>
                <BuildPanel
                  slug={props.slug}
                  version={props.version}
                  rank={props.rank}
                  roles={byGames().map((r) => r.role)}
                  role={shown()}
                  canImport={props.canImport}
                />
                <PacePanel
                  slug={props.slug}
                  lane={shown()}
                  rank={props.rank}
                  lengths={props.lengths?.find((l) => l.champion === champion().id && l.role === shown())}
                />
              </>
            )}
          </Show>

          <Kit champion={champion()} version={props.version} />
        </Loading>
      </Errored>
    </article>
  );
}

/**
 * The roles the champion is played in, most played first, each a lower third with its win and pick rates.
 * The picked one is Paper; the build and the pace below follow it.
 */
function Roles(props: { rows: TierRow[]; role: Role | undefined; onRole: (role: Role) => void }) {
  return (
    <ul class="role-picks" aria-label="Roles">
      <For each={props.rows} fallback={<li class="dim">No games for this champion at this rank.</li>}>
        {(row) => (
          <li>
            <button
              type="button"
              aria-pressed={props.role === row.role ? "true" : "false"}
              onClick={() => props.onRole(row.role)}
            >
              <b>{ROLE_LABEL[row.role]}</b>
              <span class={row.winRate >= 0.5 ? "good" : "bad"}>{percent(row.winRate)}</span>
              <small>Win</small>
              <span>{percent(row.pickRate)}</span>
              <small>Pick</small>
            </button>
          </li>
        )}
      </For>
    </ul>
  );
}

type KitKey = "P" | Ability;

/** One ability as the kit shows it. Only spells have a cooldown, cost or range. */
interface KitSlot {
  key: KitKey;
  name: string;
  description: string;
  icon: string;
  cooldown: string | null;
  cost: string | null;
  range: string | null;
}

/** Text fields take their own letters; so do keys pressed with a modifier. */
const typing = (e: KeyboardEvent) =>
  e.ctrlKey ||
  e.metaKey ||
  e.altKey ||
  (e.target instanceof HTMLElement &&
    (e.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)));

/** The passive and four spells as keys: click one, use the arrows, or press its letter. */
function Kit(props: { champion: ChampionDetail; version: string }) {
  const slots = (): KitSlot[] => [
    {
      key: "P",
      name: props.champion.passive.name,
      description: props.champion.passive.description,
      icon: passiveIcon(props.version, props.champion.passive.image),
      cooldown: null,
      cost: null,
      range: null,
    },
    ...props.champion.spells.map((spell) => ({ ...spell, icon: spellIcon(props.version, spell.image) })),
  ];
  // Every ability's clip from Riot loads with the page, so a pick plays from its first frame at once.
  // Under reduced motion the picked ability shows its still.
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const clip = (slot: KitKey) => abilityClip(props.champion.id, slot, still ? "jpg" : "webm");
  // Not every ability has a clip: one that fails to load shows the ability's icon instead.
  const [missing, setMissing] = createSignal<string[]>([]);
  const miss = (e: Event) => {
    const src = (e.currentTarget as HTMLElement).getAttribute("src") as string;
    setMissing((all) => [...all, src]);
  };
  const clips: Partial<Record<KitKey, HTMLVideoElement>> = {};
  const [key, setKey] = createSignal<KitKey>("P");
  const pick = (next: KitKey) => {
    for (const [slot, video] of Object.entries(clips)) {
      if (slot !== next) video.pause();
    }
    const video = clips[next];
    if (video) {
      video.currentTime = 0;
      // A clip that cannot play yet starts by itself once it can.
      video.play().catch(() => {});
    }
    setKey(next);
  };
  const shown = () => slots().find((slot) => slot.key === key()) as KitSlot;
  let kit: HTMLElement | undefined;
  const tabs: Partial<Record<KitKey, HTMLButtonElement>> = {};

  const onKeyDown = (e: KeyboardEvent) => {
    const pressed = slots().find((slot) => slot.key === e.key.toUpperCase());
    if (!pressed || typing(e)) return;
    pick(pressed.key);
    flush();
    kit?.scrollIntoView({ block: "nearest" });
  };
  document.addEventListener("keydown", onKeyDown);
  onCleanup(() => document.removeEventListener("keydown", onKeyDown));

  const step = (by: number) => {
    const all = slots();
    const next = all[(all.findIndex((slot) => slot.key === key()) + by + all.length) % all.length] as KitSlot;
    pick(next.key);
    tabs[next.key]?.focus();
  };

  return (
    <section ref={kit} class="kit" aria-label="Abilities">
      <h3>Abilities</h3>
      <div
        class="kit-keys"
        role="tablist"
        aria-label="Abilities"
        onKeyDown={(e) => {
          if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
            e.preventDefault();
            step(e.key === "ArrowRight" ? 1 : -1);
          }
        }}
      >
        <For each={slots()}>
          {(slot) => (
            <button
              ref={(el) => {
                tabs[slot.key] = el;
              }}
              type="button"
              role="tab"
              id={`kit-${slot.key}`}
              aria-selected={key() === slot.key ? "true" : "false"}
              aria-controls="kit-panel"
              tabindex={key() === slot.key ? 0 : -1}
              onClick={() => pick(slot.key)}
            >
              <img src={slot.icon} alt="" width="48" height="48" />
              <span class="letter">{slot.key}</span>
              <span class="name">{slot.name}</span>
            </button>
          )}
        </For>
      </div>
      <div class="kit-panel" role="tabpanel" id="kit-panel" aria-labelledby={`kit-${key()}`}>
        <Show when={missing().includes(clip(key()))}>
          <img class="kit-icon" src={shown().icon} alt="" width="88" height="88" />
        </Show>
        <Show
          when={still}
          fallback={
            <div class="clips-stack" hidden={missing().includes(clip(key()))}>
              <For each={slots()}>
                {(slot) => (
                  <video
                    ref={(el) => {
                      clips[slot.key] = el;
                    }}
                    class="clip"
                    data-picked={key() === slot.key ? "" : undefined}
                    src={clip(slot.key)}
                    poster={abilityClip(props.champion.id, slot.key, "jpg")}
                    preload="auto"
                    autoplay={key() === slot.key}
                    muted
                    loop
                    playsinline
                    onError={miss}
                  />
                )}
              </For>
            </div>
          }
        >
          <Show when={!missing().includes(clip(key()))}>
            <img class="clip" src={clip(key())} alt="" onError={miss} />
          </Show>
        </Show>
        <div>
          <h4>
            <span class="letter">{shown().key}</span>
            {shown().name}
          </h4>
          <Show when={shown().cooldown !== null}>
            <dl>
              <Stat label="Cooldown" values={shown().cooldown} unit="Sec" />
              <Stat label="Cost" values={shown().cost} unit={props.champion.resource} />
              <Stat label="Range" values={shown().range} />
            </dl>
          </Show>
          <p>{shown().description}</p>
        </div>
      </div>
    </section>
  );
}

/** A spell's value at each rank, one cell per rank: "8/7.5/7" reads 8, 7.5, 7. */
function Stat(props: { label: string; values: string | null; unit?: string }) {
  return (
    <Show when={props.values}>
      {(values) => (
        <div>
          <dt>{props.label}</dt>
          <dd>
            <ol class="steps">
              <For each={values().split("/")}>{(value) => <li>{value}</li>}</For>
            </ol>
            <Show when={props.unit}>{(unit) => <span class="unit">{unit()}</span>}</Show>
          </dd>
        </div>
      )}
    </Show>
  );
}
