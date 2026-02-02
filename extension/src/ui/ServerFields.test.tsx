// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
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
});
