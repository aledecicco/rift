import { createMemo, createSignal, For, Loading, Show } from "solid-js";
import { fetchGroups, nameGroup } from "./api";
import { championById } from "./catalog";
import { readComp } from "./comp";
import { ChampionIcon } from "./GameIcons";
import { aloneText, bestPicks, groupTitle, recordText, streakText } from "./groups";
import { Empty, Skeleton } from "./States";
import { ROLE_LABEL } from "./tier";
import type { Catalog, ChampionId, Group, Groups } from "./types";

const NONE: Groups = { groups: [], alone: { games: 0, wins: 0 } };

/**
 * The groups the player keeps queuing with, found in their match history: each one's record
 * together, the run it is on, and what each member plays in its games. A group can be named, for all its members once the player is
 * signed in to Crit.
 */
export function GroupsPage(props: { catalog: Catalog }) {
  const [named, setNamed] = createSignal(0);
  const found = createMemo(() => {
    named();
    return fetchGroups().catch(() => NONE);
  });
  const rename = async (key: string, name: string) => {
    // A name the group's other members could not be sent stays this computer's; read what stands.
    await nameGroup(key, name).catch(() => {});
    setNamed((n) => n + 1);
  };
  return (
    <article class="groups">
      <h2>Your groups</h2>
      <Loading fallback={<Skeleton label="Reading your match history…" rows={2} height={420} />}>
        <Show
          when={found().groups.length > 0}
          fallback={<Empty title="No groups yet">Queue with the same players a few times and they show up here.</Empty>}
        >
          <Show when={aloneText(found().alone)}>{(text) => <p class="meta">{text()}</p>}</Show>
          <For each={found().groups}>{(g) => <GroupCard group={g} catalog={props.catalog} onName={rename} />}</For>
        </Show>
      </Loading>
    </article>
  );
}

function GroupCard(props: { group: Group; catalog: Catalog; onName: (key: string, name: string) => Promise<void> }) {
  const [naming, setNaming] = createSignal(false);
  const champion = (id: ChampionId) => championById(props.catalog, id);
  const title = () => groupTitle(props.group);
  /** "your Ahri 3–2, Mako's Wukong 3–1": each member's best champion in the group's games. */
  const best = () => {
    const picks = bestPicks(props.group);
    const told = props.group.members.flatMap((m, i) => {
      const p = picks[i];
      if (!p) return [];
      const whose = m.me ? "your" : `${m.name || "A player"}'s`;
      return [`${whose} ${champion(p.champion)?.name ?? `#${p.champion}`} ${p.wins}–${p.games - p.wins}`];
    });
    return told.length > 0 ? `Best here: ${told.join(", ")}.` : null;
  };
  /** What the shape of those picks says, once every member has one. */
  const shape = () => {
    const picks = bestPicks(props.group).map((p) => p && champion(p.champion));
    const all = picks.filter((c) => c != null);
    return all.length === picks.length ? readComp(all, []).lines : [];
  };
  const submit = async (e: SubmitEvent) => {
    e.preventDefault();
    const name = new FormData(e.currentTarget as HTMLFormElement).get("name");
    await props.onName(props.group.key, String(name ?? ""));
    setNaming(false);
  };
  return (
    <section class="group" aria-label={title()}>
      <header>
        <Show
          when={naming()}
          fallback={
            <>
              <h3>{title()}</h3>
              <button type="button" onClick={() => setNaming(true)}>
                {props.group.name ? "Rename" : "Name it"}
              </button>
            </>
          }
        >
          <form onSubmit={submit}>
            <input name="name" type="text" aria-label="Group name" maxlength={32} value={props.group.name ?? ""} />
            <button type="submit">Save</button>
          </form>
        </Show>
      </header>
      <p class="record">
        {recordText(props.group.record)}
        <Show when={streakText(props.group.streak)}>{(run) => <span class="run"> · {run()}</span>}</Show>
      </p>
      <table>
        <thead>
          <tr>
            <th scope="col">Player</th>
            <th scope="col">Role</th>
            <th scope="col">Plays, won–lost</th>
          </tr>
        </thead>
        <tbody>
          <For each={props.group.members}>
            {(m) => (
              <tr>
                <th scope="row">{m.me ? "You" : m.name || "A player"}</th>
                <td>{m.role ? ROLE_LABEL[m.role as keyof typeof ROLE_LABEL] : ""}</td>
                <td>
                  <ul class="plays">
                    <For each={m.champions}>
                      {(p) => (
                        <li>
                          <ChampionIcon
                            catalog={props.catalog}
                            slug={champion(p.champion)?.slug ?? ""}
                            size={24}
                            decorative
                          />
                          {champion(p.champion)?.name ?? `#${p.champion}`} {p.wins}–{p.games - p.wins}
                        </li>
                      )}
                    </For>
                  </ul>
                </td>
              </tr>
            )}
          </For>
        </tbody>
      </table>
      <Show when={props.group.lineups.length > 0}>
        <div class="lineups">
          <h4>Played more than once</h4>
          <ul>
            <For each={props.group.lineups}>
              {(l) => (
                <li>
                  <For each={l.picks}>
                    {(id) => (
                      <ChampionIcon catalog={props.catalog} slug={champion(id)?.slug ?? ""} size={24} decorative />
                    )}
                  </For>
                  <span>
                    {l.picks.map((id) => champion(id)?.name ?? `#${id}`).join(", ")} {l.wins}–{l.games - l.wins}
                  </span>
                </li>
              )}
            </For>
          </ul>
        </div>
      </Show>
      <Show when={best()}>
        {(text) => (
          <p class="best">
            {text()}
            <For each={shape()}>{(line) => <span class="shape"> {line}</span>}</For>
          </p>
        )}
      </Show>
    </section>
  );
}
