import { isDomain } from '@neuralfeed/core/constants';
import { findFeature, type FeatureBlock } from './hide';
import type { BlockReason } from './rules';

/** The extension page blocked navigations are redirected to. */
export const BLOCK_PAGE = '/blocked.html';

/** What the block page names: a site rule with its reason, or a feature block. Never a URL or path. */
export type BlockTarget =
  | { type: 'site'; domain: string; reason: BlockReason }
  | { type: 'feature'; feature: FeatureBlock };

/**
 * The block page path for a target. `nonce`, a random value kept in session storage, shows the
 * page was opened by the extension's own redirect, so another page can't open it to record an
 * override.
 */
export function blockPagePath(target: BlockTarget, nonce = ''): string {
  const query = new URLSearchParams();
  if (target.type === 'feature') query.set('f', target.feature.id);
  else {
    query.set('d', target.domain);
    query.set('r', target.reason.kind);
    if (target.reason.kind === 'focus') query.set('u', String(target.reason.until));
    if (target.reason.kind === 'schedule') query.set('u', target.reason.until);
    if (target.reason.kind === 'limit') query.set('m', String(target.reason.dailyMinutes));
  }
  if (nonce !== '') query.set('n', nonce);
  return `${BLOCK_PAGE}?${query.toString()}`;
}

/** The redirect nonce in the block page's query, or null. */
export function pageNonce(search: string): string | null {
  return new URLSearchParams(search).get('n');
}

/** A whole number written in plain digits, or null. */
const digits = (value: string | undefined) =>
  value !== undefined && /^\d{1,15}$/.test(value) ? Number(value) : null;

/** The reason in the block page's query; null when it doesn't read as one. */
function reasonOf(query: Record<string, string>): BlockReason | null {
  switch (query.r) {
    case 'block':
      return { kind: 'block' };
    case 'focus': {
      const until = digits(query.u);
      return until !== null && until > 0 ? { kind: 'focus', until } : null;
    }
    case 'schedule':
      return query.u !== undefined && /^\d{2}:\d{2}$/.test(query.u)
        ? { kind: 'schedule', until: query.u }
        : null;
    case 'limit': {
      const minutes = digits(query.m);
      return minutes !== null && minutes >= 1 && minutes <= 1440
        ? { kind: 'limit', dailyMinutes: minutes }
        : null;
    }
    default:
      return null;
  }
}

/** Reads the block page's query; null when it names nothing the extension knows. */
export function parseBlockPage(search: string): BlockTarget | null {
  const query = Object.fromEntries(new URLSearchParams(search));
  const feature = query.f === undefined ? undefined : findFeature(query.f);
  if (feature) return { type: 'feature', feature };
  // Shown and recorded only: recordOverride checks the domain fully before storing it.
  const reason = reasonOf(query);
  if (query.d === undefined || !isDomain(query.d) || reason === null) return null;
  return { type: 'site', domain: query.d, reason };
}
