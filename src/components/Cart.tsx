import {useEffect,useState,type FormEvent} from 'react';
import {ShoppingBag,Trash2} from 'lucide-react';
import type {Cart as CartData,CartItem} from '../../shared/cart';
import {request} from '../api';
import Modal from './Modal';
import {ProductArt} from './ProductArt';
import './cart.css';
import {useOrderRestriction} from './Customers';
import {Checkout} from './Orders';
const money=(n:number)=>new Intl.NumberFormat('vi-VN',{style:'currency',currency:'VND',maximumFractionDigits:0}).format(n);

export function AddToCart({productId,stock,token,onLogin,onAdded}:{productId:string;stock:number;token?:string;onLogin:()=>void;onAdded:()=>void}){
  const [quantity,setQuantity]=useState('1'),[busy,setBusy]=useState(false),[error,setError]=useState('');
  async function add(e:FormEvent){
    e.preventDefault();if(busy)return;if(!token){onLogin();return;}setBusy(true);setError('');
    try{await request('/cart/items',token,undefined,{method:'POST',body:{productId,quantity:Number(quantity)}});onAdded();}
    catch(e){setError(e instanceof Error?e.message:'Chưa thêm được sản phẩm.');}finally{setBusy(false);}
  }
  return <form className="add-cart-form" onSubmit={add}>
    <label>Số lượng<input type="number" min={1} max={Math.min(99,stock)||1} step={1} required value={quantity} disabled={busy||stock===0} onChange={e=>setQuantity(e.target.value)}/></label>
    <button className="button primary" disabled={busy||stock===0}><ShoppingBag size={18}/>{busy?'Đang thêm…':stock===0?'Tạm hết hàng':token?'Thêm vào giỏ':'Đăng nhập để thêm'}</button>
    {error&&<p className="error" role="alert">{error}</p>}
  </form>;
}
function Row({item,busy,update,remove}:{item:CartItem;busy:boolean;update:(item:CartItem,quantity:number)=>void;remove:(item:CartItem)=>void}){
  const [quantity,setQuantity]=useState(String(item.quantity));
  useEffect(()=>setQuantity(String(item.quantity)),[item.quantity,item.version]);
  return <article className="cart-row">
    <div className="cart-art"><ProductArt kind={item.categorySlug} color={item.color}/></div>
    <div className="cart-info"><h3>{item.name}</h3><p>{money(item.unitPriceVnd)} / sản phẩm</p>
      {item.availability==='inactive'?<p className="cart-warning">Sản phẩm hiện ngừng bán. Bạn có thể xóa khỏi giỏ.</p>:item.availability==='insufficient_stock'?<p className="cart-warning">Chỉ còn {item.stockQuantity} sản phẩm. Hãy giảm số lượng hoặc xóa khỏi giỏ.</p>:<small>Còn {item.stockQuantity} sản phẩm</small>}
      <form className="cart-quantity" onSubmit={e=>{e.preventDefault();update(item,Number(quantity));}}>
        <label>Số lượng<input aria-label={'Số lượng '+item.name} type="number" required min={1} max={Math.min(99,item.stockQuantity)||1} step={1} value={quantity} disabled={busy||item.availability==='inactive'||item.stockQuantity===0} onChange={e=>setQuantity(e.target.value)}/></label>
        <button className="button secondary" disabled={busy||quantity===''||Number(quantity)===item.quantity||item.availability==='inactive'||item.stockQuantity===0}>Cập nhật</button>
        <button type="button" className="button plain" disabled={busy} onClick={()=>remove(item)} aria-label={'Xóa '+item.name}><Trash2 size={16}/> Xóa</button>
      </form>
    </div><strong className="cart-line-total">{money(item.lineTotalVnd)}</strong>
  </article>;
}
export default function Cart({token,onClose,onLogin,onPlaced}:{token?:string;onClose:()=>void;onLogin:()=>void;onPlaced:(id:string)=>void}){
  const [cart,setCart]=useState<CartData|null>(null),[reload,setReload]=useState(0),[loading,setLoading]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[placing,setPlacing]=useState(false);
  const restrictionReset=useOrderRestriction(token,reload);
  useEffect(()=>{
    if(!token){setCart(null);return;}
    const controller=new AbortController();setLoading(true);setError('');
    request<CartData>('/cart',token,controller.signal).then(r=>{if(!controller.signal.aborted)setCart(r);}).catch(e=>{if(!controller.signal.aborted)setError(e.message);}).finally(()=>{if(!controller.signal.aborted)setLoading(false);});
    return()=>controller.abort();
  },[token,reload]);
  async function mutate(item:CartItem,quantity?:number){
    if(!token||busy||loading||placing)return;setBusy(true);setError('');setNotice('');
    try{
      await request('/cart/items/'+item.id,token,undefined,{method:quantity===undefined?'DELETE':'PUT',body:quantity===undefined?{version:item.version}:{version:item.version,quantity}});
      setNotice(quantity===undefined?'Đã xóa sản phẩm khỏi giỏ.':'Đã cập nhật số lượng.');
      // Refresh after success; never repeat the write if a subsequent read fails.
      setReload(n=>n+1);
    }catch(e){setError(e instanceof Error?e.message:'Chưa cập nhật được giỏ.');}
    finally{setBusy(false);}
  }
  return <Modal wide title="Giỏ hàng" onClose={()=>{if(!busy&&!placing)onClose();}}><div className="cart-panel">
    <p className="eyebrow">GÓC MÁY</p><h2>Giỏ hàng của bạn</h2>
    {!token?<><p>Đăng nhập để lưu giỏ hàng theo tài khoản của bạn.</p><button className="button primary" onClick={onLogin}>Đăng nhập</button></>:<>
      <p className="muted">Thêm vào giỏ chưa giữ hàng. Giá và tồn kho được kiểm tra lại khi tải giỏ.</p>
      <button className="button secondary" disabled={busy||loading||placing} onClick={()=>{setNotice('');setReload(n=>n+1);}}>Tải lại giỏ hàng</button>
      {loading&&<p role="status">Đang tải giỏ hàng…</p>}{error&&<p className="error" role="alert">{error}</p>}{notice&&<p className="success" role="status">{notice}</p>}
      {cart&&<>{cart.items.length?<>
        <p>{cart.totalQuantity} sản phẩm trong giỏ</p>
        {cart.items.map(item=><Row key={item.id} item={item} busy={busy||loading||placing} update={(i,q)=>void mutate(i,q)} remove={i=>void mutate(i)}/>)}
        <div className="cart-summary"><span>Tạm tính{cart.hasUnavailableItems?' (các sản phẩm đủ điều kiện)':''}</span><strong>{money(cart.subtotalVnd)}</strong></div>
        {cart.hasUnavailableItems&&<p className="cart-warning">Các sản phẩm ngừng bán hoặc không đủ số lượng chưa được tính vào tạm tính.</p>}
        {restrictionReset&&<p role="status" className="cart-warning">Điểm uy tín 0/10. Quyền đặt đơn tự mở lại ngày {restrictionReset} hoặc khi shop hoàn đủ điểm.</p>}
        <Checkout cart={cart} token={token} disabled={loading||busy||!!error||!!restrictionReset} onBusy={setPlacing} onPlaced={onPlaced}/><p className="muted">Phí giao hàng cố định 30.000đ/đơn.</p>
      </>:<p className="cart-empty">Giỏ hàng đang trống. Hãy chọn một sản phẩm bạn thích.</p>}</>}
    </>}
    <button className="button plain" disabled={busy||placing} onClick={onClose}>Tiếp tục xem sản phẩm</button>
  </div></Modal>;
}
