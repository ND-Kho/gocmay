import {useEffect,useState,type FormEvent} from 'react';
import {request} from '../api';
import Modal from './Modal';
import OrderDelivery from './OrderDelivery';
import OrderReturn,{returnLabels} from './OrderReturn';
import type {Cart} from '../../shared/cart';
const money=(n:number|string)=>Number(n).toLocaleString('vi-VN')+'đ';
const labels:Record<string,string>={pending:'Chờ xác nhận',confirmed:'Đang chuẩn bị hàng',shipping:'Đang giao',delivered:'Đã giao',returning:'Đang hoàn về',returned:'Đã hoàn về',completed:'Hoàn tất',cancelled:'Đã hủy'};
export function Checkout({cart,token,onPlaced,disabled,onBusy}:{cart:Cart;token:string;onPlaced:(id:string)=>void;disabled:boolean;onBusy:(busy:boolean)=>void}){
 const [name,setName]=useState(''),[phone,setPhone]=useState(''),[address,setAddress]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [key]=useState(()=>crypto.randomUUID());
 async function submit(e:FormEvent){e.preventDefault();if(busy||disabled)return;setBusy(true);onBusy(true);setError('');try{
  const r=await request<{id:string}>('/orders',token,undefined,{method:'POST',body:{idempotencyKey:key,recipientName:name,recipientPhone:phone,shippingAddress:address,items:cart.items.map(({id,productId,quantity,version,unitPriceVnd})=>({id,productId,quantity,version,unitPriceVnd}))}});onPlaced(r.id);
 }catch(e){setError((e as Error).message);}finally{setBusy(false);onBusy(false);}}
 return <form className="account-form" onSubmit={submit}><h3>Đặt hàng COD</h3><p>Phí giao hàng: <b>30.000đ</b> · Tổng thanh toán: <b>{money(cart.subtotalVnd+30000)}</b></p>
 <fieldset disabled={busy||disabled} style={{border:0,padding:0}}><label>Tên người nhận<input required maxLength={100} value={name} onChange={e=>setName(e.target.value)} autoComplete="name"/></label><label>Số điện thoại<input required type="tel" pattern="\+?[0-9]{8,15}" value={phone} onChange={e=>setPhone(e.target.value)} autoComplete="tel"/></label><label>Địa chỉ nhận hàng<input required minLength={5} maxLength={600} value={address} onChange={e=>setAddress(e.target.value)} autoComplete="street-address"/></label>
 {error&&<p role="alert" className="error">{error}</p>}<p>Thanh toán khi nhận hàng. Nếu giá hoặc tồn kho thay đổi, đơn sẽ chưa được tạo; hãy tải lại giỏ và kiểm tra.</p><button className="button primary" disabled={cart.hasUnavailableItems||!cart.items.length}>{busy?'Đang tạo đơn…':'Xác nhận đặt hàng'}</button></fieldset></form>;
}
export default function Orders({token,admin=false,initialId,onClose}:{token:string;admin?:boolean;initialId?:string;onClose:()=>void}){
 const [items,setItems]=useState<any[]>([]),[detail,setDetail]=useState<any>(null),[page,setPage]=useState(1),[reload,setReload]=useState(0),[error,setError]=useState(''),[busy,setBusy]=useState(false),[reason,setReason]=useState('');
 const base=admin?'/admin/orders':'/orders';
 useEffect(()=>{const controller=new AbortController();request<{items:any[]}>(base+'?page='+page,token,controller.signal).then(r=>{if(!controller.signal.aborted)setItems(r.items);}).catch(e=>{if(!controller.signal.aborted)setError(e.message);});return()=>controller.abort();},[base,token,page,reload]);
 useEffect(()=>{if(!initialId)return;const c=new AbortController();request(base+'/'+initialId,token,c.signal).then(r=>{if(!c.signal.aborted)setDetail(r);}).catch(e=>{if(!c.signal.aborted)setError(e.message);});return()=>c.abort();},[base,token,initialId]);
 async function open(id:string){if(busy)return;setBusy(true);setError('');try{setDetail(await request(base+'/'+id,token));setReason('');}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
 async function change(status:string){if(busy||!detail)return;setBusy(true);setError('');try{
  await request(base+'/'+detail.order.id+'/status',token,undefined,{method:'PUT',body:{expectedStatus:detail.order.status,status,reason}});
  setDetail(await request(base+'/'+detail.order.id,token));setReload(n=>n+1);setReason('');
 }catch(e){setError((e as Error).message);}finally{setBusy(false);}}
 async function cancellation(decision?:'approved'|'rejected'){
  if(busy||!detail||!reason.trim())return;setBusy(true);setError('');
  try{
   await request(base+'/'+detail.order.id+(admin?'/cancellation':'/cancel'),token,undefined,{method:admin?'PUT':'POST',body:admin?{decision,reason}:{expectedStatus:detail.order.status,reason}});
   setDetail(await request(base+'/'+detail.order.id,token));setReload(n=>n+1);setReason('');
  }catch(e){setError((e as Error).message);}finally{setBusy(false);}
 }
 async function delivery(suffix:string,body:unknown){
  if(busy||!detail)return false;setBusy(true);setError('');
  try{await request(base+'/'+detail.order.id+suffix,token,undefined,{method:'POST',body});setDetail(await request(base+'/'+detail.order.id,token));setReload(n=>n+1);return true;}
  catch(e){setError((e as Error).message);return false;}finally{setBusy(false);}
 }
 const pendingCancellation=detail?.cancellation?.status==='pending';
 const actions:Record<string,string>={confirmed:'Xác nhận đơn',shipping:'Đã bàn giao vận chuyển',delivered:'Giao thành công · đã thu COD',returning:'Kết thúc giao · hoàn về shop',cancelled:'Shop hủy đơn'};
 const next:Record<string,string[]>={pending:['confirmed','cancelled'],confirmed:['shipping','cancelled'],shipping:['delivered','returning']};
 return <Modal wide title={admin?'Quản lý đơn hàng':'Đơn hàng của tôi'} onClose={()=>{if(!busy)onClose();}}><h2>{admin?'Quản lý đơn hàng':'Đơn hàng của tôi'}</h2>{error&&<p role="alert" className="error">{error}</p>}
 {detail?<><p><b>{detail.order.order_number}</b></p><p>{labels[detail.order.status]} · COD</p><p>{detail.order.recipient_name} · {detail.order.recipient_phone}<br/>{detail.order.shipping_address}</p>
 <ul>{detail.items.map((i:any)=><li key={i.sku_snapshot}>{i.product_name_snapshot} × {i.quantity} — {money(i.line_total_vnd)}</li>)}</ul><p>Tiền hàng: {money(detail.order.subtotal_vnd)}<br/>Giao hàng: {money(detail.order.shipping_fee_vnd)}<br/><b>Tổng: {money(detail.order.total_vnd)}</b></p>
 {admin&&!pendingCancellation&&next[detail.order.status]&&<div className="account-form"><label>Lý do (bắt buộc khi hủy hoặc hoàn về)<input maxLength={500} value={reason} onChange={e=>setReason(e.target.value)} disabled={busy}/></label><div className="admin-actions">{next[detail.order.status].map(status=><button className="button secondary" key={status} disabled={busy||(['cancelled','returning'].includes(status)&&!reason.trim())} onClick={()=>void change(status)}>{actions[status]}</button>)}</div></div>}
 {!admin&&['pending','confirmed'].includes(detail.order.status)&&!detail.cancellation&&<form className="account-form" onSubmit={e=>{e.preventDefault();void cancellation();}}>
 <label>Lý do hủy đơn<textarea required maxLength={500} value={reason} disabled={busy} onChange={e=>setReason(e.target.value)}/></label>
 <p>{detail.order.status==='pending'?'Đơn chưa được shop xác nhận. Hủy thành công sẽ hoàn lại tồn kho.':'Shop đang chuẩn bị hàng. Yêu cầu cần được shop duyệt; gửi yêu cầu chưa có nghĩa đơn đã hủy.'}</p>
 <button className="button secondary" disabled={busy||!reason.trim()}>{detail.order.status==='pending'?'Xác nhận hủy đơn':'Gửi yêu cầu hủy'}</button></form>}
 {detail.cancellation&&<section aria-label="Yêu cầu hủy đơn"><h3>Yêu cầu hủy của khách</h3>
 <p>{new Date(detail.cancellation.created_at).toLocaleString('vi-VN')} — {detail.cancellation.reason}</p>
 <p><b>{({pending:'Đang chờ shop xử lý',approved:'Shop đã chấp nhận hủy',rejected:'Shop đã từ chối hủy'} as Record<string,string>)[detail.cancellation.status]}</b></p>
 {detail.cancellation.reviewed_at&&<p>{new Date(detail.cancellation.reviewed_at).toLocaleString('vi-VN')} — Lý do của shop: {detail.cancellation.decision_reason}</p>}
 {admin&&pendingCancellation&&<div className="account-form"><p>Cần xử lý yêu cầu này trước khi bàn giao vận chuyển.</p><label>Lý do xử lý<textarea maxLength={500} value={reason} disabled={busy} onChange={e=>setReason(e.target.value)}/></label><div className="admin-actions"><button className="button secondary" disabled={busy||!reason.trim()} onClick={()=>void cancellation('approved')}>Chấp nhận hủy</button><button className="button secondary" disabled={busy||!reason.trim()} onClick={()=>void cancellation('rejected')}>Từ chối hủy</button></div></div>}
 {!admin&&detail.cancellation.status==='rejected'&&<p>Đơn tiếp tục được xử lý. Nếu cần hỗ trợ thêm, hãy liên hệ shop.</p>}</section>}
 <OrderDelivery key={detail.order.id} detail={detail} admin={admin} busy={busy} perform={delivery}/>
 <OrderReturn key={'return:'+detail.order.id} detail={detail} admin={admin} busy={busy} perform={delivery}/>
 <h3>Lịch sử</h3><ul>{detail.history.map((h:any,i:number)=><li key={i}>{new Date(h.created_at).toLocaleString('vi-VN')} — {labels[h.to_status]} {h.actor_kind&&'· '+({customer:'Khách hàng',admin:'Admin cửa hàng',system:'Hệ thống'} as Record<string,string>)[h.actor_kind]} {h.reason&&'· '+h.reason}</li>)}</ul><button disabled={busy} className="button secondary" onClick={()=>void open(detail.order.id)}>Tải lại đơn</button><button disabled={busy} className="button plain" onClick={()=>{setDetail(null);setError('');setReload(n=>n+1);}}>Về danh sách</button>
 </>:<><button className="button secondary" onClick={()=>setReload(n=>n+1)}>Tải lại</button>{items.map(o=><div key={o.id} style={{padding:'16px 0',borderBottom:'1px solid #ddd'}}><b>{o.order_number}</b><p>{labels[o.status]} · {money(o.total_vnd)}</p>{o.cancellation_status==='pending'&&<p className="cart-warning">Có yêu cầu hủy đang chờ xử lý</p>}{o.return_status&&<p>{o.payment_status==='refunded'?'Đã hoàn COD':o.payment_status==='refund_pending'?'Chờ hoàn COD':returnLabels[o.return_status as keyof typeof returnLabels]}</p>}<button className="button secondary" disabled={busy} onClick={()=>void open(o.id)}>Xem chi tiết</button></div>)}{!items.length&&<p>Chưa có đơn hàng ở trang này.</p>}<div className="admin-actions"><button disabled={page===1} onClick={()=>setPage(p=>p-1)}>Trang trước</button><span>Trang {page}</span><button disabled={items.length<20} onClick={()=>setPage(p=>p+1)}>Trang sau</button></div></>}
 </Modal>;
}
