import { createMemo, Errored, For, Loading, Show } from "solid-js";
import { championIcon, fetchProfile, itemIcon, profileIcon, spellIcon } from "./api";
import { Icon } from "./icons";
import { GameDetails } from "./MatchDetails";
import { ago, duration, kda, queueLabel, rankLabel, winRate } from "./profile";
import { percent, ROLE_LABEL } from "./tier";
import type { Catalog, Region } from "./types";

interface Props {
  region: Region;
  riotId: string;
  catalog: Catalog;
  onBack: () => void;
  /** Opens a champion's page. */
  onOpen: (slug: string) => void;
  /** Opens another player's profile by Riot ID. */
  onOpenPlayer?: (riotId: string) => void;
}

const QUEUE_NAME = { RANKED_SOLO_5x5: "Ranked Solo/Duo", RANKED_FLEX_SR: "Ranked Flex" } as const;

export function ProfilePage(props: Props) {
  const profile = createMemo(() => fetchProfile(props.region, props.riotId));
  const champion = (id: number) => props.catalog.champions.find((c) => c.id === id);
  /** Remakes count for neither side. */
  const record = () => {
    const counted = profile().matches.filter((m) => !m.remake);
    const wins = counted.filter((m) => m.win).length;
    return { wins, losses: counted.length - wins };
  };

  return (
    <article class="profile">
      <button type="button" class="back" onClick={() => props.onBack()}>
        <Icon name="back" /> Back
      </button>
      <Errored fallback={(err) => <p class="error">Could not load this player. {String(err())}</p>}>
        <Loading fallback={<p class="meta">Loading…</p>}>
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
                <span class="badge" title="No Rift server configured. Set RIFT_SERVER_URL to look players up on Riot.">
                  Mock profile
                </span>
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

          <h3>
            Last {profile().matches.length} games{" "}
            <span class="dim">
              {record().wins}W {record().losses}L
            </span>
          </h3>
          <ol class="matches" aria-label="Match history">
            <For each={profile().matches} fallback={<p class="meta">No recent games</p>}>
              {(m) => (
                <li class={{ match: true, win: m.win && !m.remake, loss: !m.win && !m.remake, remake: m.remake }}>
                  <div class="match-meta">
                    <strong>{m.remake ? "Remake" : m.win ? "Victory" : "Defeat"}</strong>
                    <span>{queueLabel(m.queue_id)}</span>
                    <span class="dim">
                      {duration(m.duration_seconds)} · {ago(m.started_at)}
                    </span>
                  </div>
                  <Show when={champion(m.champion)} fallback={<span class="slot" />}>
                    {(c) => (
                      <button type="button" class="link pick" onClick={() => props.onOpen(c().slug)}>
                        <img src={championIcon(props.catalog.version, c().slug)} alt="" width="40" height="40" />
                        <span>
                          {c().name}
                          <span class="dim">{m.role ? ` · ${ROLE_LABEL[m.role]}` : ""}</span>
                        </span>
                      </button>
                    )}
                  </Show>
                  <div class="spells">
                    <For each={m.summoner_spells}>
                      {(s) => (
                        <img src={spellIcon(props.catalog.version, s.image)} alt={s.name} width="20" height="20" />
                      )}
                    </For>
                  </div>
                  <div class="score">
                    <span>
                      {m.kills} / {m.deaths} / {m.assists}
                    </span>
                    <span class="dim">{kda(m)} KDA</span>
                  </div>
                  <div class="score">
                    <span>{m.creep_score} CS</span>
                    <span class="dim">{(m.creep_score / (m.duration_seconds / 60)).toFixed(1)}/min</span>
                  </div>
                  <ul class="items" aria-label="Items">
                    <For each={m.items}>
                      {(item) => (
                        <li title={item.name}>
                          <img src={itemIcon(props.catalog.version, item.id)} alt={item.name} width="24" height="24" />
                        </li>
                      )}
                    </For>
                    <Show when={m.trinket}>
                      {(t) => (
                        <li class="trinket" title={t().name}>
                          <img src={itemIcon(props.catalog.version, t().id)} alt={t().name} width="24" height="24" />
                        </li>
                      )}
                    </Show>
                  </ul>
                  <GameDetails
                    region={props.region}
                    riotId={props.riotId}
                    matchId={m.id}
                    catalog={props.catalog}
                    onOpenPlayer={props.onOpenPlayer}
                  />
                </li>
              )}
            </For>
          </ol>
        </Loading>
      </Errored>
    </article>
  );
}
