const RECORDER_PATH = '/offscreen.html';

/** The offscreen document hosts tab capture, MediaRecorder and the upload queue. */
export async function recorderOpen(): Promise<boolean> {
  const contexts = await browser.runtime.getContexts({
    contextTypes: [browser.runtime.ContextType.OFFSCREEN_DOCUMENT],
  });
  return contexts.length > 0;
}

/** Opens a fresh recorder. A recorder left from an earlier session is replaced: its queue persists. */
export async function openRecorder(): Promise<void> {
  await closeRecorder();
  await browser.offscreen.createDocument({
    url: RECORDER_PATH,
    reasons: [browser.offscreen.Reason.USER_MEDIA],
    justification: 'Records the tab you started a session in, one clip at a time.',
  });
}

export async function closeRecorder(): Promise<void> {
  if (!(await recorderOpen())) return;
  try {
    await browser.offscreen.closeDocument();
  } catch (error) {
    // Another caller closed it between the check and the close.
    console.warn('Recorder was already closed', error);
  }
}
