import type { Product } from '../shared/catalogue.js';

const legacyCatalogueNote=' Đây là sản phẩm minh họa dùng trong đề tài, thông số và giá chưa phải thông tin bán hàng thực tế.';

export function mapProduct(row: Record<string, any>): Product {
  // Earlier catalogue seeds stored these labels with otherwise reusable product details.
  const specs: Product['specs']={...row.attributes?.specs};
  delete specs['Bảo hành mẫu'];
  const description:string=row.description;
  return { id:row.id, categoryId:row.category_id, categorySlug:row.category_slug,
    sku:row.sku, slug:row.slug, name:row.name,
    description:description.endsWith(legacyCatalogueNote)?description.slice(0,-legacyCatalogueNote.length):description,
    priceVnd:Number(row.price_vnd), stockQuantity:row.stock_quantity,
    color:row.attributes?.color??'#d5d1c6', specs, createdAt:new Date(row.created_at).toISOString() };
}
