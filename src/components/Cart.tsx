import {useEffect,useState,type FormEvent} from 'react';
import {Minus,Plus,ShoppingBag,Trash2} from 'lucide-react';
import type {Cart as CartData,CartItem} from '../../shared/cart';
import {request} from '../api';
import Modal from './Modal';
import {ProductArt} from './ProductArt';
import {useOrderRestriction} from './Customers';
import {Checkout} from './Orders';
import './cart.css';

const money=(amount:number)=>new Intl.NumberFormat('vi-VN',{style:'currency',currency:'VND',maximumFractionDigits:0}).format(amount);
const sum=(items:CartItem[])=>items.reduce((total,item)=>total+item.lineTotalVnd,0);

export function AddToCart({productId,stock,token,onLogin,onOpenCart}:{
  productId:string;stock:number;token?:string;onLogin:()=>void;onOpenCart:()=>void;
}){
  const [quantity,setQuantity]=useState('1');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [added,setAdded]=useState(false);
  async function add(event:FormEvent){
    event.preventDefault();
    if(busy)return;
    if(!token){onLogin();return;}
    setBusy(true);
    setError('');
    setAdded(false);
    try{
      await request('/cart/items',token,undefined,{method:'POST',body:{productId,quantity:Number(quantity)}});
      setAdded(true);
    }catch(error){setError((error as Error).message);}
    finally{setBusy(false);}
  }
  return <form className="add-cart-form" onSubmit={add}>
    <label>Số lượng<input type="number" min={1} max={Math.min(99,stock)||1} step={1} required value={quantity}
      disabled={busy||stock===0} onChange={event=>{setQuantity(event.target.value);setAdded(false);}}/></label>
    <button className="button primary" disabled={busy||stock===0}>
      <ShoppingBag size={18}/>{busy?'Đang thêm…':stock===0?'Hết hàng':token?'Thêm vào giỏ':'Đăng nhập để thêm'}
    </button>
    {added&&<div className="cart-added">
      <span role="status">Đã thêm vào giỏ</span>
      <button type="button" className="button secondary" onClick={onOpenCart}>Xem giỏ hàng</button>
    </div>}
    {error&&<p className="error" role="alert">{error}</p>}
  </form>;
}

function Row({item,selected,busy,toggle,update,remove}:{
  item:CartItem;selected:boolean;busy:boolean;
  toggle:()=>void;update:(quantity:number)=>void;remove:()=>void;
}){
  const max=Math.min(99,item.stockQuantity);
  return <article className="cart-row">
    <div className="cart-art"><ProductArt kind={item.categorySlug} color={item.color}/></div>
    <div className="cart-info">
      <h3>{item.name}</h3>
      <p>{money(item.unitPriceVnd)} / sản phẩm</p>
      {item.availability==='available'?<label className="cart-select">
        <input type="checkbox" checked={selected} disabled={busy} onChange={toggle} aria-label={'Chọn '+item.name}/>
        Chọn mua
      </label>:<p className="cart-warning">{
        item.availability==='inactive'?'Ngừng bán':max===0?'Hết hàng':'Chỉ còn '+max+' sản phẩm'
      } · Trong giỏ {item.quantity}</p>}
      <div className="cart-quantity">
        {item.availability!=='inactive'&&max>0&&(
          item.quantity>max
            ?<button className="button secondary" disabled={busy} onClick={()=>update(max)}>Giảm còn {max}</button>
            :<div className="cart-stepper" aria-label={'Số lượng '+item.name}>
              <button className="button secondary" aria-label={'Giảm số lượng '+item.name}
                disabled={busy||item.quantity<=1} onClick={()=>update(item.quantity-1)}><Minus size={16}/></button>
              <span aria-live="polite">{item.quantity}</span>
              <button className="button secondary" aria-label={'Tăng số lượng '+item.name}
                disabled={busy||item.quantity>=max} onClick={()=>update(item.quantity+1)}><Plus size={16}/></button>
            </div>
        )}
        <button className="button plain" disabled={busy} onClick={remove} aria-label={'Xóa '+item.name}><Trash2 size={16}/> Xóa</button>
      </div>
    </div>
    <strong className="cart-line-total">{money(item.lineTotalVnd)}</strong>
  </article>;
}

export default function Cart({token,onClose,onLogin,onPlaced}:{
  token?:string;onClose:()=>void;onLogin:()=>void;onPlaced:(id:string)=>void;
}){
  const [cart,setCart]=useState<CartData|null>(null);
  const [selected,setSelected]=useState<string[]>([]);
  const [checkout,setCheckout]=useState<CartItem[]|null>(null);
  const [reload,setReload]=useState(0);
  const [loading,setLoading]=useState(true);
  const [busy,setBusy]=useState(false);
  const [placing,setPlacing]=useState(false);
  const [feedback,setFeedback]=useState('');
  const [loadError,setLoadError]=useState('');
  const restrictionReset=useOrderRestriction(token,reload);
  const items=cart?.items??[];
  const available=items.filter(item=>item.availability==='available');
  const selection=available.filter(item=>selected.includes(item.id));
  const locked=busy||placing||loading;

  function applyCart(next:CartData){
    setCart(next);
    setSelected(previous=>previous.filter(id=>next.items.some(item=>item.id===id&&item.availability==='available')));
  }

  useEffect(()=>{
    if(!token){setCart(null);setLoading(false);return;}
    const controller=new AbortController();
    setLoading(true);
    setLoadError('');
    request<CartData>('/cart',token,controller.signal)
      .then(result=>{if(!controller.signal.aborted)applyCart(result);})
      .catch(error=>{if(!controller.signal.aborted)setLoadError(error.message);})
      .finally(()=>{if(!controller.signal.aborted)setLoading(false);});
    return()=>controller.abort();
  },[token,reload]);

  function refresh(message=''){
    setFeedback(message);
    setLoading(true);
    setReload(n=>n+1);
  }

  async function mutate(item:CartItem,quantity?:number){
    if(!token||locked||!cart)return;
    setBusy(true);
    setFeedback('');
    const before=cart;
    if(quantity!==undefined){
      const optimistic={...item,quantity,lineTotalVnd:item.unitPriceVnd*quantity,availability:'available' as const};
      setCart({...cart,items:items.map(row=>row.id===item.id?optimistic:row)});
    }
    try{
      await request('/cart/items/'+item.id,token,undefined,{method:quantity===undefined?'DELETE':'PUT',
        body:quantity===undefined?{version:item.version}:{version:item.version,quantity}});
      refresh();
    }catch(error){
      setCart(before);
      refresh((error as Error).message);
    }finally{setBusy(false);}
  }

  async function buy(){
    if(!token||locked||!selection.length||selection.length>100||restrictionReset||loadError)return;
    setBusy(true);
    setFeedback('');
    try{
      const fresh=await request<CartData>('/cart',token);
      applyCart(fresh);
      const current=fresh.items.filter(item=>item.availability==='available'&&selected.includes(item.id));
      const matches=current.length===selection.length&&current.every(item=>selection.some(old=>
        old.id===item.id&&old.version===item.version&&old.quantity===item.quantity&&old.unitPriceVnd===item.unitPriceVnd));
      if(matches)setCheckout(current);
      else setFeedback('Giỏ hàng vừa thay đổi. Kiểm tra lại món và tạm tính trước khi mua.');
    }catch(error){setFeedback((error as Error).message);}
    finally{setBusy(false);}
  }

  function returnToCart(message=''){
    setCheckout(null);
    refresh(message);
  }

  return <Modal wide title={checkout?'Đặt hàng COD':'Giỏ hàng'} onClose={()=>{if(!busy&&!placing)onClose();}}>
    <div className="cart-panel">
      {checkout&&token?<Checkout items={checkout} subtotal={sum(checkout)} token={token}
        disabled={!!restrictionReset} onBusy={setPlacing} onPlaced={onPlaced} onBack={()=>returnToCart()} onCartChanged={returnToCart}/>:<>
        <h2>Giỏ hàng của bạn</h2>
        {!token?<><p>Đăng nhập để lưu giỏ hàng theo tài khoản.</p><button className="button primary" onClick={onLogin}>Đăng nhập</button></>:<>
          {loading&&<p role="status">Đang cập nhật giỏ hàng…</p>}
          {loadError&&<p className="error" role="alert">{loadError}</p>}
          {feedback&&<p className="cart-warning" role="status">{feedback}</p>}
          {cart&&items.length>0&&<>
            {items.map(item=><Row key={item.id} item={item} selected={selected.includes(item.id)} busy={locked}
              toggle={()=>setSelected(previous=>previous.includes(item.id)?previous.filter(id=>id!==item.id):[...previous,item.id])}
              update={quantity=>void mutate(item,quantity)} remove={()=>void mutate(item)}/>)}
            <div className="cart-summary" aria-live="polite"><span>Tạm tính · {selection.length} món đã chọn</span><strong>{money(sum(selection))}</strong></div>
            {restrictionReset&&<p role="status" className="cart-warning">Điểm uy tín 0/10. Quyền đặt đơn tự mở lại ngày {restrictionReset} hoặc khi shop hoàn đủ điểm.</p>}
            {selection.length>100&&<p className="cart-warning">Mỗi đơn có thể mua tối đa 100 món khác nhau.</p>}
            {available.length>0&&<button className="button primary" disabled={locked||!selection.length||selection.length>100||!!loadError||!!restrictionReset}
              onClick={()=>void buy()}>Mua hàng</button>}
          </>}
          {cart&&!items.length&&<p className="cart-empty">Giỏ hàng đang trống.</p>}
          <button className="button plain" disabled={locked} onClick={()=>refresh()}>Tải lại giỏ hàng</button>
        </>}
        <button className="button plain" disabled={busy} onClick={onClose}>Tiếp tục xem sản phẩm</button>
      </>}
    </div>
  </Modal>;
}
