import {Router} from 'express';
import {z} from 'zod';
import {HttpError} from './http-error.js';
import type {Profile, Sql} from './types.js';

const uuid=z.string().uuid();
const pageSchema=z.coerce.number().int().min(1).max(10000).default(1);

function parse<T extends z.ZodTypeAny>(schema:T,input:unknown):z.output<T> {
  const result=schema.safeParse(input);
  if(!result.success)throw new HttpError(400,'INVALID_CUSTOMER_INPUT','Thông tin khách hàng hoặc lịch sử điểm không hợp lệ.');
  return result.data;
}

async function reputation(db:Sql,id:string,page:number) {
  const summary=await db.query('SELECT * FROM app.customer_reputation($1,statement_timestamp())',[id]);
  const history=await db.query(`SELECT e.order_id,o.order_number,e.kind,e.deduction,e.reason,
    e.recorded_at,e.restored_at,e.restore_reason
    FROM app.customer_reputation_events e JOIN app.orders o ON o.id=e.order_id
    WHERE e.customer_id=$1 ORDER BY e.recorded_at DESC,e.order_id LIMIT 21 OFFSET $2`,[id,(page-1)*20]);
  return {...summary.rows[0],history:history.rows.slice(0,20),hasNext:history.rows.length>20};
}

export function customersRouter(db:Sql,admin=false) {
  const router=Router();
  router.use((_req,res,next)=>{res.set('Cache-Control','no-store');next();});
  if(!admin){
    router.get('/',async(req,res)=>{
      const {id,role}=res.locals.profile as Profile;
      if(role!=='customer')throw new HttpError(403,'FORBIDDEN','Điểm uy tín dành cho tài khoản khách hàng.');
      const page=parse(pageSchema,req.query.page);
      res.json(await reputation(db,id,page));
    });
    return router;
  }
  router.get('/',async(req,res)=>{
    const {q,page}=parse(z.object({q:z.string().trim().max(80).default(''),page:pageSchema}).strict(),req.query);
    const term='%'+q.replace(/[\\%_]/g,'\\$&')+'%';
    const {rows}=await db.query(`SELECT p.id,p.display_name,p.status,r.points
      FROM (SELECT id,display_name,status FROM app.profiles WHERE role='customer'
        AND (app.search_key(display_name) LIKE app.search_key($1) OR id::text LIKE $1)
        ORDER BY display_name,id LIMIT 21 OFFSET $2) p
      CROSS JOIN LATERAL app.customer_reputation(p.id,statement_timestamp()) r
      ORDER BY p.display_name,p.id`,[term,(page-1)*20]);
    res.json({items:rows.slice(0,20),hasNext:rows.length>20});
  });
  router.get('/:id/reputation',async(req,res)=>{
    const id=parse(uuid,req.params.id);
    const page=parse(pageSchema,req.query.page);
    const profile=await db.query("SELECT id,display_name,status FROM app.profiles WHERE id=$1 AND role='customer'",[id]);
    if(!profile.rows[0])throw new HttpError(404,'CUSTOMER_NOT_FOUND','Không tìm thấy khách hàng.');
    res.json({customer:profile.rows[0],...await reputation(db,id,page)});
  });
  router.put('/:id/reputation/:orderId/restore',async(req,res)=>{
    const {id,orderId}=parse(z.object({id:uuid,orderId:uuid}),req.params);
    const {reason}=parse(z.object({reason:z.string().trim().min(1).max(500)}).strict(),req.body);
    await db.query('SELECT app.restore_reputation($1,$2,$3,$4)',[(res.locals.profile as Profile).id,id,orderId,reason]);
    res.json({updated:true});
  });
  router.put('/:id/status',async(req,res)=>{
    const id=parse(uuid,req.params.id);
    const {status}=parse(z.object({status:z.enum(['active','blocked'])}).strict(),req.body);
    await db.query('SELECT app.set_customer_status($1,$2,$3)',[(res.locals.profile as Profile).id,id,status]);
    res.json({updated:true});
  });
  return router;
}
