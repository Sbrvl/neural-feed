import { beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import {
  apiKeySetting,
  consentAcceptedAtSetting,
  loadConnection,
  modeSetting,
  originPattern,
  serverUrlSchema,
  serverUrlSetting,
} from './settings';

beforeEach(() => {
  fakeBrowser.reset();
});

describe('serverUrlSchema', () => {
  it('accepts https and local http, normalised without a trailing slash', () => {
    expect(serverUrlSchema.parse(' https://nf.example.test/api/ ')).toBe(
      'https://nf.example.test/api',
    );
    expect(serverUrlSchema.parse('http://localhost:8000')).toBe('http://localhost:8000');
    expect(serverUrlSchema.parse('http://127.0.0.1:8000/')).toBe('http://127.0.0.1:8000');
    expect(serverUrlSchema.parse('http://localhost:8000/v1/')).toBe('http://localhost:8000');
  });

  it('rejects plain http to other hosts, credentials in the URL and non-URLs', () => {
    for (const bad of [
      'http://nf.example.test',
      'https://user:pw@nf.example.test',
      'nf',
      'ftp://x',
    ]) {
      expect(serverUrlSchema.safeParse(bad).success).toBe(false);
    }
  });
});

describe('originPattern', () => {
  it('covers the host on any port', () => {
    expect(originPattern('http://localhost:8000/x')).toBe('http://localhost/*');
  });
});

describe('loadConnection', () => {
  it('defaults to demo mode', async () => {
    await expect(loadConnection()).resolves.toEqual({ mode: 'demo' });
  });

  it('requires consent and valid settings for server mode', async () => {
    await modeSetting.setValue('server');
    await serverUrlSetting.setValue('https://nf.example.test');
    await apiKeySetting.setValue('key');
    await expect(loadConnection()).rejects.toThrow('Accept what is sent');

    await consentAcceptedAtSetting.setValue(1);
    await expect(loadConnection()).resolves.toEqual({
      mode: 'server',
      serverUrl: 'https://nf.example.test',
      apiKey: 'key',
    });

    await apiKeySetting.setValue(' ');
    await expect(loadConnection()).resolves.toMatchObject({ apiKey: '' });
  });
});
