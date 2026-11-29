import {describe,it,expect} from 'vitest';
import {PGlite} from '@electric-sql/pglite';
import {readFile} from 'node:fs/promises';
import {applyMigrations} from './migrations.js';
import {seedCatalogue} from './seed-data.js';
import type {Sql} from './types.js';
import {sampleProducts} from '../shared/catalogue.js';
async function fixture(){
  const db=new PGlite();
  await db.exec("CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY,email text,raw_user_meta_data jsonb DEFAULT '{}'::jsonb); CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN;");
  const adapter:Sql={query:async<T>(sql:string,params?:unknown[])=>{
    if(params)return {rows:(await db.query<T>(sql,params)).rows};
    const results=await db.exec(sql);return {rows:(results.at(-1)?.rows??[]) as T[]};
  }};
  return {db,adapter};
}
describe('Migration runner',()=>{
  it('creates a fresh database and safely skips applied migrations on rerun',async()=>{
    const {db,adapter}=await fixture();
    try{
      expect(await applyMigrations(adapter)).toEqual(['001_initial','002_product_admin','003_cart','004_orders','005_order_cancellation','006_order_delivery','007_order_returns','008_recommendations','009_product_reviews','010_customer_reputation']);
      expect(await applyMigrations(adapter)).toEqual([]);
      const r=await db.query('SELECT version FROM app.schema_migrations');expect(r.rows).toHaveLength(10);
    }finally{await db.close();}
  },60000);
  it('upgrades milestone 1 without resetting products, accounts or existing stock',async()=>{
    const {db,adapter}=await fixture();
    try{
      await db.exec(await readFile('database/migrations/001_initial.sql','utf8'));
      await db.exec("CREATE TABLE app.schema_migrations(version text PRIMARY KEY,applied_at timestamptz NOT NULL DEFAULT now()); INSERT INTO app.schema_migrations(version) VALUES('001_initial');");
      await seedCatalogue(adapter);
      await db.query('UPDATE app.products SET price_vnd=123456 WHERE id=$1',[sampleProducts[0].id]);
      await db.query("INSERT INTO auth.users(id,raw_user_meta_data) VALUES($1,'{\"display_name\":\"Existing\"}')",['30000000-0000-4000-8000-000000000001']);
      expect(await applyMigrations(adapter)).toEqual(['002_product_admin','003_cart','004_orders','005_order_cancellation','006_order_delivery','007_order_returns','008_recommendations','009_product_reviews','010_customer_reputation']);
      const p=await db.query<any>('SELECT price_vnd,stock_quantity,version FROM app.products WHERE id=$1',[sampleProducts[0].id]);
      expect(Number(p.rows[0].price_vnd)).toBe(123456);expect(p.rows[0].stock_quantity).toBe(sampleProducts[0].stockQuantity);expect(p.rows[0].version).toBe(1);
      const u=await db.query<any>('SELECT display_name,role FROM app.profiles');expect(u.rows[0]).toEqual({display_name:'Existing',role:'customer'});
    }finally{await db.close();}
  },60000);
  it('upgrades 002 without losing an existing cart or administrator role',async()=>{
    const {db,adapter}=await fixture();
    try{
      for(const file of ['001_initial','002_product_admin'])await db.exec(await readFile('database/migrations/'+file+'.sql','utf8'));
      await db.exec("CREATE TABLE app.schema_migrations(version text PRIMARY KEY,applied_at timestamptz NOT NULL DEFAULT now()); INSERT INTO app.schema_migrations(version) VALUES('001_initial'),('002_product_admin');");
      await seedCatalogue(adapter);
      const user='30000000-0000-4000-8000-000000000002';
      await db.query('INSERT INTO auth.users(id) VALUES($1)',[user]);
      await db.query("UPDATE app.profiles SET role='admin' WHERE id=$1",[user]);
      await db.query('INSERT INTO app.cart_items(user_id,product_id,quantity) VALUES($1,$2,2)',[user,sampleProducts[0].id]);
      expect(await applyMigrations(adapter)).toEqual(['003_cart','004_orders','005_order_cancellation','006_order_delivery','007_order_returns','008_recommendations','009_product_reviews','010_customer_reputation']);
      expect(await applyMigrations(adapter)).toEqual([]);
      const cart=await db.query<any>('SELECT user_id,quantity,version FROM app.cart_items');
      expect(cart.rows).toEqual([{user_id:user,quantity:2,version:1}]);
      const profiles=await db.query<any>('SELECT role FROM app.profiles WHERE id=$1',[user]);expect(profiles.rows[0].role).toBe('admin');
    }finally{await db.close();}
  },60000);

});

it('upgrades 004 preserving an existing order and its stock reservation',async()=>{
 const {db,adapter}=await fixture();
 try{
  const versions=['001_initial','002_product_admin','003_cart','004_orders'];
  for(const version of versions)await db.exec(await readFile('database/migrations/'+version+'.sql','utf8'));
  await db.exec('CREATE TABLE app.schema_migrations(version text PRIMARY KEY,applied_at timestamptz NOT NULL DEFAULT now())');
  for(const v of versions)await db.query('INSERT INTO app.schema_migrations(version) VALUES($1)',[v]);
  await seedCatalogue(adapter);
  const user='30000000-0000-4000-8000-000000000009',key='30000000-0000-4000-8000-000000000008',p=sampleProducts[0];
  await db.query('INSERT INTO auth.users(id) VALUES($1)',[user]);
  const c=await db.query<any>('INSERT INTO app.cart_items(user_id,product_id,quantity) VALUES($1,$2,1) RETURNING id,version',[user,p.id]);
  const r=await db.query<any>('SELECT app.place_order($1,$2,$3,$4,$5,$6,$7::jsonb) AS id',[user,key,'a'.repeat(64),'Existing customer','0901234567','123 Existing address',JSON.stringify([{id:c.rows[0].id,version:c.rows[0].version,productId:p.id,quantity:1,unitPriceVnd:p.priceVnd}])]);
  expect(await applyMigrations(adapter)).toEqual(['005_order_cancellation','006_order_delivery','007_order_returns','008_recommendations','009_product_reviews','010_customer_reputation']);
  expect(await applyMigrations(adapter)).toEqual([]);
  expect((await db.query<any>('SELECT stock_quantity FROM app.products WHERE id=$1',[p.id])).rows[0].stock_quantity).toBe(p.stockQuantity-1);
  expect((await db.query<any>('SELECT recipient_name FROM app.orders WHERE id=$1',[r.rows[0].id])).rows[0].recipient_name).toBe('Existing customer');
  await db.query("SELECT app.customer_cancel_order($1,$2,'pending','Changed mind')",[user,r.rows[0].id]);
  expect((await db.query<any>('SELECT stock_quantity FROM app.products WHERE id=$1',[p.id])).rows[0].stock_quantity).toBe(p.stockQuantity);
 }finally{await db.close();}
},60000);
it('upgrades 005 without inventing payment evidence for previously completed orders',async()=>{
 const {db,adapter}=await fixture();
 try{
  const versions=['001_initial','002_product_admin','003_cart','004_orders','005_order_cancellation'];
  for(const v of versions)await db.exec(await readFile('database/migrations/'+v+'.sql','utf8'));
  await db.exec('CREATE TABLE app.schema_migrations(version text PRIMARY KEY,applied_at timestamptz NOT NULL DEFAULT now())');
  for(const v of versions)await db.query('INSERT INTO app.schema_migrations(version) VALUES($1)',[v]);
  const uid='30000000-0000-4000-8000-000000000010';
  await db.query('INSERT INTO auth.users(id) VALUES($1)',[uid]);
  await db.query("INSERT INTO app.orders(order_number,user_id,status,recipient_name,recipient_phone,shipping_address,subtotal_vnd,shipping_fee_vnd,total_vnd,idempotency_key,request_hash,completed_at) VALUES('OLD-COMPLETED',$1,'completed','Old user','0901234567','Old address',100000,30000,130000,$1,$2,now())",[uid,'a'.repeat(64)]);
  expect(await applyMigrations(adapter)).toEqual(['006_order_delivery','007_order_returns','008_recommendations','009_product_reviews','010_customer_reputation']);
  expect(await applyMigrations(adapter)).toEqual([]);
  const r=await db.query<any>("SELECT status,payment_status,delivered_at,auto_complete_at,completed_at FROM app.orders WHERE order_number='OLD-COMPLETED'");
  expect(r.rows[0]).toMatchObject({status:'completed',payment_status:'legacy_unknown',delivered_at:null,auto_complete_at:null});expect(r.rows[0].completed_at).not.toBeNull();
 }finally{await db.close();}
},60000);

it('applies 007 to a pre-existing paid order while preserving delivery, completion and price',async()=>{
  const {db,adapter}=await fixture();
  const versions=['001_initial','002_product_admin','003_cart','004_orders','005_order_cancellation','006_order_delivery'];
  try{
    for(const version of versions)await db.exec(await readFile('database/migrations/'+version+'.sql','utf8'));
    await db.exec('CREATE TABLE app.schema_migrations(version text PRIMARY KEY,applied_at timestamptz NOT NULL DEFAULT now())');
    for(const version of versions)await db.query('INSERT INTO app.schema_migrations(version) VALUES($1)',[version]);
    const user='30000000-0000-4000-8000-000000000011';
    await db.query('INSERT INTO auth.users(id) VALUES($1)',[user]);
    await db.query(`INSERT INTO app.orders(order_number,user_id,status,recipient_name,recipient_phone,shipping_address,
      subtotal_vnd,shipping_fee_vnd,total_vnd,idempotency_key,request_hash,completed_at,delivered_at,auto_complete_at,payment_status)
      VALUES('PAID-BEFORE-007',$1,'completed','Existing buyer','0901234567','Old address',
      100000,30000,130000,$1,$2,now(),now()-interval '1 day',now()+interval '6 days','paid')`,[user,'b'.repeat(64)]);
    const sql="SELECT id,status,payment_status,total_vnd,delivered_at,completed_at FROM app.orders WHERE order_number='PAID-BEFORE-007'";
    const before=(await db.query<{id:string}>(sql)).rows[0];
    expect(await applyMigrations(adapter)).toEqual(['007_order_returns','008_recommendations','009_product_reviews','010_customer_reputation']);
    expect(await applyMigrations(adapter)).toEqual([]);
    expect((await db.query(sql)).rows[0]).toEqual(before);
    await db.query('SELECT app.request_order_return($1,$2,$3,$4)',[user,before.id,'Muốn trả hàng',null]);
    expect((await db.query('SELECT status FROM app.order_return_requests WHERE order_id=$1',[before.id])).rows).toEqual([{status:'pending'}]);
  }finally{await db.close();}
},60_000);
