import {createClient,isAuthSessionMissingError} from '@supabase/supabase-js';
import {createApp} from './app.js';
import {createPoolDatabase,createPreviewDatabase} from './database.js';
import {startOrderCompletion} from './order-completion.js';
import type {VerifyToken} from './types.js';

const AUTH_TIMEOUT_MS=5_000;
const rejectedTokenCodes=new Set(['bad_jwt','no_authorization','session_expired','user_not_found']);

const fetchAuth:typeof fetch=async(input,init)=>{
  const deadline=AbortSignal.timeout(AUTH_TIMEOUT_MS);
  const signal=init?.signal?AbortSignal.any([init.signal,deadline]):deadline;
  const response=await fetch(input,{...init,signal});
  if(response.status<500)return response;

  // Keep an upstream 5xx from being interpreted by the SDK as a token rejection.
  void response.body?.cancel().catch(()=>{});
  return new Response(null,{status:503});
};

export function getAppMode(requireExplicit=false){
  const mode=process.env.APP_MODE??(requireExplicit||process.env.NODE_ENV==='production'?undefined:'preview');
  if(mode!=='live' && mode!=='preview')throw new Error('APP_MODE must be live or preview');
  return mode;
}

// Probe the runtime's schema access without reading records or calling business functions.
const readinessQuery={
  query_timeout:5_000,
  text:`WITH required_functions(signature) AS (VALUES
    ('app.search_key(text)'),
    ('app.save_product_review(uuid,uuid,uuid,integer,text)'),
    ('app.customer_reputation(uuid,timestamptz)'),
    ('app.restore_reputation(uuid,uuid,uuid,text)'),
    ('app.set_customer_status(uuid,uuid,text)'),
    ('app.place_order(uuid,uuid,text,text,text,text,jsonb)'),
    ('app.transition_order(uuid,uuid,text,text,text)'),
    ('app.customer_cancel_order(uuid,uuid,text,text,text)'),
    ('app.review_order_cancellation(uuid,uuid,text,text,text)'),
    ('app.confirm_order_received(uuid,uuid)'),
    ('app.record_delivery_failure(uuid,uuid,uuid,text)'),
    ('app.receive_failed_delivery(uuid,uuid,text,jsonb,text)'),
    ('app.request_order_return(uuid,uuid,text,text)'),
    ('app.review_order_return(uuid,uuid,text,text)'),
    ('app.inspect_order_return(uuid,uuid,text,jsonb,boolean)'),
    ('app.confirm_order_refund(uuid,uuid,text)'),
    ('app.complete_due_orders()'),
    ('app.record_recommendation_view(uuid,uuid,text)'),
    ('app.personal_recommendations(uuid,boolean,integer,text,uuid[])')
  ), required_columns(table_name, privileges, columns) AS (VALUES
    ('app.products', ARRAY['INSERT','UPDATE'], ARRAY['category_id','sku','slug','name','description','price_vnd','stock_quantity','status','attributes']),
    ('app.inventory_movements', ARRAY['INSERT'], ARRAY['product_id','actor_id','kind','quantity_delta','reason']),
    ('app.cart_items', ARRAY['INSERT'], ARRAY['user_id','product_id','quantity']),
    ('app.cart_items', ARRAY['UPDATE'], ARRAY['quantity'])
  )
  SELECT (SELECT bool_and(has_function_privilege(signature, 'EXECUTE')) FROM required_functions)
  AND (SELECT bool_and(has_column_privilege(table_name, col, privilege))
       FROM required_columns
       CROSS JOIN LATERAL unnest(columns) AS c(col)
       CROSS JOIN LATERAL unnest(privileges) AS p(privilege))
  AND has_table_privilege('app.cart_items', 'DELETE')
  AND NOT EXISTS (
    SELECT * FROM app.profiles, app.categories, app.products, app.product_images,
      app.inventory_movements, app.cart_items, app.orders, app.order_items,
      app.order_status_history, app.order_cancellation_requests, app.order_delivery_events, app.order_return_requests, app.customer_reputation_events
    WHERE false
  ) AS ready`,
};

export async function createRuntime(devWebSocketOrigins?:string[]){
  const mode=getAppMode();
  if(mode==='preview'){
    const database=await createPreviewDatabase();
    return {app:createApp({db:database.adapter,verifyToken:async()=>null,authEnabled:false,mode,origins:[process.env.CLIENT_ORIGIN??'http://localhost:3000'],devWebSocketOrigins}),close:database.close};
  }
  const {DATABASE_URL,SUPABASE_URL,SUPABASE_PUBLISHABLE_KEY}=process.env;
  const onRender=process.env.RENDER==='true';
  const CLIENT_ORIGIN=process.env.CLIENT_ORIGIN??(onRender?process.env.RENDER_EXTERNAL_URL:undefined);
  if(!DATABASE_URL||!SUPABASE_URL||!SUPABASE_PUBLISHABLE_KEY?.trim()||!CLIENT_ORIGIN)throw new Error('Live mode requires DATABASE_URL, SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY and CLIENT_ORIGIN.');
  const completionMode=process.env.ORDER_COMPLETION_MODE??'worker';
  if(completionMode!=='worker'&&completionMode!=='cron')throw new Error('ORDER_COMPLETION_MODE must be worker or cron.');
  if(!URL.canParse(DATABASE_URL))throw new Error('DATABASE_URL must be a valid PostgreSQL URL.');
  const authUrl=URL.parse(SUPABASE_URL);
  if(authUrl?.protocol!=='https:'||authUrl.username||authUrl.password||authUrl.search||authUrl.hash){
    throw new Error('SUPABASE_URL must be a valid HTTPS URL.');
  }
  const origins=CLIENT_ORIGIN.split(',').map(value=>{
    const origin=URL.parse(value.trim());
    if(!origin||!['https:','http:'].includes(origin.protocol)||origin.username||origin.password||
      origin.pathname!=='/'||origin.search||origin.hash)throw new Error('CLIENT_ORIGIN must list explicit HTTP(S) origins.');
    return origin.origin;
  });
  const authBase=authUrl.href.replace(/\/$/,'');
  const authKey=SUPABASE_PUBLISHABLE_KEY.trim();
  const auth=createClient(authBase,authKey,{
    auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
    global:{fetch:fetchAuth},
  });
  const verifyToken:VerifyToken=async(token)=>{
    const {data,error}=await auth.auth.getUser(token);
    if(error?.status===401||isAuthSessionMissingError(error)||(error?.code&&rejectedTokenCodes.has(error.code))){
      return null;
    }
    if(error||!data.user?.id)throw new Error('Supabase Auth verification unavailable');
    return {id:data.user.id};
  };
  const database=createPoolDatabase(DATABASE_URL);
  const checkReadiness=async()=>{
    await Promise.all([
      database.pool.query<{ready:boolean}>(readinessQuery).then(({rows})=>{
        if(rows[0]?.ready!==true)throw new Error('Database not ready');
      }),
      fetch(authBase+'/auth/v1/health',{
        headers:{apikey:authKey},signal:AbortSignal.timeout(AUTH_TIMEOUT_MS),redirect:'error',
      }).then(async response=>{
        if(!response.ok){
          await response.body?.cancel();
          throw new Error('Auth not ready');
        }
        const health=await response.json() as {name?:unknown;version?:unknown}|null;
        if(health?.name!=='GoTrue'||typeof health.version!=='string'||!health.version){
          throw new Error('Unexpected Auth health response');
        }
      }),
    ]);
  };
  const stopCompletion=completionMode==='worker'?startOrderCompletion(database.adapter):undefined;
  const catalogueDemoEnabled=(process.env.CATALOGUE_DEMO??String(onRender))==='true';
  const app=createApp({db:database.adapter,verifyToken,authEnabled:true,mode,origins,checkReadiness,devWebSocketOrigins,authOrigin:authUrl.origin,catalogueDemoEnabled});
  if(onRender)app.set('trust proxy',1);
  return {app,close:async()=>{await stopCompletion?.();await database.close();}};
}
