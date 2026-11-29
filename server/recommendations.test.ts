import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from './app.js';
import { createPreviewDatabase } from './database.js';
import { sampleProducts } from '../shared/catalogue.js';
import type { RecommendationSnapshot } from '../shared/recommendations.js';

const ids = { viewer: randomUUID(), buyer: randomUUID(), admin: randomUUID(), keyboardDemo: randomUUID(), mouseDemo: randomUUID(), freshDemo: randomUUID() };
const [seen, newest, leader, , , , older] = sampleProducts;
let db: Awaited<ReturnType<typeof createPreviewDatabase>>;
let app: ReturnType<typeof createApp>;

beforeAll(async () => {
  db = await createPreviewDatabase();
  for (const id of Object.values(ids)) await db.db.query('INSERT INTO auth.users(id) VALUES($1)', [id]);
  await db.db.query("UPDATE app.profiles SET role='admin' WHERE id=$1", [ids.admin]);
  await db.db.exec('SET ROLE gocmay_api');
  app = createApp({
    db: db.adapter, verifyToken: async token => Object.hasOwn(ids, token) ? { id: ids[token as keyof typeof ids] } : null,
    mode: 'live', authEnabled: true, origins: [],
  });
});
afterAll(async () => { await db?.close(); });

function view(slug: string, browserId: string, account?: string) {
  const req = request(app).post('/api/recommendations/views').send({ slug, browserId });
  return account ? req.set('Authorization', 'Bearer ' + account) : req;
}

async function owner<T>(operation: () => Promise<T>): Promise<T> {
  await db.db.exec('RESET ROLE');
  try { return await operation(); } finally { await db.db.exec('SET ROLE gocmay_api'); }
}

async function snapshot(previous?: RecommendationSnapshot, recalculate = true) {
  const response = await request(app).post('/api/recommendations/personal').set('Authorization', 'Bearer viewer').send({
    recalculate,
    previous: previous && { month: previous.month, history: previous.history, ids: previous.items.map(item => item.id) },
  }).expect(200);
  expect(response.headers['cache-control']).toBe('no-store');
  return response.body as RecommendationSnapshot;
}

it('isolates personal recommendations and delays a new ranking until the tab returns', async () => {
  const browser = randomUUID();
  await request(app).post('/api/recommendations/personal').send({ recalculate: true }).expect(401);
  await request(app).post('/api/recommendations/personal').set('Authorization', 'Bearer admin').send({ recalculate: true }).expect(403);
  await view('missing', browser).expect(404);
  await view(seen.slug, browser).expect(200);
  const initial = await snapshot();
  expect(initial.items).toHaveLength(4);

  await view(seen.slug, browser, 'viewer').expect(200);
  expect((await snapshot(initial, false)).items).toEqual(initial.items);
  const firstReturn = await snapshot(initial);
  expect(firstReturn.items).toHaveLength(4);
  expect(firstReturn.items.every(item => item.categoryId === seen.categoryId && item.id !== seen.id)).toBe(true);
  expect(await snapshot(firstReturn)).toEqual(firstReturn);

  const other = await request(app).post('/api/recommendations/personal').set('Authorization', 'Bearer buyer').send({ recalculate: true }).expect(200);
  expect(other.body.items).toHaveLength(4);
});

it('counts one view per account and product across devices, while keeping guest events separate from personal history', async () => {
  const browser = randomUUID();
  const item = sampleProducts[9];
  await Promise.all([
    view(item.slug, browser, 'buyer').expect(200),
    view(item.slug, randomUUID(), 'buyer').expect(200),
  ]);
  await view(item.slug, browser).expect(200);
  await owner(async () => {
    const { rows } = await db.db.query<{ count: number }>('SELECT count(*)::int AS count FROM app.popularity_views WHERE product_id=$1', [item.id]);
    expect(rows[0].count).toBe(1);
    await db.db.query("UPDATE app.popularity_views SET viewed_at=clock_timestamp()-interval '31 minutes' WHERE product_id=$1", [item.id]);
  });
  await view(item.slug, randomUUID(), 'buyer').expect(200);
  await owner(async () => {
    const { rows } = await db.db.query<{ views: number; history: number }>(`
      SELECT (SELECT count(*)::int FROM app.popularity_views WHERE product_id=$1) AS views,
        (SELECT count(*)::int FROM app.product_views WHERE product_id=$1 AND user_id=$2) AS history
    `, [item.id, ids.buyer]);
    expect(rows[0]).toEqual({ views: 2, history: 1 });
  });
});

it('refreshes prices and filters unavailable saved products without filling the list mid-tab', async () => {
  const previous = await snapshot();
  const [first, second, third, fourth] = previous.items;
  await owner(async () => {
    await db.db.query('UPDATE app.products SET price_vnd=123456 WHERE id=$1', [first.id]);
    await db.db.query("UPDATE app.products SET status='inactive' WHERE id=$1", [second.id]);
    await db.db.query('UPDATE app.products SET stock_quantity=0 WHERE id=$1', [third.id]);
  });
  const result = await snapshot(previous, false);
  expect(result.items.map(item => item.id)).toEqual([first.id, fourth.id]);
  expect(result.items[0].priceVnd).toBe(123456);
  await owner(async () => {
    for (const product of [first, second, third]) {
      await db.db.query("UPDATE app.products SET price_vnd=$2, status='active', stock_quantity=$3 WHERE id=$1",
        [product.id, sampleProducts.find(p => p.id === product.id)!.priceVnd, sampleProducts.find(p => p.id === product.id)!.stockQuantity]);
    }
  });
});

async function buy(index: number) {
  const product = sampleProducts[index];
  await request(app).post('/api/cart/items').set('Authorization', 'Bearer buyer')
    .send({ productId: product.id, quantity: 2 }).expect(200);
  const cart = await request(app).get('/api/cart').set('Authorization', 'Bearer buyer').expect(200);
  const body = {
    idempotencyKey: randomUUID(), recipientName: 'Khách thử', recipientPhone: '0901234567',
    shippingAddress: '123 Nguyễn Trãi',
    items: cart.body.items.map(({ id, productId, quantity, version, unitPriceVnd }: Record<string, unknown>) =>
      ({ id, productId, quantity, version, unitPriceVnd })),
  };
  const submit = () => request(app).post('/api/orders').set('Authorization', 'Bearer buyer').send(body).expect(200);
  const order = (await submit()).body.id as string;
  expect((await submit()).body.id).toBe(order);
  return order;
}

function transition(order: string, expectedStatus: string, status: string) {
  return request(app).put('/api/admin/orders/' + order + '/status').set('Authorization', 'Bearer admin')
    .send({ expectedStatus, status, ...(status === 'returning' ? { reason: 'Dừng giao' } : {}) }).expect(200);
}

it('keeps cancelled or failed delivery purchases and suppresses and restores a delivered purchase at the return-request transitions', async () => {
  const returned = await buy(2);
  const cancelled = await buy(1);
  const failed = await buy(1);
  const list = async () => (await snapshot()).items.map(item => item.id);

  await view(leader.slug, randomUUID()).expect(200);
  await view(leader.slug, randomUUID()).expect(200);
  expect((await list())[0]).toBe(leader.id);
  await owner(async () => {
    await db.db.query("UPDATE app.orders SET created_at=(SELECT enabled_at - interval '1 second' FROM app.recommendation_settings) WHERE id=$1", [returned]);
  });
  expect((await list())[0]).toBe(newest.id);
  await owner(async () => {
    const start = "date_trunc('month', now() AT TIME ZONE 'Asia/Ho_Chi_Minh') AT TIME ZONE 'Asia/Ho_Chi_Minh'";
    await db.db.exec(`UPDATE app.recommendation_settings SET enabled_at=(${start})-interval '1 month'`);
    await db.db.query(`UPDATE app.orders SET created_at=(${start})-interval '1 hour' WHERE id=$1`, [returned]);
  });
  expect((await list())[0]).toBe(leader.id);
  await request(app).post('/api/orders/' + cancelled + '/cancel').set('Authorization', 'Bearer buyer')
    .send({ expectedStatus: 'pending', reason: 'Đặt nhầm' }).expect(200);
  await transition(failed, 'pending', 'confirmed');
  await transition(failed, 'confirmed', 'shipping');
  await transition(failed, 'shipping', 'returning');
  expect((await list()).indexOf(newest.id)).toBe(1);

  await transition(returned, 'pending', 'confirmed');
  await transition(returned, 'confirmed', 'shipping');
  await transition(returned, 'shipping', 'delivered');
  const submitReturn = () => request(app).post('/api/orders/' + returned + '/return-request')
    .set('Authorization', 'Bearer buyer').send({ reason: 'Khách muốn trả lại' }).expect(200);
  await submitReturn();
  await submitReturn();
  expect((await list())[0]).toBe(newest.id);
  await request(app).post('/api/admin/orders/' + returned + '/return-review').set('Authorization', 'Bearer admin')
    .send({ decision: 'rejected', reason: 'Đã đối chiếu' }).expect(200);
  expect((await list())[0]).toBe(leader.id);
});

it('uses 00:00 in Vietnam and gives a current view more weight than three views from the preceding month', async () => {
  await owner(async () => {
    const { rows } = await db.db.query<{ before: number; after: number }>(`
      SELECT app.recommendation_month('2026-11-30 16:59:59+00') AS before,
       app.recommendation_month('2026-11-30 17:00:00+00') AS after
    `);
    expect(rows[0].after - rows[0].before).toBe(1);
    const start = "date_trunc('month', now() AT TIME ZONE 'Asia/Ho_Chi_Minh') AT TIME ZONE 'Asia/Ho_Chi_Minh'";
    await db.db.exec(`UPDATE app.recommendation_settings SET enabled_at=(${start})-interval '1 month'`);
    await db.db.query(`
      INSERT INTO app.popularity_views(product_id,browser_id,viewed_at)
      SELECT $1, gen_random_uuid(), (${start})-interval '1 hour' FROM generate_series(1,3)
    `, [older.id]);
  });
  const stale = await snapshot();
  const after = await snapshot({ ...stale, month: stale.month - 1 });
  expect(after.month).toBe(stale.month);
  expect(after.items.some(item => item.id === older.id)).toBe(true);
  const next = sampleProducts[5];
  await view(next.slug, randomUUID()).expect(200);
  const refreshed = await snapshot({ ...after, month: after.month - 1 });
  expect(refreshed.items.findIndex(item => item.id === next.id)).toBe(2);
  expect(refreshed.items.findIndex(item => item.id === older.id)).toBe(3);
});

it('explains distinct recommendations for two viewing histories and a new customer', async () => {
  const listFor = async (actor: keyof typeof ids) => {
    const { body } = await request(app).post('/api/recommendations/personal')
      .set('Authorization', 'Bearer ' + actor).send({ recalculate: true }).expect(200);
    return (body as RecommendationSnapshot).items;
  };
  const keyboard = sampleProducts.filter(product => product.categorySlug === 'keyboard').slice(0, 2);
  const mouse = sampleProducts.filter(product => product.categorySlug === 'mouse').slice(0, 2);
  for (const product of keyboard) await view(product.slug, randomUUID(), 'keyboardDemo').expect(200);
  for (const product of mouse) await view(product.slug, randomUUID(), 'mouseDemo').expect(200);

  for (const [actor, viewed] of [['keyboardDemo', keyboard], ['mouseDemo', mouse]] as const) {
    const items = await listFor(actor);
    expect(items).toHaveLength(4);
    expect(items.every(product => product.reason === 'viewed_category'
      && product.categorySlug === viewed[0].categorySlug
      && !viewed.some(seen => seen.id === product.id))).toBe(true);
  }
  const fresh = await listFor('freshDemo');
  expect(fresh).toHaveLength(4);
  expect(fresh.every(product => product.reason === 'store_ranking')).toBe(true);
});
