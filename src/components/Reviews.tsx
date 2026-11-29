import {useEffect, useState} from 'react';
import {request} from '../api';

export type ReviewItem = {
  id: string;
  product_name_snapshot: string;
  review_rating: number | null;
  review_comment: string | null;
};

export function ReviewForm({item, busy, onBack, onSave}: {
  item: ReviewItem;
  busy: boolean;
  onBack: () => void;
  onSave: (rating: number, comment: string) => void;
}) {
  const [rating, setRating] = useState(item.review_rating ?? 0);
  const [comment, setComment] = useState(item.review_comment ?? '');
  return <form className="order-action-form" onSubmit={event => {
    event.preventDefault();
    if (rating && comment.trim() && !busy) onSave(rating, comment.trim());
  }}>
    <h2>{item.review_rating ? 'Sửa đánh giá' : 'Đánh giá sản phẩm'}</h2>
    <strong>{item.product_name_snapshot}</strong>
    <fieldset disabled={busy}><legend>Số sao</legend><div className="review-stars">
      {[1,2,3,4,5].map(n => <label key={n}><input type="radio" name="rating" required
        checked={rating === n} onChange={() => setRating(n)}/>{n} ★</label>)}
    </div></fieldset>
    <label>Lý do đánh giá<textarea required maxLength={2000} rows={4} value={comment}
      disabled={busy} onChange={event => setComment(event.target.value)}/></label>
    <div className="order-controls"><button type="button" className="button secondary" disabled={busy} onClick={onBack}>Quay lại</button>
      <button className="button primary" disabled={busy || !rating || !comment.trim()}>Lưu đánh giá</button></div>
  </form>;
}

type PublicReviews = {
  average: number | null;
  count: number;
  demo?: boolean;
  items: {id:string; display_name:string; rating:number; comment:string; updated_at:string}[];
};
export function ProductReviews({slug,demo}: {slug:string;demo:boolean}) {
  const [page,setPage] = useState(1);
  const [attempt,retry] = useState(0);
  const [data,setData] = useState<PublicReviews|null>(null);
  const [error,setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    setData(null);
    setError('');
    const params=new URLSearchParams({page:String(page),demo:String(demo)});
    request<PublicReviews>('/products/'+encodeURIComponent(slug)+'/reviews?'+params,undefined,controller.signal)
      .then(result => {if (!controller.signal.aborted) setData(result);})
      .catch(err => {if (!controller.signal.aborted) setError(err.message);});
    return () => controller.abort();
  },[slug,page,attempt,demo]);
  return <section className="product-reviews" aria-label="Đánh giá sản phẩm">
    <h3>Đánh giá sản phẩm</h3>
    {data?.demo && <p className="muted">Đánh giá mẫu dùng để minh họa.</p>}
    {error && <p role="alert">{error} <button onClick={() => retry(n => n+1)}>Thử lại</button></p>}
    {!error && !data && <p role="status">Đang tải đánh giá…</p>}
    {data && <>{data.count ? <p><strong>{data.average?.toLocaleString('vi-VN')}/5 ★</strong> · {data.count} đánh giá</p> : <p>Chưa có đánh giá cho sản phẩm này.</p>}
      {data.items.map(review => <article key={review.id}><strong>{review.display_name}</strong> · {review.rating}/5 ★{data.demo?' · Đánh giá mẫu':''}
        <p>{review.comment}</p></article>)}
      {(page>1 || data.count>10) && <div className="order-controls">
        <button disabled={page===1} onClick={() => setPage(n=>n-1)}>Trang trước</button>
        <span>Trang {page}</span>
        <button disabled={page*10>=data.count} onClick={() => setPage(n=>n+1)}>Trang sau</button></div>}</>}
  </section>;
}
