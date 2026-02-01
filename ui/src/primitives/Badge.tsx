import type { ReactNode } from 'react';

export type BadgeTone = 'on' | 'off' | 'attention' | 'pending';

export function Badge({ tone, children }: { tone: BadgeTone; children: ReactNode }) {
  return <span className={`badge badge-${tone}`}>{children}</span>;
}

export type PermissionState = 'on' | 'off' | 'pending' | 'needs-permission';

const PERMISSION: Readonly<Record<PermissionState, { text: string; tone: BadgeTone }>> = {
  on: { text: 'On', tone: 'on' },
  off: { text: 'Off', tone: 'off' },
  pending: { text: 'Asking Chrome', tone: 'pending' },
  'needs-permission': { text: 'Needs permission', tone: 'attention' },
};

/** A platform's tracking state, in words: never colour alone. */
export function PermissionBadge({ state }: { state: PermissionState }) {
  const p = PERMISSION[state];
  return <Badge tone={p.tone}>{p.text}</Badge>;
}
