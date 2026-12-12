import { createMemo, Errored, For, Loading, Show } from "solid-js";
import { fetchProfile, profileIcon } from "./api";
import { YourBadges } from "./BadgePlates";
import { championName } from "./catalog";
import { percent } from "./format";
import { type Detail, GameRow } from "./GameRow";
import { type Own, profileLines } from "./gameline";
import { Icon } from "./icons";
import { rankLabel, winRate } from "./profile";
import { Empty, failed, Skeleton } from "./States";
import type { Catalog, Region, StatsSnapshot } from "./types";
import { YourChampions } from "./YourChampions";
import { YourPatterns } from "./YourPatterns";
import { YourYear } from "./YourYear";

interface Props {
  region: Region;
  riotId: string;
  catalog: Catalog;
  snapshot: StatsSnapshot;
  onBack: () => void;
  /** What opening a game needs; its teams are asked for with this profile's Riot ID. */
  detail: Omit<Detail, "owner">;
  /**
   * The signed-in player's own games, when the profile is theirs: their year, badges, champions and
   * patterns lead the page, and the history is their games as the Games page lists them.
   */
  own?: Own;
  now?: () => number;
}

const QUEUE_NAME = { RANKED_SOLO_5x5: "Ranked Solo/Duo", RANKED_FLEX_SR: "Ranked Flex" } as const;

export function ProfilePage(props: Props) {
  const profile = createMemo(() => fetchProfile(props.region, props.riotId));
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
      <button type="button" class="back" onClick={() => props.onBack()}>
        <Icon name="back" /> Back
      </button>
      <Errored fallback={failed("Could not load this player.")}>
        <Loading fallback={<Skeleton label="Loading…" rows={8} height={48} />}>
          <header class="profile-header">
            <img
              class="avatar"
              src={profileIcon(props.catalog.version, profile().profile_icon)}
              alt=""
              width="72"
              height="72"
            />
            <div>
              <h2>
                {profile().riot_id.game_name} <span class="dim">#{profile().riot_id.tag_line}</span>
              </h2>
              <p class="meta">
                Level {profile().level} · {profile().region}
              </p>
              <Show when={profile().mocked}>
                <span class="badge">Mock profile</span>
              </Show>
            </div>
          </header>

          <div class="ranks">
            <For each={profile().ranked} fallback={<p class="meta">Unranked this season</p>}>
              {(entry) => (
                <section class="rank" aria-label={QUEUE_NAME[entry.queue]}>
                  <h3>{QUEUE_NAME[entry.queue]}</h3>
                  <p>{rankLabel(entry)}</p>
                  <p class="dim">
                    {entry.wins}W {entry.losses}L · {percent(winRate(entry.wins, entry.losses))}
                  </p>
                </section>
              )}
            </For>
          </div>

          <Show when={props.own}>
            {(own) => (
              <>
                <YourYear games={own().records} name={name} now={now()} />
                <YourBadges games={own().timelines} rarity={props.detail.rarity} />
                <YourChampions
                  games={own().records}
                  catalog={props.catalog}
                  snapshot={props.snapshot}
                  online={props.detail.online}
                />
                <YourPatterns games={own().records} />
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
