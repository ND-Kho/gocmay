import {afterAll,beforeAll,beforeEach,expect,it} from 'vitest';
import request from 'supertest';
import {randomUUID} from 'node:crypto';
import {createApp} from './app.js';
import {createPreviewDatabase} from './database.js';
import {sampleProducts} from '../shared/catalogue.js';

const ids={buyer:randomUUID(),other:randomUUID(),admin:randomUUID()};
const product=sampleProducts[0];
type Account=keyof typeof ids;
let db:Awaited<ReturnType<typeof createPreviewDatabase>>;
let app:ReturnType<typeof createApp>;

beforeAll(async()=>{
  db=await createPreviewDatabase();
  for(const id of Object.values(ids))await db.db.query('INSERT INTO auth.users(id) VALUES($1)',[id]);
  await db.db.query("UPDATE app.profiles SET role='admin' WHERE id=$1",[ids.admin]);
  await db.db.query('UPDATE app.products SET stock_quantity=100 WHERE id=$1',[product.id]);
  await db.db.exec('SET ROLE gocmay_api');
},60_000);
beforeEach(()=>{
  app=createApp({db:db.adapter,verifyToken:async token=>Object.hasOwn(ids,token)?{id:ids[token as Account]}:null,authEnabled:true,mode:'live',origins:[]});
});
afterAll(async()=>{await db?.close();});

function headers(account:Account){
  return {Authorization:'Bearer '+account};
}
const post=(path:string,body:object,account:Account='buyer')=>request(app).post('/api'+path).set(headers(account)).send(body);
const detail=async(id:string,account:Account='buyer')=>{
  const prefix=account==='admin'?'/admin':'';
  return (await request(app).get('/api'+prefix+'/orders/'+id).set(headers(account)).expect(200)).body;
};
const submit=(id:string,body={reason:'Mua nhầm mẫu'},account:Account='buyer')=>post('/orders/'+id+'/return-request',body,account);
const review=(id:string,decision='approved',reason='Đã đối chiếu đơn')=>post('/admin/orders/'+id+'/return-review',{decision,reason},'admin');
const inspect=(id:string,item:string,received:number,sellable:number,acceptAll:boolean,note='Đã kiểm hàng')=>post('/admin/orders/'+id+'/return-inspection',{note,items:[{id:item,received,sellable}],acceptAll},'admin');
const refund=(id:string,note='Đã đối chiếu giao dịch hoàn')=>post('/admin/orders/'+id+'/return-refund',{note},'admin');
const stock=async()=>Number((await db.adapter.query<{stock_quantity:number}>('SELECT stock_quantity FROM app.products WHERE id=$1',[product.id])).rows[0].stock_quantity);

async function withOwner(action:()=>Promise<unknown>){
  await db.db.exec('RESET ROLE');
  try{await action();}finally{await db.db.exec('SET ROLE gocmay_api');}
}
async function transition(id:string,expectedStatus:string,status:string){
  await request(app).put('/api/admin/orders/'+id+'/status').set(headers('admin')).send({expectedStatus,status}).expect(200);
}
async function delivered(){
  await post('/cart/items',{productId:product.id,quantity:2}).expect(200);
  const cart=(await request(app).get('/api/cart').set(headers('buyer')).expect(200)).body;
  const {id}=(await post('/orders',{
    idempotencyKey:randomUUID(),recipientName:'Khách thử',recipientPhone:'0901234567',shippingAddress:'123 Nguyễn Trãi',
    items:cart.items.map(({id,productId,quantity,version,unitPriceVnd}:any)=>({id,productId,quantity,version,unitPriceVnd})),
  }).expect(200)).body;
  await transition(id,'pending','confirmed');
  await transition(id,'confirmed','shipping');
  await transition(id,'shipping','delivered');
  return id as string;
}

it('allows the owner to apply after confirming receipt, with safe attachment input and one request',async()=>{
  const id=await delivered();
  const initial=await detail(id);
  await post('/orders/'+id+'/received',{}).expect(200);
  expect((await detail(id)).order.can_request_return).toBe(true);
  await submit(id,undefined,'other').expect(404);
  await post('/orders/'+id+'/return-request',{reason:'Ảnh không hợp lệ',photoUrl:'http://example.test/item.jpg'}).expect(400);
  await post('/orders/'+id+'/return-request',{reason:'Ảnh không hợp lệ',photoUrl:'https://user:secret@example.test/item.jpg'}).expect(400);
  const body={reason:'Mua nhầm mẫu',photoUrl:'https://example.test/item.jpg'};
  await Promise.all([submit(id,body).expect(200),submit(id,body).expect(200)]);
  expect((await submit(id,{reason:'Lý do gửi lại'}).expect(409)).body.error.code).toBe('RETURN_ALREADY_REQUESTED');
  const updated=await detail(id);
  expect(updated.order).toMatchObject({status:'completed',delivered_at:initial.order.delivered_at,can_request_return:false});
  expect(updated.orderReturn).toMatchObject({status:'pending',...{reason:body.reason,photo_url:body.photoUrl}});
  await request(app).get('/api/orders/'+id).set(headers('other')).expect(404);
});

it('rejects requests at the seven-day boundary and legacy orders without COD evidence',async()=>{
  const id=await delivered();
  await withOwner(()=>db.db.query("UPDATE app.orders SET delivered_at=clock_timestamp()-interval '168 hours' WHERE id=$1",[id]));
  expect((await submit(id).expect(409)).body.error.code).toBe('RETURN_WINDOW_CLOSED');
  expect((await detail(id)).order.can_request_return).toBe(false);
  await withOwner(()=>db.db.query("UPDATE app.orders SET status='completed',completed_at=now(),delivered_at=null,payment_status='legacy_unknown' WHERE id=$1",[id]));
  expect((await submit(id).expect(409)).body.error.code).toBe('RETURN_NOT_ELIGIBLE');
});

it('saves a shortage, requires every item, and records only the original subtotal after inspection',async()=>{
  const id=await delivered();
  const initial=await detail(id);
  const item=initial.items[0].id;
  const rate=()=>request(app).put('/api/orders/'+id+'/items/'+item+'/review')
    .set(headers('buyer')).send({rating:1,comment:'Chuột bị lỗi cảm biến'});
  const before=await stock();
  await submit(id).expect(200);
  await post('/admin/orders/'+id+'/return-review',{decision:'approved',reason:'Khách gọi thử'}).expect(403);
  await refund(id).expect(409);
  await review(id).expect(200);
  await rate().expect(403);
  await inspect(id,item,1,1,false,'Thiếu một món').expect(200);
  expect(await stock()).toBe(before);
  const draft=await detail(id);
  expect(draft.items[0]).toMatchObject({returned_received:1,returned_sellable:1});
  expect(draft.order.payment_status).toBe('paid');
  expect((await inspect(id,item,1,1,true).expect(409)).body.error.code).toBe('RETURN_INCOMPLETE');
  await inspect(id,randomUUID(),2,1,true).expect(409);
  await Promise.all([inspect(id,item,2,1,true).expect(200),inspect(id,item,2,1,true).expect(200)]);
  await inspect(id,item,2,2,true).expect(409);
  expect(await stock()).toBe(before+1);
  let updated=await detail(id);
  expect(updated.order.payment_status).toBe('refund_pending');
  expect(updated.order.status).toBe('delivered');
  await rate().expect(200);
  expect(updated.orderReturn).toMatchObject({status:'received',refund_amount_vnd:String(initial.order.subtotal_vnd),refunded_at:null});
  expect(Number(initial.order.total_vnd)-Number(updated.orderReturn.refund_amount_vnd)).toBe(30000);
  await Promise.all([refund(id).expect(200),refund(id).expect(200)]);
  updated=await detail(id,'admin');
  expect(updated.order.payment_status).toBe('refunded');
  expect(updated.orderReturn.refund_note).toBe('Đã đối chiếu giao dịch hoàn');
  expect((await detail(id)).orderReturn.refund_note).toBeNull();
  expect((await refund(id,'Ghi khác').expect(409)).body.error.code).toBe('RETURN_STATE_CHANGED');
  const rows=await db.adapter.query("SELECT id FROM app.inventory_movements WHERE order_item_id=$1 AND kind='return_restore'",[item]);
  expect(rows.rows).toHaveLength(1);
});

it('defers auto-completion for pending or received returns, and resumes after rejection',async()=>{
  const pendingId=await delivered(),receivedId=await delivered(),rejectedId=await delivered();
  for(const id of [pendingId,receivedId,rejectedId])await submit(id).expect(200);
  await review(receivedId).expect(200);
  const item=(await detail(receivedId)).items[0].id;
  await inspect(receivedId,item,2,0,true,'Hai món hỏng, chấp nhận trả').expect(200);
  await review(rejectedId,'rejected','Không đủ căn cứ').expect(200);
  await review(rejectedId,'approved').expect(409);
  await withOwner(()=>db.db.query("UPDATE app.orders SET auto_complete_at=now()-interval '1 second' WHERE id IN ($1,$2,$3)",[pendingId,receivedId,rejectedId]));
  await db.adapter.query('SELECT app.complete_due_orders()');
  expect((await detail(pendingId)).order.status).toBe('delivered');
  expect((await detail(receivedId)).order.status).toBe('delivered');
  await post('/orders/'+receivedId+'/received',{}).expect(409);
  expect((await detail(rejectedId)).order.status).toBe('completed');
});

it('rolls back payment, inspection and stock if the inventory movement fails',async()=>{
  const id=await delivered();
  const item=(await detail(id)).items[0].id;
  const before=await stock();
  await submit(id).expect(200);
  await review(id).expect(200);
  await withOwner(()=>db.db.exec("ALTER TABLE app.inventory_movements ADD CONSTRAINT fail_after_sale_restore CHECK(kind<>'return_restore') NOT VALID"));
  try{
    await inspect(id,item,2,2,true).expect(400);
    const current=await detail(id);
    expect(current.order.payment_status).toBe('paid');
    expect(current.items[0].returned_received).toBeNull();
    expect(current.orderReturn.status).toBe('approved');
    expect(await stock()).toBe(before);
  }finally{await withOwner(()=>db.db.exec('ALTER TABLE app.inventory_movements DROP CONSTRAINT fail_after_sale_restore'));}
  await inspect(id,item,2,2,true).expect(200);
});

it('limits direct return-table writes and database routines to the intended roles',async()=>{
  const id=await delivered();
  await expect(db.adapter.query('SELECT app.review_order_return($1,$2,$3,$4)',[ids.buyer,id,'approved','Không có quyền'])).rejects.toThrow('FORBIDDEN');
  await expect(db.adapter.query('DELETE FROM app.order_return_requests')).rejects.toThrow();
  for(const role of ['anon','authenticated']){
    await withOwner(async()=>{
      await db.db.exec('SET ROLE '+role);
      try{
        await expect(db.db.query('SELECT * FROM app.order_return_requests')).rejects.toThrow();
        await expect(db.db.query('SELECT app.request_order_return($1,$2,$3,$4)',[ids.buyer,id,'Không được gọi',null])).rejects.toThrow();
      }finally{await db.db.exec('RESET ROLE');}
    });
  }
});

it('accepts reviews from verified purchases, replaces repeat ratings and uses the current vote for discovery',async()=>{
  const id=await delivered();
  const line=(await detail(id)).items[0].id;
  const endpoint='/api/orders/'+id+'/items/'+line+'/review';
  const rate=(rating:number,comment:string,account:Account='buyer')=>
    request(app).put(endpoint).set(headers(account)).send({rating,comment});
  const publicList=()=>request(app).get('/api/products/'+product.slug+'/reviews').expect(200);
  const discover=async()=> (await request(app).post('/api/recommendations/personal')
    .set(headers('other')).send({recalculate:true}).expect(200)).body.items.map((p:{id:string})=>p.id);
  await rate(5,'Tốt').expect(403);
  await post('/orders/'+id+'/received',{}).expect(200);
  await rate(5,'  ').expect(400);
  await rate(6,'Tốt').expect(400);
  await rate(5,'Tốt','other').expect(403);
  await request(app).put(endpoint).send({rating:5,comment:'Tốt'}).expect(401);
  await Promise.all([rate(5,'Nhạy').expect(200),rate(5,'Nhạy').expect(200)]);
  expect((await publicList()).body).toMatchObject({count:1,average:5,items:[{rating:5,comment:'Nhạy'}]});
  expect((await discover())[0]).toBe(product.id);
  await rate(1,'Cảm biến chậm').expect(200);
  expect((await detail(id)).items[0]).toMatchObject({review_rating:1,review_comment:'Cảm biến chậm'});
  expect((await publicList()).body).toMatchObject({count:1,average:1});
  expect(await discover()).not.toContain(product.id);
});
