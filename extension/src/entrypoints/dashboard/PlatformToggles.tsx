import { useState } from 'react';
import { PLATFORMS, type Platform } from '@neuralfeed/core/constants';
import { PLATFORM_LABELS } from '@neuralfeed/core/labels';
import {
  PermissionBadge,
  SiteMark,
  Switch,
  useData,
  useToast,
  type PlatformAccess,
} from '@neuralfeed/ui';
import { PLATFORM_DOMAINS } from '@neuralfeed/ui/dashboard';
import { turnPlatformOff, turnPlatformOn } from './platforms';

const NOTE: Readonly<Record<PlatformAccess, (domain: string) => string | null>> = {
  on: () => null,
  off: (domain) => `Off. Turn on to allow ${domain}.`,
  'needs-permission': () =>
    'Chrome access was removed, so nothing is read. Turn it on to allow access again.',
};

/** The six feeds, each switched on only after Chrome grants its sites (D23). */
export function PlatformToggles({ compact = false }: { compact?: boolean }) {
  const toast = useToast();
  const settings = useData('settings', (source) => source.getSettings());
  const [asking, setAsking] = useState<Platform | null>(null);
  if (settings.status !== 'ready') return null;
  const flip = async (p: Platform, on: boolean) => {
    const name = PLATFORM_LABELS[p];
    if (!on) {
      await turnPlatformOff(p);
      toast({ text: `${name} is off. Nothing more is read there.` });
      return;
    }
    setAsking(p);
    try {
      const granted = await turnPlatformOn(p);
      toast({
        text: granted
          ? `${name} is on. Reading starts on the next page load.`
          : `${name} stays off: Chrome access wasn’t given.`,
      });
    } finally {
      setAsking(null);
    }
  };
  return (
    <ul className={`toggles${compact ? ' toggles-compact' : ''}`}>
      {PLATFORMS.map((p) => {
        const st = settings.data.platforms[p];
        const note =
          asking === p
            ? 'Waiting for Chrome. Choose Allow in the dialog.'
            : NOTE[st](PLATFORM_DOMAINS[p]);
        return (
          <li key={p} className="toggle-row">
            <SiteMark domain={PLATFORM_DOMAINS[p]} size={32} tone="brand" />
            <div className="toggle-main">
              <span className="toggle-name">{PLATFORM_LABELS[p]}</span>
              {note && <p className="toggle-note">{note}</p>}
              {st === 'needs-permission' && <PermissionBadge state={st} />}
            </div>
            <div className="toggle-control">
              {asking === p && <PermissionBadge state="pending" />}
              <Switch
                hideLabel
                label={`Track ${PLATFORM_LABELS[p]}`}
                checked={st === 'on' || asking === p}
                disabled={asking === p}
                onChange={(on) => void flip(p, on)}
              />
            </div>
          </li>
        );
      })}
    </ul>
  );
}
