import type { Product } from './catalogue.js';

export type RecommendationSnapshot = {
  month: number;
  history: string;
  items: Product[];
};
