import type { Submitter } from './types.js';

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function normalizeHandle(handle: string): string {
  return handle.trim().replace(/^@+/, '').toLowerCase();
}

export function normalizeCommandPrefix(prefix: string, fallback: string): string {
  const cleaned = prefix.trim().split(/\s+/)[0] ?? '';
  return cleaned.length > 0 ? cleaned.slice(0, 24) : fallback;
}

export function parsePlayCommand(text: string, playCommand = '!play'): string | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const prefix = normalizeCommandPrefix(playCommand, '!play');
  const pattern = new RegExp(`^${escapeRegExp(prefix)}\\s+(.+)$`, 'i');
  const match = trimmed.match(pattern);
  if (!match) return null;
  const gameQuery = match[1].replace(/\s+/g, ' ').trim();
  if (!gameQuery) return null;
  return gameQuery.slice(0, 120);
}

export function isHereCommand(text: string, hereCommand = '!here'): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  const prefix = normalizeCommandPrefix(hereCommand, '!here');
  const pattern = new RegExp(`^${escapeRegExp(prefix)}(?:$|[\\s!.,?]+.*)$`, 'i');
  return pattern.test(trimmed);
}

export function isSameSubmitter(submitter: Submitter, sender: Submitter): boolean {
  const subId = submitter.userId.trim();
  const sndId = sender.userId.trim();
  if (subId && sndId) {
    return subId === sndId;
  }
  const subHandle = normalizeHandle(submitter.uniqueId);
  const sndHandle = normalizeHandle(sender.uniqueId);
  if (!subHandle || !sndHandle) return false;
  return subHandle === sndHandle;
}
