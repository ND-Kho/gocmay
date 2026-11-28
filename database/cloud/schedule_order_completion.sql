BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM app.schema_migrations WHERE version = '007_order_returns'
  ) THEN
    RAISE EXCEPTION 'Apply migration 007_order_returns before scheduling order completion.';
  END IF;
END;
$$;

CREATE EXTENSION IF NOT EXISTS pg_cron;

SELECT cron.schedule(
  'goc-may-complete-due-orders',
  '0 * * * *',
  'SELECT app.complete_due_orders()'
);

COMMIT;
