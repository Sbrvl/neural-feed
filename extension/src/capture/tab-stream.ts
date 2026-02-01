export interface TabStream {
  stream: MediaStream;
  release(): Promise<void>;
}

/**
 * Opens the tab capture stream. Capturing mutes the tab, so its audio is routed back to the
 * speakers through an AudioContext.
 */
export async function openTabStream(streamId: string): Promise<TabStream> {
  const source = { mandatory: { chromeMediaSource: 'tab', chromeMediaSourceId: streamId } };
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: source,
    video: source,
  } as MediaStreamConstraints);
  const audio = new AudioContext();
  audio.createMediaStreamSource(stream).connect(audio.destination);
  return {
    stream,
    release: async () => {
      for (const track of stream.getTracks()) track.stop();
      if (audio.state !== 'closed') await audio.close();
    },
  };
}
