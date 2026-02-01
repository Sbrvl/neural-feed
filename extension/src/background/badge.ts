/** Recording-only red, see docs/decisions.md D16. */
const RECORDING_RED = '#C2412D';

/** Shows a recording dot and the clip count, or nothing when idle. */
export async function showBadge(clipCount: number | null): Promise<void> {
  if (clipCount === null) {
    await browser.action.setBadgeText({ text: '' });
    return;
  }
  await browser.action.setBadgeBackgroundColor({ color: RECORDING_RED });
  await browser.action.setBadgeTextColor({ color: '#FFFFFF' });
  await browser.action.setBadgeText({ text: `●${clipCount}` });
}
