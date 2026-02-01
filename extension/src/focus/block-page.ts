import { z } from 'zod';
import { findFeature, type FeatureBlock } from './hide';
import { RuleDomainSchema, type BlockReason } from './rules';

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

const Minutes = z.coerce.number().int().min(1).max(1440);
const ReasonSchema = z.discriminatedUnion('r', [
  z.object({ r: z.literal('block') }).transform(() => ({ kind: 'block' as const })),
  z
    .object({ r: z.literal('focus'), u: z.coerce.number().int().positive() })
    .transform(({ u }) => ({ kind: 'focus' as const, until: u })),
  z
    .object({ r: z.literal('schedule'), u: z.string().regex(/^\d{2}:\d{2}$/) })
    .transform(({ u }) => ({ kind: 'schedule' as const, until: u })),
  z
    .object({ r: z.literal('limit'), m: Minutes })
    .transform(({ m }) => ({ kind: 'limit' as const, dailyMinutes: m })),
]);

/** Reads the block page's query; null when it names nothing the extension knows. */
export function parseBlockPage(search: string): BlockTarget | null {
  const query = Object.fromEntries(new URLSearchParams(search));
  const feature = query.f === undefined ? undefined : findFeature(query.f);
  if (feature) return { type: 'feature', feature };
  const domain = RuleDomainSchema.safeParse(query.d);
  const reason = ReasonSchema.safeParse(query);
  if (!domain.success || !reason.success) return null;
  return { type: 'site', domain: domain.data, reason: reason.data };
}
