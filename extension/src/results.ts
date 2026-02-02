import type { Database, StoredClip } from './db';

export class ResultsRepository {
  constructor(private readonly db: Database) {}

  async add(clip: StoredClip): Promise<void> {
    await this.db.put('clips', clip);
  }

  async listBySession(sessionId: string): Promise<StoredClip[]> {
    const clips = await this.db.getAllFromIndex('clips', 'bySession', sessionId);
    return clips.sort((a, b) => a.recordedAt - b.recordedAt);
  }

  /** Newest first. */
  async listRecent(limit: number): Promise<StoredClip[]> {
    const recent: StoredClip[] = [];
    let cursor = await this.db
      .transaction('clips')
      .store.index('byRecordedAt')
      .openCursor(null, 'prev');
    while (cursor && recent.length < limit) {
      recent.push(cursor.value);
      cursor = await cursor.continue();
    }
    return recent;
  }

  async deleteAll(): Promise<void> {
    await this.db.clear('clips');
  }
}
