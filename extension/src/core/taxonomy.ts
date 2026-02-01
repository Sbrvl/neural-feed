/**
 * The 24 topics the classifier picks from. Items below its similarity threshold are
 * `unclassified`. Rollups keep topic ids for good, so a label may change but an id never does.
 */
export const TOPIC_IDS = [
  'news_politics',
  'business_finance',
  'careers_work',
  'technology',
  'science',
  'health_fitness',
  'food_drink',
  'travel',
  'fashion_beauty',
  'home_garden',
  'family_parenting',
  'relationships',
  'education',
  'music',
  'film_tv',
  'gaming',
  'sports',
  'comedy',
  'art_design',
  'animals_nature',
  'cars',
  'self_improvement',
  'celebrity',
  'religion_spirituality',
] as const;

export type ClassifiedTopicId = (typeof TOPIC_IDS)[number];

export const UNCLASSIFIED = 'unclassified';

export interface TopicInfo {
  label: string;
  /** One line, shown beside the label and used when writing labelled examples. */
  description: string;
}

export const TOPICS: Readonly<Record<ClassifiedTopicId, TopicInfo>> = {
  news_politics: {
    label: 'News and politics',
    description: 'Current events, elections, government and public policy.',
  },
  business_finance: {
    label: 'Business and finance',
    description: 'Companies, markets, investing, crypto and the economy.',
  },
  careers_work: {
    label: 'Careers and work',
    description: 'Jobs, hiring, workplace life, leadership and professional advice.',
  },
  technology: {
    label: 'Technology',
    description: 'Software, gadgets, AI, the internet and the tech industry.',
  },
  science: {
    label: 'Science',
    description: 'Research, space, physics, biology and how things work.',
  },
  health_fitness: {
    label: 'Health and fitness',
    description: 'Exercise, nutrition, medicine and physical wellbeing.',
  },
  food_drink: {
    label: 'Food and drink',
    description: 'Recipes, cooking, restaurants and drinks.',
  },
  travel: {
    label: 'Travel',
    description: 'Destinations, trips, places to visit and travel tips.',
  },
  fashion_beauty: {
    label: 'Fashion and beauty',
    description: 'Clothing, style, makeup, skincare and hair.',
  },
  home_garden: {
    label: 'Home and garden',
    description: 'Interiors, DIY, renovation, cleaning and gardening.',
  },
  family_parenting: {
    label: 'Family and parenting',
    description: 'Children, parenting, pregnancy and family life.',
  },
  relationships: {
    label: 'Relationships',
    description: 'Dating, friendship, marriage and social life.',
  },
  education: {
    label: 'Education',
    description: 'Lessons, explainers, study tips, languages and schools.',
  },
  music: {
    label: 'Music',
    description: 'Songs, artists, performances and music production.',
  },
  film_tv: {
    label: 'Film and TV',
    description: 'Movies, series, trailers, reviews and streaming.',
  },
  gaming: {
    label: 'Gaming',
    description: 'Video games, esports, streams and game culture.',
  },
  sports: {
    label: 'Sports',
    description: 'Matches, athletes, teams, highlights and sports news.',
  },
  comedy: {
    label: 'Comedy',
    description: 'Sketches, jokes, memes, pranks and funny clips.',
  },
  art_design: {
    label: 'Art and design',
    description: 'Drawing, photography, crafts, architecture and design.',
  },
  animals_nature: {
    label: 'Animals and nature',
    description: 'Pets, wildlife, the outdoors and the environment.',
  },
  cars: {
    label: 'Cars and vehicles',
    description: 'Cars, motorbikes, motorsport and vehicle reviews.',
  },
  self_improvement: {
    label: 'Self-improvement',
    description: 'Productivity, motivation, habits and personal growth.',
  },
  celebrity: {
    label: 'Celebrities',
    description: 'Celebrity news, influencers, gossip and pop culture.',
  },
  religion_spirituality: {
    label: 'Religion and spirituality',
    description: 'Faith, religious practice, meditation and philosophy of life.',
  },
};
