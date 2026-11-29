import {beforeAll,afterAll,it,expect} from 'vitest';
import request from 'supertest';
import {randomUUID} from 'node:crypto';
import {createPreviewDatabase} from './database.js';
import {createApp} from './app.js';
import {sampleProducts} from '../shared/catalogue.js';
const ids={a:randomUUID(),b:randomUUID(),admin:randomUUID()};
let db:Awaited<ReturnType<typeof createPreviewDatabase>>,app:ReturnType<typeof createApp>;
const p=sampleProducts[0];
const auth=(r:any,t:keyof typeof ids='a')=>r.set('Authorization','Bearer '+t);
async function owner(action:()=>Promise<unknown>){await db.db.exec('RESET ROLE');try{return await action();}finally{await db.db.exec('SET ROLE gocmay_api');}}
async function payload(t:keyof typeof ids='a'){
 await auth(request(app).post('/api/cart/items'),t).send({productId:p.id,quantity:1}).expect(200);
 const c=(await auth(request(app).get('/api/cart'),t).expect(200)).body;
 return {idempotencyKey:randomUUID(),recipientName:'Người nhận',recipientPhone:'0901234567',shippingAddress:'123 Đường Nguyễn Trãi',items:c.items.map(({id,productId,quantity,version,unitPriceVnd}:any)=>({id,productId,quantity,version,unitPriceVnd}))};
}
const place=(body:any,t:keyof typeof ids='a')=>auth(request(app).post('/api/orders'),t).send(body);
const change=(id:string,expectedStatus:string,status:string,t:keyof typeof ids='admin')=>auth(request(app).put('/api/admin/orders/'+id+'/status'),t).send({expectedStatus,status,reason:'Khách yêu cầu hủy'});
const stock=async()=>Number((await db.adapter.query<any>('SELECT stock_quantity FROM app.products WHERE id=$1',[p.id])).rows[0].stock_quantity);
let order:string,body:any;
beforeAll(async()=>{db=await createPreviewDatabase();for(const id of Object.values(ids))await db.db.query('INSERT INTO auth.users(id) VALUES($1)',[id]);await db.db.query("UPDATE app.profiles SET role='admin' WHERE id=$1",[ids.admin]);await db.db.exec('SET ROLE gocmay_api');app=createApp({db:db.adapter,verifyToken:async t=>t in ids?{id:ids[t as keyof typeof ids]}:null,authEnabled:true,mode:'live',origins:[]});},60000);
afterAll(async()=>{await db?.close();});
it('creates one COD order for repeated concurrent requests and debits stock once',async()=>{
 body=await payload();const before=await stock();const results=await Promise.all([place(body),place(body)]);expect(results.map(r=>r.status)).toEqual([200,200]);order=results[0].body.id;expect(results[1].body.id).toBe(order);expect(await stock()).toBe(before-1);
 const d=(await auth(request(app).get('/api/orders/'+order)).expect(200)).body;expect(Number(d.order.shipping_fee_vnd)).toBe(30000);expect(Number(d.order.total_vnd)).toBe(p.priceVnd+30000);expect(d.items[0].product_name_snapshot).toBe(p.name);expect(d.history).toHaveLength(1);
 expect((await auth(request(app).get('/api/cart')).expect(200)).body.items).toHaveLength(0);
});
it('rejects altered reuse and forged fields',async()=>{await place({...body,recipientName:'Khác'}).expect(409);await place({...body,user_id:ids.b}).expect(400);});
it('isolates orders and protects administration',async()=>{await auth(request(app).get('/api/orders/'+order),'b').expect(404);expect((await auth(request(app).get('/api/orders'),'b').expect(200)).body.items).toHaveLength(0);await change(order,'pending','confirmed','a').expect(403);await request(app).post('/api/orders').send(body).expect(401);});
it('finds one exact order code for admins and keeps customer list scope',async()=>{
 const {body:{order:detail}}=await auth(request(app).get('/api/orders/'+order)).expect(200);
 const orderNumber=detail.order_number as string;
 const list=()=>auth(request(app).get('/api/admin/orders'),'admin');
 const match=await list().query({orderNumber:' '+orderNumber.toLowerCase()+' '}).expect(200);
 expect(match.body.items.map((item:{id:string})=>item.id)).toEqual([order]);
 expect(match.body.hasNext).toBe(false);
 expect((await list().query({orderNumber:orderNumber.slice(0,-1)}).expect(200)).body.items).toEqual([]);
 await list().query({orderNumber:'%_'}).expect(400);
 await auth(request(app).get('/api/admin/orders'),'a').query({orderNumber}).expect(403);
 await auth(request(app).get('/api/orders'),'b').query({orderNumber}).expect(400);
 expect((await auth(request(app).get('/api/orders'),'b').expect(200)).body.items).toEqual([]);
});
it('validates transitions and restores cancelled inventory only once',async()=>{const before=await stock();await change(order,'pending','completed').expect(409);await change(order,'pending','confirmed').expect(200);await change(order,'pending','cancelled').expect(409);await change(order,'confirmed','cancelled').expect(200);await change(order,'confirmed','cancelled').expect(200);expect(await stock()).toBe(before+1);const r=await db.adapter.query<any>("SELECT count(*) FROM app.inventory_movements WHERE kind='cancel_restore'");expect(Number(r.rows[0].count)).toBe(1);});
it('rejects changed price without losing cart or stock',async()=>{const b=await payload();const before=await stock();await owner(()=>db.db.query('UPDATE app.products SET price_vnd=price_vnd+1 WHERE id=$1',[p.id]));const r=await place(b).expect(409);expect(r.body.error.code).toBe('PRICE_CHANGED');expect(await stock()).toBe(before);expect((await auth(request(app).get('/api/cart')).expect(200)).body.items).toHaveLength(1);await owner(()=>db.db.query('UPDATE app.products SET price_vnd=$2 WHERE id=$1',[p.id,p.priceVnd]));});
it('rejects stale quantity and unavailable products',async()=>{const c=(await auth(request(app).get('/api/cart')).expect(200)).body.items[0];const b={...body,idempotencyKey:randomUUID(),items:[{id:c.id,productId:c.productId,quantity:c.quantity,version:c.version,unitPriceVnd:c.unitPriceVnd}]};await auth(request(app).put('/api/cart/items/'+c.id)).send({quantity:2,version:c.version}).expect(200);expect((await place(b).expect(409)).body.error.code).toBe('CART_CHANGED');await owner(()=>db.db.query('UPDATE app.products SET stock_quantity=0 WHERE id=$1',[p.id]));expect((await place(b).expect(409)).body.error.code).toBe('PRODUCT_UNAVAILABLE');await owner(()=>db.db.query('UPDATE app.products SET stock_quantity=$2 WHERE id=$1',[p.id,p.stockQuantity]));});
it('rolls back the entire checkout if inventory audit insertion fails',async()=>{const c=(await auth(request(app).get('/api/cart')).expect(200)).body.items[0];const b={...body,idempotencyKey:randomUUID(),items:[{id:c.id,productId:c.productId,quantity:c.quantity,version:c.version,unitPriceVnd:c.unitPriceVnd}]};const before=await stock();await owner(()=>db.db.exec("ALTER TABLE app.inventory_movements ADD CONSTRAINT test_fail CHECK(kind<>'order_reserve') NOT VALID"));try{await place(b).expect(400);expect(await stock()).toBe(before);expect((await db.adapter.query('SELECT id FROM app.orders WHERE idempotency_key=$1',[b.idempotencyKey])).rows).toHaveLength(0);expect((await auth(request(app).get('/api/cart')).expect(200)).body.items).toHaveLength(1);}finally{await owner(()=>db.db.exec('ALTER TABLE app.inventory_movements DROP CONSTRAINT test_fail'));}});
it('completes shipping and never restores completed stock',async()=>{const b=await payload('b');const id=(await place(b,'b').expect(200)).body.id;await change(id,'pending','confirmed').expect(200);await change(id,'confirmed','shipping').expect(200);await change(id,'shipping','completed').expect(409);await change(id,'shipping','delivered').expect(200);await auth(request(app).post('/api/orders/'+id+'/received'),'b').send({}).expect(200);await change(id,'completed','cancelled').expect(409);});
it('prevents browser execution of privileged functions',async()=>{for(const role of ['anon','authenticated']){await db.db.exec('RESET ROLE; SET ROLE '+role);try{await expect(db.db.query('SELECT app.transition_order($1,$2,$3,$4,$5)',[ids.admin,order,'pending','cancelled','x'])).rejects.toThrow();}finally{await db.db.exec('RESET ROLE; SET ROLE gocmay_api');}}});

it('rolls back cancellation when the restore audit fails',async()=>{const b=await payload('b');const id=(await place(b,'b').expect(200)).body.id;const before=await stock();await owner(()=>db.db.exec("ALTER TABLE app.inventory_movements ADD CONSTRAINT test_restore_fail CHECK(kind<>'cancel_restore') NOT VALID"));try{await change(id,'pending','cancelled').expect(400);expect(await stock()).toBe(before);expect((await db.adapter.query<any>('SELECT status FROM app.orders WHERE id=$1',[id])).rows[0].status).toBe('pending');}finally{await owner(()=>db.db.exec('ALTER TABLE app.inventory_movements DROP CONSTRAINT test_restore_fail'));}await change(id,'pending','cancelled').expect(200);expect(await stock()).toBe(before+1);});
