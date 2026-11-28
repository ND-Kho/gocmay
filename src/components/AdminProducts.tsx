import {useEffect,useState,type FormEvent} from 'react';
import type {AdminProduct,AdminCategory,ProductInput,InventoryMovement} from '../../shared/admin';
import {request,ApiError} from '../api';
import Modal from './Modal';
import './admin.css';

type Form={name:string;sku:string;slug:string;categoryId:string;description:string;price:string;stock:string;status:'active'|'inactive';color:string;specs:string};
const empty:Form={name:'',sku:'',slug:'',categoryId:'',description:'',price:'',stock:'0',status:'inactive',color:'#d5d1c6',specs:''};
const money=(n:number)=>new Intl.NumberFormat('vi-VN',{style:'currency',currency:'VND'}).format(n);
function formOf(p:AdminProduct):Form{return {name:p.name,sku:p.sku,slug:p.slug,categoryId:p.categoryId,description:p.description,price:String(p.priceVnd),stock:String(p.stockQuantity),status:p.status,color:p.color,specs:Object.entries(p.specs).map(([k,v])=>`${k}: ${v}`).join('\n')};}
function parseSpecs(text:string){
  const entries=text.split('\n').filter(s=>s.trim()).map(line=>{
    const at=line.indexOf(':');
    if(at<1||!line.slice(at+1).trim())throw new Error('Thông số cần có dạng Tên: Giá trị, mỗi dòng một thông số.');
    return [line.slice(0,at).trim(),line.slice(at+1).trim()];
  });
  if(new Set(entries.map(([key])=>key)).size!==entries.length)throw new Error('Tên thông số không được trùng nhau.');
  return Object.fromEntries(entries) as Record<string,string>;
}
export default function AdminProducts({token,onClose}:{token:string;onClose:()=>void}){
  const [items,setItems]=useState<AdminProduct[]>([]),[categories,setCategories]=useState<AdminCategory[]>([]);
  const [query,setQuery]=useState(''),[search,setSearch]=useState(''),[status,setStatus]=useState(''),[page,setPage]=useState(1),[total,setTotal]=useState(0),[refresh,setRefresh]=useState(0);
  const [loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[conflict,setConflict]=useState(false);
  const [view,setView]=useState<'list'|'edit'|'stock'>('list'),[selected,setSelected]=useState<AdminProduct|null>(null),[form,setForm]=useState<Form>(empty);
  const [quantity,setQuantity]=useState(''),[reason,setReason]=useState(''),[history,setHistory]=useState<InventoryMovement[]>([]);
  useEffect(()=>{
    const controller=new AbortController();setLoading(true);setError('');
    const params=new URLSearchParams({page:String(page),limit:'12'});if(search)params.set('q',search);if(status)params.set('status',status);
    Promise.all([request<{items:AdminProduct[];total:number}>('/admin/products?'+params,token,controller.signal),request<{items:AdminCategory[]}>('/admin/categories',token,controller.signal)])
      .then(([r,c])=>{if(!controller.signal.aborted){setItems(r.items);setTotal(r.total);setCategories(c.items);}})
      .catch(e=>{if(e.name!=='AbortError')setError(e.message);}).finally(()=>{if(!controller.signal.aborted)setLoading(false);});
    return()=>controller.abort();
  },[token,page,search,status,refresh]);
  function fail(e:unknown){setError(e instanceof Error?e.message:'Không thể xử lý yêu cầu.');setConflict(e instanceof ApiError&&e.code==='VERSION_CONFLICT');}
  function back(){setView('list');setSelected(null);setError('');setConflict(false);setRefresh(n=>n+1);}
  async function open(id:string,mode:'edit'|'stock'){
    if(busy)return;setBusy(true);setError('');setNotice('');setConflict(false);
    try{
      const {item}=await request<{item:AdminProduct}>('/admin/products/'+id,token);
      if(mode==='stock'){
        const {items}=await request<{items:InventoryMovement[]}>('/admin/products/'+id+'/inventory',token);setHistory(items);setQuantity(String(item.stockQuantity));setReason('');
      }
      setSelected(item);setForm(formOf(item));setView(mode);
    }catch(e){fail(e);}finally{setBusy(false);}
  }
  async function save(e:FormEvent){
    e.preventDefault();if(busy)return;setBusy(true);setError('');setNotice('');setConflict(false);
    try{
      const input:ProductInput={name:form.name,sku:form.sku,slug:form.slug,categoryId:form.categoryId,description:form.description,priceVnd:Number(form.price),status:form.status,color:form.color,specs:parseSpecs(form.specs)};
      await request('/admin/products'+(selected?'/'+selected.id:''),token,undefined,{method:selected?'PUT':'POST',body:{...input,...(selected?{version:selected.version}:{stockQuantity:Number(form.stock)})}});
      back();setNotice(selected?'Đã cập nhật sản phẩm.':'Đã tạo sản phẩm.');
    }catch(e){fail(e);}finally{setBusy(false);}
  }
  async function saveStock(e:FormEvent){
    e.preventDefault();if(busy||!selected)return;setBusy(true);setError('');setNotice('');setConflict(false);
    try{
      const {item}=await request<{item:AdminProduct}>('/admin/products/'+selected.id+'/stock',token,undefined,{method:'POST',body:{version:selected.version,stockQuantity:Number(quantity),reason}});
      setSelected(item);setQuantity(String(item.stockQuantity));setReason('');setNotice('Đã cập nhật tồn kho và ghi lịch sử.');
      // A history-read failure must not turn a committed stock change into a retry.
      try{const r=await request<{items:InventoryMovement[]}>('/admin/products/'+item.id+'/inventory',token);setHistory(r.items);}
      catch{setHistory([]);setError('Tồn kho đã lưu, nhưng chưa tải lại được lịch sử. Bấm tải lại sản phẩm.');}
    }catch(e){fail(e);}finally{setBusy(false);}
  }
  const set=(field:keyof Form,value:string)=>setForm(f=>({...f,[field]:value}));
  return <Modal wide title="Quản lý sản phẩm" onClose={()=>{if(!busy)onClose();}}>
    <div className="admin-panel"><p className="eyebrow">QUẢN TRỊ</p><h2>{view==='stock'?'Điều chỉnh tồn kho':view==='edit'?(selected?'Sửa sản phẩm':'Thêm sản phẩm'):'Quản lý sản phẩm'}</h2>
      {error&&<p className="error" role="alert">{error}</p>}{notice&&<p className="success" role="status">{notice}</p>}
      {conflict&&selected&&<button className="button secondary" disabled={busy} onClick={()=>{void open(selected.id,view==='stock'?'stock':'edit');}}>Bỏ bản sửa, tải dữ liệu mới nhất</button>}
      {view==='list'?<>
        <div className="admin-toolbar"><form onSubmit={e=>{e.preventDefault();setSearch(query);setPage(1);setRefresh(n=>n+1);}}><input aria-label="Tìm tên hoặc SKU" placeholder="Tên hoặc SKU" maxLength={100} value={query} onChange={e=>setQuery(e.target.value)}/><button className="button secondary" disabled={busy}>Tìm</button></form>
          <select aria-label="Trạng thái sản phẩm" value={status} onChange={e=>{setStatus(e.target.value);setPage(1);}}><option value="">Tất cả trạng thái</option><option value="active">Đang bán</option><option value="inactive">Đã ẩn</option></select>
          <button className="button primary" disabled={busy||loading||!categories.some(c=>c.is_active)} onClick={()=>{setSelected(null);setForm({...empty,categoryId:categories.find(c=>c.is_active)?.id??''});setView('edit');setError('');setNotice('');}}>Thêm sản phẩm</button>
        </div>
        {loading?<p role="status">Đang tải sản phẩm…</p>:<><p>{total} sản phẩm</p><div className="admin-table-scroll"><table className="admin-table"><thead><tr><th>Sản phẩm</th><th>Giá</th><th>Tồn</th><th>Trạng thái</th><th>Thao tác</th></tr></thead><tbody>{items.map(p=><tr key={p.id}><td><strong>{p.name}</strong><small>{p.sku}</small></td><td>{money(p.priceVnd)}</td><td>{p.stockQuantity}</td><td>{p.status==='active'?'Đang bán':'Đã ẩn'}</td><td><div className="admin-actions"><button disabled={busy} onClick={()=>void open(p.id,'edit')}>Sửa</button><button disabled={busy} onClick={()=>void open(p.id,'stock')}>Tồn kho</button></div></td></tr>)}</tbody></table></div>{!items.length&&<p>Không có sản phẩm phù hợp.</p>}
          <div className="admin-actions"><button className="button secondary" disabled={busy||page<=1} onClick={()=>setPage(p=>p-1)}>Trang trước</button><span>Trang {page} / {Math.max(1,Math.ceil(total/12))}</span><button className="button secondary" disabled={busy||page*12>=total} onClick={()=>setPage(p=>p+1)}>Trang sau</button><button className="button plain" disabled={busy} onClick={()=>setRefresh(n=>n+1)}>Tải lại</button></div></>}
      </>:view==='edit'?<form className="admin-form" onSubmit={save}>
        <fieldset disabled={busy}><div className="admin-form-grid">
          <label>Tên sản phẩm<input required maxLength={160} value={form.name} onChange={e=>set('name',e.target.value)}/></label>
          <label>SKU<input required maxLength={64} pattern="[A-Za-z0-9._\-]+" value={form.sku} onChange={e=>set('sku',e.target.value)} placeholder="GM-K75-STUDIO"/></label>
          <label>Đường dẫn sản phẩm<input required maxLength={100} pattern="[a-z0-9]+(-[a-z0-9]+)*" value={form.slug} onChange={e=>set('slug',e.target.value)} placeholder="ban-phim-k75-studio"/></label>
          <label>Danh mục<select required value={form.categoryId} onChange={e=>set('categoryId',e.target.value)}>{categories.map(c=><option key={c.id} value={c.id} disabled={!c.is_active}>{c.name}{!c.is_active?' (ngừng hoạt động)':''}</option>)}</select></label>
          <label>Giá bán (VNĐ)<input type="number" required min={0} max={1000000000} step={1} value={form.price} onChange={e=>set('price',e.target.value)}/></label>
          <label>Trạng thái<select value={form.status} onChange={e=>set('status',e.target.value)}><option value="inactive">Ẩn sản phẩm</option><option value="active">Đang bán</option></select></label>
          {!selected&&<label>Tồn kho ban đầu<input type="number" required min={0} max={2147483647} step={1} value={form.stock} onChange={e=>set('stock',e.target.value)}/></label>}
          <label>Màu hình minh họa<input type="color" value={form.color} onChange={e=>set('color',e.target.value)}/></label>
          <label className="admin-span">Mô tả<textarea rows={4} maxLength={10000} value={form.description} onChange={e=>set('description',e.target.value)}/></label>
          <label className="admin-span">Thông số (mỗi dòng: Tên: Giá trị)<textarea rows={4} value={form.specs} onChange={e=>set('specs',e.target.value)} placeholder={'Kết nối: Bluetooth / USB-C\nBảo hành: 12 tháng'}/></label>
        </div><div className="admin-actions"><button className="button primary" disabled={conflict}>{busy?'Đang lưu…':'Lưu sản phẩm'}</button><button type="button" className="button secondary" onClick={back}>Quay lại</button></div></fieldset>
      </form>:selected&&<>
        <h3>{selected.name}</h3><p>Tồn hiện tại: <strong>{selected.stockQuantity}</strong></p>
        <form className="admin-form" onSubmit={saveStock}><fieldset disabled={busy}><label>Số lượng tồn mới<input type="number" min={0} max={2147483647} step={1} required value={quantity} onChange={e=>setQuantity(e.target.value)}/></label><label>Lý do điều chỉnh<textarea required maxLength={500} rows={2} value={reason} onChange={e=>setReason(e.target.value)} placeholder="Ví dụ: nhập thêm hàng hoặc kiểm kê"/></label>
          <div className="admin-actions"><button className="button primary" disabled={conflict||quantity===''||Number(quantity)===selected.stockQuantity}>{busy?'Đang lưu…':'Lưu tồn kho'}</button><button type="button" className="button secondary" onClick={back}>Quay lại</button><button type="button" className="button plain" onClick={()=>void open(selected.id,'stock')}>Tải lại sản phẩm</button></div></fieldset></form>
        <h3>Lịch sử tồn kho — 50 lần gần nhất</h3><div className="admin-table-scroll"><table className="admin-table"><thead><tr><th>Thời gian</th><th>Thay đổi</th><th>Lý do</th><th>Người thực hiện</th></tr></thead><tbody>{history.map(m=><tr key={m.id}><td>{new Date(m.created_at).toLocaleString('vi-VN')}</td><td>{m.quantity_delta>0?'+':''}{m.quantity_delta}</td><td>{m.reason}</td><td>{m.actor_name??'Khởi tạo dữ liệu'}</td></tr>)}</tbody></table></div>{!history.length&&<p>Chưa có lịch sử hiển thị.</p>}
      </>}
    </div>
  </Modal>;
}
