import { createApiClient } from '../api/client';
import type { AnalysisResult } from '../api/schema';
import type { PendingUpload, ResultSource } from '../storage/db';
import { demoResult } from '../demo/fixtures';
import type { Connection } from '../settings';

/** Demo answers arrive after a short pause so the UI shows its waiting state. */
export const DEMO_LATENCY_MS = 600;

/** Identifies where clips go, so a clip is never sent somewhere other than where it was recorded for. */
export function targetOf(connection: Connection): string {
  return connection.mode === 'demo' ? 'demo' : connection.serverUrl;
}

export function sourceOf(target: string): ResultSource {
  return target === 'demo' ? 'demo' : 'server';
}

export function analyzerFor(
  connection: Connection,
): (upload: PendingUpload) => Promise<AnalysisResult> {
  const target = targetOf(connection);
  const analyze = analyzeWith(connection);
  return (upload) =>
    upload.target === target
      ? analyze(upload)
      : Promise.reject(new Error('Skipped: the server changed after this clip was recorded.'));
}

function analyzeWith(connection: Connection): (upload: PendingUpload) => Promise<AnalysisResult> {
  if (connection.mode === 'demo') {
    let served = 0;
    return async (upload) => {
      await new Promise((resolve) => setTimeout(resolve, DEMO_LATENCY_MS));
      return demoResult(upload.clipId, served++);
    };
  }
  const client = createApiClient(connection);
  return (upload) => client.analyze({ clipId: upload.clipId, video: upload.video });
}
