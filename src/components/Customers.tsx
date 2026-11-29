import {useEffect,useState} from 'react';
import {ApiError,request} from '../api';
import Modal from './Modal';
import './customers.css';

type Customer = {id:string;display_name:string;status:'active'|'blocked'};
type Event = {
  order_id:string; order_number:string; kind:'customer_cancel'|'refused_delivery';
  deduction:number; reason:string; recorded_at:string; restored_at:string|null; restore_reason:string|null;
};
type Reputation = {points:number;reset_at:string;history:Event[];hasNext:boolean};
const date = (value:string) => new Date(value).toLocaleDateString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'});

export function useOrderRestriction(token:string|undefined, revision:number) {
  const [reset,setReset]=useState('');
  useEffect(()=>{
    setReset('');
    if(!token)return;
    const controller=new AbortController();
    request<Reputation>('/reputation',token,controller.signal)
      .then(result=>{if(!controller.signal.aborted)setReset(result.points===0?date(result.reset_at):'');})
      .catch(()=>{}); // Checkout still checks the current balance on the server.
    return ()=>controller.abort();
  },[token,revision]);
  return reset;
}

function ReputationHistory({token,customer,onStatus}: {
  token:string; customer?:Customer; onStatus?:(id:string,status:Customer['status'])=>void;
}) {
  const [page,setPage]=useState(1);
  const [revision,reload]=useState(0);
  const [data,setData]=useState<Reputation|null>(null);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const [restore,setRestore]=useState<Event|null>(null);
  const [reason,setReason]=useState('');
  const [statusAction,setStatusAction]=useState(false);
  const base=customer?'/admin/customers/'+customer.id+'/reputation':'/reputation';
  useEffect(()=>{
    const controller=new AbortController();
    setData(null);
    setError('');
    request<Reputation>(base+'?page='+page,token,controller.signal)
      .then(result=>{if(!controller.signal.aborted)setData(result);})
      .catch(err=>{if(!controller.signal.aborted)setError(err.message);});
    return ()=>controller.abort();
  },[base,page,revision,token]);
  async function update(path:string,body:unknown,done:()=>void) {
    if(busy)return;
    setBusy(true);
    setError('');
    try {
      await request(path,token,undefined,{method:'PUT',body});
      done();
      reload(n=>n+1);
    } catch(err){setError((err as Error).message);}
    finally{setBusy(false);}
  }
  const newStatus=customer?.status==='active'?'blocked':'active';
  return <section className="reputation-content">
    {customer&&<><h3>{customer.display_name}</h3><p>{customer.status==='active'?'Tài khoản hoạt động':'Tài khoản đã khóa'}</p>
      {statusAction?<div className="order-controls">
        <button className="button secondary" disabled={busy} onClick={()=>setStatusAction(false)}>Quay lại</button>
        <button className="button primary" disabled={busy} onClick={()=>void update('/admin/customers/'+customer.id+'/status',{status:newStatus},()=>{
          setStatusAction(false);
          onStatus?.(customer.id,newStatus);
        })}>{newStatus==='blocked'?'Xác nhận khóa tài khoản':'Xác nhận mở khóa tài khoản'}</button>
      </div>:<button className="button secondary" disabled={busy||!!restore} onClick={()=>setStatusAction(true)}>
        {newStatus==='blocked'?'Khóa tài khoản':'Mở khóa tài khoản'}</button>}</>}
    {error&&<p className="error" role="alert">{error}</p>}
    {!error&&!data&&<p role="status">Đang tải điểm uy tín…</p>}
    {error&&!data&&<button className="button secondary" onClick={()=>reload(n=>n+1)}>Thử lại</button>}
    {data&&<><p><strong>{data.points}/10 điểm uy tín</strong> · Quý mới bắt đầu ngày {date(data.reset_at)}</p>
      {data.points===0&&<p className="cart-warning">Tạm khóa đặt đơn mới do điểm uy tín về 0.</p>}
      {!data.history.length&&<p>Chưa có sự kiện điểm uy tín.</p>}
      {restore&&<form className="order-action-form" onSubmit={event=>{
        event.preventDefault();
        if(reason.trim())void update(base+'/'+restore.order_id+'/restore',{reason:reason.trim()},()=>setRestore(null));
      }}>
        <h3>{restore.deduction?'Hoàn điểm':'Hủy ghi nhận'} · {restore.order_number}</h3>
        <label>Lý do<textarea required maxLength={500} value={reason} onChange={e=>setReason(e.target.value)} disabled={busy}/></label>
        <div className="order-controls"><button type="button" className="button secondary" disabled={busy}
          onClick={()=>setRestore(null)}>Quay lại</button>
          <button className="button primary" disabled={busy||!reason.trim()}>Xác nhận</button></div>
      </form>}
      <ul className="reputation-list">
        {data.history.map(event=><li key={event.order_id}>
          <b>{event.kind==='customer_cancel'?'Khách hủy đơn':'Khách không nhận hàng'}</b>
          <span>{event.restored_at?'Đã hủy ghi nhận':event.deduction?'−'+event.deduction+' điểm':'Miễn trừ điểm'} · {date(event.recorded_at)}</span>
          <small>{event.order_number}</small>
          <p>{event.reason}</p>
          {event.restore_reason&&<p>Điều chỉnh ngày {date(event.restored_at!)} · {event.restore_reason}</p>}
          {customer&&!event.restored_at&&<button className="button plain" disabled={busy||statusAction||!!restore}
            onClick={()=>{setError('');setReason('');setRestore(event);}}>{event.deduction?'Hoàn điểm':'Hủy ghi nhận'}</button>}
        </li>)}
      </ul>
      <Pages page={page} next={data.hasNext} disabled={busy||!!restore} onPage={setPage}/>
    </>}
  </section>;
}

function Pages({page,next,disabled=false,onPage}: {page:number;next:boolean;disabled?:boolean;onPage:(page:number)=>void}) {
  if(page===1&&!next)return null;
  return <div className="order-controls">
    <button className="button secondary" disabled={page===1||disabled} onClick={()=>onPage(page-1)}>Trang trước</button>
    <span>Trang {page}</span>
    <button className="button secondary" disabled={!next||disabled} onClick={()=>onPage(page+1)}>Trang sau</button>
  </div>;
}

export function CustomerReputation({token,onClose}: {token:string;onClose:()=>void}) {
  return <Modal title="Điểm uy tín" onClose={onClose} wide>
    <div className="order-panel"><h2>Điểm uy tín</h2><ReputationHistory token={token}/></div>
  </Modal>;
}

export function AdminCustomers({token,onClose}: {token:string;onClose:()=>void}) {
  const [input,setInput]=useState('');
  const [q,search]=useState('');
  const [page,setPage]=useState(1);
  const [data,setData]=useState<{items:(Customer&{points:number})[];hasNext:boolean}|null>(null);
  const [selected,select]=useState<Customer|null>(null);
  const [revision,reload]=useState(0);
  const [error,setError]=useState('');
  useEffect(()=>{
    if(selected)return;
    const controller=new AbortController();
    setData(null);
    setError('');
    request<{items:(Customer&{points:number})[];hasNext:boolean}>('/admin/customers?'+new URLSearchParams({q,page:String(page)}),token,controller.signal)
      .then(result=>{if(!controller.signal.aborted)setData(result);})
      .catch(err=>{if(!controller.signal.aborted)setError(err instanceof ApiError?err.message:'Không thể tải danh sách khách hàng.');});
    return ()=>controller.abort();
  },[token,selected,q,page,revision]);
  return <Modal title="Quản lý khách hàng" onClose={onClose} wide><div className="order-panel">
    <h2>Quản lý khách hàng</h2>
    {selected?<><button className="button secondary" onClick={()=>select(null)}>Về danh sách</button>
      <ReputationHistory key={selected.id} token={token} customer={selected} onStatus={(_id,status)=>select({...selected,status})}/></>:<>
      <form className="reputation-search" onSubmit={event=>{event.preventDefault();setPage(1);search(input.trim());reload(n=>n+1);}}>
        <label>Tên hoặc mã khách hàng<input maxLength={80} value={input} onChange={event=>setInput(event.target.value)}/></label>
        <button className="button primary">Tìm khách</button>
      </form>
      {error&&<p className="error" role="alert">{error}</p>}
      {!error&&!data&&<p role="status">Đang tải khách hàng…</p>}
      {data&&<>{!data.items.length&&<p>Không tìm thấy khách hàng.</p>}
        <ul className="reputation-list">{data.items.map(customer=><li key={customer.id}>
          <b>{customer.display_name}</b><small>{customer.id}</small>
          <span>{customer.points}/10 · {customer.status==='active'?'Hoạt động':'Đã khóa'}</span>
          <button className="button secondary" onClick={()=>select(customer)}>Xem chi tiết</button>
        </li>)}</ul>
        <Pages page={page} next={data.hasNext} onPage={setPage}/>
      </>}
    </>}
  </div></Modal>;
}
