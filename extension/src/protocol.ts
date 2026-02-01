import { defineExtensionMessaging } from '@webext-core/messaging';
import type { Batch } from '@neuralfeed/core/domain';

/**
 * Every message in the extension. Direction in brackets: extension pages are "ui", the content
 * script is "page".
 */
interface ProtocolMap {
  /** [page → background] tracked feed events; the background validates them (BatchSchema) */
  ingest(data: Batch): { accepted: number };
  /** [dashboard → background] rebuild stale daily rollups before reading them */
  refreshRollups(): void;
  /** [dashboard → background] delete a newly excluded site's visits and rebuild their days */
  forgetDomain(domain: string): void;
  /** [dashboard → background] delete every record and rollup */
  deleteEverything(): void;
  /** [background → page] host permissions were removed; trackers on matching pages stop */
  trackingRevoked(data: { origins: string[] }): void;
}

export const { sendMessage, onMessage } = defineExtensionMessaging<ProtocolMap>();
