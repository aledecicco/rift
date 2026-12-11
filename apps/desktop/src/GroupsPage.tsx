import { createMemo, createSignal, For, Loading, Show } from "solid-js";
import { championIcon, fetchGroups, nameGroup } from "./api";
import { aloneText, groupTitle, recordText, streakText } from "./groups";
import { ROLE_LABEL } from "./tier";
import type { Catalog, ChampionId, Group, Groups } from "./types";

const NONE: Groups = { groups: [], alone: { games: 0, wins: 0 } };

/**
 * The groups the player keeps queuing with, found in their match history: each one's record
 * together, the run it is on, and what each member plays in its games. A group can be named.
 */
export function GroupsPage(props: { catalog: Catalog }) {
  const [named, setNamed] = createSignal(0);
  const found = createMemo(() => {
    named();
    return fetchGroups().catch(() => NONE);
  });
  const rename = async (key: string, name: string) => {
    await nameGroup(key, name);
    setNamed((n) => n + 1);
  };
  return (
    <article class="groups">
      <h2>Your groups</h2>
      <Loading fallback={<p class="meta">Reading your match history.</p>}>
        <Show
          when={found().groups.length > 0}
          fallback={
            <p class="meta">
              No one has been on your side three times yet. Groups show up here on their own, from your match history.
            </p>
          }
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
  const champion = (id: ChampionId) => props.catalog.champions.find((c) => c.id === id);
  const title = () => groupTitle(props.group);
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
                          <img
                            src={championIcon(props.catalog.version, champion(p.champion)?.slug ?? "")}
                            alt=""
                            width="24"
                            height="24"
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
    </section>
  );
}
