import {beforeAll,afterAll,describe,it,expect} from 'vitest';
import request from 'supertest';
import {createPreviewDatabase} from './database.js';
import {createApp} from './app.js';
import {seedCatalogue} from './seed-data.js';
import {sampleProducts} from '../shared/catalogue.js';

const customer='10000000-0000-4000-8000-000000000001',admin='10000000-0000-4000-8000-000000000002',blocked='10000000-0000-4000-8000-000000000003';
let database:Awaited<ReturnType<typeof createPreviewDatabase>>;
let app:ReturnType<typeof createApp>;
const identities:Record<string,string>={'valid-customer':customer,'valid-admin':admin,'blocked-user':blocked};
async function privileged<T>(action:()=>Promise<T>){await database.db.exec('RESET ROLE');try{return await action();}finally{await database.db.exec('SET ROLE gocmay_api');}}
beforeAll(async()=>{
  database=await createPreviewDatabase();
  for(const [id,name] of [[customer,'Khách mẫu'],[admin,'Quản trị mẫu'],[blocked,'Khách bị khóa']])await database.db.query('INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES($1,$2,$3)',[id,id+'@example.invalid',JSON.stringify({display_name:name})]);
  await database.db.query("UPDATE app.profiles SET role='admin' WHERE id=$1",[admin]);
  await database.db.query("UPDATE app.profiles SET status='blocked' WHERE id=$1",[blocked]);
  await database.db.exec('SET ROLE gocmay_api');
  app=createApp({db:database.adapter,verifyToken:async token=>identities[token]?{id:identities[token]}:null,authEnabled:true,mode:'live',origins:['https://shop.example.invalid']});
},60000);
afterAll(async()=>{if(database)await database.close();});

describe('Catalogue API against PostgreSQL engine',()=>{
  it('returns five categories and forty active seed products',async()=>{
    const c=await request(app).get('/api/categories').expect(200);expect(c.body.items).toHaveLength(5);expect(c.body.items.reduce((n:number,v:any)=>n+v.count,0)).toBe(40);
    const p=await request(app).get('/api/products').expect(200);expect(p.body.total).toBe(40);expect(p.body.items).toHaveLength(12);expect(typeof p.body.items[0].priceVnd).toBe('number');
  });
  it('combines category, stock and price filters',async()=>{
    const r=await request(app).get('/api/products?category=mouse&maxPrice=500000&inStock=true&sort=price_asc').expect(200);
    expect(r.body.items.length).toBeGreaterThan(0);expect(r.body.items.every((p:any)=>p.categorySlug==='mouse'&&p.priceVnd<=500000&&p.stockQuantity>0)).toBe(true);
    expect(r.body.items.map((p:any)=>p.priceVnd)).toEqual([...r.body.items.map((p:any)=>p.priceVnd)].sort((a:number,b:number)=>a-b));
  });
  it('paginates without overlap and retrieves product details',async()=>{
    const a=await request(app).get('/api/products?page=1').expect(200),b=await request(app).get('/api/products?page=2').expect(200);
    expect(a.body.items.some((p:any)=>b.body.items.some((v:any)=>v.id===p.id))).toBe(false);
    const detail=await request(app).get('/api/products/'+a.body.items[0].slug).expect(200);expect(detail.body.item.id).toBe(a.body.items[0].id);
  });
  it.each(['limit=1000','page=-1','sort=name;drop table','minPrice=1000&maxPrice=1','inStock=banana','role=admin'])('rejects invalid query %s',async query=>{await request(app).get('/api/products?'+query).expect(400);});
  it('treats SQL injection text as a search value',async()=>{
    const r=await request(app).get('/api/products').query({q:"' OR 1=1; --"}).expect(200);expect(r.body.total).toBe(0);
    await request(app).get('/api/products').expect(200);
  });
  it('searches Vietnamese names with or without accents',async()=>{
    const a=await request(app).get('/api/products').query({q:'bàn phím'}).expect(200);
    const b=await request(app).get('/api/products').query({q:'BAN PHIM'}).expect(200);
    expect(a.body.total).toBe(8);expect(b.body.total).toBe(8);expect(a.body.items.map((p:any)=>p.id)).toEqual(b.body.items.map((p:any)=>p.id));
  });
  it('hides inactive products on both list and detail endpoints',async()=>{
    const p=sampleProducts[0];
    await privileged(()=>database.db.query("UPDATE app.products SET status='inactive' WHERE id=$1",[p.id]));
    try{const r=await request(app).get('/api/products?limit=48').expect(200);expect(r.body.total).toBe(39);expect(r.body.items.some((v:any)=>v.id===p.id)).toBe(false);await request(app).get('/api/products/'+p.slug).expect(404);}
    finally{await privileged(()=>database.db.query("UPDATE app.products SET status='active' WHERE id=$1",[p.id]));}
  });
});
describe('Server authorization',()=>{
  it('rejects missing and invalid access tokens',async()=>{await request(app).get('/api/me').expect(401);await request(app).get('/api/me').set('Authorization','Bearer forged').expect(401);});
  it('uses the verified subject rather than client user_id',async()=>{const r=await request(app).get('/api/me?user_id='+admin).set('Authorization','Bearer valid-customer').expect(200);expect(r.body.profile.id).toBe(customer);expect(r.body.profile.role).toBe('customer');expect(r.headers['cache-control']).toBe('no-store');});
  it('rejects a customer accessing admin data',async()=>{await request(app).get('/api/admin/summary').set('Authorization','Bearer valid-customer').expect(403);});
  it('allows the database-designated administrator',async()=>{const r=await request(app).get('/api/admin/summary').set('Authorization','Bearer valid-admin').expect(200);expect(r.body.summary.products).toBe(40);expect(r.body.summary.categories).toBe(5);});
  it('rejects a blocked account with otherwise valid identity',async()=>{const r=await request(app).get('/api/me').set('Authorization','Bearer blocked-user').expect(403);expect(r.body.error.code).toBe('ACCOUNT_BLOCKED');});
  it('checks account state again on the next request',async()=>{
    await privileged(()=>database.db.query("UPDATE app.profiles SET status='blocked' WHERE id=$1",[customer]));
    try{await request(app).get('/api/me').set('Authorization','Bearer valid-customer').expect(403);}finally{await privileged(()=>database.db.query("UPDATE app.profiles SET status='active' WHERE id=$1",[customer]));}
    await request(app).get('/api/me').set('Authorization','Bearer valid-customer').expect(200);
  });
  it('fails closed when authentication is not configured',async()=>{const previewApp=createApp({db:database.adapter,verifyToken:async()=>({id:admin}),authEnabled:false,mode:'preview',origins:[]});const r=await request(previewApp).get('/api/admin/summary').set('Authorization','Bearer anything').expect(503);expect(r.body.error.code).toBe('AUTH_NOT_CONFIGURED');});
  it('only emits CORS permission for an allowed origin',async()=>{const good=await request(app).get('/api/categories').set('Origin','https://shop.example.invalid');expect(good.headers['access-control-allow-origin']).toBe('https://shop.example.invalid');const bad=await request(app).get('/api/categories').set('Origin','https://other.example.invalid');expect(bad.headers['access-control-allow-origin']).toBeUndefined();});
});
describe('Migration and database privileges',()=>{
  it('creates all seventeen business tables with RLS enabled',async()=>{
    const r=await privileged(()=>database.db.query<{name:string;enabled:boolean}>("SELECT c.relname AS name,c.relrowsecurity AS enabled FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='app' AND c.relkind='r'"));
    expect(r.rows).toHaveLength(17);expect(r.rows.every(row=>row.enabled)).toBe(true);
  });
  it('never grants an administrative role through signup metadata',async()=>{
    const id='10000000-0000-4000-8000-000000000004';
    await privileged(()=>database.db.query('INSERT INTO auth.users(id,raw_user_meta_data) VALUES($1,$2)',[id,JSON.stringify({display_name:'X',role:'admin',status:'active'})]));
    const r=await database.adapter.query<{role:string}>('SELECT role FROM app.profiles WHERE id=$1',[id]);expect(r.rows[0].role).toBe('customer');
  });
  it('forbids direct browser-role access to business tables',async()=>{
    for(const role of ['anon','authenticated']){
      await database.db.exec('RESET ROLE; SET ROLE '+role);
      try{await expect(database.db.query('SELECT * FROM app.profiles')).rejects.toThrow();await expect(database.db.query('SELECT * FROM app.products')).rejects.toThrow();}finally{await database.db.exec('RESET ROLE; SET ROLE gocmay_api');}
    }
  });
  it('does not grant deletion or profile administration to the API role',async()=>{await expect(database.db.query('DELETE FROM app.products')).rejects.toThrow();await expect(database.db.query("UPDATE app.profiles SET role='admin'")).rejects.toThrow();});
  it('rejects negative stock and an out-of-range review score',async()=>{
    await privileged(async()=>{await expect(database.db.query('UPDATE app.products SET stock_quantity=-1 WHERE id=$1',[sampleProducts[0].id])).rejects.toThrow();await expect(database.db.query('INSERT INTO app.reviews(user_id,product_id,rating,comment) VALUES($1,$2,6,$3)',[customer,sampleProducts[0].id,'Điểm không hợp lệ'])).rejects.toThrow();});
  });
  it('matches initial stock to inventory movement totals',async()=>{
    const r=await privileged(()=>database.db.query("SELECT p.id FROM app.products p LEFT JOIN app.inventory_movements m ON m.product_id=p.id GROUP BY p.id HAVING p.stock_quantity<>COALESCE(sum(m.quantity_delta),0)"));expect(r.rows).toHaveLength(0);
  });
  it('can seed again without duplicate products or inventory entries',async()=>{
    const before=await privileged(()=>database.db.query<{count:number}>('SELECT count(*)::int AS count FROM app.inventory_movements'));
    await privileged(()=>seedCatalogue(database.adapter));
    const after=await privileged(()=>database.db.query<{count:number}>('SELECT count(*)::int AS count FROM app.inventory_movements'));
    expect(after.rows[0].count).toBe(before.rows[0].count);const p=await request(app).get('/api/products').expect(200);expect(p.body.total).toBe(40);
  });
});
