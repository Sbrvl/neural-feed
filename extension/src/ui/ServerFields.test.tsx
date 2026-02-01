// @vitest-environment happy-dom
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { checkServer } from './server-connection';
import type { ConnectionCheck } from './server-connection';
import { ServerFields } from './ServerFields';

vi.mock('./server-connection', () => ({
  checkServer: vi.fn(() => Promise.resolve({ ok: false, message: 'No server answered.' })),
}));

afterEach(cleanup);

function Harness() {
  const [values, setValues] = useState({ serverUrl: 'http://localhost:9', apiKey: '' });
  return (
    <ServerFields
      {...values}
      onChange={(patch) => {
        setValues({ ...values, ...patch });
      }}
    />
  );
}

describe('ServerFields', () => {
  it('clears a test result as soon as the tested values change', async () => {
    render(<Harness />);
    await userEvent.click(screen.getByRole('button', { name: 'Test connection' }));
    expect((await screen.findByRole('alert')).textContent).toContain('No server answered.');
    await userEvent.type(screen.getByLabelText('Server URL'), '0');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('drops the result of a test that was still running when a field changed', async () => {
    let finish: (check: ConnectionCheck) => void = () => undefined;
    vi.mocked(checkServer).mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    render(<Harness />);
    await userEvent.click(screen.getByRole('button', { name: 'Test connection' }));
    await userEvent.type(screen.getByLabelText('Server URL'), '0');
    await act(async () => {
      finish({ ok: false, message: 'Stale failure.' });
      await Promise.resolve();
    });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('button', { name: 'Test connection' })).toHaveProperty(
      'disabled',
      false,
    );
  });
});
