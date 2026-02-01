import { afterEach, describe, expect, it, vi } from 'vitest';
import { openDatabase } from '../storage/db';
import { getRepository } from './hooks';

vi.mock('../storage/db', () => ({ openDatabase: vi.fn() }));

afterEach(() => {
  vi.restoreAllMocks();
});

describe('getRepository', () => {
  it('opens the database again after a failed open', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.mocked(openDatabase)
      .mockRejectedValueOnce(new Error('UnknownError'))
      .mockResolvedValueOnce({} as Awaited<ReturnType<typeof openDatabase>>);
    await expect(getRepository()).rejects.toThrow('UnknownError');
    await expect(getRepository()).resolves.toBeDefined();
    expect(openDatabase).toHaveBeenCalledTimes(2);
  });
});
