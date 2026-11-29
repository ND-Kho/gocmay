import {sampleProducts,type ProductKind} from '../shared/catalogue.js';

const lowRatingNotes: Record<ProductKind,string> = {
  mouse:'Con trỏ phản hồi chậm khi di chuyển.',
  keyboard:'Có phím phản hồi chậm khi gõ.',
  audio:'Âm thanh bị ngắt quãng.',
  webcam:'Hình ảnh bị giật khi gọi video.',
  hub:'Cổng kết nối lúc nhận lúc không.',
};
const reviewNotes: Record<number,string> = {
  3:'Dùng được cho nhu cầu cơ bản, hoàn thiện ở mức vừa phải.',
  4:'Hoạt động ổn định, đóng gói gọn.',
  5:'Hoạt động mượt, chất lượng đúng mô tả.',
};

const demoCatalogue = sampleProducts.map((product,index)=>{
  const number=index+1;
  let purchases=number%4===0?0:2+(number*7)%9;
  if(product.slug==='keyboard-k68-night') purchases=12;
  if(product.slug==='keyboard-k68-studio') purchases=3;
  let unitsSold=0;
  const reviews=[];
  for(let buyer=1;buyer<=purchases;buyer++){
    const seed=number+buyer;
    unitsSold+=1+(number+buyer*3)%4;
    if(seed%4===1) continue;
    const rating=seed%13===0?1:seed%11===0?2:seed%7===0?3:seed%4===0?4:5;
    reviews.push({
      id:`demo-${product.id}-${buyer}`,
      display_name:`Khách hàng ${String(buyer).padStart(2,'0')}`,
      rating,
      comment:reviewNotes[rating]??lowRatingNotes[product.categorySlug],
      daysAgo:(number*2+buyer)%27+1,
    });
  }
  const sum=reviews.reduce((total,review)=>total+review.rating,0);
  return {id:product.id,unitsSold,reviews:reviews.sort((a,b)=>a.daysAgo-b.daysAgo),
    sum,average:reviews.length?Math.round(sum/reviews.length*10)/10:null};
});

export const catalogueDemoStats=JSON.stringify(demoCatalogue.map(product=>({
  product_id:product.id,stars_average:product.average,
  review_count:product.reviews.length,rating_sum:product.sum,units_sold:product.unitsSold,
})));

const demosByProduct=new Map(demoCatalogue.map(product=>[product.id,product]));

export function catalogueDemoReviews(productId:string,page:number){
  const product=demosByProduct.get(productId);
  const now=Date.now();
  return {
    count:product?.reviews.length??0,
    average:product?.average??null,
    items:product?.reviews.slice((page-1)*10,page*10).map(({daysAgo,...review})=>({
      ...review,
      updated_at:new Date(now-daysAgo*86_400_000).toISOString(),
    }))??[],
    demo:true,
  };
}
