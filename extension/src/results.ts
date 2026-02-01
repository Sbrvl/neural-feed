import type { Database, ResultSource, StoredClip } from './storage/db';
import { historyClearedAt } from './session';

export class ResultsRepository {
  constructor(private readonly db: Database) {}

  async add(clip: StoredClip): Promise<void> {
    await this.db.put('clips', clip);
  }

  async listBySession(sessionId: string): Promise<StoredClip[]> {
    const clips = await this.db.getAllFromIndex('clips', 'bySession', sessionId);
    return clips.sort((a, b) => a.recordedAt - b.recordedAt);
  }

  /** The newest clips from one source, newest first. */
  async listRecent(limit: number, source: ResultSource): Promise<StoredClip[]> {
    const recent: StoredClip[] = [];
    let cursor = await this.db
      .transaction('clips')
      .store.index('byRecordedAt')
      .openCursor(null, 'prev');
    while (cursor && recent.length < limit) {
      if (cursor.value.source === source) recent.push(cursor.value);
      cursor = await cursor.continue();
    }
    return recent;
  }

  /** Every stored clip of every source, oldest first: what deleteAll removes. */
  async listAll(): Promise<StoredClip[]> {
    return this.db.getAllFromIndex('clips', 'byRecordedAt');
  }

  /**
   * Deletes every result and every recorded clip still waiting for upload, and marks the time
   * so results of clips already on their way are dropped when they arrive.
   */
  async deleteAll(now = Date.now()): Promise<void> {
    await historyClearedAt.setValue(now);
    const tx = this.db.transaction(['clips', 'uploads'], 'readwrite');
    await Promise.all([
      tx.objectStore('clips').clear(),
      tx.objectStore('uploads').clear(),
      tx.done,
    ]);
  }
}
