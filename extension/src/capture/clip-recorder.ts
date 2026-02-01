/** The contract caps clips at 90 s; stop a little earlier to leave room for container overhead. */
export const MAX_CLIP_MS = 85_000;
/** Shorter recordings hold no usable video (a clip skipped within a fraction of a second). */
export const MIN_CLIP_BYTES = 1_000;

/** ~1.1 Mbit/s keeps a 90 s clip under the 25 MB upload limit. */
const RECORDER_OPTIONS: MediaRecorderOptions = {
  mimeType: 'video/webm;codecs=vp8,opus',
  videoBitsPerSecond: 1_000_000,
  audioBitsPerSecond: 96_000,
};

export interface RecordedClip {
  clipId: string;
  video: Blob;
  recordedAt: number;
}

interface ActiveClip {
  finish(discard: boolean): Promise<void>;
}

/** Records one MediaRecorder per clip on a single tab stream. */
export class ClipRecorder {
  private active: ActiveClip | null = null;
  /** Clips still being finalised, including ones the length cap closed. */
  private readonly finalising = new Set<Promise<void>>();

  constructor(
    private readonly stream: MediaStream,
    private readonly onClip: (clip: RecordedClip) => Promise<void>,
    private readonly onError: (message: string) => void,
    private readonly createRecorder = (stream: MediaStream) =>
      new MediaRecorder(stream, RECORDER_OPTIONS),
  ) {}

  begin(clipId: string): void {
    const recorder = this.createRecorder(this.stream);
    const recordedAt = Date.now();
    const chunks: Blob[] = [];
    const stopped = new Promise<Blob>((resolve) => {
      recorder.addEventListener('stop', () => {
        resolve(new Blob(chunks, { type: recorder.mimeType || 'video/webm' }));
      });
    });
    recorder.addEventListener('dataavailable', (event) => {
      if (event.data.size > 0) chunks.push(event.data);
    });
    recorder.addEventListener('error', () => {
      this.onError('The browser stopped recording this tab.');
    });
    const cap = setTimeout(() => void this.finish(), MAX_CLIP_MS);
    let finishing: Promise<void> | undefined;
    const clip: ActiveClip = {
      finish: (discard) => {
        if (finishing) return finishing;
        const done = (async () => {
          clearTimeout(cap);
          if (recorder.state !== 'inactive') recorder.stop();
          const video = await stopped;
          if (!discard && video.size >= MIN_CLIP_BYTES) {
            await this.onClip({ clipId, video, recordedAt });
          }
        })();
        finishing = done;
        this.finalising.add(done);
        void done.finally(() => this.finalising.delete(done)).catch(() => undefined);
        return done;
      },
    };
    this.active = clip;
    recorder.start(1_000);
  }

  /** Closes the current clip, then starts recording the next one. */
  async split(nextClipId: string): Promise<void> {
    const finishing = this.finish();
    this.begin(nextClipId);
    await finishing;
  }

  /**
   * Closes the current clip, if any; `discard` drops it instead of handing it on. Resolves once
   * every clip closed so far is handed on. Recording resumes only on the next split.
   */
  async finish(discard = false): Promise<void> {
    const clip = this.active;
    this.active = null;
    await clip?.finish(discard);
    await Promise.all(this.finalising);
  }
}
