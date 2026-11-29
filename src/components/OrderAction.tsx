import {useState, type FormEvent} from 'react';

const captions = {
  cancel: ['Hủy đơn', 'Lý do hủy đơn', 'Xác nhận hủy đơn'],
  requestCancel: ['Yêu cầu hủy đơn', 'Lý do muốn hủy', 'Gửi yêu cầu hủy'],
  cancelled: ['Shop hủy đơn', 'Lý do hủy đơn', 'Xác nhận hủy đơn'],
  approved: ['Chấp nhận hủy', 'Lý do chấp nhận', 'Xác nhận chấp nhận hủy'],
  rejected: ['Từ chối hủy', 'Lý do từ chối', 'Xác nhận từ chối hủy'],
  delivered: ['Giao thành công', '', 'Xác nhận đã thu COD'],
  failed: ['Ghi nhận lần giao thất bại', 'Lý do giao thất bại', 'Lưu lần giao thất bại'],
  returning: ['Kết thúc giao và hoàn về shop', 'Lý do hoàn về', 'Xác nhận hoàn về shop'],
} as const;
export type OrderActionName = keyof typeof captions;
export const actionLabel = (action: OrderActionName) => captions[action][0];

type Props = {
  action: OrderActionName;
  number: string;
  total: string;
  busy: boolean;
  onBack: () => void;
  onSubmit: (reason: string, cause: string) => void;
};

export default function OrderAction({action, number, total, busy, onBack, onSubmit}: Props) {
  const [reason, setReason] = useState('');
  const [cause, setCause] = useState('');
  const classify = ['cancel','requestCancel','approved'].includes(action);
  const [title, label, confirm] = captions[action];
  const disabled = busy || (!!label && !reason.trim()) || (classify && !cause);
  const hints: Partial<Record<OrderActionName, string>> = {
    cancel: 'Đơn đang chờ xác nhận. Xác nhận để hủy đơn hàng này.',
    requestCancel: 'Shop đang chuẩn bị hàng và sẽ xem xét yêu cầu hủy của bạn.',
    failed: 'Đơn vẫn ở trạng thái Đang giao để có thể giao lại.',
    returning: 'Đơn sẽ chuyển sang Đang hoàn về. Shop kiểm nhận hàng khi nhận lại.',
  };
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!disabled) onSubmit(reason.trim(),cause);
  }
  return <form className="order-action-form" onSubmit={submit}>
    <h2>{title}</h2>
    <p className="order-reference">Đơn {number}</p>
    {hints[action] && <p>{hints[action]}</p>}
    {action === 'delivered' && <p>Số tiền COD cần xác nhận đã thu <strong>{total}</strong></p>}
    {classify && <label>{action === 'approved' ? 'Nguyên nhân hủy đã xác nhận' : 'Nguyên nhân hủy'}
      <select required disabled={busy} value={cause} onChange={event => setCause(event.target.value)}>
        <option value="">Chọn nguyên nhân</option>
        <option value="customer_choice">Khách đổi ý hoặc đặt nhầm</option>
        <option value="other">Lỗi shop, vận chuyển hoặc lý do khác</option>
      </select></label>}
    {label && <label>{label}<textarea autoFocus required maxLength={500} rows={3}
      disabled={busy} value={reason} onChange={event => setReason(event.target.value)} /></label>}
    <div className="order-controls">
      <button type="button" className="button secondary" disabled={busy} onClick={onBack}>Quay lại</button>
      <button className="button primary" disabled={disabled}>{confirm}</button>
    </div>
  </form>;
}
