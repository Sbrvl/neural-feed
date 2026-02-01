// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { CompanionCard } from './Settings';

afterEach(() => {
  cleanup();
  fakeBrowser.reset();
});

const ID = 'abcdefghijklmnopabcdefghijklmnop';

function setUp(writeText: (text: string) => Promise<void>) {
  vi.spyOn(fakeBrowser.runtime, 'id', 'get').mockReturnValue(ID);
  // The overload with a callback types the result as void; the promise form resolves a boolean.
  (
    vi.spyOn(fakeBrowser.permissions, 'contains') as unknown as MockInstance<() => Promise<boolean>>
  ).mockResolvedValue(true);
  vi.spyOn(navigator.clipboard, 'writeText').mockImplementation(writeText);
}

describe('Connect the Mac app', () => {
  it("shows this extension's id and copies it to paste in the app", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    setUp(writeText);
    render(<CompanionCard />);
    expect(screen.getByText(ID)).toBeTruthy();
    screen.getByRole('button', { name: 'Copy the extension ID' }).click();
    expect(writeText).toHaveBeenCalledWith(ID);
    expect(await screen.findByText('Copied')).toBeTruthy();
    expect(await screen.findByText(/paste this ID/)).toBeTruthy();
  });

  it('says so when the copy fails', async () => {
    setUp(() => Promise.reject(new Error('denied')));
    render(<CompanionCard />);
    screen.getByRole('button', { name: 'Copy the extension ID' }).click();
    expect((await screen.findByRole('alert')).textContent).toMatch(/Could not copy/);
  });
});
