import { createContext, useContext } from 'react';
import { TODAY_SPANS, WEEK_DAYS, DAYWEEK, MAC_TODAY_SPANS, MAC_WEEK_DAYS, MAC_DAYWEEK, TODAY, MAC_TODAY, type Scope } from './data';

/** Where the dashboard runs: the extension page counts Chrome; the Mac app counts Chrome and apps (D44). */
export type { Scope };
const ScopeContext = createContext<Scope>('browser');
export const ScopeProvider = ScopeContext.Provider;

export function useScopeData() {
  const scope = useContext(ScopeContext);
  return scope === 'mac'
    ? { scope, todaySpans: MAC_TODAY_SPANS, weekDays: MAC_WEEK_DAYS, dayweek: MAC_DAYWEEK, todaySwitches: MAC_TODAY.switchesPerHour }
    : { scope, todaySpans: TODAY_SPANS, weekDays: WEEK_DAYS, dayweek: DAYWEEK, todaySwitches: TODAY.switchesPerHour };
}
