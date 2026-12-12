import { createMemo, createSignal, Errored, For, Loading, Show } from "solid-js";
import { fetchGames, fetchMatchups, fetchMyBans, fetchMyChampions, hoverChampion } from "./api";
import { championById, championBySlug, championName } from "./catalog";
import { champions, type Damage, damageOf, readComp } from "./comp";
import { type Ban, banSuggestions, likelyOpponent, MIN_ROLE_GAMES, myRole, type Suggestion, suggest } from "./draft";
import { Forecast } from "./Forecast";
import { percent } from "./format";
import { ChampionIcon } from "./GameIcons";
import { LaneLevels } from "./LaneLevels";
import type { Drafted } from "./lengths";
import { OpponentNotes } from "./OpponentNotes";
import { Empty, Skeleton } from "./States";
import { tip } from "./Tooltip";
import { ROLE_LABEL } from "./tier";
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
 * Shows the champion in the client's champion select as the player's ban or pick, hovered for them
 * to lock in themself. Without a client, or a ban or pick left to show it on, opens its page.
 */
const hover = (kind: "ban" | "pick", id: ChampionId, open: () => void) =>
  void hoverChampion(kind, id).then(
    (shown) => shown || open(),
    () => open(),
  );

/**
 * Bans while the player bans: their usual ones, the lane opponents they lose to, then the lane's
 * strongest. A click hovers the ban in the client; locking it in stays the player's.
 */
export function BanHelp(props: Omit<Props, "rank">) {
  const role = () => myRole(props.select);
  const champion = (id: ChampionId | null) => championById(props.catalog, id);
  const banning = () => props.select.phase === "PLANNING" || props.select.allies.find((p) => p.is_me)?.acting === "ban";
  // The player's own bans and games: read once, the bans standing on the lane's numbers until they answer.
  const [banned, setBanned] = createSignal<ChampionId[]>([]);
  const [games, setGames] = createSignal<GameRecord[]>([]);
  fetchMyBans().then(setBanned, () => {});
  fetchGames().then(setGames, () => {});
  /** Their finished games in this lane, by the lane opponent. */
  const against = () =>
    games().flatMap((g) => {
      const theirs = championBySlug(props.catalog, g.opponent);
      return g.role === role() && g.won !== null && theirs ? [{ champion: theirs.id, won: g.won }] : [];
    });
  const bans = () =>
    banning() ? banSuggestions(props.select, props.snapshot, { banned: banned(), against: against() }) : [];
  const why = (ban: Ban) => {
    if (ban.reason.kind === "usual") return "Your usual ban";
    if (ban.reason.kind === "record") return `You are ${ban.reason.wins}–${ban.reason.losses} against`;
    const row = props.snapshot.rows.find((r) => r.champion === ban.champion && r.role === role());
    // A ban that is there for how often the lane bans it has no win rate worth showing.
    return row && row.games >= MIN_ROLE_GAMES ? percent(row.wins / row.games) : "";
  };

  return (
    <Show when={role()}>
      {(r) => (
        <Show when={bans().length > 0}>
          <section class="draft-help ban-picks">
            <span class="third">
              <b>Ban</b>
              <span>{ROLE_LABEL[r()]}</span>
            </span>
            <ol aria-label="Bans to consider">
              <For each={bans()}>
                {(ban) => (
                  <Show when={champion(ban.champion)}>
                    {(c) => (
                      <li>
                        <button
                          type="button"
                          ref={tip(() => `Hover ${c().name} as your ban`)}
                          onClick={() => hover("ban", c().id, () => props.onOpen(c().slug))}
                        >
                          <ChampionIcon catalog={props.catalog} slug={c().slug} size={32} decorative tip={false} />
                          <span class="name">{c().name}</span>
                          <span class="dim">{why(ban)}</span>
                        </button>
                      </li>
                    )}
                  </Show>
                )}
              </For>
            </ol>
          </section>
        </Show>
      )}
    </Show>
  );
}

/**
 * Help through the draft, each part its own panel: up to three picks from the champions they play
 * until they lock one in, their notes against the likely lane opponent, and the shape of both teams.
 * A click hovers the pick in the client; locking it in stays the player's, and everything comes
 * from what champion select already shows and their own games.
 */
export function DraftHelp(props: Props) {
  const role = () => myRole(props.select);
  const locked = () => props.select.allies.find((p) => p.is_me)?.pick === "locked";
  const champion = (id: ChampionId | null) => championById(props.catalog, id);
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
  return (
    <Show when={role()}>
      {(r) => (
        <>
          <Show when={!locked()}>
            <Picks {...props} role={r()} missing={comp().missing} />
          </Show>
          <Show when={opponent()}>
            {(o) => <OpponentNotes opponent={o().slug} name={(slug) => championName(props.catalog, slug)} />}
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
        .flatMap((g) => championBySlug(props.catalog, g.champion)?.id ?? []),
    );
  const picks = () =>
    suggest(props.select, pool(), props.snapshot, new Map(table().map((m) => [m.champion, m])), played());
  const champion = (id: ChampionId) => championById(props.catalog, id);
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
        <span class="label">{ROLE_LABEL[props.role]}</span>
      </header>
      <Errored fallback={<p class="meta">Could not read your champions.</p>}>
        <Loading fallback={<Skeleton label="Reading your champions…" rows={3} height={48} />}>
          <Show
            when={pool().length > 0}
            fallback={<Empty title="No champions of yours yet">Play a few games and your picks show up here.</Empty>}
          >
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
                          <ChampionIcon catalog={props.catalog} slug={c().slug} size={40} decorative />
                          <button
                            type="button"
                            class="name"
                            ref={tip(() => `Hover ${c().name} as your pick`)}
                            onClick={() => hover("pick", c().id, () => props.onOpen(c().slug))}
                          >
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
