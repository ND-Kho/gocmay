-- Start the ranking at activation. Existing orders and historical views earn no points.
CREATE TABLE app.recommendation_settings (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  enabled_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
INSERT INTO app.recommendation_settings DEFAULT VALUES;

CREATE TABLE app.popularity_views (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  product_id uuid NOT NULL REFERENCES app.products(id) ON DELETE RESTRICT,
  user_id uuid REFERENCES app.profiles(id) ON DELETE RESTRICT,
  browser_id uuid NOT NULL,
  viewed_at timestamptz NOT NULL
);
CREATE INDEX popularity_views_product_time ON app.popularity_views(product_id, viewed_at DESC);
CREATE INDEX popularity_views_account_time ON app.popularity_views(user_id, product_id, viewed_at DESC);
CREATE INDEX popularity_views_browser_time ON app.popularity_views(browser_id, product_id, viewed_at DESC);
ALTER TABLE app.recommendation_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.popularity_views ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON app.recommendation_settings, app.popularity_views FROM PUBLIC, anon, authenticated, service_role, gocmay_api;

CREATE FUNCTION app.record_recommendation_view(actor uuid, browser uuid, slug_to_view text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  item uuid;
  category uuid;
  viewed timestamptz;
BEGIN
  SELECT p.id, p.category_id INTO item, category
  FROM app.products p JOIN app.categories c ON c.id = p.category_id
  WHERE p.slug = slug_to_view AND p.status = 'active' AND c.is_active;
  IF NOT FOUND THEN RETURN false; END IF;

  IF actor IS NOT NULL THEN
    PERFORM 1 FROM app.profiles WHERE id = actor AND role = 'customer' AND status = 'active' FOR SHARE;
    IF NOT FOUND THEN RETURN true; END IF;
  END IF;

  -- Serialize account views across devices, and browser views across login and multiple tabs.
  IF actor IS NOT NULL THEN
    PERFORM pg_catalog.pg_advisory_xact_lock(682502, pg_catalog.hashtext(actor::text || item::text));
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(682503, pg_catalog.hashtext(browser::text || item::text));
  viewed := clock_timestamp();

  IF actor IS NOT NULL THEN
    -- Keep the latest successful open for each account and item.
    UPDATE app.product_views SET viewed_at = viewed, category_id_at_view = category
    WHERE id = (
      SELECT id FROM app.product_views
      WHERE user_id = actor AND product_id = item
      ORDER BY viewed_at DESC, id LIMIT 1
    );
    IF NOT FOUND THEN
      INSERT INTO app.product_views(user_id, product_id, category_id_at_view, viewed_at)
      VALUES (actor, item, category, viewed);
    END IF;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM app.popularity_views v
    WHERE v.product_id = item AND v.viewed_at > viewed - interval '30 minutes'
      AND ((actor IS NOT NULL AND v.user_id = actor)
        OR (v.browser_id = browser AND (actor IS NULL OR v.user_id IS NULL)))
  ) THEN
    INSERT INTO app.popularity_views(product_id, user_id, browser_id, viewed_at)
    VALUES (item, actor, browser, viewed);
  END IF;
  RETURN true;
END;
$$;

-- A view or purchase is worth 1 in its local calendar month, then 1/4 as much
-- each month thereafter. Deriving the score on read makes rollover independent of jobs.
CREATE FUNCTION app.recommendation_month(at_time timestamptz)
RETURNS integer LANGUAGE sql IMMUTABLE SET search_path='' AS $$
  SELECT extract(year FROM local_date)::int * 12 + extract(month FROM local_date)::int
  FROM (SELECT at_time AT TIME ZONE 'Asia/Ho_Chi_Minh' AS local_date) AS local_time
$$;

CREATE FUNCTION app.personal_recommendations(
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
      AND ((d.rerank AND i.views IS NOT NULL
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
      coalesce(s.score, 0) DESC, e.created_at DESC, e.id
    ) AS position
    FROM eligible e LEFT JOIN scores s ON s.product_id = e.id
    ORDER BY position LIMIT 4
  )
  SELECT CASE WHEN d.rerank THEN d.month ELSE prior_month END,
    CASE WHEN d.rerank THEN d.history ELSE prior_history END,
    coalesce((SELECT jsonb_agg(to_jsonb(r) ORDER BY r.position) FROM ranked r), '[]'::jsonb)
  FROM decision d
$$;

REVOKE ALL ON FUNCTION app.record_recommendation_view(uuid,uuid,text),
  app.recommendation_month(timestamptz), app.personal_recommendations(uuid,boolean,integer,text,uuid[])
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION app.record_recommendation_view(uuid,uuid,text),
  app.personal_recommendations(uuid,boolean,integer,text,uuid[]) TO gocmay_api;
