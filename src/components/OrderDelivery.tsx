import {useState,type FormEvent} from 'react';

type Item={id:string;product_name_snapshot:string;quantity:number;returned_received:number|null;returned_sellable:number|null};
type Detail={order:{status:string;payment_status:string;delivered_at:string|null;auto_complete_at:string|null};items:Item[];orderReturn?:{status:string}|null;deliveryEvents:{id:string;reason:string;created_at:string}[]};
export default function OrderDelivery({detail,admin,busy,perform}:{detail:Detail;admin:boolean;busy:boolean;perform:(suffix:string,body:unknown)=>Promise<boolean>}){
 const [failure,setFailure]=useState(''),[key,setKey]=useState(()=>crypto.randomUUID());
 const [note,setNote]=useState(''),[checked,setChecked]=useState(false);
 const [counts,setCounts]=useState<Record<string,{received:number;sellable:number}>>({});
 async function failed(e:FormEvent){e.preventDefault();if(await perform('/delivery-failure',{requestKey:key,reason:failure})){setKey(crypto.randomUUID());setFailure('');}}
 async function returned(e:FormEvent){e.preventDefault();if(!checked)return;await perform('/return-received',{reason:note,items:detail.items.map(i=>({id:i.id,...(counts[i.id]??{received:0,sellable:0})}))});}
 const payment:Record<string,string>={unpaid:'Chưa thu COD',paid:'Đã thu COD',refund_pending:'Chờ hoàn COD',refunded:'Đã hoàn COD',legacy_unknown:'Đơn cũ: chưa có ghi nhận thu COD riêng'};
 const returnBlocksCompletion=detail.orderReturn&&detail.orderReturn.status!=='rejected';
 return <section aria-label="Giao nhận hàng">
  <p>Thanh toán: <b>{payment[detail.order.payment_status]}</b></p>
  {detail.order.delivered_at&&<p>Giao thành công: {new Date(detail.order.delivered_at).toLocaleString('vi-VN')}</p>}
  {detail.order.status==='delivered'&&<><p>{detail.orderReturn?.status==='received'?'Đơn đã giao, shop đã kiểm nhận hàng trả.':returnBlocksCompletion?'Đơn đã giao, yêu cầu trả hàng đang được xử lý.':'Đơn đã giao, đang chờ khách xác nhận nhận hàng.'}</p>{detail.order.auto_complete_at&&!returnBlocksCompletion&&<p>Dự kiến tự hoàn tất: {new Date(detail.order.auto_complete_at).toLocaleString('vi-VN')}</p>}{!admin&&detail.orderReturn?.status!=='received'&&<button className="button primary" disabled={busy} onClick={()=>void perform('/received',{})}>Đã nhận được hàng</button>}</>}
  {admin&&detail.order.status==='shipping'&&<form className="account-form" onSubmit={e=>void failed(e)}><h3>Ghi nhận lần giao thất bại</h3><label>Lý do<input required maxLength={500} disabled={busy} value={failure} onChange={e=>setFailure(e.target.value)}/></label><p>Đơn vẫn đang giao để có thể giao lại. Chưa hoàn tồn kho.</p><button className="button secondary" disabled={busy||!failure.trim()}>Ghi nhận giao thất bại</button></form>}
  {!!detail.deliveryEvents?.length&&<><h3>Các lần giao thất bại</h3><ul>{detail.deliveryEvents.map(e=><li key={e.id}>{new Date(e.created_at).toLocaleString('vi-VN')} — {e.reason}</li>)}</ul></>}
  {detail.order.status==='returning'&&<p>Hàng đang hoàn về shop. Chỉ nhập lại kho sau khi nhận và kiểm tra hàng.</p>}
  {admin&&detail.order.status==='returning'&&<form className="account-form" onSubmit={e=>void returned(e)}><h3>Kiểm nhận hàng hoàn về</h3><fieldset disabled={busy} style={{border:0,padding:0}}>
   {detail.items.map(i=>{const c=counts[i.id]??{received:0,sellable:0};return <div key={i.id}><p>{i.product_name_snapshot} — Đã gửi: {i.quantity}</p><label>Thực nhận<input type="number" required min={0} max={i.quantity} step={1} value={c.received} onChange={e=>setCounts(v=>({...v,[i.id]:{...c,received:Number(e.target.value)}}))}/></label><label>Còn bán được<input type="number" required min={0} max={c.received} step={1} value={c.sellable} onChange={e=>setCounts(v=>({...v,[i.id]:{...c,sellable:Number(e.target.value)}}))}/></label></div>;})}
   <label>Kết quả kiểm tra (ghi rõ hàng hỏng hoặc thiếu)<textarea required maxLength={500} value={note} onChange={e=>setNote(e.target.value)}/></label><label><input type="checkbox" required checked={checked} onChange={e=>setChecked(e.target.checked)}/> Tôi đã kiểm tra hàng thực nhận và số lượng còn bán được.</label><p>Chỉ số lượng còn bán được sẽ được cộng lại vào kho. Đơn COD chưa thu tiền không cần hoàn tiền.</p><button className="button primary" disabled={!checked||!note.trim()}>Xác nhận đã nhận hàng hoàn</button>
  </fieldset></form>}
  {detail.order.status==='returned'&&<><h3>Kết quả nhận hàng hoàn</h3><ul>{detail.items.map(i=><li key={i.id}>{i.product_name_snapshot}: nhận {i.returned_received??'chưa ghi nhận'}, nhập lại kho {i.returned_sellable??'chưa ghi nhận'}</li>)}</ul></>}
 </section>;
}
