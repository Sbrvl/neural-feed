import { useEffect, useState } from 'react';
import { AppTile } from '@neuralfeed/ui';
import { api } from './api';

/** Icons already read this session, by bundle id; null for an app that is not installed. */
const icons = new Map<string, Promise<string | null>>();

function iconOf(bundleId: string): Promise<string | null> {
  let icon = icons.get(bundleId);
  if (!icon) {
    // A failed read draws the neutral tile, like an app that is not installed.
    icon = api.appIcon(bundleId).catch(() => null);
    icons.set(bundleId, icon);
  }
  return icon;
}

/** The app's own icon from its bundle, or a neutral tile while it loads or when it has none. */
export function AppIcon({ bundleId, size = 32 }: { bundleId: string; size?: 20 | 24 | 32 | 40 }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void iconOf(bundleId).then((icon) => {
      if (live) setSrc(icon);
    });
    return () => {
      live = false;
    };
  }, [bundleId]);
  return src ? (
    <img className="appicon" src={src} width={size} height={size} alt="" />
  ) : (
    <AppTile id={bundleId} size={size} />
  );
}
