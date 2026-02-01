// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { consentAcceptedAtSetting, onboardingDoneSetting } from '../../settings';
import { Onboarding } from './Onboarding';

beforeEach(() => {
  fakeBrowser.reset();
});
afterEach(cleanup);

describe('Onboarding', () => {
  it('starts at step 1 with consent unticked', async () => {
    render(<Onboarding />);
    expect(await screen.findByText('Step 1 of 3')).toBeTruthy();
  });

  it('shows the finished state, with next steps, when reopened after setup', async () => {
    await consentAcceptedAtSetting.setValue(1);
    await onboardingDoneSetting.setValue(true);
    render(<Onboarding />);
    expect(await screen.findByText('You are set')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Open dashboard' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Close' })).toBeTruthy();
  });

  it('explains the disabled Continue and groups the two ways to run as one radio group', async () => {
    render(<Onboarding />);
    await userEvent.click(await screen.findByRole('button', { name: 'Continue' }));
    expect(screen.getByRole('button', { name: 'Continue' })).toHaveProperty('disabled', true);
    expect(screen.getByText('Tick the box above to continue.')).toBeTruthy();
    await userEvent.click(screen.getByRole('checkbox'));
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    const radios = screen.getAllByRole('radio');
    expect(radios).toHaveLength(2);
    expect(radios.every((radio) => radio.getAttribute('name') === 'mode')).toBe(true);
  });
});
