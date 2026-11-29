import {useEffect,useRef,useState} from 'react';
import {ArrowDown,ArrowRight,ArrowUpRight,Check,ChevronDown,ChevronLeft,ChevronRight,Headphones,Keyboard,LayoutGrid,LoaderCircle,Menu,Mouse,Search,ShoppingBag,SlidersHorizontal,Sparkles,Usb,UserRound,Video,X} from 'lucide-react';
import type {Category,Product,ProductKind} from '../shared/catalogue';
import {getCategories,getProducts,getProduct,preview} from './api';
import {ProductArt,DeskScene} from './components/ProductArt';
import Modal from './components/Modal';
import Account,{useAccount} from './components/Account';
import {AdminCustomers,CustomerReputation} from './components/Customers';
import AdminProducts from './components/AdminProducts';
import Cart,{AddToCart} from './components/Cart';
import {ProductReviews} from './components/Reviews';
import Orders from './components/Orders';
import Recommendations from './components/Recommendations';
import {recordView,snapshotKey} from './recommendations';

const icons={keyboard:Keyboard,mouse:Mouse,audio:Headphones,webcam:Video,hub:Usb};
const money=(n:number)=>new Intl.NumberFormat('vi-VN',{style:'currency',currency:'VND',maximumFractionDigits:0}).format(n);
const summarySpecKeys:Record<ProductKind,string[]>={keyboard:['Kết nối','Bố cục'],mouse:['Kết nối','Thiết kế'],audio:['Kiểu dáng','Kết nối'],webcam:['Độ phân giải','Kết nối'],hub:['Đầu vào','Cổng mở rộng']};
const priceOptions=[{label:'Tất cả khoảng giá',value:''},{label:'Dưới 500.000₫',value:'low'},{label:'500.000₫ – 1.000.000₫',value:'mid'},{label:'Trên 1.000.000₫',value:'high'}];

export default function App(){
  const initial=new URLSearchParams(window.location.search);
  const [categories,setCategories]=useState<Category[]>([]),[products,setProducts]=useState<Product[]>([]),[total,setTotal]=useState(0);
  const [category,setCategory]=useState(initial.get('category')??''),[search,setSearch]=useState(initial.get('q')??''),[q,setQ]=useState(search);
  const [price,setPrice]=useState(''),[inStock,setInStock]=useState(false),[sortOverride,setSortOverride]=useState(''),[page,setPage]=useState(1);
  const [loading,setLoading]=useState(true),[error,setError]=useState(''),[retry,setRetry]=useState(0),[filtersOpen,setFiltersOpen]=useState(false);
  const [showDemo,setShowDemo]=useState(true),[demoAvailable,setDemoAvailable]=useState(false),[showingDemo,setShowingDemo]=useState(false);
  const [selected,setSelected]=useState<Product|null>(null),[detailError,setDetailError]=useState(''),[accountOpen,setAccountOpen]=useState(false);
  const [adminOpen,setAdminOpen]=useState(false),[cartOpen,setCartOpen]=useState(false);
  const [customersOpen,setCustomersOpen]=useState(false),[reputationOpen,setReputationOpen]=useState(false);
  const [ordersOpen,setOrdersOpen]=useState<false|'mine'|'admin'>(false),[orderId,setOrderId]=useState<string>();
  const account=useAccount(), catalogueRef=useRef<HTMLElement>(null),searchRef=useRef<HTMLInputElement>(null);
  const viewedProduct=useRef<Product|null>(null);
  const pendingViews=useRef<Promise<unknown>[]>([]);
  const initialRecommendations=useRef<Promise<void>|null>(null);
  const previousAccount=useRef<string|undefined>(undefined);
  const accountId=account.session?.user.id;
  const categoryName=categories.find(c=>c.slug===category)?.name;
  const hasQuery=!!q.trim();
  const sort=!hasQuery&&sortOverride==='relevance'?'newest':sortOverride||(hasQuery?'relevance':'newest');
  const activeFilters=!!category||!!q||!!price||inStock;
  useEffect(()=>{const timer=window.setTimeout(()=>{setQ(search);setPage(1);},250);return()=>window.clearTimeout(timer);},[search]);
  useEffect(()=>{const controller=new AbortController();getCategories(controller.signal).then(setCategories).catch(e=>{if(e.name!=='AbortError')setError(e.message);});return()=>controller.abort();},[retry]);
  useEffect(()=>{
    const controller=new AbortController();setLoading(true);setError('');
    const minPrice=price==='mid'?500000:price==='high'?1000001:undefined,maxPrice=price==='low'?499999:price==='mid'?1000000:undefined;
    getProducts({category,q,sort,inStock,minPrice,maxPrice,page,limit:12,demo:showDemo},controller.signal)
      .then(r=>{if(!controller.signal.aborted){
        setProducts(r.items);
        setTotal(r.total);
        setDemoAvailable(r.demoAvailable===true);
        setShowingDemo(r.demo===true);
      }}).catch(e=>{if(e.name!=='AbortError')setError(e.message);}).finally(()=>{if(!controller.signal.aborted)setLoading(false);});
    return()=>controller.abort();
  },[category,q,price,inStock,sort,page,retry,showDemo]);
  useEffect(()=>{
    const slug=new URLSearchParams(window.location.search).get('product');
    if(!slug)return;
    const controller=new AbortController();
    const stillOpening=()=>!controller.signal.aborted&&new URLSearchParams(window.location.search).get('product')===slug;
    getProduct(slug,controller.signal).then(product=>{if(stillOpening())setSelected(product);})
      .catch(error=>{if(stillOpening())setDetailError(error.message);});
    return()=>controller.abort();
  },[]);
  useEffect(()=>{
    if(!account.authReady||preview||viewedProduct.current===selected)return;
    if(selected&&account.session&&!account.profile)return;
    viewedProduct.current=selected;
    if(!selected)return;
    const token=account.session?.access_token;
    // A direct product link starts the tab snapshot before it contributes a new view.
    const baseline=token?initialRecommendations.current:null;
    const saved=(baseline??Promise.resolve()).then(()=>recordView(selected.slug,token)).catch(()=>undefined);
    pendingViews.current.push(saved);
    void saved.finally(()=>{pendingViews.current=pendingViews.current.filter(view=>view!==saved);});
  },[selected,account.authReady,account.session,account.profile]);
  useEffect(()=>{
    if(previousAccount.current&&previousAccount.current!==accountId){
      try{sessionStorage.removeItem(snapshotKey(previousAccount.current));}catch{/* Storage can be disabled. */}
      setCartOpen(false);
      setOrdersOpen(false);
      setCustomersOpen(false);
      setReputationOpen(false);
    }
    previousAccount.current=accountId;
  },[accountId]);
  function scrollCatalogue(){catalogueRef.current?.scrollIntoView({behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth',block:'start'});}
  function chooseCategory(value:string){setCategory(value);setPage(1);setFiltersOpen(false);scrollCatalogue();}
  function reset(){setCategory('');setSearch('');setQ('');setPrice('');setInStock(false);setSortOverride('');setPage(1);}
  function selectProduct(product:Product){setSelected(product);const url=new URL(window.location.href);url.searchParams.set('product',product.slug);window.history.replaceState({},'',url);}
  function closeProduct(){setSelected(null);const url=new URL(window.location.href);url.searchParams.delete('product');window.history.replaceState({},'',url);}
  function changePage(value:number){setPage(value);scrollCatalogue();}
  const filters=<>
    <div className="filter-title"><span>Bộ lọc</span>{activeFilters&&<button onClick={reset}>Đặt lại</button>}</div>
    <div className="filter-group"><h3>Danh mục</h3><button className={'category-row '+(!category?'selected':'')} onClick={()=>chooseCategory('')}><span><LayoutGrid size={17}/> Tất cả sản phẩm</span><small>{categories.reduce((a,c)=>a+(c.count??0),0)}</small></button>
      {categories.map(c=>{const Icon=icons[c.slug];return <button key={c.id} className={'category-row '+(category===c.slug?'selected':'')} onClick={()=>chooseCategory(c.slug)}><span><Icon size={17}/>{c.name}</span><small>{c.count}</small></button>;})}</div>
    <div className="filter-group"><h3>Khoảng giá</h3>{priceOptions.map(p=><label key={p.value} className="radio-row"><input type="radio" name="price" checked={price===p.value} onChange={()=>{setPrice(p.value);setPage(1);}}/><span>{p.label}</span></label>)}</div>
    <div className="filter-group"><label className="checkbox-row"><input type="checkbox" checked={inStock} onChange={e=>{setInStock(e.target.checked);setPage(1);}}/><span>Chỉ hiện sản phẩm còn hàng</span></label></div>
    <div className="sidebar-note"><Sparkles size={20}/><strong>Góc nhỏ, chất riêng.</strong><p>Chọn một món đồ khiến bạn muốn ngồi vào bàn mỗi ngày.</p></div>
  </>;
  return <>
    <a href="#catalogue" className="skip-link">Đến danh sách sản phẩm</a>
    <div className="topbar"><div className="container"><span><span className="tiny-dot"/> {preview?'Bản xem thử · Sản phẩm và giá là dữ liệu mẫu':'Phụ kiện cho góc làm việc của bạn'}</span><span className="topbar-right">Một góc nhỏ, nhiều cảm hứng <ArrowUpRight size={13}/></span></div></div>
    <header className="header"><div className={'container header-inner'+(account.session?' header-signed-in':'')}>
      <a href="/" className="brand" aria-label="Góc Máy - Trang chủ"><span className="brand-mark">g<span>m</span></span><span>góc máy<span className="brand-dot">.</span></span></a>
      <nav className="desktop-nav" aria-label="Điều hướng chính"><button onClick={()=>chooseCategory('')} className={!category?'nav-active':''}>Khám phá</button><button onClick={()=>chooseCategory('keyboard')}>Bàn phím</button><button onClick={()=>chooseCategory('mouse')}>Chuột</button><button onClick={()=>chooseCategory('audio')}>Tai nghe</button></nav>
      <div className="header-actions">
        {account.session&&<button className="account-button" onClick={()=>{setOrderId(undefined);setOrdersOpen('mine');}}>Đơn của tôi</button>}
        {account.profile?.role==='admin'&&<button className="account-button" onClick={()=>{setOrderId(undefined);setOrdersOpen('admin');}}>Quản lý đơn</button>}
        {account.session&&<button className="account-button cart-trigger" aria-label="Giỏ hàng" onClick={()=>setCartOpen(true)}><ShoppingBag size={20}/><span>Giỏ hàng</span></button>}
        <button className="icon-button search-trigger" aria-label="Tìm sản phẩm" onClick={()=>{scrollCatalogue();searchRef.current?.focus({preventScroll:true});}}><Search size={21}/></button>
        <span className="header-divider"/>
        <button className="account-button" aria-label={account.profile?.display_name?`Tài khoản ${account.profile.display_name}`:'Tài khoản'} onClick={()=>setAccountOpen(true)}><UserRound size={19}/><span>{account.profile?.display_name??'Tài khoản'}</span></button>
      </div>
    </div></header>
    <main>
      <section className="container hero">
        <div className="hero-copy"><div className="hero-kicker"><span className="small-line"/> WORKSPACE ESSENTIALS</div><h1>Góc làm việc.<br/><span>Đúng chất bạn.</span></h1><p>Những món phụ kiện nhỏ, cho một ngày đầy cảm hứng.<br className="desktop-break"/> Khám phá điều phù hợp với cách bạn làm việc.</p><button className="button primary hero-cta" onClick={scrollCatalogue}>Khám phá sản phẩm <ArrowUpRight size={19}/></button><div className="hero-foot"><span className="mini-key"><Keyboard size={16}/></span><span>Tối giản trong thiết kế. Trọn vẹn trong trải nghiệm.</span></div></div>
        <div className="hero-visual"><div className="hero-orbit"/><span className="hero-visual-label">THE EVERYDAY COLLECTION</span><DeskScene className="desk-scene"/><div className="hero-card"><span className="hero-card-dot"/><div><strong>Make room for inspiration.</strong><small>Một góc dành riêng cho bạn.</small></div></div><span className="hero-index">01 / GÓC MÁY</span></div>
      </section>
      <section className="container category-strip" aria-label="Khám phá danh mục">{categories.map(c=>{const Icon=icons[c.slug];return <button className={'category-tile '+(category===c.slug?'active':'')} onClick={()=>chooseCategory(c.slug)} key={c.id}><span className="category-icon"><Icon size={24} strokeWidth={1.5}/></span><span>{c.name}<small>{c.count} sản phẩm</small></span><ArrowUpRight className="category-arrow" size={17}/></button>;})}</section>
      {account.session&&account.profile?.role==='customer'&&
        <Recommendations key={account.profile.id} accountId={account.profile.id} token={account.session.access_token}
          visible={!activeFilters&&!search.trim()&&sort==='newest'&&page===1} revision={retry}
          pendingViews={()=>Promise.all(pendingViews.current)} onInitialLoad={task=>{initialRecommendations.current=task;}}
          onSelect={selectProduct} formatPrice={money}/>}
      <section className="container catalogue" id="catalogue" ref={catalogueRef}>
        <div className="section-heading"><div><p className="eyebrow">TÌM MÓN ĐỒ CỦA BẠN</p><h2>{categoryName??'Khám phá sản phẩm'}<span>.</span></h2></div><p>Phù hợp với góc bàn. Hợp với chính bạn.</p></div>
        <div className="catalogue-layout"><aside className="sidebar">{filters}</aside><div className="results">
          <div className="toolbar"><div className="search-box"><Search size={19}/><input ref={searchRef} aria-label="Tìm kiếm sản phẩm" placeholder="Tìm bàn phím, chuột, tai nghe…" value={search} onChange={e=>setSearch(e.target.value)}/>{search&&<button className="icon-button" onClick={()=>setSearch('')} aria-label="Xóa tìm kiếm"><X size={16}/></button>}</div><button className="mobile-filter icon-button" onClick={()=>setFiltersOpen(true)} aria-label="Mở bộ lọc"><SlidersHorizontal size={21}/></button><label className="sort-box"><span>Sắp xếp:</span><select aria-label="Sắp xếp sản phẩm" value={sort} onChange={e=>{setSortOverride(e.target.value);setPage(1);}}>{hasQuery&&<option value="relevance">Phù hợp nhất</option>}<option value="newest">Mới nhất</option><option value="best_selling">Bán chạy</option><option value="price_asc">Giá tăng dần</option><option value="price_desc">Giá giảm dần</option><option value="name">Tên A–Z</option></select><ChevronDown size={14}/></label></div>
          <div className="result-meta"><span aria-live="polite">{loading?'Đang tìm sản phẩm…':`${total} sản phẩm${q?` cho “${q}”`:''}`}</span>{activeFilters&&<button onClick={reset}>Xóa bộ lọc <X size={13}/></button>}<span className="view-hint"><LayoutGrid size={15}/> Đánh giá và lượt bán trong 30 ngày</span></div>
          {demoAvailable&&<label className="catalogue-demo-toggle">
            <input type="checkbox" checked={showDemo} onChange={e=>{setShowDemo(e.target.checked);setPage(1);}}/>
            Xem dữ liệu mẫu
          </label>}
          {error?<div className="empty-state" role="alert"><h3>Chưa tải được sản phẩm.</h3><p>{error}</p><button className="button primary" onClick={()=>setRetry(n=>n+1)}>Thử lại</button></div>:loading?<div className="product-grid" aria-label="Đang tải">{Array.from({length:6},(_,i)=><div className="skeleton" key={i}><div/><span/><span/></div>)}</div>:products.length?<>
          <div className="product-grid">{products.map(p=><article className="product-card" key={p.id}>
            <button className="product-art" onClick={()=>selectProduct(p)} aria-label={'Xem '+p.name}><span className={'product-badge '+(p.stockQuantity===0?'out':'')}>{p.stockQuantity===0?'Tạm hết hàng':p.specs['Kết nối']?.includes('Bluetooth')?'Không dây':p.categorySlug==='hub'?'USB-C':'Góc Máy collection'}</span><ProductArt kind={p.categorySlug} color={p.color}/><span className="product-peek">Khám phá <ArrowUpRight size={16}/></span></button>
            <div className="product-info"><p className="product-category">{categories.find(c=>c.id===p.categoryId)?.name} <span className="color-dot" style={{background:p.color}} title="Màu minh họa"/></p><h3><button onClick={()=>selectProduct(p)}>{p.name}</button></h3><p className="product-subtitle">{summarySpecKeys[p.categorySlug].map(key=>p.specs[key]).filter(Boolean).join(' · ')}</p><div className="product-activity">
              <span>{p.recentActivity?.averageStars!=null?<><span className="product-star" aria-hidden="true">★ </span>{p.recentActivity.averageStars.toLocaleString('vi-VN',{minimumFractionDigits:1})}/5 ({p.recentActivity.reviewCount.toLocaleString('vi-VN')} đánh giá{showingDemo?' mẫu':''})</>:showingDemo?'Chưa có đánh giá mẫu':'Chưa có đánh giá 30 ngày'}</span>
              <span>Đã bán {(p.recentActivity?.unitsSold??0).toLocaleString('vi-VN')} trong 30 ngày{showingDemo?' (mẫu)':''}</span>
            </div><div className="product-bottom"><strong>{money(p.priceVnd)}</strong><button className="product-detail-button" onClick={()=>selectProduct(p)} aria-label={'Chi tiết '+p.name}><ArrowUpRight size={19}/></button></div></div>
          </article>)}</div>
          <div className="pagination"><span>Hiển thị {(page-1)*12+1}–{Math.min(page*12,total)} trên {total} sản phẩm</span><div><button disabled={page===1} className="page-button" onClick={()=>changePage(page-1)} aria-label="Trang trước"><ChevronLeft size={17}/></button>{Array.from({length:Math.ceil(total/12)},(_,i)=><button className={'page-button '+(page===i+1?'current':'')} onClick={()=>changePage(i+1)} key={i} aria-label={'Trang '+(i+1)} aria-current={page===i+1?'page':undefined}>{i+1}</button>)}<button disabled={page>=Math.ceil(total/12)} className="page-button" onClick={()=>changePage(page+1)} aria-label="Trang tiếp"><ChevronRight size={17}/></button></div></div>
          </>:<div className="empty-state"><Search size={34}/><h3>Chưa tìm thấy món đồ này.</h3><p>Thử một từ khóa khác hoặc mở rộng bộ lọc nhé.</p><button className="button primary" onClick={reset}>Xem tất cả sản phẩm</button></div>}
        </div></div>
      </section>
      <section className="container closing-card"><div><p className="eyebrow">LÀM VIỆC THEO CÁCH CỦA BẠN</p><h2>Mỗi góc bàn, một câu chuyện.</h2><p>Bắt đầu bằng một món phụ kiện bạn yêu thích.</p></div><button className="button secondary" onClick={()=>{reset();scrollCatalogue();}}>Tìm cảm hứng <ArrowUpRight size={18}/></button></section>
    </main>
    <footer className="footer container"><a href="/" className="brand footer-brand">góc máy<span className="brand-dot">.</span></a><p>Một góc nhỏ, nhiều cảm hứng.</p><span>{preview?'Đề tài thương mại điện tử · Bản xem thử':'Phụ kiện cho góc làm việc của bạn'}</span><button onClick={()=>window.scrollTo({top:0,behavior:'smooth'})}>Lên đầu trang <ArrowUpRight size={15}/></button></footer>
    {selected&&<Modal title={selected.name} onClose={closeProduct} wide><div className="detail-layout"><div className="detail-art"><ProductArt kind={selected.categorySlug} color={selected.color}/><span>{preview?'Ảnh minh họa sản phẩm':'Góc Máy collection'}</span></div><div className="detail-copy"><p className="eyebrow">{categories.find(c=>c.id===selected.categoryId)?.name??'GÓC MÁY'}</p><h2>{selected.name}</h2><p className="detail-price">{money(selected.priceVnd)}</p><span className={'stock-label '+(selected.stockQuantity?'':'empty')}><span/>{selected.stockQuantity?`Còn ${selected.stockQuantity} sản phẩm`:'Tạm hết hàng'}</span><p className="muted detail-description">{selected.description}</p><dl>{Object.entries(selected.specs).map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>{!preview&&<AddToCart key={selected.id+':'+(account.session?.user.id??'guest')} productId={selected.id} stock={selected.stockQuantity} token={account.session?.access_token} onLogin={()=>{closeProduct();setAccountOpen(true);}} onOpenCart={()=>{closeProduct();setCartOpen(true);}}/>}<button className="button secondary full" onClick={()=>{chooseCategory(selected.categorySlug);closeProduct();}}>Khám phá cùng danh mục <ArrowRight size={18}/></button><small className="sku">Mã sản phẩm: {selected.sku}</small></div></div>{!preview&&<ProductReviews key={selected.id+":"+showDemo} slug={selected.slug} demo={showDemo}/>}</Modal>}
    {cartOpen&&account.session&&<Cart key={account.session.user.id} token={account.session.access_token} onClose={()=>setCartOpen(false)} onPlaced={id=>{setCartOpen(false);setOrderId(id);setOrdersOpen('mine');setRetry(n=>n+1);}} onLogin={()=>{setCartOpen(false);setAccountOpen(true);}}/>}
    {ordersOpen&&account.session&&(ordersOpen==='mine'||account.profile?.role==='admin')&&<Orders key={account.session.user.id+ordersOpen} token={account.session.access_token} admin={ordersOpen==='admin'} customer={account.profile?.role==='customer'} initialId={orderId} onClose={()=>{setOrdersOpen(false);setRetry(n=>n+1);}}/>}
    {accountOpen&&<Account onClose={()=>setAccountOpen(false)} session={account.session} profile={account.profile} profileError={account.error} onAdmin={()=>{setAccountOpen(false);setAdminOpen(true);}} onCustomers={()=>{setAccountOpen(false);setCustomersOpen(true);}} onReputation={()=>{setAccountOpen(false);setReputationOpen(true);}}/>}
    {customersOpen&&account.session&&account.profile?.role==='admin'&&<AdminCustomers token={account.session.access_token} onClose={()=>setCustomersOpen(false)}/>}
    {reputationOpen&&account.session&&account.profile?.role==='customer'&&<CustomerReputation token={account.session.access_token} onClose={()=>setReputationOpen(false)}/>}
    {adminOpen&&account.session&&account.profile?.role==='admin'&&<AdminProducts token={account.session.access_token} onClose={()=>{setAdminOpen(false);setSelected(null);setRetry(n=>n+1);}}/>}
    {filtersOpen&&<Modal title="Bộ lọc sản phẩm" onClose={()=>setFiltersOpen(false)}><div className="mobile-filters">{filters}<button className="button primary full" onClick={()=>setFiltersOpen(false)}>Xem kết quả <ArrowRight size={17}/></button></div></Modal>}
    {detailError&&<Modal title="Không tìm thấy sản phẩm" onClose={()=>setDetailError('')}><h2>Không tìm thấy sản phẩm.</h2><p>{detailError}</p><button className="button primary" onClick={()=>setDetailError('')}>Tiếp tục khám phá</button></Modal>}
  </>;
}
