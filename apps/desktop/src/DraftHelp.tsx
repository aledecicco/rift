import { createMemo, Errored, For, Loading, Show } from "solid-js";
import { championIcon, fetchGames, fetchMatchups, fetchMyChampions } from "./api";
import { champions, type Damage, damageOf, readComp } from "./comp";
import { banSuggestions, likelyOpponent, MIN_ROLE_GAMES, myRole, type Suggestion, suggest } from "./draft";
import { Forecast } from "./Forecast";
import { LaneLevels } from "./LaneLevels";
import { LevelSixPanel } from "./LevelSixPanel";
import type { Drafted } from "./lengths";
import { OpponentNotes } from "./OpponentNotes";
import { percent, ROLE_LABEL } from "./tier";
import type {
  Catalog,
  ChampionId,
  ChampSelect,
  ChampSelectPlayer,
  GameRecord,
  RankFilter,
  Role,
  StatsSnapshot,
} from "./types";

/** The champions a team shows in the draft, with the lanes the draft names. */
const drafted = (players: ChampSelectPlayer[]): Drafted[] =>
  players.flatMap((p) => (p.champion === null ? [] : [{ champion: p.champion, role: p.position }]));

interface Props {
  select: ChampSelect;
  catalog: Catalog;
  snapshot: StatsSnapshot;
  rank: RankFilter;
  onOpen: (slug: string) => void;
}

/**
 * Help through the draft, each part its own panel: bans for the player's lane while they ban, up to
 * three picks from the champions they play until they lock one in, their notes against the likely
 * lane opponent, and the shape of both teams. Choices to make, never a pick made for them, and only
 * from what champion select already shows.
 */
export function DraftHelp(props: Props) {
  const role = () => myRole(props.select);
  const locked = () => props.select.allies.find((p) => p.is_me)?.pick === "locked";
  const champion = (id: ChampionId | null) => props.catalog.champions.find((c) => c.id === id);
  const opponent = () => {
    const r = role();
    return r ? champion(likelyOpponent(props.select, r, props.snapshot)) : undefined;
  };
  const comp = () =>
    readComp(
      champions(
        props.select.allies.filter((p) => !p.is_me).map((p) => p.champion),
        props.catalog.champions,
      ),
      champions(
        props.select.enemies.map((p) => p.champion),
        props.catalog.champions,
      ),
    );
  const banning = () => props.select.phase === "PLANNING" || props.select.allies.find((p) => p.is_me)?.acting === "ban";
  const bans = () => (banning() ? banSuggestions(props.select, props.snapshot) : []);
  const rate = (id: ChampionId) => {
    const row = props.snapshot.rows.find((r) => r.champion === id && r.role === role());
    // A ban that is there for how often the lane bans it has no win rate worth showing.
    return row && row.games >= MIN_ROLE_GAMES ? percent(row.wins / row.games) : "";
  };

  return (
    <Show when={role()}>
      {(r) => (
        <>
          <Show when={bans().length > 0}>
            <section class="draft-help ban-picks">
              <span class="third">
                <b>Ban</b>
                <span>{ROLE_LABEL[r()]}</span>
              </span>
              <ol aria-label="Bans to consider">
                <For each={bans()}>
                  {(id) => (
                    <Show when={champion(id)}>
                      {(c) => (
                        <li>
                          <button type="button" onClick={() => props.onOpen(c().slug)}>
                            <img src={championIcon(props.catalog.version, c().slug)} alt="" width="32" height="32" />
                            <span class="name">{c().name}</span>
                            <span class="dim">{rate(id)}</span>
                          </button>
                        </li>
                      )}
                    </Show>
                  )}
                </For>
              </ol>
            </section>
          </Show>
          <Show when={!locked()}>
            <Picks {...props} role={r()} missing={comp().missing} />
          </Show>
          <Show when={opponent()}>
            {(o) => (
              <OpponentNotes
                opponent={o().slug}
                name={(slug) => props.catalog.champions.find((c) => c.slug === slug)?.name ?? slug}
              />
            )}
          </Show>
          <Forecast
            allies={drafted(props.select.allies)}
            enemies={drafted(props.select.enemies)}
            snapshot={props.snapshot}
            catalog={props.catalog}
          />
          <Show when={opponent()}>
            {(o) => (
              <Show when={props.select.allies.find((p) => p.is_me)?.champion ?? null}>
                {(mine) => <LaneLevels mine={mine()} theirs={o().id} catalog={props.catalog} />}
              </Show>
            )}
          </Show>
          <LevelSixPanel
            allies={drafted(props.select.allies).map((p) => p.champion)}
            enemies={drafted(props.select.enemies).map((p) => p.champion)}
            catalog={props.catalog}
          />
          <Show when={comp().lines.length > 0}>
            <section class="draft-help">
              <h3>Team shapes</h3>
              <ul class="comp-read" aria-label="Team shapes">
                <For each={comp().lines}>{(line) => <li>{line}</li>}</For>
              </ul>
            </section>
          </Show>
        </>
      )}
    </Show>
  );
}

/**
 * Up to three champions the player plays, best for this game first, each with the win rate behind
 * it: against the likely lane opponent when there is one, else in the player's role.
 */
function Picks(props: Props & { role: Role; missing: Damage | null }) {
  const pool = createMemo(() => fetchMyChampions().catch((): ChampionId[] => []));
  const table = createMemo(() =>
    pool().length > 0 ? fetchMatchups(pool(), props.role, props.rank).catch(() => []) : Promise.resolve([]),
  );
  const games = createMemo(() => fetchGames().catch((): GameRecord[] => []));
  /** The champions the player has played in this role, in their recorded games. */
  const played = () =>
    new Set(
      games()
        .filter((g) => g.role === props.role)
        .flatMap((g) => props.catalog.champions.find((c) => c.slug === g.champion)?.id ?? []),
    );
  const picks = () =>
    suggest(props.select, pool(), props.snapshot, new Map(table().map((m) => [m.champion, m])), played());
  const champion = (id: ChampionId) => props.catalog.champions.find((c) => c.id === id);
  const why = (s: Suggestion): { label: string; rate: number | null } => {
    if (s.estimate === null) return { label: "No win rate yet this patch", rate: null };
    return s.matchup
      ? { label: `Win rate vs ${champion(s.matchup.opponent)?.name ?? "them"}`, rate: s.matchup.wins / s.matchup.games }
      : { label: `Win rate as ${ROLE_LABEL[props.role]}`, rate: s.wins / s.games };
  };

  return (
    <section class="draft-help picks" aria-label="Picks for you">
      <header class="help-head">
        <h3>Picks for you</h3>
        <span class="label">From your champions · {ROLE_LABEL[props.role]}</span>
      </header>
      <Errored fallback={<p class="meta">Rift could not read your champions from the client.</p>}>
        <Loading fallback={<p class="meta">Reading your champions…</p>}>
          <Show when={pool().length > 0} fallback={<p class="meta">No champions of yours to pick from yet.</p>}>
            <Show
              when={picks().length > 0}
              fallback={
                <p class="meta">None of your recent champions fits {ROLE_LABEL[props.role]} and is still free.</p>
              }
            >
              <ol class="suggestions">
                <For each={picks()}>
                  {(s) => (
                    <Show when={champion(s.champion)}>
                      {(c) => (
                        <li>
                          <img src={championIcon(props.catalog.version, c().slug)} alt="" width="40" height="40" />
                          <button type="button" class="name" onClick={() => props.onOpen(c().slug)}>
                            {c().name}
                          </button>
                          <span class="why">
                            {why(s).label}
                            <Show when={props.missing !== null && damageOf(c()) === props.missing}>
                              <span class="tag">Balances your damage</span>
                            </Show>
                          </span>
                          <Show when={why(s).rate}>{(rate) => <b class="rate">{percent(rate())}</b>}</Show>
                        </li>
                      )}
                    </Show>
                  )}
                </For>
              </ol>
            </Show>
          </Show>
        </Loading>
      </Errored>
    </section>
  );
}
