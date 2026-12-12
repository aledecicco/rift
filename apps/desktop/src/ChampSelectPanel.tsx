import { For, Show } from "solid-js";
import { championById } from "./catalog";
import { ChampionIcon } from "./GameIcons";
import { LaneMark } from "./icons";
import { tip } from "./Tooltip";
import type { Catalog, ChampionId, ChampSelect, ChampSelectPhase, ChampSelectPlayer, PickState } from "./types";

interface Props {
  select: ChampSelect;
  catalog: Catalog;
  /** Opens a champion's page. */
  onOpen: (slug: string) => void;
}

const PHASE_LABEL: Record<ChampSelectPhase, string> = {
  PLANNING: "Planning",
  BAN_PICK: "Bans and picks",
  FINALIZATION: "Finalizing",
  GAME_STARTING: "Game starting",
  UNKNOWN: "Champion select",
};

const PICK_LABEL: Record<PickState, string> = {
  none: "",
  intent: "Planned",
  hovering: "Hovering",
  locked: "Locked",
};

export function ChampSelectPanel(props: Props) {
  const champion = (id: ChampionId | null) => championById(props.catalog, id);
  const me = () => props.select.allies.find((p) => p.is_me);
  const mine = () => champion(me()?.champion ?? null);

  // Locked bans, then the teammates' hovered ones, faded until they lock.
  const Bans = (bansProps: { ids: ChampionId[]; hovered: ChampionId[]; label: string }) => (
    <ul class="bans" aria-label={bansProps.label}>
      <li class="bans-label" aria-hidden="true">
        Bans
      </li>
      <For
        each={[
          ...bansProps.ids.map((id) => ({ id, hovered: false })),
          ...bansProps.hovered.map((id) => ({ id, hovered: true })),
        ]}
      >
        {(ban) => (
          <li
            class={{ hovered: ban.hovered }}
            ref={tip(() => `${champion(ban.id)?.name ?? "?"}${ban.hovered ? " (hovered)" : ""}`)}
          >
            <Show when={champion(ban.id)} fallback={<span class="dim">?</span>}>
              {(c) => (
                <button type="button" class="link" onClick={() => props.onOpen(c().slug)}>
                  <ChampionIcon catalog={props.catalog} slug={c().slug} size={24} tip={false} />
                </button>
              )}
            </Show>
          </li>
        )}
      </For>
    </ul>
  );
  const hoveredBans = (players: ChampSelectPlayer[]) => players.flatMap((p) => (p.banning ? [p.banning] : []));
  const stateText = (player: ChampSelectPlayer) => {
    if (player.acting === "ban") return player.banning ? `Banning ${champion(player.banning)?.name ?? ""}` : "Banning…";
    if (player.acting === "pick" && player.pick !== "hovering") return "Picking…";
    return PICK_LABEL[player.pick];
  };

  const Team = (teamProps: { players: ChampSelectPlayer[]; label: string }) => (
    <ul class="team" aria-label={teamProps.label}>
      <For each={teamProps.players}>
        {(player) => (
          <li class={{ me: player.is_me, acting: player.acting !== null }}>
            <LaneMark lane={player.position} />
            <Show when={champion(player.champion)} fallback={<span class="slot" />}>
              {(c) => (
                <button type="button" class="link pick" onClick={() => props.onOpen(c().slug)}>
                  <ChampionIcon catalog={props.catalog} slug={c().slug} skin={player.skin} size={32} decorative />
                  {c().name}
                </button>
              )}
            </Show>
            <span class="dim state">
              {stateText(player)}
              {player.is_me ? " · You" : ""}
            </span>
          </li>
        )}
      </For>
    </ul>
  );

  return (
    <section class="champ-select" aria-label="Champion select">
      <header>
        <h2>Champion select</h2>
        <span class="phase-tag">{PHASE_LABEL[props.select.phase]}</span>
        <Show when={mine()}>
          {(c) => (
            <button type="button" class="open-mine" onClick={() => props.onOpen(c().slug)}>
              {c().name} build
            </button>
          )}
        </Show>
      </header>
      <div class="teams">
        <div>
          <h3>Your team</h3>
          <Bans ids={props.select.ally_bans} hovered={hoveredBans(props.select.allies)} label="Your bans" />
          <Team players={props.select.allies} label="Your team" />
        </div>
        <div>
          <h3>Enemy team</h3>
          <Bans ids={props.select.enemy_bans} hovered={hoveredBans(props.select.enemies)} label="Enemy bans" />
          <Team players={props.select.enemies} label="Enemy team" />
        </div>
      </div>
    </section>
  );
}
