import {Router} from 'express';
import {z} from 'zod';
import type {Sql,Profile} from './types.js';
import type {Cart,CartItem} from '../shared/cart.js';
import {HttpError} from './http-error.js';
const quantity=z.number().int().min(1).max(99);
const version=z.number().int().min(1).max(2147483646);
const addSchema=z.object({productId:z.string().uuid(),quantity}).strict();
const editSchema=z.object({quantity,version}).strict();
const deleteSchema=z.object({version}).strict();
function parse<S extends z.ZodTypeAny>(schema:S,value:unknown):z.output<S>{
  const r=schema.safeParse(value);
  if(!r.success)throw new HttpError(400,'INVALID_INPUT','Dữ liệu giỏ hàng không hợp lệ. Số lượng phải là số nguyên từ 1 đến 99.');
  return r.data;
}
export function cartRouter(db:Sql){
  const router=Router();
  // Every query is scoped by the subject verified in authenticate, never a body user_id.
  const owner=(res:{locals:Record<string,any>})=>(res.locals.profile as Profile).id;
  async function owned(id:string,userId:string){
    const r=await db.query<{product_id:string;version:number}>('SELECT product_id,version FROM app.cart_items WHERE id=$1 AND user_id=$2',[id,userId]);
    if(!r.rows[0])throw new HttpError(404,'CART_ITEM_NOT_FOUND','Không tìm thấy sản phẩm trong giỏ hàng của bạn.');
    return r.rows[0];
  }
  function conflict(){throw new HttpError(409,'CART_VERSION_CONFLICT','Giỏ hàng đã thay đổi ở nơi khác. Hãy tải lại giỏ trước khi sửa.');}
  router.get('/',async(req,res)=>{
    parse(z.object({}).strict(),req.query);
    const r=await db.query<any>(`SELECT ci.id,ci.product_id,ci.quantity,ci.version,p.name,p.slug,p.price_vnd,
      p.stock_quantity,p.status,p.attributes,c.slug AS category_slug,c.is_active
      FROM app.cart_items ci JOIN app.products p ON p.id=ci.product_id JOIN app.categories c ON c.id=p.category_id
      WHERE ci.user_id=$1 ORDER BY ci.created_at,ci.id`,[owner(res)]);
    const items:CartItem[]=r.rows.map(row=>({id:row.id,productId:row.product_id,name:row.name,slug:row.slug,categorySlug:row.category_slug,color:row.attributes?.color??'#d5d1c6',
      quantity:row.quantity,version:row.version,unitPriceVnd:Number(row.price_vnd),lineTotalVnd:Number(row.price_vnd)*row.quantity,stockQuantity:row.stock_quantity,
      availability:row.status!=='active'||!row.is_active?'inactive':row.quantity>row.stock_quantity?'insufficient_stock':'available'}));
    const cart:Cart={items,totalQuantity:items.reduce((n,i)=>n+i.quantity,0),subtotalVnd:items.filter(i=>i.availability==='available').reduce((n,i)=>n+i.lineTotalVnd,0),hasUnavailableItems:items.some(i=>i.availability!=='available')};
    res.json(cart);
  });
  router.post('/items',async(req,res)=>{
    const input=parse(addSchema,req.body);
    // Lock the product for this statement's stock check. Cart quantities do not reserve stock.
    // UPSERT increments the current quantity, avoiding duplicate rows/lost increments across tabs.
    const r=await db.query(`WITH available AS MATERIALIZED (
      SELECT p.id,p.stock_quantity FROM app.products p JOIN app.categories c ON c.id=p.category_id
      WHERE p.id=$2 AND p.status='active' AND c.is_active=true FOR UPDATE OF p
    ) INSERT INTO app.cart_items AS cart(user_id,product_id,quantity)
      SELECT $1,id,$3 FROM available WHERE stock_quantity >= $3
      ON CONFLICT(user_id,product_id) DO UPDATE SET quantity=cart.quantity+EXCLUDED.quantity
      WHERE cart.quantity+EXCLUDED.quantity<=LEAST((SELECT stock_quantity FROM available),99)
      RETURNING id,quantity,version`,[owner(res),input.productId,input.quantity]);
    if(!r.rows.length)throw new HttpError(409,'CART_PRODUCT_UNAVAILABLE','Không thể thêm: sản phẩm ngừng bán, không đủ tồn kho hoặc số lượng trong giỏ sẽ vượt 99.');
    res.status(200).json({item:r.rows[0]});
  });
  router.param('id',(_req,_res,next,id)=>{parse(z.string().uuid(),id);next();});
  router.put('/items/:id',async(req,res)=>{
    const input=parse(editSchema,req.body),userId=owner(res),current=await owned(req.params.id,userId);
    if(current.version!==input.version)conflict();
    const r=await db.query(`WITH available AS MATERIALIZED (
      SELECT p.id FROM app.products p JOIN app.categories c ON c.id=p.category_id
      WHERE p.id=$4 AND p.status='active' AND c.is_active=true AND p.stock_quantity >= $3 FOR UPDATE OF p
    ) UPDATE app.cart_items SET quantity=$3
      WHERE id=$1 AND user_id=$2 AND version=$5 AND product_id IN (SELECT id FROM available)
      RETURNING id,quantity,version`,[req.params.id,userId,input.quantity,current.product_id,input.version]);
    if(!r.rows.length){
      const latest=await owned(req.params.id,userId);if(latest.version!==input.version)conflict();
      throw new HttpError(409,'CART_PRODUCT_UNAVAILABLE','Sản phẩm ngừng bán hoặc không đủ tồn kho. Hãy tải lại giỏ để kiểm tra.');
    }
    res.json({item:r.rows[0]});
  });
  router.delete('/items/:id',async(req,res)=>{
    const input=parse(deleteSchema,req.body),userId=owner(res);
    const r=await db.query('DELETE FROM app.cart_items WHERE id=$1 AND user_id=$2 AND version=$3 RETURNING id',[req.params.id,userId,input.version]);
    if(!r.rows.length){await owned(req.params.id,userId);conflict();}
    res.json({removed:true});
  });
  return router;
}
