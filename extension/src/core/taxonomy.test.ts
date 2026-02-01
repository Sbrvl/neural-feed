import { describe, expect, it } from 'vitest';
import { TOPIC_IDS, TOPICS, UNCLASSIFIED } from './taxonomy';

describe('taxonomy', () => {
  it('has 24 unique topics, none called unclassified', () => {
    expect(new Set(TOPIC_IDS).size).toBe(24);
    expect(TOPIC_IDS).not.toContain(UNCLASSIFIED);
  });

  it('labels and describes every topic in one line', () => {
    expect(Object.keys(TOPICS).sort()).toEqual([...TOPIC_IDS].sort());
    for (const { label, description } of Object.values(TOPICS)) {
      expect(label.trim()).not.toBe('');
      expect(description).toMatch(/^[A-Z][^\n]{10,100}\.$/);
    }
  });
});
