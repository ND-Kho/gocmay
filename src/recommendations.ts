import type { RecommendationSnapshot } from '../shared/recommendations';
import { request } from './api';

const browserKey = 'goc-may:view-browser';
export const snapshotKey = (accountId: string) => 'goc-may:recommendations:v2:' + accountId;
let browserId: string | undefined;

function loadBrowserId() {
  if (browserId) return browserId;
  browserId = crypto.randomUUID();
  try {
    const saved = localStorage.getItem(browserKey);
    if (saved && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(saved)) browserId = saved;
    else localStorage.setItem(browserKey, browserId);
  } catch {
    // An in-memory ID keeps deduplication available for this tab.
  }
  return browserId;
}

export async function recordView(slug: string, token?: string) {
  const id = navigator.locks
    ? await navigator.locks.request(browserKey, loadBrowserId)
    : loadBrowserId();
  await request('/recommendations/views', token, AbortSignal.timeout(5_000), {
    method: 'POST', body: { slug, browserId: id },
  });
}

export function loadRecommendations(token: string, signal: AbortSignal, recalculate: boolean, previous: RecommendationSnapshot | null) {
  return request<RecommendationSnapshot>('/recommendations/personal', token, signal, {
    method: 'POST',
    body: {
      recalculate,
      previous: previous ? {
        month: previous.month, history: previous.history, ids: previous.items.map(product => product.id),
      } : undefined,
    },
  });
}
