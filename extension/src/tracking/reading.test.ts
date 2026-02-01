// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { MAX_MEASURED_ELEMENTS, measureReading } from './reading';
import { articleHtml } from './test-harness';

describe('measureReading', () => {
  it('counts the main content of an article and samples its text', () => {
    document.body.innerHTML = articleHtml(900);
    const measure = measureReading(document);
    expect(measure.words).toBeGreaterThanOrEqual(600);
    expect(measure.categoryHint).toBe('longform');
    expect(measure.textSample?.length).toBeLessThanOrEqual(500);
  });

  it('skips pages too large to clone', () => {
    document.body.innerHTML = articleHtml(900) + '<i></i>'.repeat(MAX_MEASURED_ELEMENTS);
    expect(measureReading(document)).toEqual({ words: 0 });
  });

  it('takes the video hint from og:type', () => {
    document.head.innerHTML = '<meta property="og:type" content="video.other">';
    document.body.innerHTML = '<p>short</p>';
    expect(measureReading(document)).toMatchObject({ categoryHint: 'video' });
    document.head.innerHTML = '';
  });
});
