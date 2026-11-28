-- Initial schema for a new Supabase project. Run with an administrative migration role.
-- auth.users is supplied by Supabase; the application never creates it in live mode.
CREATE SCHEMA IF NOT EXISTS app;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='gocmay_api') THEN
    CREATE ROLE gocmay_api NOLOGIN;
  END IF;
END $$;

CREATE FUNCTION app.search_key(value text) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path='' AS $$
  SELECT replace(regexp_replace(normalize(lower(value),NFD),U&'[\0300-\036f]','','g'),'đ','d');
$$;

CREATE TABLE app.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE RESTRICT,
  display_name text NOT NULL CHECK(length(display_name) BETWEEN 1 AND 80),
  phone text CHECK(phone IS NULL OR length(phone) BETWEEN 8 AND 20),
  role text NOT NULL DEFAULT 'customer' CHECK(role IN ('customer','admin')),
  status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','blocked')),
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE app.categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL CHECK(length(name) BETWEEN 1 AND 80),
  slug text NOT NULL UNIQUE CHECK(slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'), description text NOT NULL DEFAULT '',
  is_active boolean NOT NULL DEFAULT true, sort_order int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE app.products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), category_id uuid NOT NULL REFERENCES app.categories(id) ON DELETE RESTRICT,
  sku text NOT NULL UNIQUE CHECK(length(sku) BETWEEN 1 AND 64),
  slug text NOT NULL UNIQUE CHECK(slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text NOT NULL CHECK(length(name) BETWEEN 1 AND 160), description text NOT NULL DEFAULT '' CHECK(length(description)<=10000),
  price_vnd bigint NOT NULL CHECK(price_vnd BETWEEN 0 AND 1000000000),
  stock_quantity int NOT NULL DEFAULT 0 CHECK(stock_quantity>=0),
  status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','inactive')),
  attributes jsonb NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(attributes)='object'),
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE app.product_images (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), product_id uuid NOT NULL REFERENCES app.products(id) ON DELETE RESTRICT,
  storage_path text NOT NULL CHECK(length(storage_path) BETWEEN 1 AND 512), alt_text text NOT NULL DEFAULT '',
  sort_order int NOT NULL DEFAULT 0 CHECK(sort_order>=0), UNIQUE(product_id,sort_order)
);
CREATE TABLE app.cart_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES app.profiles(id) ON DELETE RESTRICT,
  product_id uuid NOT NULL REFERENCES app.products(id) ON DELETE RESTRICT,
  quantity int NOT NULL CHECK(quantity BETWEEN 1 AND 99),
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE(user_id,product_id)
);
CREATE TABLE app.orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_number text NOT NULL UNIQUE,
  user_id uuid NOT NULL REFERENCES app.profiles(id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','confirmed','shipping','completed','cancelled','returned')),
  payment_method text NOT NULL DEFAULT 'COD' CHECK(payment_method='COD'),
  recipient_name text NOT NULL CHECK(length(recipient_name) BETWEEN 1 AND 100),
  recipient_phone text NOT NULL CHECK(length(recipient_phone) BETWEEN 8 AND 20),
  shipping_address text NOT NULL CHECK(length(shipping_address) BETWEEN 5 AND 600),
  subtotal_vnd bigint NOT NULL CHECK(subtotal_vnd BETWEEN 0 AND 9000000000000000),
  shipping_fee_vnd bigint NOT NULL CHECK(shipping_fee_vnd BETWEEN 0 AND 1000000000),
  total_vnd bigint NOT NULL CHECK(total_vnd BETWEEN 0 AND 9007199254740991),
  idempotency_key uuid NOT NULL, request_hash text NOT NULL CHECK(request_hash ~ '^[a-f0-9]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now(), completed_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE(user_id,idempotency_key),
  CHECK(total_vnd=subtotal_vnd+shipping_fee_vnd),
  CHECK((status='completed')=(completed_at IS NOT NULL))
);
CREATE TABLE app.order_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid NOT NULL REFERENCES app.orders(id) ON DELETE RESTRICT,
  product_id uuid NOT NULL REFERENCES app.products(id) ON DELETE RESTRICT,
  sku_snapshot text NOT NULL, product_name_snapshot text NOT NULL,
  unit_price_vnd bigint NOT NULL CHECK(unit_price_vnd BETWEEN 0 AND 1000000000),
  quantity int NOT NULL CHECK(quantity BETWEEN 1 AND 99),
  line_total_vnd bigint GENERATED ALWAYS AS (unit_price_vnd*quantity) STORED,
  UNIQUE(order_id,product_id), UNIQUE(id,product_id)
);
CREATE TABLE app.order_status_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid NOT NULL REFERENCES app.orders(id) ON DELETE RESTRICT,
  from_status text CHECK(from_status IN ('pending','confirmed','shipping','completed','cancelled','returned')),
  to_status text NOT NULL CHECK(to_status IN ('pending','confirmed','shipping','completed','cancelled','returned')),
  actor_id uuid NOT NULL REFERENCES app.profiles(id) ON DELETE RESTRICT,
  reason text, created_at timestamptz NOT NULL DEFAULT now(),
  CHECK(from_status IS NULL OR from_status<>to_status)
);
CREATE TABLE app.inventory_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), product_id uuid NOT NULL REFERENCES app.products(id) ON DELETE RESTRICT,
  order_item_id uuid, actor_id uuid REFERENCES app.profiles(id) ON DELETE RESTRICT,
  kind text NOT NULL CHECK(kind IN ('initial_stock','manual_adjustment','order_reserve','cancel_restore','return_restore')),
  quantity_delta int NOT NULL CHECK(quantity_delta<>0), reason text NOT NULL CHECK(length(reason) BETWEEN 1 AND 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(order_item_id,product_id) REFERENCES app.order_items(id,product_id) ON DELETE RESTRICT,
  CHECK((kind IN ('order_reserve','cancel_restore','return_restore'))=(order_item_id IS NOT NULL)),
  CHECK(kind='manual_adjustment' OR (kind='order_reserve' AND quantity_delta<0) OR (kind IN ('initial_stock','cancel_restore','return_restore') AND quantity_delta>0))
);
CREATE UNIQUE INDEX inventory_reserve_once ON app.inventory_movements(order_item_id) WHERE kind='order_reserve';
CREATE UNIQUE INDEX inventory_restore_once ON app.inventory_movements(order_item_id) WHERE kind IN ('cancel_restore','return_restore');
CREATE TABLE app.reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES app.profiles(id) ON DELETE RESTRICT,
  product_id uuid NOT NULL REFERENCES app.products(id) ON DELETE RESTRICT,
  rating smallint NOT NULL CHECK(rating BETWEEN 1 AND 5), comment text NOT NULL CHECK(length(comment) BETWEEN 1 AND 2000),
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE(user_id,product_id)
);
CREATE TABLE app.product_views (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES app.profiles(id) ON DELETE RESTRICT,
  product_id uuid NOT NULL REFERENCES app.products(id) ON DELETE RESTRICT,
  category_id_at_view uuid NOT NULL REFERENCES app.categories(id) ON DELETE RESTRICT,
  viewed_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX products_category_status ON app.products(category_id,status);
CREATE INDEX products_status_created ON app.products(status,created_at DESC,id);
CREATE INDEX orders_user_created ON app.orders(user_id,created_at DESC);
CREATE INDEX orders_status_created ON app.orders(status,created_at DESC);
CREATE INDEX orders_completed ON app.orders(completed_at) WHERE status='completed';
CREATE INDEX order_items_product ON app.order_items(product_id);
CREATE INDEX order_history_time ON app.order_status_history(order_id,created_at);
CREATE INDEX inventory_product_time ON app.inventory_movements(product_id,created_at);
CREATE INDEX reviews_product ON app.reviews(product_id);
CREATE INDEX views_user_time ON app.product_views(user_id,viewed_at DESC);
CREATE INDEX views_user_product_time ON app.product_views(user_id,product_id,viewed_at DESC);

CREATE FUNCTION app.touch_updated_at() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN NEW.updated_at=now(); RETURN NEW; END $$;
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['profiles','products','cart_items','orders','reviews'] LOOP
    EXECUTE format('CREATE TRIGGER touch_updated_at BEFORE UPDATE ON app.%I FOR EACH ROW EXECUTE FUNCTION app.touch_updated_at()',t);
  END LOOP;
END $$;
CREATE FUNCTION app.handle_new_auth_user() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  INSERT INTO app.profiles(id,display_name,role,status)
  VALUES(NEW.id,coalesce(nullif(left(trim(NEW.raw_user_meta_data->>'display_name'),80),''),'Khách hàng'),'customer','active')
  ON CONFLICT(id) DO NOTHING;
  RETURN NEW;
END $$;
CREATE TRIGGER on_gocmay_auth_user_created AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION app.handle_new_auth_user();
-- Backfill existing accounts without trusting role/status claims in user metadata.
INSERT INTO app.profiles(id,display_name,role,status)
SELECT id,coalesce(nullif(left(trim(raw_user_meta_data->>'display_name'),80),''),'Khách hàng'),'customer','active' FROM auth.users ON CONFLICT(id) DO NOTHING;

REVOKE ALL ON SCHEMA app FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON ALL TABLES IN SCHEMA app FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA app FROM PUBLIC,anon,authenticated,service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA app REVOKE ALL ON TABLES FROM PUBLIC,anon,authenticated,service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA app REVOKE ALL ON FUNCTIONS FROM PUBLIC,anon,authenticated,service_role;
GRANT USAGE ON SCHEMA app TO gocmay_api;
GRANT EXECUTE ON FUNCTION app.search_key(text) TO gocmay_api;
-- Milestone 1 is read-only. Later migrations grant only the write paths they implement.
GRANT SELECT ON app.profiles,app.categories,app.products,app.product_images TO gocmay_api;
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['profiles','categories','products','product_images','cart_items','orders','order_items','order_status_history','inventory_movements','reviews','product_views'] LOOP
    EXECUTE format('ALTER TABLE app.%I ENABLE ROW LEVEL SECURITY',t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['profiles','categories','products','product_images'] LOOP
    EXECUTE format('CREATE POLICY backend_read ON app.%I FOR SELECT TO gocmay_api USING (true)',t);
  END LOOP;
END $$;
-- Never add app to exposed Data API schemas. The API enforces end-user ownership.
-- All state transitions, purchase eligibility, 30-minute view deduplication and
-- checkout transactions are implemented in later milestones, not by these tables alone.
