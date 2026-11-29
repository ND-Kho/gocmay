import {categories,sampleProducts,selectSampleProducts,type Product,type Category,type ProductQuery} from '../shared/catalogue';
import {createClient} from '@supabase/supabase-js';

const dataMode=import.meta.env.VITE_DATA_MODE??(import.meta.env.DEV?'preview':undefined);
if(dataMode!=='preview'&&dataMode!=='live')throw new Error('Chế độ dữ liệu của ứng dụng chưa được cấu hình.');
export const preview=dataMode==='preview';
const url=import.meta.env.VITE_SUPABASE_URL?.trim();
const key=import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim();
if(!preview&&(!url||!key))throw new Error('Cấu hình đăng nhập live chưa đầy đủ.');
const fetchSupabase:typeof fetch=async(input,init)=>{
  const response=await fetch(input,init);
  if(response.status<500||response.status===503)return response;
  // Treat uncommon upstream 5xx as retryable during Auth session refresh.
  void response.body?.cancel().catch(()=>{});
  return new Response(null,{status:503});
};
export const supabase=preview?null:createClient(url,key,{global:{fetch:fetchSupabase}});
export const apiBase=(import.meta.env.VITE_API_BASE_URL??'').replace(/\/$/,'');
export class ApiError extends Error {
  constructor(message:string,public code:string,public status:number){super(message);}
}
export async function request<T>(path:string,token?:string,signal?:AbortSignal,write?:{method:'POST'|'PUT'|'DELETE';body:unknown}):Promise<T>{
  const response=await fetch(apiBase+'/api'+path,{signal,method:write?.method??'GET',cache:'no-store',headers:{...(token?{Authorization:`Bearer ${token}`} : {}),...(write?{'Content-Type':'application/json'}:{})},...(write?{body:JSON.stringify(write.body)}:{})});
  if(!response.ok){
    const data=await response.json().catch(()=>null);
    const message=response.status===503?'Dịch vụ tạm thời không khả dụng. Vui lòng thử lại.':'Không thể tải dữ liệu. Vui lòng thử lại.';
    throw new ApiError(data?.error?.message??message,data?.error?.code??'UNKNOWN',response.status);
  }
  return response.json() as Promise<T>;
}
export async function getCategories(signal?:AbortSignal):Promise<Category[]>{
  if(preview&&!import.meta.env.DEV)return categories.map(c=>({...c,count:sampleProducts.filter(p=>p.categoryId===c.id).length}));
  return (await request<{items:Category[]}>('/categories',undefined,signal)).items;
}
export async function getProducts(query:ProductQuery,signal?:AbortSignal):Promise<{items:Product[];total:number;page:number;limit:number;demo?:boolean;demoAvailable?:boolean}>{
  if(preview&&!import.meta.env.DEV)return selectSampleProducts(query);
  const params=new URLSearchParams();
  Object.entries(query).forEach(([key,value])=>{if(value!==undefined&&value!=='')params.set(key,String(value));});
  return request('/products?'+params,undefined,signal);
}
export async function getProduct(slug:string,signal?:AbortSignal):Promise<Product>{
  if(preview&&!import.meta.env.DEV){const p=sampleProducts.find(p=>p.slug===slug);if(!p)throw new Error('Không tìm thấy sản phẩm.');return p;}
  return (await request<{item:Product}>('/products/'+encodeURIComponent(slug),undefined,signal)).item;
}
export type Profile={id:string;display_name:string;role:'customer'|'admin';status:'active'|'blocked'};
