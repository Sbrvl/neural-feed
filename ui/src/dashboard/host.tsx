import { createContext, useContext, type ReactNode } from 'react';

/**
 * What only the host can do or draw: the extension asks Chrome for permissions and writes its
 * own stores; the Mac app does the same through its commands. Screens stay host-agnostic.
 */
export interface DashboardHost {
  /** The platform switches under Feeds, with the host's permission prompts. */
  platformControls?: ReactNode;
  /** Stops tracking a site and deletes its recorded time. */
  excludeSite?: (domain: string) => Promise<void>;
  /** Tracks an excluded site again. */
  includeSite?: (domain: string) => Promise<void>;
  /** An app's own icon, by bundle id, where the host can read it. */
  appIcon?: (bundleId: string, size: 20 | 24 | 32) => ReactNode;
}

const HostContext = createContext<DashboardHost>({});

export function DashboardHostProvider({
  host,
  children,
}: {
  host: DashboardHost;
  children: ReactNode;
}) {
  return <HostContext.Provider value={host}>{children}</HostContext.Provider>;
}

export const useHost = (): DashboardHost => useContext(HostContext);
