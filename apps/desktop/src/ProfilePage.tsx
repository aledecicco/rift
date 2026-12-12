import { createMemo, Errored, For, Loading, Show } from "solid-js";
import { fetchProfile, profileIcon } from "./api";
import { YourBadges } from "./BadgePlates";
import { championName } from "./catalog";
import { percent } from "./format";
import { type Detail, GameRow } from "./GameRow";
import { type Own, profileLines } from "./gameline";
import { Icon } from "./icons";
import { rankStep, winRate } from "./profile";
import { Empty, failed, Skeleton } from "./States";
import type { Catalog, DuelView, ProfileView, RankedEntry, Region, StatsSnapshot } from "./types";
import { YourChampions } from "./YourChampions";
import { YourDuels } from "./YourDuels";
import { YourForm } from "./YourForm";
import { YourYear } from "./YourYear";

interface Props {
  region: Region;
  riotId: string;
  catalog: Catalog;
  snapshot: StatsSnapshot;
  /** Leaves the page; none when it is a section of its own, as the player's own profile. */
  onBack?: () => void;
  /** What opening a game needs; its teams are asked for with this profile's Riot ID. */
  detail: Omit<Detail, "owner">;
  /**
   * The signed-in player's own games, when the profile is theirs: their year, badges, duels,
   * champions and form lead the page, and the history is their games as the Games page lists them.
   */
  own?: Own;
  /** Opens Insights, from the player's own form. */
  onInsights?: () => void;
  /** The player's own duels, for their seasons on their own profile. */
  duels?: DuelView | null;
  /** The profile to show when the lookup fails, as the player's own from the client: their games are theirs without it. */
  standIn?: ProfileView;
  /** The game to open, by when it ended, as when Home opens one here; none starts open without it. */
  selected?: number;
  now?: () => number;
}

const QUEUE_NAME = { RANKED_SOLO_5x5: "Ranked Solo/Duo", RANKED_FLEX_SR: "Ranked Flex" } as const;

export function ProfilePage(props: Props) {
  const profile = createMemo(() =>
    fetchProfile(props.region, props.riotId).catch((e) => {
      if (props.standIn) return props.standIn;
      throw e;
    }),
  );
  const now = () => (props.now ?? Date.now)();
  const name = (slug: string) => championName(props.catalog, slug);
  const games = () => profileLines(profile(), props.catalog, props.own);
  /** Remakes count for neither side. */
  const record = () => {
    const counted = games().filter((g) => !g.remake && g.won !== null);
    const wins = counted.filter((g) => g.won).length;
    return { wins, losses: counted.length - wins };
  };

  return (
    <article class="profile">
      <Show when={props.onBack}>
        {(back) => (
          <button type="button" class="back" onClick={() => back()()}>
            <Icon name="back" /> Back
          </button>
        )}
      </Show>
      <Errored fallback={failed("Could not load this player.")}>
        <Loading fallback={<Skeleton label="Loading…" rows={8} height={48} />}>
          <header class="profile-header">
            <div class="profile-face">
              <img
                class="avatar"
                src={profileIcon(props.catalog.version, profile().profile_icon)}
                alt=""
                width="96"
                height="96"
              />
              <span class="profile-level">Level {profile().level}</span>
            </div>
            <div>
              <h2>
                {profile().riot_id.game_name} <span class="dim">#{profile().riot_id.tag_line}</span>
              </h2>
              <p class="meta">{profile().region}</p>
              <Show when={profile().mocked}>
                <span class="mock">Mock profile</span>
              </Show>
            </div>
          </header>

          <div class="ranks">
            <For each={profile().ranked} fallback={<p class="meta">Unranked this season</p>}>
              {(entry) => <RankPanel entry={entry} />}
            </For>
          </div>

          <Show when={props.own}>
            {(own) => (
              <>
                <YourYear games={own().records} name={name} now={now()} />
                <YourBadges games={own().timelines} rarity={props.detail.rarity} />
                <Show when={props.duels}>{(duels) => <YourDuels home={duels().home} />}</Show>
                <YourChampions
                  games={own().records}
                  catalog={props.catalog}
                  snapshot={props.snapshot}
                  online={props.detail.online}
                  onOpen={props.detail.onOpenChampion}
                />
                <YourForm games={own().records} now={now()} onInsights={props.onInsights} />
              </>
            )}
          </Show>

          <h3>
            Last {games().length} games{" "}
            <span class="dim">
              {record().wins}W {record().losses}L
            </span>
          </h3>
          <Show
            when={games().length > 0}
            fallback={<Empty title="No recent games">They show up here once played.</Empty>}
          >
            <ol class="game-rows" aria-label="Match history">
              <For each={games()} keyed={(g) => g.match?.id}>
                {(g) => (
                  <GameRow
                    ref={(el) => {
                      // Once the page under it has its height, the game asked for is brought into view.
                      if (g().endedAt === props.selected)
                        requestAnimationFrame(() => el.scrollIntoView({ block: "start" }));
                    }}
                    open={props.selected !== undefined && g().endedAt === props.selected}
                    line={g()}
                    catalog={props.catalog}
                    now={now()}
                    detail={{ ...props.detail, owner: props.riotId }}
                  />
                )}
              </For>
            </ol>
          </Show>
        </Loading>
      </Errored>
    </article>
  );
}

/** One queue's rank: the tier as the hero, the LP and what is left to the next step, then the record. */
function RankPanel(props: { entry: RankedEntry }) {
  const step = () => rankStep(props.entry);
  const rate = () => winRate(props.entry.wins, props.entry.losses);
  return (
    <section class="rank" aria-label={QUEUE_NAME[props.entry.queue]}>
      <h3>{QUEUE_NAME[props.entry.queue]}</h3>
      <p class="rank-tier">{step().tier}</p>
      <p class="rank-lp">
        <b>{step().lp} LP</b>
        <Show when={step().next}>
          {(next) => (
            <>
              <span class="lp-track" aria-hidden="true">
                <span style={{ width: `${next().share * 100}%` }} />
              </span>
              <span class="lp-left">
                {next().left} LP to {next().label}
              </span>
            </>
          )}
        </Show>
      </p>
      <p class="rank-record">
        {props.entry.wins}W {props.entry.losses}L ·{" "}
        <span class={rate() >= 0.5 ? "good" : "bad"}>{percent(rate())}</span>
      </p>
    </section>
  );
}
