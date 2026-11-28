import {useState,type FormEvent} from 'react';

type Item={
  id:string;
  product_name_snapshot:string;
  quantity:number;
  returned_received:number|null;
  returned_sellable:number|null;
};
type ReturnRequest={
  status:'pending'|'approved'|'rejected'|'received';
  reason:string;
  photo_url:string|null;
  requested_at:string;
  approved_at:string|null;
  approval_reason:string|null;
  rejected_at:string|null;
  rejection_reason:string|null;
  inspected_at:string|null;
  inspection_note:string|null;
  received_at:string|null;
  refund_amount_vnd:string|null;
  refunded_at:string|null;
  refund_note:string|null;
};
type Detail={
  order:{status:string;payment_status:string;delivered_at:string|null;can_request_return:boolean;subtotal_vnd:number|string};
  items:Item[];
  orderReturn:ReturnRequest|null;
};
type Counts={received:number;sellable:number};

export const returnLabels={
  pending:'Chờ duyệt trả hàng',
  approved:'Đã duyệt trả hàng',
  rejected:'Đã từ chối trả hàng',
  received:'Đã kiểm nhận hàng trả',
};
const date=(value:string)=>new Date(value).toLocaleString('vi-VN');
const money=(value:number|string)=>Number(value).toLocaleString('vi-VN')+'đ';

export default function OrderReturn({detail,admin,busy,perform}:{
  detail:Detail;
  admin:boolean;
  busy:boolean;
  perform:(suffix:string,body:unknown)=>Promise<boolean>;
}){
  const {order,orderReturn:current,items}=detail;
  const [reason,setReason]=useState('');
  const [photo,setPhoto]=useState('');
  const [note,setNote]=useState(current?.inspection_note??'');
  const [refundNote,setRefundNote]=useState('');
  const [counts,setCounts]=useState<Record<string,Counts>>({});
  const getCounts=(item:Item)=>counts[item.id]??{
    received:item.returned_received??0,
    sellable:item.returned_sellable??0,
  };
  const wholeOrder=items.length>0&&items.every(item=>getCounts(item).received===item.quantity);
  const canReject=current?.status==='pending'||(current?.status==='approved'&&Boolean(current.inspected_at));

  function changeCount(item:Item,field:keyof Counts,value:number){
    const next={...getCounts(item),[field]:value};
    next.sellable=Math.min(next.received,next.sellable);
    setCounts(previous=>({...previous,[item.id]:next}));
  }
  async function submitRequest(event:FormEvent){
    event.preventDefault();
    if(await perform('/return-request',{reason,...(photo.trim()?{photoUrl:photo.trim()}:{})})){
      setReason('');
      setPhoto('');
    }
  }
  async function review(decision:'approved'|'rejected'){
    if(await perform('/return-review',{decision,reason}))setReason('');
  }
  async function inspect(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    const submitter=(event.nativeEvent as SubmitEvent).submitter;
    const acceptAll=submitter?.getAttribute('value')==='accept';
    if(acceptAll&&!wholeOrder)return;
    const lines=items.map(item=>({id:item.id,...getCounts(item)}));
    if(await perform('/return-inspection',{items:lines,note,acceptAll}))setCounts({});
  }
  async function refund(event:FormEvent){
    event.preventDefault();
    if(await perform('/return-refund',{note:refundNote}))setRefundNote('');
  }

  if(!current&&!['delivered','completed'].includes(order.status))return null;

  return <section aria-label="Trả hàng và hoàn tiền">
    <h3>Trả hàng và hoàn tiền</h3>
    {!current&&(!admin&&order.can_request_return
      ?<form className="account-form" onSubmit={event=>void submitRequest(event)}>
        <fieldset disabled={busy}>
          <p>Yêu cầu áp dụng cho toàn bộ đơn trong 7 ngày kể từ khi giao. Tiền hàng có thể hoàn {money(order.subtotal_vnd)}.</p>
          <label>Lý do trả hàng<textarea required maxLength={500} value={reason} onChange={event=>setReason(event.target.value)}/></label>
          <label>Liên kết ảnh HTTPS (không bắt buộc)<input type="url" pattern="https://.+" maxLength={2048} value={photo} onChange={event=>setPhoto(event.target.value)}/></label>
          <button className="button secondary" disabled={!reason.trim()}>Gửi yêu cầu trả hàng</button>
        </fieldset>
      </form>
      :<p>{!order.delivered_at||order.payment_status==='legacy_unknown'
        ?'Đơn thiếu ngày giao hoặc thông tin thu COD để xét trả hàng.'
        :order.can_request_return?'Chưa có yêu cầu trả hàng.':'Đã hết hạn gửi yêu cầu trả hàng.'}</p>)}
    {current&&<>
      <p><b>{returnLabels[current.status]}</b></p>
      <p>{date(current.requested_at)} — {current.reason}</p>
      {current.photo_url&&<p><a href={current.photo_url} target="_blank" rel="noopener noreferrer">Mở ảnh minh chứng</a></p>}
      {current.approved_at&&<p>Shop duyệt lúc {date(current.approved_at)} — {current.approval_reason}</p>}
      {current.rejected_at&&<p>Shop từ chối lúc {date(current.rejected_at)} — {current.rejection_reason}</p>}
      {current.inspected_at&&<>
        <p>Kiểm nhận lúc {date(current.inspected_at)} — {current.inspection_note}</p>
        <ul>{items.map(item=><li key={item.id}>
          {item.product_name_snapshot} · Thực nhận {item.returned_received}/{item.quantity} · Còn bán được {item.returned_sellable}
        </li>)}</ul>
      </>}
      {current.refund_amount_vnd!==null&&<p>Tiền hàng hoàn <b>{money(current.refund_amount_vnd)}</b>. {current.refunded_at
        ?'Đã ghi nhận hoàn lúc '+date(current.refunded_at)
        :'Chờ shop ghi nhận hoàn tiền.'}</p>}
      {admin&&current.refund_note&&<p>Ghi chú đối chiếu: {current.refund_note}</p>}
    </>}
    {admin&&current&&canReject&&<div className="account-form">
      <label>Lý do duyệt hoặc từ chối<textarea required maxLength={500} value={reason} onChange={event=>setReason(event.target.value)} disabled={busy}/></label>
      <div className="admin-actions">
        {current.status==='pending'&&<button className="button secondary" disabled={busy||!reason.trim()} onClick={()=>void review('approved')}>Duyệt trả hàng</button>}
        <button className="button secondary" disabled={busy||!reason.trim()} onClick={()=>void review('rejected')}>Từ chối trả hàng</button>
      </div>
    </div>}
    {admin&&current?.status==='approved'&&<form className="account-form" onSubmit={event=>void inspect(event)}>
      <fieldset disabled={busy}>
        <legend>Kiểm nhận hàng trả</legend>
        {items.map(item=>{
          const values=getCounts(item);
          return <div key={item.id}>
            <p>{item.product_name_snapshot} × {item.quantity}</p>
            <label>Thực nhận đúng sản phẩm<input type="number" required min={0} max={item.quantity} step={1}
              value={values.received} onChange={event=>changeCount(item,'received',Number(event.target.value))}/></label>
            <label>Còn bán được<input type="number" required min={0} max={values.received} step={1}
              value={values.sellable} onChange={event=>changeCount(item,'sellable',Number(event.target.value))}/></label>
          </div>;
        })}
        <label>Kết quả kiểm nhận, gồm hàng sai, thiếu hoặc hỏng<textarea required maxLength={500} value={note} onChange={event=>setNote(event.target.value)}/></label>
        <div className="admin-actions">
          <button className="button secondary" value="save" disabled={!note.trim()}>Lưu kiểm nhận</button>
          <button className="button primary" value="accept" disabled={!note.trim()||!wholeOrder}>Chốt nhận đủ hàng</button>
        </div>
      </fieldset>
    </form>}
    {admin&&current?.status==='received'&&order.payment_status==='refund_pending'&&<form className="account-form" onSubmit={event=>void refund(event)}>
      <fieldset disabled={busy}>
        <label>Ghi chú đối chiếu sau khi đã hoàn tiền<textarea required maxLength={500} value={refundNote} onChange={event=>setRefundNote(event.target.value)}/></label>
        <button className="button primary" disabled={!refundNote.trim()}>Xác nhận đã hoàn tiền</button>
      </fieldset>
    </form>}
  </section>;
}
