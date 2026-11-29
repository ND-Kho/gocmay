import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { Sparkles } from 'lucide-react';
import type { Category, Product } from '../../shared/catalogue';
import type { RecommendationItem, RecommendationSnapshot } from '../../shared/recommendations';
import { ApiError } from '../api';
import { loadRecommendations, snapshotKey } from '../recommendations';
import { ProductArt } from './ProductArt';
import './recommendations.css';

type Props = {
  accountId: string;
  categories: Category[];
  token: string;
  visible: boolean;
  revision: number;
  pendingViews: () => Promise<unknown>;
  onInitialLoad: (task: Promise<void>) => void;
  onSelect: (product: Product) => void;
  formatPrice: (price: number) => string;
};

function restoreSnapshot(key: string): RecommendationSnapshot | null {
  try {
    const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    if (navigation?.type === 'reload') {
      const saved = JSON.parse(sessionStorage.getItem(key) ?? 'null') as RecommendationSnapshot | null;
      if (saved && Number.isInteger(saved.month) && typeof saved.history === 'string' && Array.isArray(saved.items)) {
        return saved;
      }
    }
  } catch {
    // The tab can calculate a new snapshot if session storage is unavailable.
  }
  return null;
}

function reasonLabel(product: RecommendationItem, categories: Category[]) {
  if (product.reason === 'viewed_category') {
    const category = categories.find(item => item.id === product.categoryId);
    return category ? 'Vì bạn đã xem ' + category.name.toLocaleLowerCase('vi-VN') : 'Cùng danh mục bạn đã xem';
  }
  if (product.reason === 'store_ranking') return 'Theo xếp hạng cửa hàng';
  return 'Từ lần gợi ý gần nhất';
}

export default function Recommendations({
  accountId, categories, token, visible, revision, pendingViews, onInitialLoad, onSelect, formatPrice,
}: Props) {
  const key = snapshotKey(accountId);
  const [snapshot, setSnapshot] = useState(() => restoreSnapshot(key));
  const current = useRef(snapshot);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const active = useRef<AbortController | null>(null);
  const previousTabWasHidden = useRef(false);
  const needsRerank = useRef(!snapshot);

  async function refresh(recalculate: boolean) {
    needsRerank.current ||= recalculate;
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    setLoading(true);
    setError('');

    try {
      if (needsRerank.current && current.current) await pendingViews();
      if (controller.signal.aborted) return;
      const result = await loadRecommendations(token, controller.signal, needsRerank.current, current.current);
      if (controller.signal.aborted) return;
      needsRerank.current = false;
      current.current = result;
      setSnapshot(result);
      try { sessionStorage.setItem(key, JSON.stringify(result)); } catch { /* Keep the in-memory result. */ }
    } catch (error) {
      if (controller.signal.aborted) return;
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
        current.current = null;
        setSnapshot(null);
        try { sessionStorage.removeItem(key); } catch { /* No cached data is needed. */ }
      }
      setError('Chưa thể tải gợi ý. Vui lòng thử lại.');
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }

  const refreshFromEffect = useEffectEvent(refresh);
  const start = useEffectEvent(() => onInitialLoad(refresh(false)));
  useEffect(() => {
    start();
    previousTabWasHidden.current = document.hidden;
    function onVisibilityChange() {
      if (document.hidden) {
        previousTabWasHidden.current = true;
      } else if (previousTabWasHidden.current) {
        previousTabWasHidden.current = false;
        void refreshFromEffect(true);
      }
    }
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      active.current?.abort();
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [key, revision, token]);

  if (!visible) return null;
  return <section className="container recommendation-shelf" aria-labelledby="recommendation-heading">
    <h2 id="recommendation-heading"><Sparkles size={23} aria-hidden="true" /> Gợi ý cho bạn</h2>
    {loading && !snapshot && <p role="status">Đang tải gợi ý…</p>}
    {error && <div className="recommendation-error">
      <p role="alert">{error}</p>
      <button className="button secondary" onClick={() => void refresh(false)}>Thử lại</button>
    </div>}
    {!loading && !error && !snapshot?.items.length && <p>Chưa có sản phẩm phù hợp để gợi ý.</p>}
    {!!snapshot?.items.length && <ul className="recommendation-grid">
      {snapshot.items.map(product => <li key={product.id}>
        <button className="recommendation-card" onClick={() => onSelect(product)}>
          <span className="recommendation-art" aria-hidden="true">
            <ProductArt kind={product.categorySlug} color={product.color} />
          </span>
          <span>{product.name}</span>
          <strong>{formatPrice(product.priceVnd)}</strong>
          {product.reason && <small className="recommendation-reason">{reasonLabel(product, categories)}</small>}
        </button>
      </li>)}
    </ul>}
  </section>;
}
