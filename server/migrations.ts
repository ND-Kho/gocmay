import {readdir,readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import type {Sql} from './types.js';
export async function migrationFiles(){
  return (await readdir(resolve('database/migrations'))).filter(f=>/^\d{3}_[a-z0-9_]+\.sql$/.test(f)).sort();
}
// Caller must supply one dedicated connection for this whole transaction.
export async function applyMigrations(db:Sql){
  await db.query('BEGIN');
  try{
    await db.query('SELECT pg_advisory_xact_lock(682601)');
    await db.query('CREATE SCHEMA IF NOT EXISTS app');
    await db.query('CREATE TABLE IF NOT EXISTS app.schema_migrations(version text PRIMARY KEY,applied_at timestamptz NOT NULL DEFAULT now())');
    const applied=new Set((await db.query<{version:string}>('SELECT version FROM app.schema_migrations')).rows.map(r=>r.version));
    const added:string[]=[];
    for(const file of await migrationFiles()){
      const version=file.replace(/\.sql$/,'');
      if(applied.has(version))continue;
      await db.query(await readFile(resolve('database/migrations',file),'utf8'));
      await db.query('INSERT INTO app.schema_migrations(version) VALUES($1)',[version]);
      added.push(version);
    }
    await db.query('COMMIT');return added;
  }catch(error){await db.query('ROLLBACK');throw error;}
}
