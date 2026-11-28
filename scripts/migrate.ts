import 'dotenv/config';
import {administrativeClient} from '../server/database.js';
import {applyMigrations} from '../server/migrations.js';
const db=await administrativeClient();
try{
  const added=await applyMigrations(db);
  console.log(added.length?added.map(v=>`Migration ${v} applied.`).join('\n'):'All migrations already applied.');
}catch(error){
  const code=(error as {code?:string}).code;
  console.error(`Migration failed${code?` (code ${code})`:''}. No partial migration was committed.`);
  process.exitCode=1;
}finally{await db.end();}
