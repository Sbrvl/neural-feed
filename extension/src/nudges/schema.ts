import { z } from 'zod';
import { ModeSchema } from '@neuralfeed/core/domain';
import { RuleDomainSchema } from '../focus/rules';

/** A local wall-clock time, `HH:MM`. */
export const LocalTimeSchema = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/, {
  error: 'Expected HH:MM',
});

const Id = z.string().min(1).max(64);
/** The user's own words: one line (D42). */
const Text = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .refine((text) => !/[\r\n]/.test(text), { error: 'A reminder is one line' });
const Minutes = z
  .number()
  .int()
  .min(1)
  .max(8 * 60);

export const ReminderSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('time'),
    id: Id,
    text: Text,
    enabled: z.boolean(),
    /** 0 is Sunday. */
    days: z.array(z.number().int().min(0).max(6)).min(1).max(7),
    at: LocalTimeSchema,
  }),
  z.object({
    kind: z.literal('interval'),
    id: Id,
    text: Text,
    enabled: z.boolean(),
    /** Every this many minutes of attended screen time today. */
    everyMinutes: Minutes.min(5),
  }),
  z.object({
    kind: z.literal('behaviour'),
    id: Id,
    text: Text,
    enabled: z.boolean(),
    trigger: z.discriminatedUnion('type', [
      /** After this many minutes in one mode, with gaps under SESSION_GAP_MS. */
      z.object({ type: z.literal('mode'), mode: ModeSchema, minutes: Minutes }),
      /** On opening a site: the first attended time after SESSION_GAP_MS away from it. */
      z.object({ type: z.literal('site'), domain: RuleDomainSchema }),
    ]),
    /** Adds the intention picked for the current feed session: "You came to check something." */
    echoIntention: z.boolean(),
  }),
]);
export type Reminder = z.infer<typeof ReminderSchema>;
export type BehaviourReminder = Extract<Reminder, { kind: 'behaviour' }>;

export const QuietHoursSchema = z
  .object({ start: LocalTimeSchema, end: LocalTimeSchema })
  .refine((quiet) => quiet.start !== quiet.end, {
    error: 'Quiet hours start and end at different times',
    path: ['end'],
  });
export type QuietHours = z.infer<typeof QuietHoursSchema>;

export const NudgeSettingsSchema = z.object({
  /** The evening wrap-up's time, or null when it is off (opt-in). */
  wrapUpAt: LocalTimeSchema.nullable(),
  /** The Sunday readout, on by default. */
  weeklyReadout: z.boolean(),
  /** Goal crossings as nudges (opt-in). */
  goalNudges: z.boolean(),
  /** No reminder or nudge inside these hours; may cross midnight. */
  quietHours: QuietHoursSchema.nullable(),
  /**
   * What notifications say. `details` shows the reminder and the numbers; `generic` shows only
   * "NeuralFeed reminder", for lock screens and shared screens. The in-page card is unchanged.
   */
  notificationPrivacy: z.enum(['details', 'generic']).default('details'),
});
export type NotificationPrivacy = NudgeSettings['notificationPrivacy'];
export type NudgeSettings = z.infer<typeof NudgeSettingsSchema>;

export const DEFAULT_NUDGE_SETTINGS: NudgeSettings = {
  wrapUpAt: null,
  weeklyReadout: true,
  goalNudges: false,
  quietHours: null,
  notificationPrivacy: 'details',
};
