// What the window itself keeps for the player (their role picks, their experiments), one copy per
// League account: no account reads another's.

import { createSignal } from "solid-js";

let owner: string | null = null;
// Read by whoever reads an entry, so they read again when the account changes.
const [changed, setChanged] = createSignal(0);

/** Says whose entries are read and written from now on: the account's PUUID, null before the client has shown a player. */
export function setOwner(puuid: string | null) {
  if (puuid === owner) return;
  owner = puuid;
  setChanged((n) => n + 1);
}

/** Crit was called Rift, and kept its entries under that name. They are carried over once. */
export function adoptRift() {
  for (const key of Object.keys(localStorage)) {
    if (!key.startsWith("rift.")) continue;
    const now = `crit.${key.slice("rift.".length)}`;
    if (localStorage.getItem(now) === null) localStorage.setItem(now, localStorage.getItem(key) ?? "");
    localStorage.removeItem(key);
  }
}
adoptRift();

const keyOf = (key: string, puuid: string | null) => (puuid ? `${key}:${puuid}` : key);

/**
 * The player's entry under `key`. An entry kept before entries had an account goes to the first
 * account that reads it, and to no other.
 */
export function readOwn(key: string): string | null {
  changed();
  const puuid = owner;
  const own = localStorage.getItem(keyOf(key, puuid));
  if (own !== null || puuid === null) return own;
  const before = localStorage.getItem(key);
  if (before === null) return null;
  localStorage.setItem(keyOf(key, puuid), before);
  localStorage.removeItem(key);
  return before;
}

export const writeOwn = (key: string, value: string) => localStorage.setItem(keyOf(key, owner), value);
