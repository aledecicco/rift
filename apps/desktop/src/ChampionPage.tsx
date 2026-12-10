import { createMemo, Errored, For, Loading, Show } from "solid-js";
import { championIcon, fetchChampion, passiveIcon, spellIcon } from "./api";
import { BuildPanel } from "./BuildPanel";
import { Icon } from "./icons";
import { PacePanel } from "./PacePanel";
import { intervalText, percent, ROLE_LABEL, type TierRow, withMargin } from "./tier";
import type { RankFilter } from "./types";

interface Props {
  slug: string;
  version: string;
  rank: RankFilter;
  /** This champion's rows from the current stats snapshot, one per role. */
  roles: TierRow[];
  /** True during champion select, so the build offers its imports. */
  canImport: boolean;
  onBack: () => void;
}

export function ChampionPage(props: Props) {
  const champion = createMemo(() => fetchChampion(props.slug));
  const byGames = () => [...props.roles].sort((a, b) => b.games - a.games);

  return (
    <article class="champion">
      <button type="button" class="back" onClick={() => props.onBack()}>
        <Icon name="back" /> Back
      </button>
      <Errored fallback={(err) => <p class="error">Could not load this champion. {String(err())}</p>}>
        <Loading fallback={<p class="meta">Loading…</p>}>
          <header class="champion-header">
            <img src={championIcon(props.version, props.slug)} alt="" width="72" height="72" />
            <div>
              <h2>{champion().name}</h2>
              <p class="meta">
                {champion().title} · {champion().tags.join(", ")}
              </p>
            </div>
          </header>
          <p class="blurb">{champion().blurb}</p>

          <h3>By role</h3>
          <table class="roles-table">
            <thead>
              <tr>
                <th>Role</th>
                <th class="num">Win rate</th>
                <th class="num">Pick rate</th>
                <th class="num">Games</th>
              </tr>
            </thead>
            <tbody>
              <For each={byGames()} fallback={<NoRoles />}>
                {(row) => (
                  <tr>
                    <td>{ROLE_LABEL[row.role]}</td>
                    <td class="num" title={intervalText(row)}>
                      {withMargin(row)}
                    </td>
                    <td class="num">{percent(row.pickRate)}</td>
                    <td class="num dim">{row.games.toLocaleString()}</td>
                  </tr>
                )}
              </For>
            </tbody>
          </table>

          <Show when={byGames().length > 0}>
            <BuildPanel
              slug={props.slug}
              version={props.version}
              rank={props.rank}
              roles={byGames().map((r) => r.role)}
              canImport={props.canImport}
            />
          </Show>
          <Show when={byGames()[0]}>
            {(top) => <PacePanel slug={props.slug} lane={top().role} rank={props.rank} />}
          </Show>

          <h3>Abilities</h3>
          <ul class="abilities">
            <li>
              <img src={passiveIcon(props.version, champion().passive.image)} alt="" width="48" height="48" />
              <div>
                <h4>
                  <span class="key">Passive</span> {champion().passive.name}
                </h4>
                <p>{champion().passive.description}</p>
              </div>
            </li>
            <For each={champion().spells}>
              {(spell) => (
                <li>
                  <img src={spellIcon(props.version, spell.image)} alt="" width="48" height="48" />
                  <div>
                    <h4>
                      <span class="key">{spell.key}</span> {spell.name}
                    </h4>
                    <p class="meta">
                      Cooldown {spell.cooldown}s
                      <Show when={spell.cost}>
                        {(cost) => (
                          <>
                            {" "}
                            · Cost {cost()} {champion().resource}
                          </>
                        )}
                      </Show>
                      <Show when={spell.range}>{(range) => <> · Range {range()}</>}</Show>
                    </p>
                    <p>{spell.description}</p>
                  </div>
                </li>
              )}
            </For>
          </ul>
        </Loading>
      </Errored>
    </article>
  );
}

function NoRoles() {
  return (
    <tr>
      <td colspan={4} class="dim">
        No games recorded for this champion at this rank.
      </td>
    </tr>
  );
}
