import { defineExtensionMessaging } from '@webext-core/messaging';
import type { Platform } from './adapters';
import type { Batch } from '@neuralfeed/core/domain';
import type { ResultSource } from './storage/db';
import type { UploadOutcome } from './queue';
import type { SessionState, StopReason } from './session';
import type { Connection } from './settings';

export interface CaptureConfig {
  streamId: string;
  sessionId: string;
  clipId: string;
  platform: Platform;
  startedAt: number;
  timeLimitMs: number;
  connection: Connection;
}

export interface ClipSettled {
  source: ResultSource;
  sessionId: string;
  clipId: string;
  platform: Platform;
  recordedAt: number;
  outcome: UploadOutcome;
  /** Uploads still waiting in the offscreen queue. */
  pending: number;
  /** Whether the recorder is still capturing the tab. */
  capturing: boolean;
}

/**
 * Every message in the extension. Direction in brackets: popup and options pages are "ui",
 * the offscreen recorder is "offscreen", the content script is "page".
 */
interface ProtocolMap {
  /** [ui → background] */
  startSession(): SessionState;
  /** [ui, offscreen → background] */
  stopSession(data: { reason: StopReason; message?: string }): SessionState;
  /** [ui → background] */
  getState(): SessionState;
  /** [page → background] a different clip came on screen */
  clipChanged(): void;
  /** [page → background] the page no longer shows supported clips */
  pageLeft(): void;
  /** [background → page] is a content script alive here, and on a supported page? */
  pagePing(): boolean;
  /** [offscreen → background] the recorder is loaded and asks what to capture */
  captureReady(): CaptureConfig;
  /** [background → offscreen] close the current clip and start the next */
  splitClip(data: { clipId: string }): void;
  /** [background → offscreen] finish the last clip (or drop it) and release the tab */
  stopCapture(data: { discard: boolean }): { pending: number };
  /** [offscreen → background] a clip was recorded and queued */
  clipRecorded(data: { sessionId: string; clipId: string }): void;
  /** [offscreen → background] a queued clip was analysed or failed for good */
  analysisResult(data: ClipSettled): void;
  /** [page → background] tracked feed events; the background validates them (BatchSchema) */
  ingest(data: Batch): { accepted: number };
  /** [dashboard → background] rebuild stale daily rollups before reading them */
  refreshRollups(): void;
  /** [background → page] host permissions were removed; trackers on matching pages stop */
  trackingRevoked(data: { origins: string[] }): void;
}

export const { sendMessage, onMessage } = defineExtensionMessaging<ProtocolMap>();
