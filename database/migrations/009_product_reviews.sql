GRANT SELECT ON app.reviews TO gocmay_api;
CREATE POLICY backend_read ON app.reviews FOR SELECT TO gocmay_api USING (true);

CREATE FUNCTION app.save_product_review(actor uuid, oid uuid, item uuid, stars integer, note text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE pid uuid;
BEGIN
  IF stars IS NULL OR stars NOT BETWEEN 1 AND 5 OR note IS NULL OR length(btrim(note)) NOT BETWEEN 1 AND 2000 THEN
    RETURN false;
  END IF;
  PERFORM 1 FROM app.profiles WHERE id=actor AND role='customer' AND status='active' FOR SHARE;
  IF NOT FOUND THEN RETURN false; END IF;
  SELECT li.product_id INTO pid
  FROM app.orders o JOIN app.order_items li ON li.order_id=o.id
  LEFT JOIN app.order_return_requests r ON r.order_id=o.id
  WHERE o.id=oid AND o.user_id=actor AND li.id=item AND
    (o.status='completed' OR (o.delivered_at IS NOT NULL AND r.status='received' AND li.returned_received>0));
  IF pid IS NULL THEN RETURN false; END IF;
  INSERT INTO app.reviews(user_id,product_id,rating,comment)
    VALUES(actor,pid,stars,btrim(note))
    ON CONFLICT(user_id,product_id) DO UPDATE SET rating=excluded.rating,comment=excluded.comment;
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION app.save_product_review(uuid,uuid,uuid,integer,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION app.save_product_review(uuid,uuid,uuid,integer,text) TO gocmay_api;

CREATE OR REPLACE FUNCTION app.personal_recommendations(
  actor uuid, recalculate boolean, prior_month integer, prior_history text, prior_ids uuid[]
)
RETURNS TABLE(ranking_month integer, history_revision text, products jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  WITH settings AS MATERIALIZED (
    SELECT enabled_at, statement_timestamp() AS as_of,
      app.recommendation_month(statement_timestamp()) AS month
    FROM app.recommendation_settings
    WHERE EXISTS (
      SELECT 1 FROM app.profiles
      WHERE id = actor AND role = 'customer' AND status = 'active'
    )
  ), recent_views AS MATERIALIZED (
    SELECT DISTINCT ON (v.product_id) v.product_id, v.category_id_at_view, v.viewed_at
    FROM app.product_views v CROSS JOIN settings s
    WHERE v.user_id = actor AND v.viewed_at >= greatest(s.enabled_at, s.as_of - interval '168 hours')
    ORDER BY v.product_id, v.viewed_at DESC, v.id
  ), revision AS (
    SELECT s.month, md5(coalesce((
      SELECT string_agg(product_id::text || ':' || category_id_at_view::text || ':' ||
        extract(epoch FROM viewed_at)::text, ',' ORDER BY product_id)
      FROM recent_views
    ), '')) AS history
    FROM settings s
  ), decision AS MATERIALIZED (
    SELECT r.*, recalculate AND (prior_month IS DISTINCT FROM r.month OR prior_history IS DISTINCT FROM r.history)
      AS rerank
    FROM revision r
  ), interest AS (
    SELECT category_id_at_view AS category, count(*) AS views, max(viewed_at) AS latest
    FROM recent_views GROUP BY category_id_at_view
  ), eligible AS MATERIALIZED (
    SELECT p.*, c.slug AS category_slug, i.views, i.latest,
      CASE WHEN NOT d.rerank THEN array_position(prior_ids, p.id) END AS saved_position, d.rerank
    FROM app.products p JOIN app.categories c ON c.id = p.category_id
    CROSS JOIN decision d LEFT JOIN interest i ON i.category = p.category_id
    WHERE p.status = 'active' AND p.stock_quantity > 0 AND c.is_active
      AND ((d.rerank AND (i.views IS NOT NULL OR NOT EXISTS (SELECT 1 FROM interest))
        AND NOT EXISTS (SELECT 1 FROM recent_views v WHERE v.product_id = p.id))
        OR (NOT d.rerank AND p.id = ANY(prior_ids)))
  ), monthly_events AS (
    SELECT v.product_id, app.recommendation_month(v.viewed_at) AS month, count(*) AS points
    FROM eligible e JOIN app.popularity_views v ON v.product_id = e.id
    WHERE e.rerank
    GROUP BY v.product_id, app.recommendation_month(v.viewed_at)
    UNION ALL
    SELECT li.product_id, app.recommendation_month(o.created_at) AS month, count(*) AS points
    FROM eligible e JOIN app.order_items li ON li.product_id = e.id
    JOIN app.orders o ON o.id = li.order_id CROSS JOIN settings s
    LEFT JOIN app.order_return_requests r ON r.order_id = o.id
    WHERE e.rerank AND o.created_at >= s.enabled_at
      AND (r.status IS NULL OR r.status = 'rejected')
    GROUP BY li.product_id, app.recommendation_month(o.created_at)
  ), scores AS (
    -- All scores share the denominator 4^(current month - activation month).
    -- Compare exact scaled numerators to preserve fractional carry-over.
    SELECT e.product_id, sum(
      e.points * power(4::numeric, greatest(0, e.month - app.recommendation_month(s.enabled_at)))
    ) AS score
    FROM monthly_events e CROSS JOIN settings s GROUP BY e.product_id
  ), ranked AS (
    SELECT e.*, row_number() OVER (ORDER BY
      e.saved_position NULLS LAST, e.views DESC NULLS LAST, e.latest DESC NULLS LAST,
      coalesce(review_points.points, 0) DESC, coalesce(s.score, 0) DESC, e.created_at DESC, e.id
    ) AS position
    FROM eligible e LEFT JOIN scores s ON s.product_id = e.id
    LEFT JOIN (SELECT product_id, sum((rating - 3) * 0.5) AS points FROM app.reviews GROUP BY product_id) review_points ON review_points.product_id=e.id
    ORDER BY position LIMIT 4
  )
  SELECT CASE WHEN d.rerank THEN d.month ELSE prior_month END,
    CASE WHEN d.rerank THEN d.history ELSE prior_history END,
    coalesce((SELECT jsonb_agg(to_jsonb(r) ORDER BY r.position) FROM ranked r), '[]'::jsonb)
  FROM decision d
$$;

