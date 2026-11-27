// The platforms the planner knows. Any source works with any target.

import custom from './custom.js';
import other from './other.js';
import shopify from './shopify.js';
import webflow from './webflow.js';
import wix from './wix.js';
import wordpress from './wordpress.js';
import { SHARED } from '../rules.js';

export const PLATFORMS = { webflow, wordpress, shopify, wix, other, custom };

export const SOURCES = Object.values(PLATFORMS).filter((p) => p.from).map((p) => p.id);
export const TARGETS = Object.values(PLATFORMS).filter((p) => p.to).map((p) => p.id);

// Destinations we plan to add, so the refusal can say "not yet" rather than "unknown".
const LATER_TARGETS = { wordpress: 'WordPress', wix: 'Wix' };

/** Look a rule up by id across all platforms (and the shared rules). */
export function findRule(id) {
  if (SHARED[id]) return SHARED[id];
  for (const p of Object.values(PLATFORMS)) if (p.rules[id]) return p.rules[id];
  return null;
}

export function allRules() {
  return [...Object.values(SHARED), ...Object.values(PLATFORMS).flatMap((p) => Object.values(p.rules))];
}

/** Check a --from / --to pair; returns an error message or null. */
export function pairProblem(fromId, toId) {
  if (!PLATFORMS[fromId]?.from) return `--from ${fromId} isn't supported. Choose one of: ${SOURCES.join(', ')}.`;
  if (!PLATFORMS[toId]?.to) {
    if (LATER_TARGETS[toId]) return `${LATER_TARGETS[toId]} as the new platform isn't supported yet. Choose one of: ${TARGETS.join(', ')}.`;
    return `--to ${toId} isn't supported. Choose one of: ${TARGETS.join(', ')}.`;
  }
  return null;
}
