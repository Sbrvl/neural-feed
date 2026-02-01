import {
  BatchSchema,
  eventSpan,
  MAX_CLOCK_SKEW_MS,
  RAW_RETENTION_MS,
  type Batch,
} from '../core/domain';
import { isRegistrableDomain, platformForHost, registrableDomain } from '../core/hosts';

/** A batch that parsed but doesn't fit the tab that sent it or the background's clock. */
export class IngestRejected extends Error {
  override name = 'IngestRejected';
}

/**
 * Validates a batch from a content script, which is untrusted input: its shape (BatchSchema),
 * that its scope and every activity domain match the registrable domain of the sending page, and
 * that its times are neither in the future nor older than raw-event retention. Returns the parsed
 * batch; callers store only this parsed output, never `data` itself, so unknown fields are dropped.
 */
export function validateBatch(data: unknown, senderUrl: string | undefined, now: number): Batch {
  const batch = BatchSchema.parse(data);
  const host = senderUrl === undefined ? undefined : URL.parse(senderUrl)?.hostname;
  if (host === undefined) throw new IngestRejected('The batch came from no page.');
  const pageDomain = registrableDomain(host);
  if (pageDomain === null) throw new IngestRejected(`The page ${host} has no registrable domain.`);

  if (batch.scope !== 'web' && platformForHost(host) !== batch.scope)
    throw new IngestRejected(`A ${batch.scope} batch came from ${host}.`);

  if (batch.sentAt > now + MAX_CLOCK_SKEW_MS)
    throw new IngestRejected('The batch was sent in the future.');
  for (const event of batch.events) {
    const { from, to } = eventSpan(event);
    if (to > now + MAX_CLOCK_SKEW_MS) throw new IngestRejected('An event is in the future.');
    if (from < now - RAW_RETENTION_MS)
      throw new IngestRejected('An event is older than retention.');
    if (
      event.type === 'activity' &&
      (event.domain !== pageDomain || !isRegistrableDomain(event.domain))
    )
      throw new IngestRejected(`Activity for ${event.domain} came from ${host}.`);
  }
  return batch;
}

/** The ingest message handler. Storing the batch lands with the tracking work (PR C). */
export function ingest(
  data: unknown,
  senderUrl: string | undefined,
  now: number,
): { accepted: number } {
  return { accepted: validateBatch(data, senderUrl, now).events.length };
}
