import {it,expect,vi} from 'vitest';
import {startOrderCompletion} from './order-completion.js';
import type {Sql} from './types.js';
it('runs on startup, prevents overlapping work, and stops cleanly',async()=>{
 vi.useFakeTimers();let release!:()=>void;
 const query=vi.fn(()=>new Promise<{rows:never[]}>(resolve=>{release=()=>resolve({rows:[]});}));
 try{
  const stop=startOrderCompletion({query} as Sql);expect(query).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(120000);expect(query).toHaveBeenCalledTimes(1);
  release();await vi.advanceTimersByTimeAsync(60000);expect(query).toHaveBeenCalledTimes(2);
  const stopping=stop();release();await stopping;await vi.advanceTimersByTimeAsync(120000);expect(query).toHaveBeenCalledTimes(2);
 }finally{vi.useRealTimers();}
});
