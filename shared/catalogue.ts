export type ProductKind = 'keyboard' | 'mouse' | 'audio' | 'webcam' | 'hub';
export type Category = { id: string; slug: ProductKind; name: string; description: string; count?: number };
export type RecentProductActivity = { averageStars: number | null; reviewCount: number; unitsSold: number };
export type Product = {
  id: string; categoryId: string; categorySlug: ProductKind; sku: string; slug: string;
  name: string; description: string; priceVnd: number; stockQuantity: number;
  color: string; specs: Record<string, string>; createdAt: string;
  recentActivity?: RecentProductActivity;
};
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
export const categories: Category[] = [
  { id: uuid(1), slug: 'keyboard', name: 'Bàn phím', description: 'Từng phím gõ, một cảm hứng' },
  { id: uuid(2), slug: 'mouse', name: 'Chuột', description: 'Chuyển động theo cách bạn' },
  { id: uuid(3), slug: 'audio', name: 'Tai nghe', description: 'Khoảng riêng để tập trung' },
  { id: uuid(4), slug: 'webcam', name: 'Webcam', description: 'Kết nối gần hơn mỗi ngày' },
  { id: uuid(5), slug: 'hub', name: 'Kết nối', description: 'Một góc làm việc gọn gàng' },
];
const models: Record<ProductKind, string[]> = {
  keyboard: ['K68 Studio', 'K75 Everyday', 'K87 Classic', 'K98 Office', 'K65 Mint', 'K75 Sand', 'K68 Night', 'K87 Cloud'],
  mouse: ['M1 Pebble', 'M2 Air', 'M3 Studio', 'M4 Silent', 'M5 Travel', 'M6 Flow', 'M7 Curve', 'M8 Office'],
  audio: ['H1 Focus', 'H2 Studio', 'H3 Daily', 'H4 Cloud', 'H5 Air', 'H6 Quiet', 'H7 Work', 'H8 Comfort'],
  webcam: ['C1 Meet', 'C2 Studio', 'C3 Everyday', 'C4 Focus', 'C5 Office', 'C6 Air', 'C7 Meet Pro', 'C8 Clear'],
  hub: ['D1 Connect', 'D2 Mini', 'D3 Studio', 'D4 Desk', 'D5 Travel', 'D6 Plus', 'D7 Office', 'D8 Compact'],
};
const colors = ['#d5d1c6', '#324a42', '#b5b6d7', '#d3b79b', '#b8ccba', '#a2b6c8', '#414444', '#e5dfd3'];
const prices: Record<ProductKind, number[]> = {
  keyboard: [890000, 1290000, 690000, 1590000, 990000, 1190000, 790000, 1490000],
  mouse: [390000, 590000, 790000, 290000, 490000, 890000, 690000, 350000],
  audio: [1190000, 1590000, 690000, 990000, 1290000, 1890000, 790000, 890000],
  webcam: [690000, 1190000, 490000, 890000, 590000, 790000, 1490000, 990000],
  hub: [490000, 290000, 890000, 690000, 390000, 790000, 590000, 350000],
};
function specs(kind: ProductKind, i: number, model: string): Record<string, string> {
  switch (kind) {
    case 'keyboard': return { 'Kết nối': i % 2 ? 'Bluetooth / USB-C' : 'USB-C', 'Bố cục': `${model.match(/^K(\d+)/)?.[1]} phím`, 'Keycap': 'PBT', 'Bảo hành mẫu': '12 tháng' };
    case 'mouse': return { 'Kết nối': 'Bluetooth / USB receiver', 'Thiết kế': 'Đối xứng', 'Nguồn': 'Pin sạc USB-C', 'Bảo hành mẫu': '12 tháng' };
    case 'audio': return { 'Kiểu dáng': 'Chụp tai', 'Kết nối': i % 2 ? 'Bluetooth' : 'USB-C / 3.5 mm', 'Micro': 'Tích hợp', 'Bảo hành mẫu': '12 tháng' };
    case 'webcam': return { 'Độ phân giải': i % 2 ? '2K' : 'Full HD', 'Kết nối': 'USB', 'Lắp đặt': 'Kẹp màn hình', 'Bảo hành mẫu': '12 tháng' };
    case 'hub': return { 'Đầu vào': 'USB-C', 'Cổng mở rộng': `${4 + i % 3} cổng`, 'Vỏ': 'Nhôm', 'Bảo hành mẫu': '12 tháng' };
  }
}
// Fictional seed products: never represent these prices/specifications as real offers.
export const sampleProducts: Product[] = categories.flatMap((category, c) => models[category.slug].map((model, i) => ({
  id: uuid(100 + c * 8 + i), categoryId: category.id, categorySlug: category.slug,
  sku: `GM-${model.toUpperCase().replaceAll(' ', '-')}`, slug: `${category.slug}-${model.toLowerCase().replaceAll(' ', '-')}`,
  name: `${category.slug === 'keyboard' ? 'Bàn phím' : category.slug === 'mouse' ? 'Chuột' : category.slug === 'audio' ? 'Tai nghe' : category.slug === 'webcam' ? 'Webcam' : 'Hub USB-C'} ${model}`,
  description: `${category.description}. ${model} mang phong cách tối giản, dễ kết hợp cùng góc làm việc của bạn. Đây là sản phẩm minh họa dùng trong đề tài, thông số và giá chưa phải thông tin bán hàng thực tế.`,
  priceVnd: prices[category.slug][i], stockQuantity: i === 7 ? 0 : 6 + (c + i) * 3,
  color: colors[(i + c) % colors.length], specs: specs(category.slug, i, model),
  createdAt: new Date(Date.UTC(2026, 9, 30 - i, 0, 0, 0)).toISOString(),
})));

export type ProductQuery = { q?: string; category?: string; sort?: string; inStock?: boolean; minPrice?: number; maxPrice?: number; page?: number; limit?: number; demo?: boolean };
export function selectSampleProducts(query: ProductQuery) {
  const normalize = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replaceAll('đ', 'd').toLowerCase();
  const q = normalize(query.q ?? '').trim();
  const list = sampleProducts.filter(p => (!q || normalize(`${p.name} ${p.sku}`).includes(q)) &&
    (!query.category || p.categorySlug === query.category) && (!query.inStock || p.stockQuantity > 0) &&
    (query.minPrice === undefined || p.priceVnd >= query.minPrice) && (query.maxPrice === undefined || p.priceVnd <= query.maxPrice));
  const sort = query.sort ?? (q ? 'relevance' : 'newest');
  function relevance(product: Product) {
    if ([product.name, product.sku].some(value => normalize(value) === q)) return 2;
    const text = normalize(product.name + ' ' + product.sku).replaceAll('-', ' ');
    return (' ' + text + ' ').includes(' ' + q.replaceAll('-', ' ') + ' ') ? 1 : 0;
  }
  list.sort((a, b) => {
    if (sort === 'price_asc') return a.priceVnd - b.priceVnd || a.id.localeCompare(b.id);
    if (sort === 'price_desc') return b.priceVnd - a.priceVnd || a.id.localeCompare(b.id);
    if (sort === 'name') return a.name.localeCompare(b.name, 'vi') || a.id.localeCompare(b.id);
    if (sort === 'best_selling') {
      const difference = (b.recentActivity?.unitsSold ?? 0) - (a.recentActivity?.unitsSold ?? 0);
      if (difference) return difference;
    }
    if (sort === 'relevance' && q) {
      const difference = relevance(b) - relevance(a);
      if (difference) return difference;
    }
    return b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id);
  });
  const page=query.page??1, limit=query.limit??12;
  return { items:list.slice((page-1)*limit,page*limit), total:list.length, page, limit };
}
