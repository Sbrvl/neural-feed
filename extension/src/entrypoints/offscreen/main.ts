import { analyzerFor } from '../../capture/analyzer';
import { ClipRecorder } from '../../capture/clip-recorder';
import { openTabStream } from '../../capture/tab-stream';
import { openDatabase } from '../../db';
import { onMessage, sendMessage } from '../../protocol';
import type { CaptureConfig } from '../../protocol';
import { UploadQueue, idbUploadStore } from '../../queue';
import type { StopReason } from '../../session';

type Sender = Browser.runtime.MessageSender;

/** Only the background service worker: an extension context that is not a tab. */
const fromBackground = (sender: Sender) =>
  sender.id === browser.runtime.id &&
  sender.tab === undefined &&
  sender.url?.startsWith(browser.runtime.getURL('/')) === true;

function requireBackground(sender: Sender): void {
  if (!fromBackground(sender))
    throw new Error('Rejected a recorder command from an unexpected sender.');
}

function requestStop(reason: StopReason, message?: string): void {
  sendMessage('stopSession', { reason, message }).catch((error: unknown) => {
    console.error('Could not ask the background to stop the session', error);
  });
}

async function startQueue(config: CaptureConfig): Promise<UploadQueue> {
  const queue = new UploadQueue({
    store: idbUploadStore(await openDatabase()),
    analyze: analyzerFor(config.connection),
    onSettled: ({ sessionId, clipId, platform, recordedAt }, outcome, pending) => {
      sendMessage('analysisResult', {
        sessionId,
        clipId,
        platform,
        recordedAt,
        outcome,
        pending,
      }).catch((error: unknown) => {
        console.error(`Result for clip ${clipId} did not reach the background`, error);
      });
    },
  });
  void queue.drain();
  return queue;
}

async function startRecording(config: CaptureConfig, queue: UploadQueue) {
  const tab = await openTabStream(config.streamId);
  const recorder = new ClipRecorder(
    tab.stream,
    async ({ clipId, video, recordedAt }) => {
      const { sessionId, platform } = config;
      await queue.enqueue({ clipId, sessionId, platform, recordedAt, video });
      await sendMessage('clipRecorded', { sessionId, clipId, bytes: video.size });
    },
    (message) => {
      requestStop('captureError', message);
    },
  );
  recorder.begin(config.clipId);
  tab.stream.getVideoTracks()[0]?.addEventListener('ended', () => {
    requestStop('captureEnded');
  });
  const limit = setTimeout(
    () => {
      requestStop('timeLimit');
    },
    config.startedAt + config.timeLimitMs - Date.now(),
  );
  return {
    recorder,
    stop: async () => {
      clearTimeout(limit);
      await recorder.finish();
      await tab.release();
    },
  };
}

async function main(): Promise<void> {
  const config = await sendMessage('captureReady');
  const queue = await startQueue(config);
  const recording = startRecording(config, queue);

  onMessage('splitClip', async ({ sender, data }) => {
    requireBackground(sender);
    await (await recording).recorder.split(data.clipId);
  });
  onMessage('stopCapture', async ({ sender }) => {
    requireBackground(sender);
    await (await recording).stop();
    return { pending: await queue.size() };
  });

  await recording;
}

main().catch((error: unknown) => {
  requestStop('captureError', error instanceof Error ? error.message : String(error));
});
