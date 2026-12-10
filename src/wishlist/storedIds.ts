// A per-user list of item ids in kv, gone once it's empty.
import { kvGetJson, kvRemove, kvSet } from '../lib/kv';

const isIds = (value: unknown): value is string[] => Array.isArray(value) && value.every((id) => typeof id === 'string');

export const storedIds = (key: string): readonly string[] => kvGetJson(key, isIds) ?? [];

export function setStoredId(key: string, id: string, listed: boolean): void {
  const ids = storedIds(key).filter((other) => other !== id);
  if (listed) ids.push(id);
  if (ids.length === 0) kvRemove(key);
  else kvSet(key, JSON.stringify(ids));
}
