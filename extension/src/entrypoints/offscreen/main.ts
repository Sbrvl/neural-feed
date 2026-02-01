import { analyzerFor, sourceOf, targetOf } from '../../capture/analyzer';
import { ClipRecorder } from '../../capture/clip-recorder';
import { openTabStream } from '../../capture/tab-stream';
import { openDatabase } from '../../storage/db';
import { onMessage, sendMessage } from '../../protocol';
import type { CaptureConfig } from '../../protocol';
import { UploadQueue, idbUploadStore } from '../../queue';
import type { StopReason } from '../../session';

type Sender = Browser.runtime.MessageSender;

function requireBackground(sender: Sender): void {
  const background = browser.runtime.getURL('/background.js');
  if (sender.id !== browser.runtime.id || sender.url !== background) {
    throw new Error('Rejected a recorder command from an unexpected sender.');
  }
}

function notify(send: Promise<unknown>, what: string): void {
  send.catch((error: unknown) => {
    console.error(`Could not tell the background ${what}`, error);
  });
}

function requestStop(reason: StopReason, message?: string): void {
  notify(sendMessage('stopSession', { reason, message }), 'to stop the session');
}

let capturing = true;

async function startQueue(config: CaptureConfig): Promise<UploadQueue> {
  const queue = new UploadQueue({
    store: idbUploadStore(await openDatabase()),
    analyze: analyzerFor(config.connection),
    onSettled: ({ target, sessionId, clipId, platform, recordedAt }, outcome, pending) => {
      const source = sourceOf(target);
      const settled = {
        source,
        sessionId,
        clipId,
        platform,
        recordedAt,
        outcome,
        pending,
        capturing,
      };
      notify(sendMessage('analysisResult', settled), `the result for clip ${clipId}`);
    },
  });
  void queue.drain();
  return queue;
}

async function startRecording(config: CaptureConfig, queue: UploadQueue) {
  const tab = await openTabStream(config.streamId);
  const { sessionId, platform } = config;
  const target = targetOf(config.connection);
  const recorder = new ClipRecorder(
    tab.stream,
    async ({ clipId, video, recordedAt }) => {
      await queue.enqueue({ target, clipId, sessionId, platform, recordedAt, video });
      // Not awaited: the background may be waiting on this recorder to finish stopping.
      notify(sendMessage('clipRecorded', { sessionId, clipId }), `about clip ${clipId}`);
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
    stop: async (discard: boolean) => {
      clearTimeout(limit);
      await recorder.finish(discard);
      await tab.release();
    },
  };
}

/** Every promise is created before the first await, so no command arrives without a listener. */
function main(): void {
  const config = sendMessage('captureReady');
  const queue = config.then(startQueue);
  const recording = Promise.all([config, queue]).then(([c, q]) => startRecording(c, q));
  recording.catch((error: unknown) => {
    capturing = false;
    requestStop('captureError', error instanceof Error ? error.message : String(error));
  });

  onMessage('splitClip', async ({ sender, data }) => {
    requireBackground(sender);
    await (await recording).recorder.split(data.clipId);
  });
  onMessage('stopCapture', async ({ sender, data }) => {
    requireBackground(sender);
    try {
      await (await recording).stop(data.discard);
    } finally {
      capturing = false;
    }
    return { pending: await (await queue).size() };
  });
}

main();
