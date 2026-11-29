import {useEffect,useState,type FormEvent} from 'react';
import {ApiError,request} from '../api';
import Modal from './Modal';
import OrderAction, {actionLabel, type OrderActionName} from './OrderAction';
import './orders.css';
import {ReviewForm,type ReviewItem} from './Reviews';
import OrderDelivery from './OrderDelivery';
import OrderReturn,{returnLabels} from './OrderReturn';
import type {CartItem} from '../../shared/cart';
const money=(n:number|string)=>Number(n).toLocaleString('vi-VN')+'đ';
const labels:Record<string,string>={pending:'Chờ xác nhận',confirmed:'Đang chuẩn bị hàng',shipping:'Đang giao',delivered:'Đã giao',returning:'Đang hoàn về',returned:'Đã hoàn về',completed:'Hoàn tất',cancelled:'Đã hủy'};
export function Checkout({items,subtotal,token,onPlaced,disabled,onBusy,onBack,onCartChanged}:{
 items:CartItem[];subtotal:number;token:string;onPlaced:(id:string)=>void;disabled:boolean;
 onBusy:(busy:boolean)=>void;onBack:()=>void;onCartChanged:(message:string)=>void;
}){
 const [name,setName]=useState(''),[phone,setPhone]=useState(''),[address,setAddress]=useState('');
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 const [key]=useState(()=>crypto.randomUUID());
 async function submit(event:FormEvent){
  event.preventDefault();
  if(busy||disabled)return;
  setBusy(true);
  onBusy(true);
  setError('');
  try{
   const result=await request<{id:string}>('/orders',token,undefined,{method:'POST',body:{
    idempotencyKey:key,recipientName:name,recipientPhone:phone,shippingAddress:address,
    items:items.map(({id,productId,quantity,version,unitPriceVnd})=>({id,productId,quantity,version,unitPriceVnd})),
   }});
   onPlaced(result.id);
  }catch(error){
   if(error instanceof ApiError&&['PRICE_CHANGED','CART_CHANGED','PRODUCT_UNAVAILABLE','ORDER_REPUTATION_BLOCKED'].includes(error.code)){
    onCartChanged(error.message);
   }else setError((error as Error).message);
  }finally{
   setBusy(false);
   onBusy(false);
  }
 }
 return <form className="account-form cart-checkout" onSubmit={submit}>
  <h2>Đặt hàng COD</h2>
  <ul className="checkout-items">{items.map(item=><li key={item.id}>
   <span>{item.name} × {item.quantity}</span><strong>{money(item.lineTotalVnd)}</strong>
  </li>)}</ul>
  <div className="checkout-totals">
   <p><span>Tạm tính</span><strong>{money(subtotal)}</strong></p>
   <p><span>Phí giao hàng</span><strong>30.000đ</strong></p>
   <p><span>Tổng thanh toán khi nhận hàng</span><strong>{money(subtotal+30000)}</strong></p>
  </div>
  <fieldset disabled={busy||disabled}>
   <label>Tên người nhận<input required maxLength={100} value={name} onChange={e=>setName(e.target.value)} autoComplete="name"/></label>
   <label>Số điện thoại<input required type="tel" pattern="\+?[0-9]{8,15}" value={phone} onChange={e=>setPhone(e.target.value)} autoComplete="tel"/></label>
   <label>Địa chỉ nhận hàng<input required minLength={5} maxLength={600} value={address} onChange={e=>setAddress(e.target.value)} autoComplete="street-address"/></label>
  </fieldset>
  {error&&<p role="alert" className="error">{error}</p>}
  <div className="order-controls">
   <button type="button" className="button secondary" disabled={busy} onClick={onBack}>Quay lại giỏ hàng</button>
   <button className="button primary" disabled={busy||disabled}>{busy?'Đang tạo đơn…':'Xác nhận đặt hàng'}</button>
  </div>
 </form>;
}
export default function Orders({token,admin=false,customer=false,initialId,onClose}:{token:string;admin?:boolean;customer?:boolean;initialId?:string;onClose:()=>void}){
 const [items,setItems]=useState<any[]>([]),[detail,setDetail]=useState<any>(null),[page,setPage]=useState(1),[reload,setReload]=useState(0),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const [reviewItem,setReviewItem]=useState<ReviewItem|null>(null);
 const [action,setAction]=useState<OrderActionName|null>(null);
 const [failureKey,setFailureKey]=useState(()=>crypto.randomUUID());
 const [searchInput,setSearchInput]=useState('');
 const [orderNumber,setOrderNumber]=useState('');
 const [listLoading,setListLoading]=useState(true);
 const [listError,setListError]=useState('');
 const [hasNext,setHasNext]=useState(false);
 const base=admin?'/admin/orders':'/orders';
 useEffect(()=>{
  const controller=new AbortController();
  const params=new URLSearchParams({page:String(page)});
  if(admin&&orderNumber)params.set('orderNumber',orderNumber);
  setListLoading(true);
  setListError('');
  request<{items:any[];hasNext:boolean}>(base+'?'+params,token,controller.signal)
   .then(result=>{
    if(controller.signal.aborted)return;
    setItems(result.items);
    setHasNext(result.hasNext);
   })
   .catch(error=>{if(!controller.signal.aborted)setListError(error.message);})
   .finally(()=>{if(!controller.signal.aborted)setListLoading(false);});
  return()=>controller.abort();
 },[admin,base,token,page,reload,orderNumber]);
 function searchOrders(value:string){
  setListLoading(true);
  setPage(1);
  setOrderNumber(value.trim());
  setReload(n=>n+1);
  setError('');
 }
 useEffect(()=>{if(!initialId)return;const c=new AbortController();request(base+'/'+initialId,token,c.signal).then(r=>{if(!c.signal.aborted)setDetail(r);}).catch(e=>{if(!c.signal.aborted)setError(e.message);});return()=>c.abort();},[base,token,initialId]);
 async function open(id:string){if(busy)return;setBusy(true);setError('');try{setDetail(await request(base+'/'+id,token));setAction(null);setFailureKey(crypto.randomUUID());}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
 async function updateOrder(suffix:string,method:'POST'|'PUT',body:unknown){
  if(busy||!detail)return;
  setBusy(true);
  setError('');
  const path=base+'/'+detail.order.id;
  try {
   await request(path+suffix,token,undefined,{method,body});
   setReviewItem(null);
   setAction(null);
   setFailureKey(crypto.randomUUID());
   setReload(n=>n+1);
   try { setDetail(await request(path,token)); }
   catch { setDetail(null);setError('Đã lưu thay đổi. Mở lại chi tiết để xem đơn mới nhất.'); }
  } catch(e){setError((e as Error).message);}
  finally{setBusy(false);}
 }
 function change(status:string,reason=''){
  return updateOrder('/status','PUT',{expectedStatus:detail.order.status,status,reason});
 }
 function submitAction(reason:string,cause:string){
  if(!action)return;
  switch(action){
   case 'cancel':
   case 'requestCancel': return updateOrder('/cancel','POST',{expectedStatus:detail.order.status,reason,cause});
   case 'approved':
   case 'rejected': return updateOrder('/cancellation','PUT',{decision:action,reason,...(action==='approved'?{cause}:{})});
   case 'failed': return updateOrder('/delivery-failure','POST',{requestKey:failureKey,reason});
   default: return change(action,reason);
  }
 }
 function selectAction(value:OrderActionName|null){setError('');setAction(value);}
 function actionButton(value:OrderActionName){
  return <button key={value} className="button secondary" disabled={busy} onClick={()=>selectAction(value)}>{actionLabel(value)}</button>;
 }
 async function delivery(suffix:string,body:unknown){
  if(busy||!detail)return false;setBusy(true);setError('');
  try{await request(base+'/'+detail.order.id+suffix,token,undefined,{method:'POST',body});setDetail(await request(base+'/'+detail.order.id,token));setReload(n=>n+1);return true;}
  catch(e){setError((e as Error).message);return false;}finally{setBusy(false);}
 }
 const pendingCancellation=detail?.cancellation?.status==='pending';
 const title=reviewItem?'Đánh giá sản phẩm':action?actionLabel(action):admin?'Quản lý đơn hàng':'Đơn hàng của tôi';
 return <Modal wide={!action&&!reviewItem} title={title} onClose={()=>{if(!busy)onClose();}}><div className="order-panel">
 {error&&<p role="alert" className="error">{error}</p>}
 {reviewItem?<ReviewForm key={reviewItem.id} item={reviewItem} busy={busy}
 onBack={()=>{setError('');setReviewItem(null);}}
 onSave={(rating,comment)=>void updateOrder('/items/'+reviewItem.id+'/review','PUT',{rating,comment})}/>:action&&detail?<OrderAction key={action} action={action} number={detail.order.order_number} total={money(detail.order.total_vnd)} busy={busy} onBack={()=>selectAction(null)} onSubmit={submitAction}/>:<><h2>{title}</h2>
 {detail?<><div className="order-summary"><div><b className="order-reference">{detail.order.order_number}</b><p>{labels[detail.order.status]} · COD</p></div>
 <p>{detail.order.recipient_name} · {detail.order.recipient_phone}<br/>{detail.order.shipping_address}</p>
 <ul>{detail.items.map((i:any)=><li key={i.sku_snapshot}>{i.product_name_snapshot} × {i.quantity} — {money(i.line_total_vnd)}
 {customer&&!admin&&(detail.order.status==='completed'||(detail.order.delivered_at&&detail.orderReturn?.status==='received'&&i.returned_received>0))&&
 <button className="button plain" disabled={busy} onClick={()=>{setError('');setReviewItem(i);}}>{i.review_rating?'Sửa đánh giá':'Đánh giá sản phẩm'}</button>}</li>)}</ul><p>Tiền hàng: {money(detail.order.subtotal_vnd)}<br/>Giao hàng: {money(detail.order.shipping_fee_vnd)}<br/><b>Tổng: {money(detail.order.total_vnd)}</b></p></div>
 <div className="order-controls">
 {admin&&!pendingCancellation&&['pending','confirmed'].includes(detail.order.status)&&<>
 <button className="button primary" disabled={busy} onClick={()=>void change(detail.order.status==='pending'?'confirmed':'shipping')}>{detail.order.status==='pending'?'Xác nhận đơn':'Đã bàn giao vận chuyển'}</button>
 {actionButton('cancelled')}</>}
 {admin&&detail.order.status==='shipping'&&!pendingCancellation&&<>{actionButton('delivered')}{actionButton('failed')}{actionButton('returning')}</>}
 {!admin&&['pending','confirmed'].includes(detail.order.status)&&!detail.cancellation&&actionButton(detail.order.status==='pending'?'cancel':'requestCancel')}
 </div>
 {detail.cancellation&&<section aria-label="Yêu cầu hủy đơn"><h3>Yêu cầu hủy của khách</h3>
 <p>{new Date(detail.cancellation.created_at).toLocaleString('vi-VN')} — {detail.cancellation.reason}</p>
 {admin&&detail.cancellation.reputation_cause&&<p>Nguyên nhân khách chọn — {detail.cancellation.reputation_cause==='customer_choice'?'Khách đổi ý hoặc đặt nhầm':'Lỗi shop, vận chuyển hoặc lý do khác'}</p>}
 <p><b>{({pending:'Đang chờ shop xử lý',approved:'Shop đã chấp nhận hủy',rejected:'Shop đã từ chối hủy'} as Record<string,string>)[detail.cancellation.status]}</b></p>
 {detail.cancellation.reviewed_at&&<p>{new Date(detail.cancellation.reviewed_at).toLocaleString('vi-VN')} — Lý do của shop: {detail.cancellation.decision_reason}</p>}
 {admin&&pendingCancellation&&<div className="order-controls">{actionButton('approved')}{actionButton('rejected')}</div>}
 {!admin&&detail.cancellation.status==='rejected'&&<p>Đơn tiếp tục được xử lý. Nếu cần hỗ trợ thêm, hãy liên hệ shop.</p>}</section>}
 <OrderDelivery key={detail.order.id} detail={detail} admin={admin} busy={busy} perform={delivery}/>
 <OrderReturn key={'return:'+detail.order.id} detail={detail} admin={admin} busy={busy} perform={delivery}/>
 <h3>Lịch sử</h3><ul>{detail.history.map((h:any,i:number)=><li key={i}>{new Date(h.created_at).toLocaleString('vi-VN')} — {labels[h.to_status]} {h.actor_kind&&'· '+({customer:'Khách hàng',admin:'Admin cửa hàng',system:'Hệ thống'} as Record<string,string>)[h.actor_kind]} {h.reason&&'· '+h.reason}</li>)}</ul><button disabled={busy} className="button secondary" onClick={()=>void open(detail.order.id)}>Tải lại đơn</button><button disabled={busy} className="button plain" onClick={()=>{setDetail(null);setError('');setReload(n=>n+1);}}>Về danh sách</button>
 </>:<>
 {admin&&<form className="order-search" onSubmit={event=>{event.preventDefault();searchOrders(searchInput);}}>
   <label>Mã đơn hàng<input type="search" maxLength={64} value={searchInput}
     placeholder="Nhập mã đơn" onChange={event=>setSearchInput(event.target.value)}/></label>
   <button className="button primary" disabled={busy||listLoading}>Tìm đơn</button>
   {(searchInput||orderNumber)&&<button type="button" className="button plain" disabled={busy||listLoading}
     onClick={()=>{setSearchInput('');searchOrders('');}}>Xóa bộ lọc</button>}
 </form>}
 <button className="button secondary" disabled={busy||listLoading} onClick={()=>setReload(n=>n+1)}>Tải lại</button>
 {listLoading&&<p role="status">Đang tải đơn hàng…</p>}
 {listError&&<p className="error" role="alert">{listError}</p>}
 {!listLoading&&!listError&&<>
  {items.map(o=><div key={o.id} className="order-list-row">
    <b>{o.order_number}</b><p>{labels[o.status]} · {money(o.total_vnd)}</p>
    {o.cancellation_status==='pending'&&<p className="cart-warning">Có yêu cầu hủy đang chờ xử lý</p>}
    {o.return_status&&<p>{o.payment_status==='refunded'?'Đã hoàn COD':o.payment_status==='refund_pending'?'Chờ hoàn COD':returnLabels[o.return_status as keyof typeof returnLabels]}</p>}
    <button className="button secondary" disabled={busy} onClick={()=>void open(o.id)}>Xem chi tiết</button>
  </div>)}
  {!items.length&&<p>{orderNumber?'Không tìm thấy đơn có mã này.':'Chưa có đơn hàng ở trang này.'}</p>}
  {(page>1||hasNext)&&<div className="order-controls">
    <button className="button secondary" disabled={busy||page===1} onClick={()=>setPage(p=>p-1)}>Trang trước</button>
    <span>Trang {page}</span>
    <button className="button secondary" disabled={busy||!hasNext} onClick={()=>setPage(p=>p+1)}>Trang sau</button>
  </div>}
 </>}
 </>}

 </>}</div></Modal>;
}
