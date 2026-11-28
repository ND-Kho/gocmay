import type { Product } from '../shared/catalogue.js';
export function mapProduct(row: Record<string, any>): Product {
  return { id:row.id, categoryId:row.category_id, categorySlug:row.category_slug,
    sku:row.sku, slug:row.slug, name:row.name, description:row.description,
    priceVnd:Number(row.price_vnd), stockQuantity:row.stock_quantity,
    color:row.attributes?.color??'#d5d1c6', specs:row.attributes?.specs??{}, createdAt:new Date(row.created_at).toISOString() };
}
