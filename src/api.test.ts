import {afterEach,expect,it,vi} from 'vitest';
import {isAuthRetryableFetchError} from '@supabase/supabase-js';

afterEach(()=>{
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
});

it('fails when a production bundle does not have an explicit data mode',async()=>{
  vi.stubEnv('DEV',false);
  vi.stubEnv('VITE_DATA_MODE',undefined);
  await expect(import('./api')).rejects.toThrow('Chế độ dữ liệu');
});

it.each([
  {body:'<h1>Service Unavailable</h1>',code:'UNKNOWN'},
  {body:JSON.stringify({error:{code:'AUTH_UNAVAILABLE',message:'Auth unavailable'}}),code:'AUTH_UNAVAILABLE'},
])('preserves the HTTP 503 status for $code responses',async({body,code})=>{
  vi.stubEnv('VITE_DATA_MODE','preview');
  vi.stubGlobal('fetch',vi.fn().mockResolvedValue(new Response(body,{status:503})));
  const {ApiError,request}=await import('./api');
  const result=request('/me');
  await expect(result).rejects.toBeInstanceOf(ApiError);
  await expect(result).rejects.toMatchObject({code,status:503});
});

it('treats an uncommon upstream 5xx as a retryable Auth error',async()=>{
  vi.stubEnv('VITE_DATA_MODE','live');
  vi.stubEnv('VITE_SUPABASE_URL','https://auth.goc-may.test');
  vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY','test-publishable-key');
  vi.stubGlobal('fetch',vi.fn().mockResolvedValue(Response.json({error_code:'session_not_found'},{status:509})));
  const {supabase}=await import('./api');
  const {error}=await supabase!.auth.signInWithPassword({email:'customer@example.test',password:'test-password'});
  expect(isAuthRetryableFetchError(error)).toBe(true);
  expect(error?.status).toBe(503);
});
