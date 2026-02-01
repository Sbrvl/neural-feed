import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, '..', '..');

describe('the packaged extension', () => {
  it('ships the third-party notices for the bundled model and lists', () => {
    execFileSync('pnpm', ['exec', 'wxt', 'zip'], { cwd: ROOT, stdio: 'pipe' });
    const zip = join(ROOT, '.output', 'neuralfeed-extension-2.0.0-chrome.zip');
    const notice = execFileSync('unzip', ['-p', zip, 'NOTICE.txt'], { encoding: 'utf8' });
    for (const required of [
      'potion-base-8M',
      'MIT License',
      'CC BY-SA 4.0',
      'filtered and ranked by the Chrome UX Report',
      'Mozilla Public License, v. 2.0',
      'https://publicsuffix.org/list/public_suffix_list.dat',
    ]) {
      expect(notice).toContain(required);
    }
  }, 120_000);
});
