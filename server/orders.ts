import {Router} from 'express';
import {createHash} from 'node:crypto';
import {z} from 'zod';
import {HttpError} from './http-error.js';
import type {Sql,Profile} from './types.js';
const line=z.object({id:z.string().uuid(),productId:z.string().uuid(),quantity:z.number().int().min(1).max(99),version:z.number().int().positive(),unitPriceVnd:z.number().int().min(0).max(1000000000)}).strict();
const checkout=z.object({idempotencyKey:z.string().uuid(),recipientName:z.string().trim().min(1).max(100),recipientPhone:z.string().trim().regex(/^\+?[0-9]{8,15}$/),shippingAddress:z.string().trim().min(5).max(600),items:z.array(line).min(1).max(100)}).strict().refine(v=>new Set(v.items.map(i=>i.productId)).size===v.items.length&&new Set(v.items.map(i=>i.id)).size===v.items.length);
const states=['pending','confirmed','shipping','delivered','completed','cancelled','returning','returned'] as const;
const transition=z.object({expectedStatus:z.enum(states),status:z.enum(states),reason:z.string().trim().max(500).default('')}).strict();
const cancelCause=z.enum(['customer_choice','other']).default('other');
const returnNote=z.string().trim().min(1).max(500);
const returnLines=z.array(z.object({
  id:z.string().uuid(),
  received:z.number().int().min(0).max(99),
  sellable:z.number().int().min(0).max(99),
}).strict()).min(1).max(100);
const returnPhoto=z.string().trim().max(2048).url().refine(value=>{
  if(!URL.canParse(value))return false;
  const url=new URL(value);
  return url.protocol==='https:' && !url.username && !url.password && !/\s/.test(value);
});
function parse<S extends z.ZodTypeAny>(s:S,v:unknown):z.output<S>{const r=s.safeParse(v);if(!r.success)throw new HttpError(400,'INVALID_INPUT','Thông tin đơn hàng không hợp lệ. Kiểm tra số điện thoại, địa chỉ và giỏ hàng.');return r.data;}
export function ordersRouter(db:Sql,admin=false){
 const router=Router();
 const listQuery=z.object({
  page:z.coerce.number().int().min(1).max(10000).default(1),
  orderNumber:z.string().trim().min(1).max(64).regex(/^[a-z0-9-]+$/i).optional(),
 }).strict().refine(query=>admin||query.orderNumber===undefined);
 router.use((_req,res,next)=>{res.set('Cache-Control','no-store');next();});
 router.get('/',async(req,res)=>{
  const query=listQuery.safeParse(req.query);
  if(!query.success)throw new HttpError(400,'INVALID_ORDER_FILTER','Mã đơn hàng hoặc số trang không hợp lệ.');
  const {page,orderNumber}=query.data;
  const uid=(res.locals.profile as Profile).id;
  const {rows}=await db.query(`SELECT o.id,o.order_number,o.status,o.total_vnd,o.created_at,
    c.status AS cancellation_status,o.payment_status,r.status AS return_status
    FROM app.orders o LEFT JOIN app.order_cancellation_requests c ON c.order_id=o.id
    LEFT JOIN app.order_return_requests r ON r.order_id=o.id
    WHERE ($1::uuid IS NULL OR o.user_id=$1) AND ($2::text IS NULL OR o.order_number=$2)
    ORDER BY o.created_at DESC,o.id LIMIT 21 OFFSET $3`,
    [admin?null:uid,orderNumber?.toUpperCase()??null,(page-1)*20]);
  res.json({items:rows.slice(0,20),page,hasNext:rows.length>20});
 });
 router.param('id',(_req,_res,next,id)=>{parse(z.string().uuid(),id);next();});
 router.get('/:id',async(req,res)=>{
  const r=await db.query<Record<string,unknown>>(`SELECT o.id,order_number,o.status,payment_method,recipient_name,recipient_phone,shipping_address,
    subtotal_vnd,shipping_fee_vnd,total_vnd,created_at,delivered_at,auto_complete_at,payment_status,
    COALESCE(o.status IN ('delivered','completed') AND o.payment_status='paid'
      AND clock_timestamp()<o.delivered_at+interval '168 hours' AND rr.order_id IS NULL,false) AS can_request_return,
    CASE WHEN rr.order_id IS NOT NULL THEN jsonb_build_object(
      'status',rr.status,'reason',rr.reason,'photo_url',rr.photo_url,'requested_at',rr.requested_at,
      'approved_at',rr.approved_at,'approval_reason',rr.approval_reason,'rejected_at',rr.rejected_at,
      'rejection_reason',rr.rejection_reason,'inspected_at',rr.inspected_at,'inspection_note',rr.inspection_note,
      'received_at',rr.received_at,'refund_amount_vnd',rr.refund_amount_vnd::text,'refunded_at',rr.refunded_at,
      'refund_note',CASE WHEN ${admin?'true':'false'} THEN rr.refund_note END
    ) END AS return_request
    FROM app.orders o LEFT JOIN app.order_return_requests rr ON rr.order_id=o.id
    WHERE o.id=$1 ${admin?'':'AND o.user_id=$2'}`,admin?[req.params.id]:[req.params.id,(res.locals.profile as Profile).id]);
  if(!r.rows.length)throw new HttpError(404,'ORDER_NOT_FOUND','Không tìm thấy đơn hàng.');
  const items=await db.query(`SELECT li.id,li.product_name_snapshot,li.sku_snapshot,li.unit_price_vnd,li.quantity,
    li.line_total_vnd,li.returned_received,li.returned_sellable,
    r.rating AS review_rating,r.comment AS review_comment
    FROM app.order_items li LEFT JOIN app.reviews r ON r.product_id=li.product_id AND r.user_id=$2
    WHERE li.order_id=$1 ORDER BY li.id`,[req.params.id,admin?null:(res.locals.profile as Profile).id]);
  const history=await db.query('SELECT from_status,to_status,reason,created_at,actor_kind FROM app.order_status_history WHERE order_id=$1 ORDER BY created_at,id',[req.params.id]);
  const cancellation=await db.query('SELECT status,reason,created_at,decision_reason,reviewed_at,reputation_cause FROM app.order_cancellation_requests WHERE order_id=$1',[req.params.id]);
  const delivery=await db.query('SELECT id,reason,created_at FROM app.order_delivery_events WHERE order_id=$1 ORDER BY created_at,id',[req.params.id]);
  const {return_request:orderReturn,...order}=r.rows[0];
  res.json({order,items:items.rows,history:history.rows,cancellation:cancellation.rows[0]??null,deliveryEvents:delivery.rows,orderReturn});
 });
 if(!admin)router.post('/',async(req,res)=>{
  const input=parse(checkout,req.body);const {idempotencyKey,...body}=input;
  body.items.sort((a,b)=>a.productId.localeCompare(b.productId));
  const hash=createHash('sha256').update(JSON.stringify(body)).digest('hex');
  const r=await db.query<{id:string}>('SELECT app.place_order($1,$2,$3,$4,$5,$6,$7::jsonb) AS id',[(res.locals.profile as Profile).id,idempotencyKey,hash,input.recipientName,input.recipientPhone,input.shippingAddress,JSON.stringify(body.items)]);
  res.json({id:r.rows[0].id});
 });
 if(admin)router.put('/:id/status',async(req,res)=>{
  const input=parse(transition,req.body);
  await db.query('SELECT app.transition_order($1,$2,$3,$4,$5)',[(res.locals.profile as Profile).id,req.params.id,input.expectedStatus,input.status,input.reason]);res.json({updated:true});
 });
 if(!admin)router.put('/:id/items/:item/review',async(req,res)=>{
  const input=z.object({rating:z.number().int().min(1).max(5),comment:z.string().trim().min(1).max(2000)}).strict().safeParse(req.body);
  if(!input.success||!z.string().uuid().safeParse(req.params.item).success)
   throw new HttpError(400,'INVALID_REVIEW','Chọn từ 1 đến 5 sao và viết lý do tối đa 2.000 ký tự.');
  const result=await db.query<{saved:boolean}>('SELECT app.save_product_review($1,$2,$3,$4,$5) AS saved',
   [(res.locals.profile as Profile).id,req.params.id,req.params.item,input.data.rating,input.data.comment]);
  if(!result.rows[0].saved)throw new HttpError(403,'REVIEW_INELIGIBLE','Bạn chưa thể đánh giá sản phẩm từ đơn này.');
  res.json({saved:true});
 });
 if(!admin)router.post('/:id/cancel',async(req,res)=>{
  const input=parse(z.object({expectedStatus:z.enum(['pending','confirmed']),reason:z.string().trim().min(1).max(500),cause:cancelCause}).strict(),req.body);
  const result=await db.query<{outcome:string}>('SELECT app.customer_cancel_order($1,$2,$3,$4,$5) AS outcome',[(res.locals.profile as Profile).id,req.params.id,input.expectedStatus,input.reason,input.cause]);
  res.json(result.rows[0]);
 });
 if(admin)router.put('/:id/cancellation',async(req,res)=>{
  const input=parse(z.object({decision:z.enum(['approved','rejected']),reason:z.string().trim().min(1).max(500),cause:cancelCause}).strict(),req.body);
  await db.query('SELECT app.review_order_cancellation($1,$2,$3,$4,$5)',[(res.locals.profile as Profile).id,req.params.id,input.decision,input.reason,input.cause]);
  res.json({updated:true});
 });
 if(!admin)router.post('/:id/received',async(req,res)=>{
  parse(z.object({}).strict(),req.body);
  await db.query('SELECT app.confirm_order_received($1,$2)',[(res.locals.profile as Profile).id,req.params.id]);res.json({updated:true});
 });
 if(admin)router.post('/:id/delivery-failure',async(req,res)=>{
  const input=parse(z.object({requestKey:z.string().uuid(),reason:z.string().trim().min(1).max(500)}).strict(),req.body);
  await db.query('SELECT app.record_delivery_failure($1,$2,$3,$4)',[(res.locals.profile as Profile).id,req.params.id,input.requestKey,input.reason]);res.json({updated:true});
 });
 if(admin)router.post('/:id/return-received',async(req,res)=>{
  const input=parse(z.object({reason:z.string().trim().min(1).max(500),items:returnLines,cause:z.enum(['refused_delivery','other']).default('other')}).strict(),req.body);
  await db.query('SELECT app.receive_failed_delivery($1,$2,$3,$4::jsonb,$5)',[(res.locals.profile as Profile).id,req.params.id,input.reason,JSON.stringify(input.items),input.cause]);res.json({updated:true});
 });

 if(!admin)router.post('/:id/return-request',async(req,res)=>{
  const {reason,photoUrl}=parse(z.object({reason:returnNote,photoUrl:returnPhoto.optional()}).strict(),req.body);
  const {id:actor} = res.locals.profile as Profile;
  await db.query('SELECT app.request_order_return($1,$2,$3,$4)',[actor,req.params.id,reason,photoUrl??null]);
  res.json({updated:true});
 });
 if(admin)router.post('/:id/return-review',async(req,res)=>{
  const {decision,reason}=parse(z.object({decision:z.enum(['approved','rejected']),reason:returnNote}).strict(),req.body);
  const {id:actor} = res.locals.profile as Profile;
  await db.query('SELECT app.review_order_return($1,$2,$3,$4)',[actor,req.params.id,decision,reason]);
  res.json({updated:true});
 });
 if(admin)router.post('/:id/return-inspection',async(req,res)=>{
  const {note,items,acceptAll}=parse(z.object({note:returnNote,items:returnLines,acceptAll:z.boolean()}).strict(),req.body);
  const {id:actor} = res.locals.profile as Profile;
  await db.query('SELECT app.inspect_order_return($1,$2,$3,$4::jsonb,$5)',[actor,req.params.id,note,JSON.stringify(items),acceptAll]);
  res.json({updated:true});
 });
 if(admin)router.post('/:id/return-refund',async(req,res)=>{
  const {note}=parse(z.object({note:returnNote}).strict(),req.body);
  const {id:actor} = res.locals.profile as Profile;
  await db.query('SELECT app.confirm_order_refund($1,$2,$3)',[actor,req.params.id,note]);
  res.json({updated:true});
 });
 return router;
}
