import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ClipRecorder, MAX_CLIP_MS, MIN_CLIP_BYTES } from './clip-recorder';
import type { RecordedClip } from './clip-recorder';

/** Emits one chunk of `bytes` when stopped, like a MediaRecorder with a timeslice. */
class FakeRecorder extends EventTarget {
  state: RecordingState = 'inactive';
  readonly mimeType = 'video/webm';

  constructor(
    private readonly bytes: number,
    /** Real recorders emit their last events after stop() returns. */
    private readonly stopDelayMs = 0,
  ) {
    super();
  }

  start(): void {
    this.state = 'recording';
  }

  stop(): void {
    this.state = 'inactive';
    if (this.stopDelayMs > 0) {
      setTimeout(() => {
        this.emit();
      }, this.stopDelayMs);
    } else {
      this.emit();
    }
  }

  private emit(): void {
    const chunk = Object.assign(new Event('dataavailable'), {
      data: new Blob(['x'.repeat(this.bytes)]),
    });
    this.dispatchEvent(chunk);
    this.dispatchEvent(new Event('stop'));
  }
}

function setup(bytes = MIN_CLIP_BYTES, stopDelayMs = 0) {
  const clips: RecordedClip[] = [];
  const recorders: FakeRecorder[] = [];
  const recorder = new ClipRecorder(
    {} as MediaStream,
    (clip) => {
      clips.push(clip);
      return Promise.resolve();
    },
    vi.fn(),
    () => {
      const fake = new FakeRecorder(bytes, stopDelayMs);
      recorders.push(fake);
      return fake as unknown as MediaRecorder;
    },
  );
  return { recorder, clips, recorders };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('ClipRecorder', () => {
  it('records one file per clip on split', async () => {
    const { recorder, clips, recorders } = setup();
    recorder.begin('a');
    await recorder.split('b');
    await recorder.finish();
    expect(clips.map((c) => c.clipId)).toEqual(['a', 'b']);
    expect(recorders.every((r) => r.state === 'inactive')).toBe(true);
  });

  it('drops the clip in progress when asked to discard it', async () => {
    const { recorder, clips } = setup();
    recorder.begin('a');
    await recorder.finish(true);
    expect(clips).toEqual([]);
  });

  it('skips recordings too small to hold video', async () => {
    const { recorder, clips } = setup(MIN_CLIP_BYTES - 1);
    recorder.begin('a');
    await recorder.finish();
    expect(clips).toEqual([]);
  });

  it('closes a clip at the contract length limit and waits for the next clip', async () => {
    const { recorder, clips, recorders } = setup();
    recorder.begin('long');
    await vi.advanceTimersByTimeAsync(MAX_CLIP_MS);
    expect(clips.map((c) => c.clipId)).toEqual(['long']);
    await recorder.finish();
    expect(recorders).toHaveLength(1);
  });

  it('waits for a clip the length cap closed when the session stops right after', async () => {
    const { recorder, clips } = setup(MIN_CLIP_BYTES, 500);
    recorder.begin('capped');
    await vi.advanceTimersByTimeAsync(MAX_CLIP_MS);
    expect(clips).toEqual([]);
    let stopped = false;
    void recorder.finish().then(() => {
      stopped = true;
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(stopped).toBe(false);
    await vi.advanceTimersByTimeAsync(500);
    expect(stopped).toBe(true);
    expect(clips.map((c) => c.clipId)).toEqual(['capped']);
  });
});
