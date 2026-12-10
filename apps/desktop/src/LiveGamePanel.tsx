import { createMemo, Errored, For, Loading, Show } from "solid-js";
import { championIcon, fetchProfile } from "./api";
import { REGION_LABEL } from "./PlayerSearch";
import { rankLabel } from "./profile";
import { ROLE_LABEL } from "./tier";
import type { Catalog, LivePlayer, Region } from "./types";

interface Props {
  players: LivePlayer[];
  region: Region;
  catalog: Catalog;
  /** Opens a champion's page. */
  onOpen: (slug: string) => void;
  /** Opens a player's profile by Riot ID. */
  onOpenPlayer: (riotId: string) => void;
}

const riotIdText = (id: NonNullable<LivePlayer["riot_id"]>) => `${id.game_name}#${id.tag_line}`;

/** Solo queue rank and recent record of one player, looked up by the name the loading screen shows. */
function Standing(props: { riotId: string; region: Region }) {
  const profile = createMemo(() => fetchProfile(props.region, props.riotId));
  const solo = () => profile().ranked.find((r) => r.queue === "RANKED_SOLO_5x5");
  const counted = () => profile().matches.filter((m) => !m.remake);
  const wins = () => counted().filter((m) => m.win).length;
  return (
    <Errored fallback={<span class="dim">No profile</span>}>
      <Loading fallback={<span class="dim">…</span>}>
        <span>
          <Show when={solo()} fallback="Unranked">
            {(entry) => <>{rankLabel(entry())}</>}
          </Show>
        </span>
        <span class="dim">
          {wins()}W {counted().length - wins()}L recently
        </span>
      </Loading>
    </Errored>
  );
}

/** Both teams of the running game with each player's rank, from the loading screen on. */
export function LiveGamePanel(props: Props) {
  const name = (slug: string) => props.catalog.champions.find((c) => c.slug === slug)?.name ?? slug;

  const Team = (teamProps: { players: LivePlayer[]; label: string }) => (
    <ul class="team" aria-label={teamProps.label}>
      <For each={teamProps.players}>
        {(player) => (
          <li class={{ me: player.is_me }}>
            <span class="dim position">{player.position ? ROLE_LABEL[player.position] : ""}</span>
            <button type="button" class="link pick" onClick={() => props.onOpen(player.champion)}>
              <img src={championIcon(props.catalog.version, player.champion)} alt="" width="32" height="32" />
              {name(player.champion)}
            </button>
            <Show when={player.riot_id} fallback={<span class="dim">Bot</span>}>
              {(id) => (
                <>
                  <button type="button" class="link" onClick={() => props.onOpenPlayer(riotIdText(id()))}>
                    {id().game_name}
                  </button>
                  <span class="standing">
                    <Standing riotId={riotIdText(id())} region={props.region} />
                  </span>
                </>
              )}
            </Show>
          </li>
        )}
      </For>
    </ul>
  );

  return (
    <section class="live-game" aria-label="Live game">
      <header>
        <h2>Live game</h2>
        <span class="meta">{REGION_LABEL[props.region]}</span>
      </header>
      <div class="teams">
        <Team players={props.players.filter((p) => p.ally)} label="Your team" />
        <Team players={props.players.filter((p) => !p.ally)} label="Enemy team" />
      </div>
    </section>
  );
}
