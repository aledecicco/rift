import { createMemo, createSignal, Errored, For, flush, Loading, onCleanup, Show } from "solid-js";
import { abilityClip, championIcon, fetchChampion, passiveIcon, spellIcon } from "./api";
import { BuildPanel } from "./BuildPanel";
import { Icon } from "./icons";
import { PacePanel } from "./PacePanel";
import { percent, ROLE_LABEL, type TierRow } from "./tier";
import type { Ability, ChampionDetail, RankFilter, Role } from "./types";

interface Props {
  slug: string;
  version: string;
  rank: RankFilter;
  /** This champion's rows from the current stats snapshot, one per role. */
  roles: TierRow[];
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
      <button type="button" class="back" onClick={() => props.onBack()}>
        <Icon name="back" /> Back
      </button>
      <Errored fallback={(err) => <p class="error">Could not load this champion. {String(err())}</p>}>
        <Loading fallback={<p class="meta">Loading…</p>}>
          <header class="champion-header">
            <img src={championIcon(props.version, props.slug)} alt="" width="72" height="72" />
            <div>
              <h2>{champion().name}</h2>
              <p class="meta">
                {champion().title} · {champion().tags.join(", ")}
              </p>
            </div>
          </header>
          <p class="blurb">{champion().blurb}</p>

          <h3>By role</h3>
          <table class="roles-table">
            <thead>
              <tr>
                <th>Role</th>
                <th class="num">Win rate</th>
                <th class="num">Pick rate</th>
                <th class="num">Games</th>
              </tr>
            </thead>
            <tbody>
              <For each={byGames()} fallback={<NoRoles />}>
                {(row) => (
                  <tr>
                    <td>{ROLE_LABEL[row.role]}</td>
                    <td class="num">{percent(row.winRate)}</td>
                    <td class="num">{percent(row.pickRate)}</td>
                    <td class="num dim">{row.games.toLocaleString()}</td>
                  </tr>
                )}
              </For>
            </tbody>
          </table>

          <Show when={role()}>
            {(shown) => (
              <>
                <BuildPanel
                  slug={props.slug}
                  version={props.version}
                  rank={props.rank}
                  roles={byGames().map((r) => r.role)}
                  onRole={setChosen}
                  canImport={props.canImport}
                />
                <PacePanel slug={props.slug} lane={shown()} rank={props.rank} />
              </>
            )}
          </Show>

          <Kit champion={champion()} version={props.version} />
        </Loading>
      </Errored>
    </article>
  );
}

function NoRoles() {
  return (
    <tr>
      <td colspan={4} class="dim">
        No games recorded for this champion at this rank.
      </td>
    </tr>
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
  const [key, setKey] = createSignal<KitKey>("P");
  const shown = () => slots().find((slot) => slot.key === key()) as KitSlot;
  // The picked ability plays Riot's clip of it on a muted loop; under reduced motion, its still.
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const media = () => abilityClip(props.champion.id, key(), still ? "jpg" : "webm");
  // Not every ability has a clip: one that fails to load shows the ability's icon instead.
  const [missing, setMissing] = createSignal<string[]>([]);
  const miss = (e: Event) => {
    const src = (e.currentTarget as HTMLElement).getAttribute("src") as string;
    setMissing((all) => [...all, src]);
  };
  let kit: HTMLElement | undefined;
  const tabs: Partial<Record<KitKey, HTMLButtonElement>> = {};

  const onKeyDown = (e: KeyboardEvent) => {
    const pressed = slots().find((slot) => slot.key === e.key.toUpperCase());
    if (!pressed || typing(e)) return;
    setKey(pressed.key);
    flush();
    kit?.scrollIntoView({ block: "nearest" });
  };
  document.addEventListener("keydown", onKeyDown);
  onCleanup(() => document.removeEventListener("keydown", onKeyDown));

  const step = (by: number) => {
    const all = slots();
    const next = all[(all.findIndex((slot) => slot.key === key()) + by + all.length) % all.length] as KitSlot;
    setKey(next.key);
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
              onClick={() => setKey(slot.key)}
            >
              <img src={slot.icon} alt="" width="48" height="48" />
              <span class="letter">{slot.key}</span>
              <span class="name">{slot.name}</span>
            </button>
          )}
        </For>
      </div>
      <div class="kit-panel" role="tabpanel" id="kit-panel" aria-labelledby={`kit-${key()}`}>
        <Show
          when={!missing().includes(media())}
          fallback={<img class="kit-icon" src={shown().icon} alt="" width="88" height="88" />}
        >
          <Show
            when={still}
            fallback={
              <video
                class="clip"
                src={media()}
                poster={abilityClip(props.champion.id, key(), "jpg")}
                autoplay
                muted
                loop
                playsinline
                onError={miss}
              />
            }
          >
            <img class="clip" src={media()} alt="" onError={miss} />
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
