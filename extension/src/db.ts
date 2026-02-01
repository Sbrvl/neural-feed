import { openDB } from 'idb';
import type { DBSchema, IDBPDatabase } from 'idb';
import type { AnalysisResult } from './api/schema';
import type { Platform } from './adapters';

export interface StoredClip {
  clipId: string;
  sessionId: string;
  platform: Platform;
  recordedAt: number;
  result: AnalysisResult;
}

export interface PendingUpload {
  /** Where the user agreed to send this clip: 'demo' or the server URL. */
  target: string;
  clipId: string;
  sessionId: string;
  platform: Platform;
  recordedAt: number;
  video: Blob;
  attempts: number;
  notBefore: number;
}

interface NeuralFeedDb extends DBSchema {
  clips: {
    key: string;
    value: StoredClip;
    indexes: { bySession: string; byRecordedAt: number };
  };
  uploads: { key: string; value: PendingUpload };
}

export type Database = IDBPDatabase<NeuralFeedDb>;

export function openDatabase(name = 'neuralfeed'): Promise<Database> {
  return openDB<NeuralFeedDb>(name, 1, {
    upgrade(db) {
      const clips = db.createObjectStore('clips', { keyPath: 'clipId' });
      clips.createIndex('bySession', 'sessionId');
      clips.createIndex('byRecordedAt', 'recordedAt');
      db.createObjectStore('uploads', { keyPath: 'clipId' });
    },
  });
}
