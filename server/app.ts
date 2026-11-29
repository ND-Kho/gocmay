import express, { type Request, type Response, type NextFunction } from 'express';
import {randomBytes} from 'node:crypto';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import type { Sql, VerifyToken, Profile } from './types.js';
import {mapProduct} from './product.js';
import {HttpError} from './http-error.js';
import {adminRouter} from './admin.js';
import {cartRouter} from './cart.js';
import {customersRouter} from './customers.js';
import {ordersRouter} from './orders.js';
import {recommendationsRouter} from './recommendations.js';
import {catalogueDemoStats,catalogueDemoReviews} from './catalogue-demo.js';

type Options = {
  db: Sql; verifyToken: VerifyToken; authEnabled: boolean; mode: 'preview'|'live'; origins: string[];
  checkReadiness?: () => Promise<void>;
  devWebSocketOrigins?: string[];
  authOrigin?: string;
  catalogueDemoEnabled?: boolean;
};
const returnErrors:Record<string,{status:number;message:string}>={
  ORDER_REPUTATION_BLOCKED:{status:403,message:'Điểm uy tín đã về 0. Bạn có thể xem đơn cũ và đặt đơn mới khi điểm được khôi phục.'},
  INVALID_REPUTATION_CAUSE:{status:400,message:'Vui lòng chọn nguyên nhân hợp lệ.'},
  REPUTATION_NOTE_REQUIRED:{status:400,message:'Vui lòng nhập lý do hoàn điểm.'},
  CUSTOMER_NOT_FOUND:{status:404,message:'Không tìm thấy khách hàng.'},
  REPUTATION_EVENT_NOT_FOUND:{status:404,message:'Không tìm thấy sự kiện điểm uy tín.'},
  RETURN_NOT_FOUND:{status:404,message:'Không tìm thấy yêu cầu trả hàng.'},
  RETURN_NOT_ELIGIBLE:{status:409,message:'Đơn chưa đủ điều kiện trả hàng. Cần ngày giao thành công và ghi nhận thu COD.'},
  RETURN_WINDOW_CLOSED:{status:409,message:'Đã hết thời hạn 7 ngày để gửi yêu cầu trả hàng.'},
  RETURN_ALREADY_REQUESTED:{status:409,message:'Đơn này đã có yêu cầu trả hàng.'},
  RETURN_STATE_CHANGED:{status:409,message:'Yêu cầu trả hàng đã thay đổi. Hãy tải lại đơn để kiểm tra.'},
  RETURN_INCOMPLETE:{status:409,message:'Hãy lưu kiểm nhận và bổ sung đủ hàng trước khi chốt nhận.'},
  RETURN_INVALID_NOTE:{status:400,message:'Vui lòng nhập lý do hoặc ghi chú xử lý hợp lệ.'},
};
const categorySlugs = ['keyboard','mouse','audio','webcam','hub'] as const;
const querySchema = z.object({
  q: z.string().trim().max(100).optional(), category:z.enum(categorySlugs).optional(),
  sort:z.enum(['relevance','newest','best_selling','price_asc','price_desc','name']).optional(),
  inStock:z.enum(['true','false']).optional(),
  demo:z.enum(['true','false']).optional(),
  minPrice:z.coerce.number().int().min(0).max(1_000_000_000).optional(),
  maxPrice:z.coerce.number().int().min(0).max(1_000_000_000).optional(),
  page:z.coerce.number().int().min(1).max(10000).default(1), limit:z.coerce.number().int().min(1).max(48).default(12),
}).strict().refine(q=>q.minPrice===undefined || q.maxPrice===undefined || q.minPrice<=q.maxPrice, 'Khoảng giá không hợp lệ.');
const projection = 'p.*, c.slug AS category_slug';
export function createApp(options: Options) {
  const app=express();
  app.disable('x-powered-by');
  const connectSrc=["'self'",...(options.authOrigin?[options.authOrigin]:[]),...(options.devWebSocketOrigins??[])];
  if(options.devWebSocketOrigins){
    app.use((_req,res,next)=>{res.locals.cspNonce=randomBytes(18).toString('base64');next();});
  }
  const nonce=(_req:unknown,res:unknown)=>`'nonce-${(res as Response).locals.cspNonce}'`;
  app.use(helmet({contentSecurityPolicy:{directives:{
    connectSrc,
    ...(options.devWebSocketOrigins?{
      scriptSrc:["'self'",nonce],
      styleSrc:["'self'",nonce,'https://fonts.googleapis.com'],
      fontSrc:["'self'",'data:','https://fonts.gstatic.com'],
      upgradeInsecureRequests:null,
    }:{}),
  }}}));
  app.use(cors({origin(origin, callback){callback(null, !origin || options.origins.includes(origin));}, allowedHeaders:['Authorization','Content-Type'], methods:['GET','POST','PUT','DELETE','OPTIONS']}));
  app.get('/api/health',(_req,res)=>res.set('Cache-Control','no-store').json({status:'ok',mode:options.mode,authEnabled:options.authEnabled}));
  app.use(express.json({limit:'32kb'}));
  app.use('/api',rateLimit({windowMs:60_000,limit:120,standardHeaders:'draft-8',legacyHeaders:false,message:{error:{code:'RATE_LIMITED',message:'Bạn thao tác quá nhanh. Vui lòng thử lại sau một phút.'}}}));
  app.get('/api/ready',async(_req,res)=>{
    res.set('Cache-Control','no-store');
    try{
      if(options.mode!=='live'||!options.authEnabled||!options.checkReadiness)throw new Error('Live readiness unavailable');
      await options.checkReadiness();
      res.json({status:'ready'});
    }catch{
      res.status(503).json({status:'not_ready'});
    }
  });
  app.get('/api/categories',async(_req,res)=>{
    const r=await options.db.query<any>(`SELECT c.id,c.slug,c.name,c.description,count(p.id)::int AS count FROM app.categories c LEFT JOIN app.products p ON p.category_id=c.id AND p.status='active' WHERE c.is_active=true GROUP BY c.id ORDER BY c.sort_order,c.id`);
    res.json({items:r.rows});
  });
  app.get('/api/products',async(req,res)=>{
    const parsed=querySchema.safeParse(req.query);
    if(!parsed.success) throw new HttpError(400,'INVALID_QUERY','Bộ lọc hoặc phân trang không hợp lệ.');
    const q=parsed.data, values:unknown[]=[], where=["p.status='active'",'c.is_active=true'];
    const arg=(value:unknown)=>{values.push(value);return '$'+values.length;};
    if(q.q){const term='%'+q.q.replace(/[\\%_]/g,'\\$&')+'%'; const p=arg(term); where.push(`app.search_key(p.name || ' ' || p.sku) LIKE app.search_key(${p})`);}
    if(q.category) where.push('c.slug='+arg(q.category));
    if(q.inStock==='true')where.push('p.stock_quantity>0');
    if(q.minPrice!==undefined)where.push('p.price_vnd>='+arg(q.minPrice));
    if(q.maxPrice!==undefined)where.push('p.price_vnd<='+arg(q.maxPrice));
    const clause=where.join(' AND ');
    const total=await options.db.query<{count:string}>(`SELECT count(*)::text AS count FROM app.products p JOIN app.categories c ON c.id=p.category_id WHERE ${clause}`,values);
    const sort=q.sort??(q.q?'relevance':'newest');
    const relevance=sort==='relevance'&&q.q;
    const bestSelling=sort==='best_selling';
    const demo=!!options.catalogueDemoEnabled&&q.demo==='true';
    const ratingsAlias=demo?'demo_activity':'stars';
    const salesAlias=demo?'demo_activity':'sales';
    const orders={newest:'p.created_at DESC,p.id',price_asc:'p.price_vnd,p.id',price_desc:'p.price_vnd DESC,p.id',name:'p.name,p.id'};
    let orderBy=orders[sort==='relevance'||bestSelling?'newest':sort];
    if(bestSelling) orderBy=`${salesAlias}.units_sold DESC,${orders.newest}`;
    if(relevance){
      // Five baseline ratings temper single reviews. A bounded sales bonus rewards demand.
      const term='app.search_key('+arg(q.q)+')';
      orderBy=`CASE WHEN ${term} IN (app.search_key(p.name),app.search_key(p.sku)) THEN 2
        WHEN strpos(' '||replace(app.search_key(p.name||' '||p.sku),'-',' ')||' ',
                    ' '||replace(${term},'-',' ')||' ')>0 THEN 1
        ELSE 0 END DESC,
        (coalesce(${ratingsAlias}.rating_sum,0)+17.5)/(${ratingsAlias}.review_count+5)
          + 0.35*${salesAlias}.units_sold::numeric/(${salesAlias}.units_sold+10) DESC,
        ${ratingsAlias}.review_count DESC,${salesAlias}.units_sold DESC,${orders.newest}`;
    }
    const limit=arg(q.limit), offset=arg((q.page-1)*q.limit);
    const activity=demo?`
      LEFT JOIN LATERAL (
        SELECT d.stars_average,coalesce(d.review_count,0) AS review_count,coalesce(d.rating_sum,0) AS rating_sum,
          coalesce(d.units_sold,0) AS units_sold
        FROM (SELECT p.id AS product_id) target
        LEFT JOIN jsonb_to_recordset(${arg(catalogueDemoStats)}::jsonb) AS
          d(product_id uuid,stars_average float8,review_count int,rating_sum int,units_sold int)
          USING (product_id)
      ) demo_activity ON true`:`
      LEFT JOIN LATERAL (
        SELECT round(avg(r.rating),1)::float8 AS stars_average,
          count(*)::int AS review_count,sum(r.rating) AS rating_sum
        FROM app.reviews r
        WHERE r.product_id=p.id
          AND r.created_at BETWEEN statement_timestamp()-interval '720 hours' AND statement_timestamp()
      ) stars ON true
      LEFT JOIN LATERAL (
        SELECT coalesce(sum(li.quantity-CASE WHEN rr.status='received' THEN coalesce(li.returned_received,0) ELSE 0 END),0) AS units_sold
        FROM app.order_items li
        JOIN app.orders o ON o.id=li.order_id
        LEFT JOIN app.order_return_requests rr ON rr.order_id=o.id
        WHERE li.product_id=p.id AND o.status IN ('delivered','completed')
          AND o.delivered_at BETWEEN statement_timestamp()-interval '720 hours' AND statement_timestamp()
      ) sales ON true`;
    const paging=`ORDER BY ${orderBy} LIMIT ${limit} OFFSET ${offset}`;
    const stats=`${ratingsAlias}.stars_average,${ratingsAlias}.review_count,${salesAlias}.units_sold`;
    const rows=await options.db.query(relevance||bestSelling
      ?`SELECT ${projection},${stats} FROM app.products p JOIN app.categories c ON c.id=p.category_id
        ${activity} WHERE ${clause} ${paging}`
      :`SELECT p.*,${stats} FROM (
        SELECT ${projection} FROM app.products p JOIN app.categories c ON c.id=p.category_id
        WHERE ${clause} ${paging}
      ) p ${activity} ORDER BY ${orderBy}`,values);
    res.json({items:rows.rows.map(row=>({
      ...mapProduct(row),
      recentActivity:{
        averageStars:row.stars_average,reviewCount:Number(row.review_count),unitsSold:Number(row.units_sold),
      },
    })),total:Number(total.rows[0].count),page:q.page,limit:q.limit,demo,demoAvailable:!!options.catalogueDemoEnabled});
  });
  app.get('/api/products/:slug/reviews',async(req,res)=>{
    const page=z.coerce.number().int().min(1).max(10000).default(1).safeParse(req.query.page);
    if(!page.success)throw new HttpError(400,'INVALID_PAGE','Trang không hợp lệ.');
    if(options.catalogueDemoEnabled&&req.query.demo==='true'){
      const result=await options.db.query<{id:string}>(`SELECT p.id FROM app.products p
        JOIN app.categories c ON c.id=p.category_id WHERE p.slug=$1 AND p.status='active' AND c.is_active`,[req.params.slug]);
      if(!result.rows.length)throw new HttpError(404,'NOT_FOUND','Không tìm thấy sản phẩm.');
      res.set('Cache-Control','no-store').json(catalogueDemoReviews(result.rows[0].id,page.data));
      return;
    }
    const result=await options.db.query(`SELECT count(r.id)::int AS count, round(avg(r.rating),1)::float AS average,p.id
      FROM app.products p JOIN app.categories c ON c.id=p.category_id LEFT JOIN app.reviews r ON r.product_id=p.id
      WHERE p.slug=$1 AND p.status='active' AND c.is_active GROUP BY p.id`,[req.params.slug]);
    const summary=result.rows[0];
    if(!summary)throw new HttpError(404,'NOT_FOUND','Không tìm thấy sản phẩm.');
    const reviews=await options.db.query(`SELECT r.id,pr.display_name,r.rating,r.comment,r.updated_at
      FROM app.reviews r JOIN app.profiles pr ON pr.id=r.user_id WHERE r.product_id=$1
      ORDER BY r.updated_at DESC,r.id LIMIT 10 OFFSET $2`,[summary.id,(page.data-1)*10]);
    res.set('Cache-Control','no-store').json({count:summary.count,average:summary.average,items:reviews.rows});
  });
  app.get('/api/products/:slug',async(req,res)=>{
    if(!/^[a-z0-9-]{1,100}$/.test(req.params.slug))throw new HttpError(400,'INVALID_SLUG','Đường dẫn sản phẩm không hợp lệ.');
    const r=await options.db.query(`SELECT ${projection} FROM app.products p JOIN app.categories c ON c.id=p.category_id WHERE p.slug=$1 AND p.status='active' AND c.is_active=true`,[req.params.slug]);
    if(!r.rows[0])throw new HttpError(404,'NOT_FOUND','Không tìm thấy sản phẩm.');
    res.json({item:mapProduct(r.rows[0])});
  });
  const authenticate=async(req:Request,res:Response,next:NextFunction)=>{
    if(!options.authEnabled)throw new HttpError(503,'AUTH_NOT_CONFIGURED','Tài khoản đang được thiết lập. Bạn có thể tiếp tục xem sản phẩm.');
    const match=req.headers.authorization?.match(/^Bearer (\S+)$/);
    if(!match)throw new HttpError(401,'UNAUTHORIZED','Vui lòng đăng nhập.');
    let identity;
    try{identity=await options.verifyToken(match[1]);}catch{throw new HttpError(503,'AUTH_UNAVAILABLE','Dịch vụ đăng nhập tạm thời không khả dụng.');}
    if(!identity)throw new HttpError(401,'UNAUTHORIZED','Phiên đăng nhập không hợp lệ hoặc đã hết hạn.');
    const r=await options.db.query<Profile>('SELECT id,display_name,role,status FROM app.profiles WHERE id=$1',[identity.id]);
    const profile=r.rows[0];
    if(!profile)throw new HttpError(403,'PROFILE_MISSING','Tài khoản chưa sẵn sàng. Vui lòng liên hệ người quản trị.');
    if(profile.status!=='active')throw new HttpError(403,'ACCOUNT_BLOCKED','Tài khoản của bạn đang bị khóa.');
    res.locals.profile=profile; next();
  };
  app.get('/api/me',authenticate,(_req,res)=>{res.set('Cache-Control','no-store');res.json({profile:res.locals.profile});});
  app.use('/api/recommendations',recommendationsRouter(options.db,authenticate));
  app.use('/api/reputation',authenticate,customersRouter(options.db));
  app.use('/api/orders',authenticate,ordersRouter(options.db));
  app.use('/api/cart',authenticate,(_req,res,next)=>{res.set('Cache-Control','no-store');next();},cartRouter(options.db));
  app.use('/api/admin',authenticate,(_req,res,next)=>{
    res.set('Cache-Control','no-store');
    if((res.locals.profile as Profile).role!=='admin')throw new HttpError(403,'FORBIDDEN','Bạn không có quyền quản trị.');
    next();
  });
  app.use('/api/admin/customers',customersRouter(options.db,true));
  app.use('/api/admin/orders',ordersRouter(options.db,true));
  app.use('/api/admin',adminRouter(options.db));
  app.get('/api/admin/summary',async(_req,res)=>{
    const r=await options.db.query(`SELECT (SELECT count(*)::int FROM app.products) AS products,(SELECT count(*)::int FROM app.categories) AS categories,(SELECT count(*)::int FROM app.profiles WHERE role='customer') AS customers`);
    res.set('Cache-Control','no-store');res.json({summary:r.rows[0]});
  });
  app.use('/api',(_req,res)=>res.status(404).json({error:{code:'NOT_FOUND',message:'Không tìm thấy chức năng này.'}}));
  app.use((err:unknown,_req:Request,res:Response,_next:NextFunction)=>{
    if(err instanceof HttpError){res.status(err.status).json({error:{code:err.code,message:err.message}});return;}
    if(err instanceof SyntaxError){res.status(400).json({error:{code:'INVALID_JSON',message:'Dữ liệu gửi lên không hợp lệ.'}});return;}
    const code=(err as {code?:string})?.code;
    if(code==='P0001'){
      const key=(err as Error).message;
      const failure=Object.hasOwn(returnErrors,key)?returnErrors[key]:undefined;
      if(failure){res.status(failure.status).json({error:{code:key,message:failure.message}});return;}
      const messages:Record<string,string>={PRICE_CHANGED:'Giá đã thay đổi. Tải lại giỏ và kiểm tra trước khi đặt.',CART_CHANGED:'Giỏ đã thay đổi. Tải lại giỏ để đặt hàng.',PRODUCT_UNAVAILABLE:'Sản phẩm ngừng bán hoặc không đủ tồn kho.',IDEMPOTENCY_CONFLICT:'Yêu cầu đặt hàng đã được sử dụng với nội dung khác.',ORDER_CHANGED:'Đơn hàng đã thay đổi. Hãy tải lại.',INVALID_TRANSITION:'Không thể chuyển sang trạng thái này.',DELIVERY_REASON_REQUIRED:'Cần nhập lý do giao thất bại hoặc kết quả kiểm hàng.',INVALID_RETURN_COUNTS:'Số lượng hàng hoàn không hợp lệ. Kiểm tra từng sản phẩm.',CANCEL_REASON_REQUIRED:'Cần nhập lý do hủy.',CANCEL_REVIEW_REQUIRED:'Cần duyệt hoặc từ chối yêu cầu hủy trước khi bàn giao hàng.',CANCEL_NOT_ALLOWED:'Đơn này không còn được phép hủy.',CANCEL_ALREADY_REVIEWED:'Yêu cầu hủy đã được xử lý. Hãy tải lại đơn.',CANCEL_REQUEST_NOT_FOUND:'Không tìm thấy yêu cầu hủy.',INVALID_CANCEL_REVIEW:'Cần chọn quyết định và nhập lý do xử lý.'};res.status(key==='FORBIDDEN'||key==='ACCOUNT_BLOCKED'?403:key==='ORDER_NOT_FOUND'?404:409).json({error:{code:key,message:messages[key]??'Không thể xử lý đơn hàng. Vui lòng tải lại và kiểm tra.'}});return;}
    if(code==='23505'){res.status(409).json({error:{code:'PRODUCT_EXISTS',message:'Mã SKU hoặc đường dẫn sản phẩm đã được sử dụng.'}});return;}
    if(code==='23503'||code==='23514'||code==='22003'){res.status(400).json({error:{code:'INVALID_DATA',message:'Dữ liệu không đáp ứng ràng buộc. Hãy kiểm tra lại các trường.'}});return;}
    // Do not log request headers, tokens, database URLs or user data.
    console.error('API request failed:',err instanceof Error?err.name:'UnknownError');
    res.status(500).json({error:{code:'INTERNAL_ERROR',message:'Có lỗi khi xử lý. Vui lòng thử lại.'}});
  });
  return app;
}
