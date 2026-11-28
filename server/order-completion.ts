import type {Sql} from './types.js';
// Localhost worker: runs on startup and every minute, catches up after downtime.
export function startOrderCompletion(db:Sql){
 let stopped=false;
 let running:Promise<void>|null=null;
 const run=()=>{
  if(stopped||running)return;
  running=(async()=>{
   try{await db.query('SELECT app.complete_due_orders()');}
   catch{console.error('Không thể kiểm tra đơn đến hạn hoàn tất. Kiểm tra kết nối database và migration 006.');}
  })().finally(()=>{running=null;});
 };
 run();const timer=setInterval(run,60_000);timer.unref();
 return async()=>{stopped=true;clearInterval(timer);await running;};
}
