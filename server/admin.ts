import {Router} from 'express';
import {z} from 'zod';
import type {Sql,Profile} from './types.js';
import type {AdminProduct} from '../shared/admin.js';
import {HttpError} from './http-error.js';
import {mapProduct} from './product.js';

const version=z.number().int().min(1).max(2147483646);
const stock=z.number().int().min(0).max(2147483647);
const fields=z.object({
  categoryId:z.string().uuid(),
  sku:z.string().trim().min(1).max(64).regex(/^[a-zA-Z0-9._-]+$/).transform(s=>s.toUpperCase()),
  slug:z.string().trim().min(1).max(100).regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
  name:z.string().trim().min(1).max(160), description:z.string().trim().max(10000),
  priceVnd:z.number().int().min(0).max(1_000_000_000),
  status:z.enum(['active','inactive']), color:z.string().regex(/^#[0-9a-fA-F]{6}$/),
  specs:z.record(z.string().trim().min(1).max(80),z.string().trim().min(1).max(500))
    .refine(v=>Object.keys(v).length<=30 && Object.keys(v).every(k=>!['__proto__','constructor','prototype'].includes(k))),
}).strict();
const createSchema=fields.extend({stockQuantity:stock}).strict();
const editSchema=fields.extend({version}).strict();
const stockSchema=z.object({version,stockQuantity:stock,reason:z.string().trim().min(1).max(500)}).strict();
const listSchema=z.object({q:z.string().trim().max(100).optional(),status:z.enum(['active','inactive']).optional(),
  page:z.coerce.number().int().min(1).max(10000).default(1),limit:z.coerce.number().int().min(1).max(48).default(12)}).strict();
function parse<S extends z.ZodTypeAny>(schema:S,data:unknown):z.output<S>{
  const result=schema.safeParse(data);
  if(!result.success)throw new HttpError(400,'INVALID_INPUT','Dữ liệu không hợp lệ. Kiểm tra các trường, định dạng và giới hạn số.');
  return result.data;
}
function mapAdmin(row:Record<string,any>):AdminProduct{return {...mapProduct(row),status:row.status,version:row.version};}
const projection='p.*, c.slug AS category_slug';

// Mounted only after authenticate + requireAdmin in app.ts. Body/query never supply identity.
export function adminRouter(db:Sql){
  const router=Router();
  router.get('/categories',async(_req,res)=>{
    const r=await db.query('SELECT id,slug,name,description,is_active FROM app.categories ORDER BY sort_order,id');
    res.json({items:r.rows});
  });
  router.get('/products',async(req,res)=>{
    const q=parse(listSchema,req.query),values:unknown[]=[],where=['true'];
    if(q.q){values.push('%'+q.q.replace(/[\\%_]/g,'\\$&')+'%');where.push(`app.search_key(p.name || ' ' || p.sku) LIKE app.search_key($${values.length})`);}
    if(q.status){values.push(q.status);where.push(`p.status=$${values.length}`);}
    const clause=where.join(' AND ');
    const count=await db.query<{total:number}>(`SELECT count(*)::int AS total FROM app.products p WHERE ${clause}`,values);
    values.push(q.limit,(q.page-1)*q.limit);
    const rows=await db.query(`SELECT ${projection} FROM app.products p JOIN app.categories c ON c.id=p.category_id WHERE ${clause} ORDER BY p.created_at DESC,p.id LIMIT $${values.length-1} OFFSET $${values.length}`,values);
    res.json({items:rows.rows.map(mapAdmin),total:count.rows[0].total,page:q.page,limit:q.limit});
  });
  router.param('id',(req,_res,next,id)=>{parse(z.string().uuid(),id);next();});
  router.get('/products/:id',async(req,res)=>{
    const r=await db.query(`SELECT ${projection} FROM app.products p JOIN app.categories c ON c.id=p.category_id WHERE p.id=$1`,[req.params.id]);
    if(!r.rows.length)throw new HttpError(404,'NOT_FOUND','Không tìm thấy sản phẩm.');
    res.json({item:mapAdmin(r.rows[0])});
  });
  async function categoryExists(id:string){
    const r=await db.query('SELECT id FROM app.categories WHERE id=$1 AND is_active=true',[id]);
    if(!r.rows.length)throw new HttpError(400,'INVALID_CATEGORY','Danh mục không tồn tại hoặc đã ngừng hoạt động.');
  }
  async function noUpdate(id:string){
    const r=await db.query('SELECT id FROM app.products WHERE id=$1',[id]);
    if(!r.rows.length)throw new HttpError(404,'NOT_FOUND','Không tìm thấy sản phẩm.');
    throw new HttpError(409,'VERSION_CONFLICT','Sản phẩm đã thay đổi. Hãy tải lại sản phẩm và kiểm tra trước khi lưu.');
  }
  router.post('/products',async(req,res)=>{
    const p=parse(createSchema,req.body);await categoryExists(p.categoryId);
    // One SQL statement: failure to record initial stock also rolls back the product.
    const rows=await db.query(`WITH created AS (
      INSERT INTO app.products(category_id,sku,slug,name,description,price_vnd,status,attributes,stock_quantity)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *
    ), movement AS (
      INSERT INTO app.inventory_movements(product_id,actor_id,kind,quantity_delta,reason)
      SELECT id,$10,'initial_stock',stock_quantity,'Tồn kho khi tạo sản phẩm' FROM created WHERE stock_quantity>0
    ) SELECT ${projection} FROM created p JOIN app.categories c ON c.id=p.category_id`,
    [p.categoryId,p.sku,p.slug,p.name,p.description,p.priceVnd,p.status,JSON.stringify({color:p.color,specs:p.specs}),p.stockQuantity,(res.locals.profile as Profile).id]);
    res.status(201).json({item:mapAdmin(rows.rows[0])});
  });
  router.put('/products/:id',async(req,res)=>{
    const p=parse(editSchema,req.body);await categoryExists(p.categoryId);
    // Stock is deliberately excluded: all stock changes must use the audited stock endpoint.
    const r=await db.query(`WITH changed AS (
      UPDATE app.products SET category_id=$3,sku=$4,slug=$5,name=$6,description=$7,price_vnd=$8,status=$9,attributes=$10
      WHERE id=$1 AND version=$2 RETURNING *
    ) SELECT ${projection} FROM changed p JOIN app.categories c ON c.id=p.category_id`,
    [req.params.id,p.version,p.categoryId,p.sku,p.slug,p.name,p.description,p.priceVnd,p.status,JSON.stringify({color:p.color,specs:p.specs})]);
    if(!r.rows.length)await noUpdate(req.params.id);
    res.json({item:mapAdmin(r.rows[0])});
  });
  router.post('/products/:id/stock',async(req,res)=>{
    const input=parse(stockSchema,req.body);
    // Row lock + version prevent lost updates; RETURNING passes the delta to the ledger.
    // Retrying an already-committed request with the same version returns 409, not a second movement.
    const r=await db.query(`WITH original AS MATERIALIZED (
      SELECT id,stock_quantity FROM app.products WHERE id=$1 AND version=$2 FOR UPDATE
    ), changed AS (
      UPDATE app.products p SET stock_quantity=$3 FROM original o
      WHERE p.id=o.id AND p.version=$2 AND p.stock_quantity<>$3
      RETURNING p.*,($3::int-o.stock_quantity) AS delta
    ), movement AS (
      INSERT INTO app.inventory_movements(product_id,actor_id,kind,quantity_delta,reason)
      SELECT id,$4,'manual_adjustment',delta,$5 FROM changed
    ) SELECT ${projection} FROM changed p JOIN app.categories c ON c.id=p.category_id`,
    [req.params.id,input.version,input.stockQuantity,(res.locals.profile as Profile).id,input.reason]);
    if(!r.rows.length){
      const current=await db.query<{version:number}>('SELECT version FROM app.products WHERE id=$1',[req.params.id]);
      if(current.rows[0]?.version===input.version)throw new HttpError(400,'STOCK_UNCHANGED','Số lượng tồn kho chưa thay đổi.');
      await noUpdate(req.params.id);
    }
    res.json({item:mapAdmin(r.rows[0])});
  });
  router.get('/products/:id/inventory',async(req,res)=>{
    const exists=await db.query('SELECT id FROM app.products WHERE id=$1',[req.params.id]);
    if(!exists.rows.length)throw new HttpError(404,'NOT_FOUND','Không tìm thấy sản phẩm.');
    const r=await db.query(`SELECT m.id,m.kind,m.quantity_delta,m.reason,m.created_at,u.display_name AS actor_name
      FROM app.inventory_movements m LEFT JOIN app.profiles u ON u.id=m.actor_id
      WHERE m.product_id=$1 ORDER BY m.created_at DESC,m.id DESC LIMIT 50`,[req.params.id]);
    res.json({items:r.rows});
  });
  return router;
}
