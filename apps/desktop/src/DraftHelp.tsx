import { createEffect, createMemo, createSignal, Errored, For, Loading, Show } from "solid-js";
import { fetchGames, fetchMatchups, fetchMyBans, fetchMyChampions, hoverChampion } from "./api";
import { championById, championBySlug, championName } from "./catalog";
import { championSplit, champions, type Damage, damageOf, mostly, readComp, teamSplit } from "./comp";
import { DamageSplit } from "./DamageSplit";
import { type Ban, banSuggestions, likelyOpponent, MIN_ROLE_GAMES, myRole, type Suggestion, suggest } from "./draft";
import { Forecast } from "./Forecast";
import { percent } from "./format";
import { ChampionIcon } from "./GameIcons";
import type { Drafted } from "./lengths";
import { OpponentNotes } from "./OpponentNotes";
import { Empty, Skeleton } from "./States";
import { tip } from "./Tooltip";
import { ROLE_LABEL } from "./tier";
import type {
  Catalog,
  ChampionId,
  ChampionSummary,
  ChampSelect,
  ChampSelectPlayer,
  GameRecord,
  Matchups,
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
 * Bans while the player bans: their usual ones, the lane opponents they lose to, the ones the
 * champion they plan to play wins the least against, then the lane's strongest. A click hovers the
 * ban in the client; locking it in stays the player's.
 */
export function BanHelp(props: Props) {
  const role = () => myRole(props.select);
  const champion = (id: ChampionId | null) => championById(props.catalog, id);
  const banning = () => props.select.phase === "PLANNING" || props.select.allies.find((p) => p.is_me)?.acting === "ban";
  // The player's own bans and games: read once, the bans standing on the lane's numbers until they answer.
  const [banned, setBanned] = createSignal<ChampionId[]>([]);
  const [games, setGames] = createSignal<GameRecord[]>([]);
  fetchMyBans().then(setBanned, () => {});
  fetchGames().then(setGames, () => {});
  // The lane records of the champion they show as their plan, asked again when the plan changes.
  const [planned, setPlanned] = createSignal<Matchups | null>(null);
  createEffect(
    () => ({ mine: props.select.allies.find((p) => p.is_me)?.champion ?? null, role: role(), rank: props.rank }),
    ({ mine, role, rank }) => {
      if (mine === null || role === null) return void setPlanned(null);
      fetchMatchups([mine], role, rank).then(
        (all) => setPlanned(all[0] ?? null),
        () => setPlanned(null),
      );
    },
  );
  /** Their finished games in this lane, by the lane opponent. */
  const against = () =>
    games().flatMap((g) => {
      const theirs = championBySlug(props.catalog, g.opponent);
      return g.role === role() && g.won !== null && theirs ? [{ champion: theirs.id, won: g.won }] : [];
    });
  const bans = () =>
    banning() ? banSuggestions(props.select, props.snapshot, { banned: banned(), against: against() }, planned()) : [];
  const why = (ban: Ban) => {
    if (ban.reason.kind === "usual") return "Your usual ban";
    if (ban.reason.kind === "record") return `You are ${ban.reason.wins}–${ban.reason.losses} against`;
    if (ban.reason.kind === "counter") {
      return `${champion(ban.reason.mine)?.name ?? "Your pick"} wins ${percent(ban.reason.wins / ban.reason.games)} against`;
    }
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
  // The team without the player's own pick, so a pick can be told to balance it.
  const mates = () => props.select.allies.filter((p) => !p.is_me);
  const splits = () => ({
    mine: teamSplit(drafted(mates()), props.snapshot),
    theirs: teamSplit(drafted(props.select.enemies), props.snapshot),
  });
  const comp = () =>
    readComp(
      champions(
        mates().map((p) => p.champion),
        props.catalog.champions,
      ),
      champions(
        props.select.enemies.map((p) => p.champion),
        props.catalog.champions,
      ),
      splits(),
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
          <Show when={comp().lines.length > 0 || splits().mine || splits().theirs}>
            <section class="draft-help">
              <h3>Team shapes</h3>
              <Show when={splits().mine}>{(s) => <DamageSplit label="Your team's damage" split={s()} />}</Show>
              <Show when={splits().theirs}>{(s) => <DamageSplit label="Their damage" split={s()} />}</Show>
              <Show when={comp().lines.length > 0}>
                <ul class="comp-read" aria-label="Team shapes">
                  <For each={comp().lines}>{(line) => <li>{line}</li>}</For>
                </ul>
              </Show>
            </section>
          </Show>
        </>
      )}
    </Show>
  );
}

/**
 * Up to three champions the player plays, best for this game first, each with the reason it stands
 * there and the win rate behind it: against an enemy the draft shows, with a teammate, against the
 * likely lane opponent, else in the player's role.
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
  /** Whether the champion deals mostly the damage the team lacks: by its damage in ranked games, else its type. */
  const balances = (c: ChampionSummary) => {
    if (props.missing === null) return false;
    const dealt = championSplit({ champion: c.id, role: props.role }, props.snapshot);
    return (dealt ? mostly(dealt) : damageOf(c)) === props.missing;
  };
  const why = (s: Suggestion): { label: string; rate: number | null } => {
    if (s.estimate === null) return { label: "No win rate yet this patch", rate: null };
    const r = s.reason;
    if (r === null) return { label: "No win rate yet this patch", rate: null };
    if (r.kind === "role") return { label: `Win rate as ${ROLE_LABEL[props.role]}`, rate: r.wins / r.games };
    const other = champion(r.champion)?.name;
    return {
      label: r.kind === "synergy" ? `Win rate with ${other ?? "them"}` : `Win rate vs ${other ?? "them"}`,
      rate: r.wins / r.games,
    };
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
                            <Show when={balances(c())}>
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
