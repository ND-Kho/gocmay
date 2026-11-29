import type { Product } from './catalogue.js';

export type RecommendationItem = Product & {
  reason: 'viewed_category' | 'store_ranking' | 'saved_ranking';
};

export type RecommendationSnapshot = {
  month: number;
  history: string;
  items: RecommendationItem[];
};
