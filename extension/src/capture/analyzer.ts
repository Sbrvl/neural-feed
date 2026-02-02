import { createApiClient } from '../api/client';
import type { AnalysisResult } from '../api/schema';
import type { PendingUpload } from '../db';
import { demoResult } from '../demo/fixtures';
import type { Connection } from '../settings';

/** Demo answers arrive after a short pause so the UI shows its waiting state. */
export const DEMO_LATENCY_MS = 600;

export function analyzerFor(
  connection: Connection,
): (upload: PendingUpload) => Promise<AnalysisResult> {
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
