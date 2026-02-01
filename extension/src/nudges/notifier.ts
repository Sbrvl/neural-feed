import type { NotificationPrivacy } from './schema';

/** The dashboard view a notification opens. */
export type DashboardRoute = 'today' | 'week';

/** One notification: a title and one line, with Done and Snooze 30 min. */
export interface Nudge {
  id: string;
  title: string;
  body: string;
  /** What a click on it opens. */
  route: DashboardRoute;
}

export interface Notifier {
  show(nudge: Nudge): Promise<void>;
}

/**
 * Shows a nudge as a native macOS notification through the Mac app. The bridge pull request
 * fills it; until then the stub rejects and the routed notifier falls back to Chrome.
 */
export type NativeNotifier = Notifier;

export const nativeNotifierStub: NativeNotifier = {
  show: () => Promise.reject(new Error('The Mac app bridge is not available in this build')),
};

export const NOTIFICATION_BUTTONS = ['Done', 'Snooze 30 min'] as const;

/** The extension's dashboard page, opened at a route. */
export function dashboardUrl(route: DashboardRoute): string {
  return `${browser.runtime.getURL('/')}dashboard.html#/${route}`;
}

export const chromeNotifier: Notifier = {
  async show(nudge) {
    await browser.notifications.create(nudge.id, {
      type: 'basic',
      iconUrl: browser.runtime.getURL('/icon/128.png'),
      title: nudge.title,
      message: nudge.body,
      buttons: NOTIFICATION_BUTTONS.map((title) => ({ title })),
    });
  },
};

/** What a notification says under the `generic` notification privacy setting. */
export const GENERIC_COPY = { title: 'NeuralFeed', body: 'NeuralFeed reminder' } as const;

/**
 * Sends notifications to the Mac app while it is connected, and through Chrome otherwise or
 * when the app can't be reached, so a nudge is never lost to a broken bridge. Under the
 * `generic` privacy setting, neither shows what the nudge says.
 */
export function routedNotifier(deps: {
  chrome: Notifier;
  native: NativeNotifier;
  connected(): Promise<boolean>;
  privacy(): Promise<NotificationPrivacy>;
}): Notifier {
  return {
    async show(shown) {
      const nudge = (await deps.privacy()) === 'generic' ? { ...shown, ...GENERIC_COPY } : shown;
      if (await deps.connected()) {
        try {
          await deps.native.show(nudge);
          return;
        } catch (error) {
          console.warn('NeuralFeed could not reach the Mac app; notifying in Chrome', error);
        }
      }
      await deps.chrome.show(nudge);
    },
  };
}
