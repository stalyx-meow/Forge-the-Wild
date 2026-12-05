import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

export const roles = ['owner', 'admin', 'builder', 'member', 'visitor'] as const;
export type Role = typeof roles[number];
export interface Account {
  playerId: string;
  teamId: string;
  role: Role;
}

export const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export const identifier = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(value);

export const sequence = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

const validToken = (value: unknown): value is string =>
  typeof value === 'string' && /^[A-Za-z0-9_-]{32,128}$/.test(value);

const tokenDigest = (token: string) => createHash('sha256').update(token).digest('hex');

export function readAccounts(source: string) {
  let value: unknown;
  try { value = JSON.parse(source); }
  catch { throw new Error('IE_ACCOUNTS must contain a JSON array'); }
  if (!Array.isArray(value)) throw new Error('IE_ACCOUNTS must contain a JSON array');
  const accounts = new Map<string, Account>();
  const playerIds = new Set<string>();
  for (const entry of value) {
    if (!record(entry) || Object.keys(entry).length !== 4 || !identifier(entry.playerId) || entry.playerId === 'visitor' ||
        !identifier(entry.teamId) || !roles.some(role => role === entry.role) || !validToken(entry.token)) {
      throw new Error('Invalid account in IE_ACCOUNTS');
    }
    const { playerId, teamId, role, token } = entry;
    const digest = tokenDigest(token);
    if (accounts.has(digest) || playerIds.has(playerId)) throw new Error('Duplicate token or player in IE_ACCOUNTS');
    accounts.set(digest, {playerId, teamId, role:role as Role});
    playerIds.add(playerId);
  }
  return {
    size: accounts.size,
    authenticate(token: unknown) { return validToken(token) ? accounts.get(tokenDigest(token)) : undefined; },
  };
}

export function readContentHash() {
  const hash = createHash('sha256');
  for (const name of ['items', 'machines', 'recipes']) {
    hash.update(readFileSync(new URL(`../../../content/${name}.json`, import.meta.url)));
  }
  return hash.digest('hex');
}
