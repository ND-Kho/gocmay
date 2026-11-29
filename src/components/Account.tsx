import {useEffect,useState,type FormEvent} from 'react';
import {isAuthRetryableFetchError,type AuthError,type Session} from '@supabase/supabase-js';
import {ArrowRight,LogOut,ShieldCheck,UserRound,LoaderCircle} from 'lucide-react';
import Modal from './Modal';
import {supabase,preview,request,ApiError,type Profile} from '../api';

const authErrorMessage=(error:AuthError,fallback:string)=>
  isAuthRetryableFetchError(error)||(error.status??0)>=500
    ?'Dịch vụ đăng nhập tạm thời không khả dụng. Vui lòng thử lại.'
    :fallback;

export function useAccount(){
  const [session,setSession]=useState<Session|null>(null);
  const [authReady,setAuthReady]=useState(!supabase);
  const [profile,setProfile]=useState<Profile|null>(null),[error,setError]=useState('');
  useEffect(()=>{
    if(!supabase)return;
    // INITIAL_SESSION loads the stored session. Avoid a separate getSession result
    // racing with a newer sign-in/sign-out event.
    const {data}=supabase.auth.onAuthStateChange((_event,current)=>{setSession(current);setAuthReady(true);});
    return()=>data.subscription.unsubscribe();
  },[]);
  useEffect(()=>{
    setError('');
    if(!session){setProfile(null);return;}
    const userId=session.user.id;
    // Supabase can emit SIGNED_IN again on tab focus. Keep this account's
    // verified profile while revalidating so mounted forms retain their drafts.
    setProfile(previous=>previous?.id===userId?previous:null);
    const controller=new AbortController();
    request<{profile:Profile}>('/me',session.access_token,controller.signal)
      .then(result=>{
        if(controller.signal.aborted)return;
        setProfile(result.profile.id===userId?result.profile:null);
      })
      .catch(e=>{
        if(controller.signal.aborted)return;
        setError(e instanceof Error?e.message:'Không thể kiểm tra tài khoản.');
        // An actual authentication/authorization failure revokes the local UI.
        // Temporary network errors retain the draft; API permissions still apply.
        if(e instanceof ApiError&&(e.status===401||e.status===403))setProfile(null);
      });
    return()=>controller.abort();
  },[session]);
  // Never render a previous account's profile during the effect transition.
  return {session,profile:session&&profile?.id===session.user.id?profile:null,error,authReady};
}
export default function Account({onClose,session,profile,profileError,onAdmin,onCustomers,onReputation}:{onClose:()=>void;session:Session|null;profile:Profile|null;profileError:string;onAdmin:()=>void;onCustomers:()=>void;onReputation:()=>void}){
  const [mode,setMode]=useState<'login'|'signup'>('login'),[email,setEmail]=useState(''),[password,setPassword]=useState(''),[name,setName]=useState('');
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[admin,setAdmin]=useState<Record<string,number>|null>(null);
  async function submit(e:FormEvent){
    e.preventDefault();if(!supabase||busy)return;setBusy(true);setError('');setNotice('');
    try{
      if(mode==='login'){const {error}=await supabase.auth.signInWithPassword({email:email.trim(),password});if(error)throw new Error(authErrorMessage(error,'Email hoặc mật khẩu chưa đúng. Vui lòng kiểm tra lại.'));}
      else{const {error,data}=await supabase.auth.signUp({email:email.trim(),password,options:{data:{display_name:name.trim()},emailRedirectTo:window.location.origin}});if(error)throw new Error(authErrorMessage(error,'Chưa thể tạo tài khoản. Vui lòng kiểm tra thông tin hoặc thử lại sau.'));if(!data.session)setNotice('Hãy kiểm tra email để xác nhận tài khoản, sau đó quay lại đăng nhập.');}
    }catch(e){setError(e instanceof Error?e.message:'Đăng nhập chưa thành công.');}finally{setBusy(false);}
  }
  async function loadAdmin(){if(!session)return;setError('');try{const r=await request<{summary:Record<string,number>}>('/admin/summary',session.access_token);setAdmin(r.summary);}catch(e){setError((e as Error).message);}}
  return <Modal title="Tài khoản của bạn" onClose={onClose}>
    <div className="account-icon"><UserRound size={27}/></div>
    {preview||!supabase?<><p className="eyebrow">HẸN BẠN SỚM</p><h2>Một góc riêng<br/>dành cho bạn.</h2><p className="muted">Tài khoản đang được thiết lập. Trong bản xem thử này, bạn có thể tìm kiếm, lọc và khám phá sản phẩm.</p><button className="button primary full" onClick={onClose}>Tiếp tục khám phá <ArrowRight size={18}/></button></>:session?<>
      <p className="eyebrow">TÀI KHOẢN</p><h2>Chào {profile?.display_name??'bạn'}.</h2>
      <p className="muted">{session.user.email}</p>{!profile&&!profileError&&<p role="status">Đang kiểm tra tài khoản…</p>}
      {profileError&&<p className="error" role="alert">{profileError}</p>}
      {profile?.role==='customer'&&<button className="button secondary full" onClick={onReputation}>Điểm uy tín</button>}
      {profile?.role==='admin'&&<button className="button secondary full" onClick={onCustomers}>Quản lý khách hàng</button>}
      {profile?.role==='admin'&&<button className="button primary full" onClick={onAdmin}><ShieldCheck size={19}/> Quản lý sản phẩm</button>}
      {profile?.role==='admin'&&<button className="button secondary full" onClick={loadAdmin}><ShieldCheck size={19}/> Tổng quan quản trị</button>}
      {admin&&<div className="admin-stats"><span><b>{admin.products}</b>Sản phẩm</span><span><b>{admin.categories}</b>Danh mục</span><span><b>{admin.customers}</b>Khách hàng</span></div>}
      {error&&<p className="error" role="alert">{error}</p>}
      <button className="button plain full" onClick={async()=>{await supabase?.auth.signOut();onClose();}}><LogOut size={17}/> Đăng xuất</button>
    </>:<>
      <p className="eyebrow">GÓC MÁY · TÀI KHOẢN</p><h2>{mode==='login'?'Chào bạn trở lại.':'Bắt đầu góc riêng.'}</h2>
      <p className="muted">{mode==='login'?'Đăng nhập để tiếp tục cùng Góc Máy.':'Tạo tài khoản để sẵn sàng khám phá nhiều hơn.'}</p>
      <form onSubmit={submit} className="account-form">
        {mode==='signup'&&<label>Tên hiển thị<input autoComplete="name" value={name} onChange={e=>setName(e.target.value)} minLength={1} maxLength={80} required/></label>}
        <label>Email<input type="email" autoComplete="email" value={email} onChange={e=>setEmail(e.target.value)} required/></label>
        <label>Mật khẩu<input type="password" autoComplete={mode==='login'?'current-password':'new-password'} value={password} onChange={e=>setPassword(e.target.value)} minLength={mode==='signup'?8:1} maxLength={128} required/></label>
        {mode==='signup'&&<small className="muted">Từ 8 ký tự trở lên.</small>}
        {error&&<p className="error" role="alert">{error}</p>}{notice&&<p className="success" role="status">{notice}</p>}
        <button disabled={busy} className="button primary full">{busy?<LoaderCircle className="spin" size={18}/>:mode==='login'?'Đăng nhập':'Tạo tài khoản'} <ArrowRight size={17}/></button>
      </form>
      <p className="account-switch">{mode==='login'?'Chưa có tài khoản?':'Đã có tài khoản?'} <button onClick={()=>{setMode(mode==='login'?'signup':'login');setError('');setNotice('');}}>{mode==='login'?'Đăng ký':'Đăng nhập'}</button></p>
    </>}
  </Modal>;
}
