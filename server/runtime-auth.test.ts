import request from 'supertest';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {createRuntime,getAppMode} from './runtime.js';

const {query,probe,startCompletion}=vi.hoisted(()=>({
  query:vi.fn(),probe:vi.fn(),startCompletion:vi.fn(()=>async()=>{}),
}));

vi.mock('./database.js',()=>({
  createPoolDatabase:()=>({adapter:{query},pool:{query:probe},close:async()=>{}}),
  createPreviewDatabase:async()=>({adapter:{query},close:async()=>{}}),
}));
vi.mock('./order-completion.js',()=>({startOrderCompletion:startCompletion}));

const transport=vi.fn<typeof fetch>();
const token='test-access-token';
const authUrl='https://auth.goc-may.test';
const userId='10000000-0000-4000-8000-000000000001';
const profile={id:userId,display_name:'Khách thử nghiệm',role:'customer',status:'active'};
const authUser={id:userId,app_metadata:{role:'admin'}};
let runtime:Awaited<ReturnType<typeof createRuntime>>;

beforeEach(async()=>{
  vi.stubEnv('APP_MODE','live');
  vi.stubEnv('DATABASE_URL','postgres://unused.example.test/gocmay');
  vi.stubEnv('SUPABASE_URL',authUrl);
  vi.stubEnv('SUPABASE_PUBLISHABLE_KEY','test-publishable-key');
  vi.stubEnv('CLIENT_ORIGIN','https://shop.goc-may.test');
  vi.stubEnv('RENDER',undefined);
  vi.stubEnv('ORDER_COMPLETION_MODE',undefined);
  vi.stubGlobal('fetch',transport);
  transport.mockReset();
  query.mockReset();
  probe.mockReset();
  startCompletion.mockClear();
  runtime=await createRuntime();
});

afterEach(async()=>{
  try{
    await runtime?.close();
  }finally{
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  }
});

function me(){
  return request(runtime.app).get('/api/me').set('Authorization','Bearer '+token);
}

function authError(status:number,code?:string){
  return Response.json({message:'Test Auth response',code},{
    status,headers:{'x-supabase-api-version':'2024-01-01'},
  });
}

it('verifies the bearer token with Supabase and loads the profile by its verified ID',async()=>{
  transport.mockResolvedValueOnce(Response.json(authUser));
  query.mockResolvedValueOnce({rows:[profile]});

  const response=await me().expect(200);
  expect(response.body.profile).toEqual(profile);
  expect(query).toHaveBeenCalledWith(expect.stringContaining('FROM app.profiles WHERE id=$1'),[userId]);
  const [url,init]=transport.mock.calls[0];
  expect(url).toBe(authUrl+'/auth/v1/user');
  expect(new Headers(init?.headers).get('authorization')).toBe('Bearer '+token);
});

it.each([
  {status:401,code:undefined},
  {status:403,code:'bad_jwt'},
])('returns 401 for an invalid token rejected by Supabase with $status',async({status,code})=>{
  transport.mockResolvedValueOnce(authError(status,code));

  const response=await me().expect(401);
  expect(response.body.error.code).toBe('UNAUTHORIZED');
  expect(query).not.toHaveBeenCalled();
});

it('returns 401 for an expired token',async()=>{
  transport.mockResolvedValueOnce(authError(403,'session_expired'));

  const response=await me().expect(401);
  expect(response.body.error.code).toBe('UNAUTHORIZED');
  expect(query).not.toHaveBeenCalled();
});

it('returns 401 for a revoked session',async()=>{
  transport.mockResolvedValueOnce(authError(403,'session_not_found'));

  const response=await me().expect(401);
  expect(response.body.error.code).toBe('UNAUTHORIZED');
  expect(query).not.toHaveBeenCalled();
});

it.each([500,503,509])('returns 503 when Supabase returns HTTP %s',async(status)=>{
  transport.mockResolvedValueOnce(authError(status,'session_not_found'));

  const response=await me().expect(503);
  expect(response.body.error.code).toBe('AUTH_UNAVAILABLE');
  expect(query).not.toHaveBeenCalled();
});

it('returns 503 for a network error without exposing token details',async()=>{
  const log=vi.spyOn(console,'error').mockImplementation(()=>{});
  const warn=vi.spyOn(console,'warn').mockImplementation(()=>{});
  transport.mockRejectedValueOnce(new TypeError('Test transport failed with '+token));

  const response=await me().expect(503);
  expect(response.body.error.code).toBe('AUTH_UNAVAILABLE');
  expect(response.text).not.toContain(token);
  expect(log).not.toHaveBeenCalled();
  expect(warn).not.toHaveBeenCalled();
  expect(query).not.toHaveBeenCalled();
});

it('aborts an outstanding Supabase request at the deadline and returns 503',async()=>{
  transport.mockImplementationOnce((_url,init)=>new Promise<Response>((_resolve,reject)=>{
    const signal=init?.signal;
    signal?.addEventListener('abort',()=>reject(signal.reason),{once:true});
  }));

  const response=await me().timeout({response:8_000,deadline:9_000}).expect(503);
  const signal=transport.mock.calls[0][1]?.signal;
  expect(signal?.aborted).toBe(true);
  expect(signal?.reason.name).toBe('TimeoutError');
  expect(response.body.error.code).toBe('AUTH_UNAVAILABLE');
  expect(query).not.toHaveBeenCalled();
});

it('returns 403 ACCOUNT_BLOCKED for a verified user with a blocked profile',async()=>{
  transport.mockResolvedValueOnce(Response.json(authUser));
  query.mockResolvedValueOnce({rows:[{...profile,status:'blocked'}]});

  const response=await me().expect(403);
  expect(response.body.error.code).toBe('ACCOUNT_BLOCKED');
});

it('uses the database role for admin access rather than Supabase token metadata',async()=>{
  const summary={products:40,categories:5,customers:1};
  transport.mockResolvedValueOnce(Response.json(authUser)).mockResolvedValueOnce(Response.json(authUser));
  query.mockResolvedValueOnce({rows:[profile]})
    .mockResolvedValueOnce({rows:[{...profile,role:'admin'}]})
    .mockResolvedValueOnce({rows:[summary]});

  const adminRequest=()=>request(runtime.app).get('/api/admin/summary').set('Authorization','Bearer '+token);
  const customerResponse=await adminRequest().expect(403);
  expect(customerResponse.body.error.code).toBe('FORBIDDEN');
  const adminResponse=await adminRequest().expect(200);
  expect(adminResponse.body.summary).toEqual(summary);
});

it('rejects missing or invalid mode for the built server',()=>{
  vi.stubEnv('APP_MODE',undefined);
  expect(()=>getAppMode(true)).toThrow('APP_MODE');
  vi.stubEnv('APP_MODE','invalid');
  expect(()=>getAppMode()).toThrow('APP_MODE');
});

it('rejects incomplete live configuration',async()=>{
  vi.stubEnv('SUPABASE_PUBLISHABLE_KEY',undefined);
  await expect(createRuntime()).rejects.toThrow('Live mode requires');
});

it('rejects wildcard live CORS origins',async()=>{
  vi.stubEnv('CLIENT_ORIGIN','*');
  await expect(createRuntime()).rejects.toThrow('explicit HTTP(S) origins');
});

it('starts the local worker by default and ignores forwarded addresses locally',()=>{
  expect(startCompletion).toHaveBeenCalledTimes(1);
  expect(runtime.app.get('trust proxy')).toBe(false);
});

it('uses the Render URL and skips the worker when Supabase Cron owns the schedule',async()=>{
  vi.stubEnv('ORDER_COMPLETION_MODE','cron');
  vi.stubEnv('RENDER','true');
  vi.stubEnv('CLIENT_ORIGIN',undefined);
  const origin='https://goc-may.onrender.com';
  vi.stubEnv('RENDER_EXTERNAL_URL',origin);
  startCompletion.mockClear();
  const cloud=await createRuntime();
  try{
    const response=await request(cloud.app).get('/api/health').set('Origin',origin).expect(200);
    expect(response.headers['access-control-allow-origin']).toBe(origin);
    expect(cloud.app.get('trust proxy')).toBe(1);
    expect(startCompletion).not.toHaveBeenCalled();
  }finally{await cloud.close();}
});

it('rejects an unknown order completion mode before starting a worker',async()=>{
  vi.stubEnv('ORDER_COMPLETION_MODE','invalid');
  startCompletion.mockClear();
  await expect(createRuntime()).rejects.toThrow('ORDER_COMPLETION_MODE');
  expect(startCompletion).not.toHaveBeenCalled();
});

it('reports liveness without checking dependencies',async()=>{
  const response=await request(runtime.app).get('/api/health').expect(200);
  expect(response.body).toEqual({status:'ok',mode:'live',authEnabled:true});
  expect(probe).not.toHaveBeenCalled();
  expect(transport).not.toHaveBeenCalled();
});

it('reports live readiness when the runtime database and Supabase Auth are reachable',async()=>{
  probe.mockResolvedValueOnce({rows:[{ready:true}]});
  transport.mockResolvedValueOnce(Response.json({name:'GoTrue',version:'v2.test'}));
  const response=await request(runtime.app).get('/api/ready').expect(200);
  expect(response.body).toEqual({status:'ready'});
  expect(response.headers['cache-control']).toBe('no-store');
  expect(probe).toHaveBeenCalledWith(expect.objectContaining({
    text:expect.stringContaining('has_function_privilege'),query_timeout:5_000,
  }));
  expect(query).not.toHaveBeenCalled();
  const [url,init]=transport.mock.calls[0];
  expect(url).toBe(authUrl+'/auth/v1/health');
  expect(new Headers(init?.headers).get('apikey')).toBe('test-publishable-key');
  expect(new Headers(init?.headers).has('authorization')).toBe(false);
});

it.each(['database error','missing permission','auth error','auth timeout','unexpected auth response'])(
  'returns 503 without exposing details on %s',async(failure)=>{
    if(failure==='database error')probe.mockRejectedValueOnce(new Error('private connection detail'));
    else probe.mockResolvedValueOnce({rows:[{ready:failure!=='missing permission'}]});
    if(failure==='auth error')transport.mockResolvedValueOnce(authError(503));
    else if(failure==='auth timeout')transport.mockRejectedValueOnce(new DOMException('private network detail','TimeoutError'));
    else if(failure==='unexpected auth response')transport.mockResolvedValueOnce(new Response('<h1>OK</h1>'));
    else transport.mockResolvedValueOnce(Response.json({name:'GoTrue',version:'v2.test'}));

    const response=await request(runtime.app).get('/api/ready').expect(503);
    expect(response.body).toEqual({status:'not_ready'});
    expect(response.headers['cache-control']).toBe('no-store');
  },
);

it('serves preview health without advertising live readiness',async()=>{
  vi.stubEnv('APP_MODE','preview');
  const preview=await createRuntime();
  try{
    const health=await request(preview.app).get('/api/health').expect(200);
    expect(health.body).toEqual({status:'ok',mode:'preview',authEnabled:false});
    await request(preview.app).get('/api/ready').expect(503);
    expect(probe).not.toHaveBeenCalled();
    expect(transport).not.toHaveBeenCalled();
  }finally{await preview.close();}
});
