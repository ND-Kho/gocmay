import {categories,sampleProducts} from '../shared/catalogue.js';
import type {Sql} from './types.js';
export async function seedCatalogue(db:Sql){
  await db.query('BEGIN');
  try{
    for(const [i,c] of categories.entries())await db.query('INSERT INTO app.categories(id,slug,name,description,sort_order) VALUES($1,$2,$3,$4,$5) ON CONFLICT(id) DO NOTHING',[c.id,c.slug,c.name,c.description,i]);
    for(const p of sampleProducts){
      const result=await db.query<{id:string}>(`INSERT INTO app.products(id,category_id,sku,slug,name,description,price_vnd,stock_quantity,attributes,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT(id) DO NOTHING RETURNING id`,[p.id,p.categoryId,p.sku,p.slug,p.name,p.description,p.priceVnd,p.stockQuantity,JSON.stringify({color:p.color,specs:p.specs}),p.createdAt]);
      if(result.rows.length && p.stockQuantity>0)await db.query("INSERT INTO app.inventory_movements(product_id,kind,quantity_delta,reason) VALUES($1,'initial_stock',$2,'Khởi tạo dữ liệu minh họa')",[p.id,p.stockQuantity]);
    }
    await db.query('COMMIT');
  }catch(err){await db.query('ROLLBACK');throw err;}
}
