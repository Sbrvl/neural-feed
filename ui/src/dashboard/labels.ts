import type { Category, Intention, Mode } from '@neuralfeed/core/constants';

/** The mode as an activity, for sentences: "creating on github.com". */
export const MODE_VERBS: Readonly<Record<Mode, string>> = {
  create: 'creating',
  deep_read: 'deep reading',
  learn: 'learning',
  scroll: 'scrolling',
  watch: 'watching',
  communicate: 'in mail and chat',
  other: 'on other pages',
};

/** How the intention question names each answer. */
export const INTENTION_LABELS: Readonly<Record<Intention, string>> = {
  check: 'Check something',
  catch_up: 'Catch up',
  pass_time: 'Pass time',
  learn: 'Learn',
};

/** Site categories as the Sites table names them. */
export const CATEGORY_LABELS: Readonly<Record<Category, string>> = {
  social: 'Social',
  news: 'News',
  longform: 'Long reads',
  reference: 'Reference',
  learning: 'Learning',
  video: 'Video',
  work: 'Work tools',
  communication: 'Mail and chat',
  ai: 'AI tools',
  shopping: 'Shopping',
  entertainment: 'Entertainment',
  banking: 'Banking and payments',
  health: 'Health',
  adult: 'Adult',
  other: 'Other',
};
