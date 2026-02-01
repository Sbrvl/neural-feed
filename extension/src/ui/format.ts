import type { Relative } from '../baseline';

export function formatRelative(relative: Relative): string {
  switch (relative.state) {
    case 'calibrating':
      return `Calibrating · ${relative.clips} of ${relative.needed}`;
    case 'empty':
      return 'No clips yet';
    case 'ready': {
      const percent = Math.round(relative.relative * 100);
      const sign = percent > 0 ? '+' : percent < 0 ? '−' : '±';
      return `${sign}${Math.abs(percent)}% vs your usual`;
    }
  }
}

export function formatElapsed(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

export function formatPercent(share: number): string {
  return `${Math.round(share * 100)}%`;
}

export const PROFILE_LABEL = {
  sensory_led: 'sensory-led',
  control_led: 'control-led',
  default_mode_led: 'default-mode-led',
  balanced: 'balanced',
} as const;
