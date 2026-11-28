import 'dotenv/config';
import {administrativeClient} from '../server/database.js';
import {seedCatalogue} from '../server/seed-data.js';
const db=await administrativeClient();
try{await seedCatalogue(db);console.log('Sample catalogue seeded. Existing products and stock were preserved.');}catch{console.error('Seed failed and was rolled back.');process.exitCode=1;}finally{await db.end();}
