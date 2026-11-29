import { createHash } from 'node:crypto';
import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { HttpError } from './http-error.js';
import { mapProduct } from './product.js';
import type { Profile, Sql } from './types.js';
import type { RecommendationSnapshot } from '../shared/recommendations.js';

const emptyHistory = createHash('md5').update('').digest('hex');

const viewSchema = z.object({
  slug: z.string().regex(/^[a-z0-9-]{1,100}$/),
  browserId: z.string().uuid(),
}).strict();

const snapshotSchema = z.object({
  recalculate: z.boolean(),
  previous: z.object({
    month: z.number().int().min(1).max(100000),
    history: z.string().regex(/^[a-f0-9]{32}$/),
    ids: z.array(z.string().uuid()).max(4),
  }).strict().optional(),
}).strict();

export function recommendationsRouter(db: Sql, authenticate: RequestHandler) {
  const router = Router();
  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  router.post('/views', (req, res, next) => {
    if (req.headers.authorization !== undefined) return authenticate(req, res, next);
    next();
  }, async (req, res) => {
    const input = viewSchema.safeParse(req.body);
    if (!input.success) throw new HttpError(400, 'INVALID_VIEW', 'Thông tin lượt xem không hợp lệ.');
    const profile = res.locals.profile as Profile | undefined;
    const { rows } = await db.query<{ recorded: boolean }>(
      'SELECT app.record_recommendation_view($1, $2, $3) AS recorded',
      [profile?.id ?? null, input.data.browserId, input.data.slug],
    );
    if (!rows[0].recorded) throw new HttpError(404, 'NOT_FOUND', 'Không tìm thấy sản phẩm.');
    res.json({ ok: true });
  });

  router.post('/personal', authenticate, async (req, res) => {
    const profile = res.locals.profile as Profile;
    if (profile.role !== 'customer') throw new HttpError(403, 'FORBIDDEN', 'Gợi ý dành cho tài khoản khách hàng.');
    const input = snapshotSchema.safeParse(req.body);
    if (!input.success) throw new HttpError(400, 'INVALID_RECOMMENDATIONS', 'Thông tin gợi ý không hợp lệ.');
    const { previous, recalculate } = input.data;
    const { rows } = await db.query<{
      ranking_month: number;
      history_revision: string;
      products: Record<string, unknown>[];
    }>('SELECT * FROM app.personal_recommendations($1, $2, $3, $4, $5)', [
      profile.id, !previous || recalculate, previous?.month ?? null, previous?.history ?? null, previous?.ids ?? [],
    ]);
    const row = rows[0];
    if (!row) throw new HttpError(403, 'FORBIDDEN', 'Tài khoản không thể sử dụng gợi ý.');
    const result: RecommendationSnapshot = {
      month: row.ranking_month,
      history: row.history_revision,
      items: row.products.map(product => ({
        ...mapProduct(product),
        // A snapshot without history can retain its order even after a new view.
        reason: row.history_revision === emptyHistory ? 'store_ranking'
          : typeof product.views === 'number' && product.views > 0 ? 'viewed_category' : 'saved_ranking',
      })),
    };
    res.json(result);
  });
  return router;
}
