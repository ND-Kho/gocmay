import {beforeAll,afterAll,describe,it,expect} from 'vitest';
import request from 'supertest';
import {createPreviewDatabase} from './database.js';
import {createApp} from './app.js';
import type {AdminProduct} from '../shared/admin.js';
import {categories} from '../shared/catalogue.js';
const admin='20000000-0000-4000-8000-000000000001',customer='20000000-0000-4000-8000-000000000002',blocked='20000000-0000-4000-8000-000000000003';
let db:Awaited<ReturnType<typeof createPreviewDatabase>>,app:ReturnType<typeof createApp>;
const payload={categoryId:categories[0].id,name:'Bàn phím thử quản trị',sku:'ADMIN-TEST',slug:'admin-test',description:'Sản phẩm thử',priceVnd:250000,status:'inactive',stockQuantity:10,color:'#aabbcc',specs:{'Kết nối':'USB-C'}};
const auth=(r:any,token='admin')=>r.set('Authorization','Bearer '+token);
const identities:Record<string,string>={admin,customer,blocked};
let saved:AdminProduct;
function edit(p:AdminProduct,changes:Record<string,unknown>={}){
  return {categoryId:p.categoryId,name:p.name,sku:p.sku,slug:p.slug,description:p.description,priceVnd:p.priceVnd,status:p.status,color:p.color,specs:p.specs,version:p.version,...changes};
}
async function owner<T>(action:()=>Promise<T>){await db.db.exec('RESET ROLE');try{return await action();}finally{await db.db.exec('SET ROLE gocmay_api');}}
beforeAll(async()=>{
  db=await createPreviewDatabase();
  for(const [name,id] of Object.entries(identities))await db.db.query('INSERT INTO auth.users(id,raw_user_meta_data) VALUES($1,$2)',[id,JSON.stringify({display_name:name,role:'admin'})]);
  await db.db.query("UPDATE app.profiles SET role='admin' WHERE id IN ($1,$2)",[admin,blocked]);
  await db.db.query("UPDATE app.profiles SET status='blocked' WHERE id=$1",[blocked]);
  await db.db.exec('SET ROLE gocmay_api');
  app=createApp({db:db.adapter,verifyToken:async t=>identities[t]?{id:identities[t]}:null,authEnabled:true,mode:'live',origins:['http://localhost:3000']});
},60000);
afterAll(async()=>{await db?.close();});

describe('Product administration authorization',()=>{
  const id='00000000-0000-4000-8000-000000000100';
  it.each([
    ['get','/api/admin/products'],['get','/api/admin/categories'],['get','/api/admin/products/'+id],
    ['get','/api/admin/products/'+id+'/inventory'],['post','/api/admin/products'],
    ['put','/api/admin/products/'+id],['post','/api/admin/products/'+id+'/stock'],
  ])('guards %s %s even with forged role/actor values',async(method,path)=>{
    const call=()=> (request(app) as any)[method](path).send({role:'admin',actor_id:admin,...payload});
    await call().expect(401);await auth(call(),'forged').expect(401);
    await auth(call(),'customer').expect(403);await auth(call(),'blocked').expect(403);
  });
  it('allows write preflights only for the configured frontend origin',async()=>{
    const r=await request(app).options('/api/admin/products').set('Origin','http://localhost:3000').set('Access-Control-Request-Method','POST').set('Access-Control-Request-Headers','authorization,content-type').expect(204);
    expect(r.headers['access-control-allow-methods']).toContain('POST');
    const bad=await request(app).options('/api/admin/products').set('Origin','https://other.invalid').set('Access-Control-Request-Method','POST');expect(bad.headers['access-control-allow-origin']).toBeUndefined();
  });
});

describe('Product management and inventory',()=>{
  it('creates an inactive product and its initial stock atomically, recording the verified actor',async()=>{
    const r=await auth(request(app).post('/api/admin/products')).send(payload).expect(201);saved=r.body.item;
    expect(saved.stockQuantity).toBe(10);expect(saved.version).toBe(1);expect(r.headers['cache-control']).toBe('no-store');
    const entries=await db.adapter.query<any>('SELECT * FROM app.inventory_movements WHERE product_id=$1',[saved.id]);
    expect(entries.rows).toHaveLength(1);expect(entries.rows[0].actor_id).toBe(admin);expect(entries.rows[0].quantity_delta).toBe(10);
    await request(app).get('/api/products/'+saved.slug).expect(404);
    const list=await auth(request(app).get('/api/admin/products').query({status:'inactive',q:'ban phim thu'})).expect(200);
    expect(list.body.items.map((p:any)=>p.id)).toContain(saved.id);
  });
  it.each([
    {priceVnd:-1},{priceVnd:1.5},{priceVnd:'250000'},{priceVnd:1000000001},
    {stockQuantity:-1},{stockQuantity:1.5},{stockQuantity:2147483648},
    {slug:'Bad Slug'},{slug:'a'.repeat(101)},{sku:'SKU with spaces'},
    {name:' '},{categoryId:'bad-uuid'},{status:'deleted'},{role:'admin'},
    {color:'url(https://invalid)'},{specs:{key:'x'.repeat(501)}},
    {categoryId:'99999999-0000-4000-8000-000000000001'},
  ])('rejects invalid input without writing: %j',async change=>{
    await auth(request(app).post('/api/admin/products')).send({...payload,sku:'NEW',slug:'new',...change}).expect(400);
    const r=await auth(request(app).get('/api/admin/products').query({q:'NEW'})).expect(200);expect(r.body.total).toBe(0);
  });
  it('returns 409 for duplicate SKU and duplicate slug, with no extra inventory rows',async()=>{
    await auth(request(app).post('/api/admin/products')).send({...payload,slug:'different'}).expect(409);
    await auth(request(app).post('/api/admin/products')).send({...payload,sku:'different'}).expect(409);
    const r=await db.adapter.query('SELECT * FROM app.inventory_movements WHERE product_id=$1',[saved.id]);expect(r.rows).toHaveLength(1);
  });
  it('updates price and visibility, exposes active products and rejects stale edits',async()=>{
    const old=saved;
    const r=await auth(request(app).put('/api/admin/products/'+saved.id)).send(edit(saved,{priceVnd:300000,status:'active'})).expect(200);saved=r.body.item;
    expect(saved.version).toBe(old.version+1);expect(saved.stockQuantity).toBe(10);
    const detail=await request(app).get('/api/products/'+saved.slug).expect(200);expect(detail.body.item.priceVnd).toBe(300000);
    const conflict=await auth(request(app).put('/api/admin/products/'+saved.id)).send(edit(old,{name:'Stale name'})).expect(409);expect(conflict.body.error.code).toBe('VERSION_CONFLICT');
  });
  it('forbids stock changes via ordinary product editing and forged audit actors',async()=>{
    await auth(request(app).put('/api/admin/products/'+saved.id)).send(edit(saved,{stockQuantity:999})).expect(400);
    await auth(request(app).post('/api/admin/products/'+saved.id+'/stock')).send({version:saved.version,stockQuantity:11,reason:'test',actor_id:customer}).expect(400);
  });
  it('records stock changes once, rejects replay, and matches ledger totals',async()=>{
    const old=saved;
    const body={version:saved.version,stockQuantity:7,reason:'Kiểm kê giảm 3'};
    const r=await auth(request(app).post('/api/admin/products/'+saved.id+'/stock')).send(body).expect(200);saved=r.body.item;
    expect(saved.stockQuantity).toBe(7);expect(saved.version).toBe(old.version+1);
    await auth(request(app).post('/api/admin/products/'+saved.id+'/stock')).send(body).expect(409);
    const history=await auth(request(app).get('/api/admin/products/'+saved.id+'/inventory')).expect(200);
    expect(history.body.items).toHaveLength(2);expect(history.body.items[0].quantity_delta).toBe(-3);expect(history.body.items[0].reason).toBe(body.reason);
    const r2=await db.adapter.query<{sum:string}>('SELECT sum(quantity_delta)::text AS sum FROM app.inventory_movements WHERE product_id=$1',[saved.id]);expect(Number(r2.rows[0].sum)).toBe(saved.stockQuantity);
  });
  it('rejects unchanged/negative stock and empty reasons',async()=>{
    for(const body of [{stockQuantity:7,reason:'No change'},{stockQuantity:-1,reason:'Negative'},{stockQuantity:9,reason:' '}])await auth(request(app).post('/api/admin/products/'+saved.id+'/stock')).send({version:saved.version,...body}).expect(400);
  });
  it('only accepts one of two writes based on the same product version',async()=>{
    const results=await Promise.all([11,12].map(stockQuantity=>auth(request(app).post('/api/admin/products/'+saved.id+'/stock')).send({version:saved.version,stockQuantity,reason:'Concurrent edit'})));
    expect(results.map(r=>r.status).sort()).toEqual([200,409]);saved=results.find(r=>r.status===200)!.body.item;
  });
  it('rolls back stock and version when the inventory ledger insert fails',async()=>{
    await owner(()=>db.db.exec("ALTER TABLE app.inventory_movements ADD CONSTRAINT test_force_rollback CHECK(reason<>'FAIL_LEDGER')"));
    try{
      await auth(request(app).post('/api/admin/products/'+saved.id+'/stock')).send({version:saved.version,stockQuantity:25,reason:'FAIL_LEDGER'}).expect(400);
      const r=await auth(request(app).get('/api/admin/products/'+saved.id)).expect(200);expect(r.body.item.stockQuantity).toBe(saved.stockQuantity);expect(r.body.item.version).toBe(saved.version);
    }finally{await owner(()=>db.db.exec('ALTER TABLE app.inventory_movements DROP CONSTRAINT test_force_rollback'));}
  });
  it('rolls back a new product when recording initial stock fails',async()=>{
    await owner(()=>db.db.exec("ALTER TABLE app.inventory_movements ADD CONSTRAINT test_initial_rollback CHECK(reason<>'Tồn kho khi tạo sản phẩm') NOT VALID"));
    try{
      await auth(request(app).post('/api/admin/products')).send({...payload,sku:'ROLLBACK',slug:'rollback'}).expect(400);
      const r=await auth(request(app).get('/api/admin/products').query({q:'ROLLBACK'})).expect(200);expect(r.body.total).toBe(0);
    }finally{await owner(()=>db.db.exec('ALTER TABLE app.inventory_movements DROP CONSTRAINT test_initial_rollback'));}
  });
  it('creates zero stock without an invalid zero movement',async()=>{
    const r=await auth(request(app).post('/api/admin/products')).send({...payload,sku:'ZERO',slug:'zero',stockQuantity:0}).expect(201);
    const rows=await db.adapter.query('SELECT id FROM app.inventory_movements WHERE product_id=$1',[r.body.item.id]);expect(rows.rows).toHaveLength(0);
  });
  it('hides a product from list/detail without deleting its inventory history',async()=>{
    const r=await auth(request(app).put('/api/admin/products/'+saved.id)).send(edit(saved,{status:'inactive'})).expect(200);saved=r.body.item;
    await request(app).get('/api/products/'+saved.slug).expect(404);
    const list=await request(app).get('/api/products').query({q:saved.sku}).expect(200);expect(list.body.total).toBe(0);
    const history=await auth(request(app).get('/api/admin/products/'+saved.id+'/inventory')).expect(200);expect(history.body.items.length).toBeGreaterThan(1);
    await auth(request(app).delete('/api/admin/products/'+saved.id)).expect(404);
  });
  it('rejects malformed ids, absent products and malformed pagination',async()=>{
    await auth(request(app).get('/api/admin/products/not-uuid')).expect(400);
    const id='99999999-0000-4000-8000-000000000001';
    await auth(request(app).get('/api/admin/products/'+id)).expect(404);
    await auth(request(app).put('/api/admin/products/'+id)).send(edit(saved)).expect(404);
    await auth(request(app).post('/api/admin/products/'+id+'/stock')).send({version:1,stockQuantity:1,reason:'test'}).expect(404);
    await auth(request(app).get('/api/admin/products?limit=10000')).expect(400);
  });
  it('rechecks admin privileges and blocked state on subsequent writes',async()=>{
    await owner(()=>db.db.query("UPDATE app.profiles SET role='customer' WHERE id=$1",[admin]));
    try{await auth(request(app).put('/api/admin/products/'+saved.id)).send(edit(saved)).expect(403);}
    finally{await owner(()=>db.db.query("UPDATE app.profiles SET role='admin' WHERE id=$1",[admin]));}
  });
  it('does not grant browser roles table writes, or backend profile/deletion/ledger rewrite rights',async()=>{
    for(const role of ['anon','authenticated']){
      await db.db.exec('RESET ROLE; SET ROLE '+role);
      try{await expect(db.db.query("UPDATE app.products SET price_vnd=0")).rejects.toThrow();}
      finally{await db.db.exec('RESET ROLE; SET ROLE gocmay_api');}
    }
    for(const sql of ["UPDATE app.profiles SET role='admin'",'DELETE FROM app.products','UPDATE app.inventory_movements SET quantity_delta=99','DELETE FROM app.inventory_movements'])await expect(db.db.query(sql)).rejects.toThrow();
  });
});
