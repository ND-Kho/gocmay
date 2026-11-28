import {Pool,Client} from 'pg';
import {PGlite} from '@electric-sql/pglite';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import type {Sql} from './types.js';
import {seedCatalogue} from './seed-data.js';
import {migrationFiles} from './migrations.js';

export function connectionOptions(url:string){
  const parsed=new URL(url);
  if(!['postgres:','postgresql:'].includes(parsed.protocol))throw new Error('Invalid database URL protocol');
  // pg URL ssl options can replace the explicit verification settings below.
  for(const key of ['sslmode','sslcert','sslkey','sslrootcert'])parsed.searchParams.delete(key);
  return {connectionString:parsed.toString(),ssl:process.env.DATABASE_SSL==='false'?false:{rejectUnauthorized:true,...(process.env.DATABASE_CA_BASE64?{ca:Buffer.from(process.env.DATABASE_CA_BASE64,'base64').toString('utf8')}:{})}};
}
export async function createPreviewDatabase(){
  const db=new PGlite();
  // Auth stand-in is confined to ephemeral preview/tests. Never apply this to Supabase.
  await db.exec(`CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY,email text,raw_user_meta_data jsonb DEFAULT '{}'::jsonb); CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN;`);
  for(const file of await migrationFiles())await db.exec(await readFile(resolve('database/migrations',file),'utf8'));
  const adapter:Sql={query:async<T>(text:string,params:unknown[]=[])=>({rows:(await db.query<T>(text,params)).rows})};
  await seedCatalogue(adapter);
  return {db,adapter,close:()=>db.close()};
}
export function createPoolDatabase(url:string){
  const pool=new Pool({...connectionOptions(url),max:5,connectionTimeoutMillis:10000});
  const adapter:Sql={query:async<T>(text:string,params:unknown[]=[])=>({rows:(await pool.query(text,params)).rows as T[]})};
  return {pool,adapter,close:()=>pool.end()};
}
export async function administrativeClient(){
  const url=process.env.MIGRATION_DATABASE_URL;
  if(!url)throw new Error('Set MIGRATION_DATABASE_URL in your local .env before running database scripts.');
  const client=new Client(connectionOptions(url)); await client.connect(); return client;
}
