import type { JSX } from "@solidjs/web";
import { Icon } from "./icons";

/** The direction is named as `aria-sort` names it, so a header can carry it as is. */
export interface Sort<K extends string = string> {
  key: K;
  direction: "descending" | "ascending";
}

/**
 * A header click: a new column sorts high to low first, the active one flips. With `clearable`, a
 * third click puts the rows back in their own order.
 */
export function nextSort<K extends string>(current: Sort<K> | null, key: K, clearable?: false): Sort<K>;
export function nextSort<K extends string>(current: Sort<K> | null, key: K, clearable: true): Sort<K> | null;
export function nextSort<K extends string>(current: Sort<K> | null, key: K, clearable = false): Sort<K> | null {
  if (current?.key !== key) return { key, direction: "descending" };
  if (current.direction === "descending") return { key, direction: "ascending" };
  return clearable ? null : { key, direction: "descending" };
}

/** `rows` in the order `sort` asks for, by each row's number; rows without one go last. Unsorted, as given. */
export function sortBy<T, K extends string>(
  rows: readonly T[],
  sort: Sort<K> | null,
  value: (row: T, key: K) => number | null,
): T[] {
  if (!sort) return [...rows];
  const sign = sort.direction === "descending" ? -1 : 1;
  return rows.toSorted((a, b) => {
    const [x, y] = [value(a, sort.key), value(b, sort.key)];
    if (x === null || y === null) return x === null ? (y === null ? 0 : 1) : -1;
    return sign * (x - y);
  });
}

/** A number column's header: a press sorts the table by it, and an arrow says which way. */
export function SortHeader<K extends string>(props: {
  column: K;
  sort: Sort<K> | null;
  onSort: (column: K) => void;
  children: JSX.Element;
  ref?: (el: HTMLElement) => void;
}) {
  const active = () => props.sort?.key === props.column;
  return (
    <th ref={props.ref} scope="col" class="num" aria-sort={active() ? props.sort?.direction : "none"}>
      <button type="button" class={["sort", { active: active() }]} onClick={() => props.onSort(props.column)}>
        <Icon name={active() && props.sort?.direction === "ascending" ? "up" : "down"} size={14} />
        {props.children}
      </button>
    </th>
  );
}
