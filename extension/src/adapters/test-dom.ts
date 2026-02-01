/** Test helper: marks a fixture video as playing or paused. */
export function play(video: Element | null | undefined, playing = true): void {
  if (!video) throw new Error('Fixture has no video to play.');
  Object.defineProperty(video, 'paused', { value: !playing, configurable: true });
}

export function at(pathname: string): Location {
  return { pathname } as Location;
}
