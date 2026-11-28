-- Express verifies end-user roles; gocmay_api is a trusted backend identity.
-- Browser roles remain denied. No profile writes or hard deletes are granted.
ALTER TABLE app.products ADD COLUMN version integer NOT NULL DEFAULT 1 CHECK(version > 0);
CREATE FUNCTION app.bump_product_version() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN NEW.version=OLD.version+1; RETURN NEW; END $$;
CREATE TRIGGER bump_product_version BEFORE UPDATE ON app.products
FOR EACH ROW EXECUTE FUNCTION app.bump_product_version();
REVOKE ALL ON FUNCTION app.bump_product_version() FROM PUBLIC,anon,authenticated,service_role;
GRANT INSERT(category_id,sku,slug,name,description,price_vnd,stock_quantity,status,attributes)
  ON app.products TO gocmay_api;
GRANT UPDATE(category_id,sku,slug,name,description,price_vnd,stock_quantity,status,attributes)
  ON app.products TO gocmay_api;
CREATE POLICY backend_insert ON app.products FOR INSERT TO gocmay_api WITH CHECK(true);
CREATE POLICY backend_update ON app.products FOR UPDATE TO gocmay_api USING(true) WITH CHECK(true);
GRANT SELECT ON app.inventory_movements TO gocmay_api;
GRANT INSERT(product_id,actor_id,kind,quantity_delta,reason) ON app.inventory_movements TO gocmay_api;
CREATE POLICY backend_read ON app.inventory_movements FOR SELECT TO gocmay_api USING(true);
CREATE POLICY backend_insert ON app.inventory_movements FOR INSERT TO gocmay_api
  WITH CHECK(actor_id IS NOT NULL AND kind IN ('initial_stock','manual_adjustment'));
