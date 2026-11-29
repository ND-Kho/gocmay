import {afterAll,beforeAll,expect,it} from 'vitest';
import {randomUUID} from 'node:crypto';
import request from 'supertest';
import {createApp} from './app.js';
import {createPreviewDatabase} from './database.js';
import {sampleProducts} from '../shared/catalogue.js';

const ids={customer:randomUUID(),other:randomUUID(),admin:randomUUID()};
type Actor=keyof typeof ids;
const product=sampleProducts[0];
let db:Awaited<ReturnType<typeof createPreviewDatabase>>;
let app:ReturnType<typeof createApp>;

beforeAll(async()=>{
  db=await createPreviewDatabase();
  for(const [actor,id] of Object.entries(ids)){
    await db.db.query('INSERT INTO auth.users(id,raw_user_meta_data) VALUES($1,$2)',[id,{display_name:actor==='customer'?'Khách Kiểm Thử':actor}]);
  }
  await db.db.query("UPDATE app.profiles SET role='admin' WHERE id=$1",[ids.admin]);
  await db.db.exec('SET ROLE gocmay_api');
  app=createApp({db:db.adapter,verifyToken:async token=>Object.hasOwn(ids,token)?{id:ids[token as Actor]}:null,
    authEnabled:true,mode:'live',origins:[]});
},60_000);
afterAll(async()=>{await db?.close();});

const auth=(actor:Actor)=>({Authorization:'Bearer '+actor});
const mine=async()=> (await request(app).get('/api/reputation').set(auth('customer')).expect(200)).body;
const cancel=(id:string,cause='customer_choice',expectedStatus='pending')=>request(app).post('/api/orders/'+id+'/cancel')
  .set(auth('customer')).send({expectedStatus,reason:'Kiểm tra hủy đơn',cause});
const transition=(id:string,expectedStatus:string,status:string)=>request(app).put('/api/admin/orders/'+id+'/status')
  .set(auth('admin')).send({expectedStatus,status,reason:'Đang xử lý đơn'}).expect(200);
const restore=(id:string,actor:Actor='admin')=>request(app).put('/api/admin/customers/'+ids.customer+'/reputation/'+id+'/restore')
  .set(auth(actor)).send({reason:'Shop kiểm tra lại nguyên nhân'});
const setStatus=(id:string,status:string)=>request(app).put('/api/admin/customers/'+id+'/status').set(auth('admin')).send({status});

async function prepareOrder(){
  await request(app).post('/api/cart/items').set(auth('customer')).send({productId:product.id,quantity:1}).expect(200);
  const {body:cart}=await request(app).get('/api/cart').set(auth('customer')).expect(200);
  return {
    idempotencyKey:randomUUID(),recipientName:'Khách thử',recipientPhone:'0901234567',shippingAddress:'123 Nguyễn Trãi',
    items:cart.items.map(({id,productId,quantity,version,unitPriceVnd}:Record<string,unknown>)=>({id,productId,quantity,version,unitPriceVnd})),
  };
}

const checkout=(payload:Awaited<ReturnType<typeof prepareOrder>>)=>request(app).post('/api/orders').set(auth('customer')).send(payload);
const buy=async()=> (await checkout(await prepareOrder()).expect(200)).body.id as string;
async function returning(){
  const id=await buy();
  await transition(id,'pending','confirmed');
  await transition(id,'confirmed','shipping');
  await request(app).post('/api/admin/orders/'+id+'/delivery-failure').set(auth('admin'))
    .send({requestKey:randomUUID(),reason:'Hẹn giao lại'}).expect(200);
  await transition(id,'shipping','returning');
  const {body}=await request(app).get('/api/admin/orders/'+id).set(auth('admin')).expect(200);
  return {id,itemId:body.items[0].id as string};
}
const receive=(order:Awaited<ReturnType<typeof returning>>,cause='refused_delivery')=>
  request(app).post('/api/admin/orders/'+order.id+'/return-received').set(auth('admin'))
    .send({reason:'Đã kiểm nhận ở kho',cause,items:[{id:order.itemId,received:1,sellable:1}]});

it('applies only verified cancellation or final failed-delivery events and preserves account access at zero',async()=>{
  expect((await mine()).points).toBe(10);
  await cancel(await buy(),'other').expect(200);
  expect((await mine()).history).toHaveLength(0);
  for(let n=0;n<2;n++)await cancel(await buy()).expect(200);
  expect((await mine()).points).toBe(10);
  const third=await buy();
  await transition(third,'pending','confirmed');
  await cancel(third,'customer_choice','confirmed').expect(200);
  expect((await mine()).points).toBe(10);
  const approve=()=>request(app).put('/api/admin/orders/'+third+'/cancellation').set(auth('admin'))
    .send({decision:'approved',reason:'Khách đặt nhầm',cause:'customer_choice'});
  await approve().expect(200);
  await approve().expect(200);
  expect((await mine()).points).toBe(9);

  const noFault=await returning();
  await receive(noFault,'other').expect(200);
  expect((await mine()).points).toBe(9);
  const returns=[];
  let replay!:Awaited<ReturnType<typeof prepareOrder>>;
  let replayedId='';
  for(let n=0;n<3;n++){
    returns.push(await returning());
    if(n<2){
      await receive(returns[n]).expect(200);
      expect((await mine()).points).toBe(6-n*3);
    }else{
      replay=await prepareOrder();
      replayedId=(await checkout(replay).expect(200)).body.id;
      expect((await mine()).points).toBe(3);
      await Promise.all([receive(returns[n]).expect(200),receive(returns[n]).expect(200)]);
    }
  }
  expect((await mine()).history.filter((e:{deduction:number})=>e.deduction===3)).toHaveLength(3);
  expect((await mine()).points).toBe(0);
  expect((await checkout(replay).expect(200)).body.id).toBe(replayedId);
  const newOrder=await prepareOrder();
  expect((await checkout(newOrder).expect(403)).body.error.code).toBe('ORDER_REPUTATION_BLOCKED');
  await request(app).get('/api/me').set(auth('customer')).expect(200);
  await request(app).get('/api/orders/'+replayedId).set(auth('customer')).expect(200);

  await restore(returns[0].id,'customer').expect(403);
  await restore(returns[0].id).expect(200);
  await restore(returns[0].id).expect(200);
  expect((await mine()).points).toBe(3);
  await checkout(newOrder).expect(200);
  const result=await request(app).get('/api/admin/customers?q=kiem%20thu').set(auth('admin')).expect(200);
  expect(result.body.items).toEqual([{id:ids.customer,display_name:'Khách Kiểm Thử',status:'active',points:3}]);
  await request(app).get('/api/admin/customers').set(auth('customer')).expect(403);
  await setStatus(ids.admin,'blocked').expect(404);
  await setStatus(ids.customer,'blocked').expect(200);
  await request(app).get('/api/me').set(auth('customer')).expect(403);
  await setStatus(ids.customer,'active').expect(200);
  expect((await mine()).points).toBe(3);
});

it('starts a fresh quarter at midnight in Vietnam and keeps historical events',async()=>{
  const {reset_at}=await mine();
  const {rows}=await db.adapter.query<{points:number}>('SELECT points FROM app.customer_reputation($1,$2)',[ids.customer,reset_at]);
  expect(rows[0].points).toBe(10);
  expect((await mine()).history).toHaveLength(6);
  await expect(db.adapter.query('DELETE FROM app.customer_reputation_events')).rejects.toThrow();
});
