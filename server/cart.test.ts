import {beforeAll,afterAll,describe,it,expect} from 'vitest';
import request from 'supertest';
import {createPreviewDatabase} from './database.js';
import {createApp} from './app.js';
import {sampleProducts} from '../shared/catalogue.js';
const a='40000000-0000-4000-8000-000000000001',b='40000000-0000-4000-8000-000000000002',blocked='40000000-0000-4000-8000-000000000003';
const ids:Record<string,string>={a,b,blocked};
let db:Awaited<ReturnType<typeof createPreviewDatabase>>,app:ReturnType<typeof createApp>;
const p=sampleProducts[0],other=sampleProducts[1];
let item:{id:string;quantity:number;version:number};
const auth=(r:any,token='a')=>r.set('Authorization','Bearer '+token);
async function owner<T>(action:()=>Promise<T>){await db.db.exec('RESET ROLE');try{return await action();}finally{await db.db.exec('SET ROLE gocmay_api');}}
const cart=async(token='a')=>(await auth(request(app).get('/api/cart'),token).expect(200)).body;
const add=(quantity:number,token='a',productId=p.id)=>auth(request(app).post('/api/cart/items'),token).send({productId,quantity});
beforeAll(async()=>{
 db=await createPreviewDatabase();
 for(const id of Object.values(ids))await db.db.query('INSERT INTO auth.users(id) VALUES($1)',[id]);
 await db.db.query("UPDATE app.profiles SET status='blocked' WHERE id=$1",[blocked]);
 await db.db.exec('SET ROLE gocmay_api');
 app=createApp({db:db.adapter,verifyToken:async t=>ids[t]?{id:ids[t]}:null,authEnabled:true,mode:'live',origins:['http://localhost:3000']});
},60000);
afterAll(async()=>{await db?.close();});
describe('Account-owned cart',()=>{
 it.each([['get','/api/cart'],['post','/api/cart/items'],['put','/api/cart/items/'+a],['delete','/api/cart/items/'+a]])('requires valid active identity: %s %s',async(method,path)=>{
  const call=()=> (request(app) as any)[method](path);
  await call().expect(401);await auth(call(),'forged').expect(401);await auth(call(),'blocked').expect(403);
 });
 it('starts empty and disables caching',async()=>{
  const r=await auth(request(app).get('/api/cart')).expect(200);expect(r.body).toEqual({items:[],totalQuantity:0,subtotalVnd:0,hasUnavailableItems:false});expect(r.headers['cache-control']).toBe('no-store');
 });
 it('adds and increments a single row without changing inventory',async()=>{
  item=(await add(2).expect(200)).body.item;expect(item.quantity).toBe(2);
  const r=await add(1).expect(200);expect(r.body.item.id).toBe(item.id);item=r.body.item;expect(item.quantity).toBe(3);
  const c=await cart();expect(c.items).toHaveLength(1);expect(c.subtotalVnd).toBe(p.priceVnd*3);
  const stock=await db.adapter.query<any>('SELECT stock_quantity FROM app.products WHERE id=$1',[p.id]);expect(stock.rows[0].stock_quantity).toBe(p.stockQuantity);
 });
 it('isolates another customer and rejects cross-account edit/delete',async()=>{
  expect((await cart('b')).items).toHaveLength(0);
  await auth(request(app).put('/api/cart/items/'+item.id),'b').send({quantity:1,version:item.version}).expect(404);
  await auth(request(app).delete('/api/cart/items/'+item.id),'b').send({version:item.version}).expect(404);
  expect((await cart()).items[0].quantity).toBe(3);
  const own=(await add(1,'b').expect(200)).body.item;expect(own.id).not.toBe(item.id);
 });
 it.each([{quantity:0},{quantity:-1},{quantity:1.5},{quantity:100},{quantity:'2'},{quantity:null},{productId:'no-id'},{priceVnd:1},{user_id:b},{role:'admin'}])('rejects malformed or forged body %j',async change=>{
  await auth(request(app).post('/api/cart/items')).send({productId:p.id,quantity:1,...change}).expect(400);
 });
 it('rejects user_id in the GET query and never returns someone else’s cart',async()=>{
  await auth(request(app).get('/api/cart').query({user_id:b})).expect(400);
 });
 it('enforces stock on combined existing quantity',async()=>{
  await add(p.stockQuantity).expect(409);expect((await cart()).items[0].quantity).toBe(3);
 });
 it('allows absolute quantity updates and rejects stale edits and removals',async()=>{
  const old=item;item=(await auth(request(app).put('/api/cart/items/'+item.id)).send({quantity:2,version:item.version}).expect(200)).body.item;
  expect(item.quantity).toBe(2);expect(item.version).toBe(old.version+1);
  const r=await auth(request(app).put('/api/cart/items/'+item.id)).send({quantity:4,version:old.version}).expect(409);expect(r.body.error.code).toBe('CART_VERSION_CONFLICT');
  await auth(request(app).delete('/api/cart/items/'+item.id)).send({version:old.version}).expect(409);
 });
 it('reads current server prices even if the catalogue was opened earlier',async()=>{
  await owner(()=>db.db.query('UPDATE app.products SET price_vnd=123456 WHERE id=$1',[p.id]));
  const c=await cart();expect(c.items[0].unitPriceVnd).toBe(123456);expect(c.subtotalVnd).toBe(246912);
  await owner(()=>db.db.query('UPDATE app.products SET price_vnd=$2 WHERE id=$1',[p.id,p.priceVnd]));
 });
 it('flags insufficient stock and allows correction to current available quantity',async()=>{
  await owner(()=>db.db.query('UPDATE app.products SET stock_quantity=1 WHERE id=$1',[p.id]));
  try{
   const c=await cart();expect(c.items[0].availability).toBe('insufficient_stock');expect(c.hasUnavailableItems).toBe(true);expect(c.subtotalVnd).toBe(0);
   await auth(request(app).put('/api/cart/items/'+item.id)).send({quantity:3,version:item.version}).expect(409);
   item=(await auth(request(app).put('/api/cart/items/'+item.id)).send({quantity:1,version:item.version}).expect(200)).body.item;
  }finally{await owner(()=>db.db.query('UPDATE app.products SET stock_quantity=$2 WHERE id=$1',[p.id,p.stockQuantity]));}
 });
 it('handles a product hidden after it was added, and still allows removal',async()=>{
  await owner(()=>db.db.query("UPDATE app.products SET status='inactive' WHERE id=$1",[p.id]));
  try{
   const c=await cart();expect(c.items[0].availability).toBe('inactive');expect(c.subtotalVnd).toBe(0);
   await add(1).expect(409);await auth(request(app).put('/api/cart/items/'+item.id)).send({quantity:1,version:item.version}).expect(409);
   await auth(request(app).delete('/api/cart/items/'+item.id)).send({version:item.version}).expect(200);
   expect((await cart()).items).toHaveLength(0);expect((await cart('b')).items).toHaveLength(1);
  }finally{await owner(()=>db.db.query("UPDATE app.products SET status='active' WHERE id=$1",[p.id]));}
 });
 it('blocks hidden categories and sold-out/nonexistent products',async()=>{
  await add(1,'a',sampleProducts[7].id).expect(409);
  await add(1,'a','99999999-0000-4000-8000-000000000001').expect(409);
  await owner(()=>db.db.query('UPDATE app.categories SET is_active=false WHERE id=$1',[p.categoryId]));
  try{await add(1).expect(409);}finally{await owner(()=>db.db.query('UPDATE app.categories SET is_active=true WHERE id=$1',[p.categoryId]));}
 });
 it('retains both increments when two add requests arrive together',async()=>{
  const responses=await Promise.all([add(1),add(1)]);expect(responses.map(r=>r.status)).toEqual([200,200]);
  const c=await cart();expect(c.items).toHaveLength(1);expect(c.items[0].quantity).toBe(2);item=c.items[0];
 });
 it('accepts one of two absolute edits with the same version',async()=>{
  const responses=await Promise.all([3,4].map(quantity=>auth(request(app).put('/api/cart/items/'+item.id)).send({quantity,version:item.version})));
  expect(responses.map(r=>r.status).sort()).toEqual([200,409]);item=responses.find(r=>r.status===200)!.body.item;
 });
 it('limits the accumulated quantity to 99 even when stock is larger',async()=>{
  await owner(()=>db.db.query('UPDATE app.products SET stock_quantity=150 WHERE id=$1',[other.id]));
  try{await add(99,'a',other.id).expect(200);await add(1,'a',other.id).expect(409);}
  finally{await owner(()=>db.db.query('UPDATE app.products SET stock_quantity=$2 WHERE id=$1',[other.id,other.stockQuantity]));}
 });
 it('preserves cart rows across a fresh application instance',async()=>{
  const newApp=createApp({db:db.adapter,verifyToken:async()=>({id:a}),authEnabled:true,mode:'live',origins:[]});
  const r=await request(newApp).get('/api/cart').set('Authorization','Bearer a').expect(200);
  expect(r.body.items.find((i:any)=>i.id===item.id).quantity).toBe(item.quantity);
 });
 it('rejects invalid version and UUID inputs',async()=>{
  await auth(request(app).put('/api/cart/items/'+item.id)).send({quantity:1}).expect(400);
  await auth(request(app).delete('/api/cart/items/not-uuid')).send({version:1}).expect(400);
  await auth(request(app).delete('/api/cart/items/'+item.id)).send({version:0}).expect(400);
 });
 it('denies direct browser table access and protects immutable ownership columns',async()=>{
  for(const role of ['anon','authenticated']){
   await db.db.exec('RESET ROLE; SET ROLE '+role);
   try{await expect(db.db.query('SELECT * FROM app.cart_items')).rejects.toThrow();await expect(db.db.query('DELETE FROM app.cart_items')).rejects.toThrow();}
   finally{await db.db.exec('RESET ROLE; SET ROLE gocmay_api');}
  }
  await expect(db.db.query('UPDATE app.cart_items SET user_id=$1',[b])).rejects.toThrow();
  await expect(db.db.query('UPDATE app.cart_items SET product_id=$1',[other.id])).rejects.toThrow();
 });
 it('includes DELETE in the configured frontend preflight',async()=>{
  const r=await request(app).options('/api/cart/items/'+item.id).set('Origin','http://localhost:3000').set('Access-Control-Request-Method','DELETE').expect(204);expect(r.headers['access-control-allow-methods']).toContain('DELETE');
 });
});
