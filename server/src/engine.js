import { randomUUID } from 'node:crypto';
import { GameStore } from './db.js';

export class DomainError extends Error {
  constructor(message, code = 'invalid_request', status = 400) {
    super(message); this.name = 'DomainError'; this.code = code; this.status = status;
  }
}
export function invariant(condition, message, code = 'validation_failed') {
  if (!condition) throw new DomainError(message, code);
}
export const text = (value, max = 4000, optional = false) => typeof value === 'string' && value.length <= max && (optional || value.trim().length > 0);
export const integer = (value, min = 0, max = Number.MAX_SAFE_INTEGER) => Number.isSafeInteger(value) && value >= min && value <= max;
export const object = value => value && typeof value === 'object' && !Array.isArray(value);
export const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
export const id = () => randomUUID();
export function hashSeed(value) {
  let hash = 2166136261;
  for (const c of String(value)) { hash ^= c.codePointAt(0); hash = Math.imul(hash, 16777619); }
  return hash >>> 0;
}
export function rng(seed) {
  let a = hashSeed(seed);
  return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
export function isoDay(day) { return `game-day-${day}`; }
export const uuid = randomUUID;
export { GameStore };
