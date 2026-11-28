-- Authenticated cart requests go through Express; browser roles have no table access.
ALTER TABLE app.cart_items ADD COLUMN version integer NOT NULL DEFAULT 1 CHECK(version>0);
CREATE FUNCTION app.bump_cart_version() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN NEW.version=OLD.version+1; RETURN NEW; END $$;
CREATE TRIGGER bump_cart_version BEFORE UPDATE ON app.cart_items
FOR EACH ROW EXECUTE FUNCTION app.bump_cart_version();
REVOKE ALL ON FUNCTION app.bump_cart_version() FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,DELETE ON app.cart_items TO gocmay_api;
GRANT INSERT(user_id,product_id,quantity),UPDATE(quantity) ON app.cart_items TO gocmay_api;
CREATE POLICY backend_read ON app.cart_items FOR SELECT TO gocmay_api USING(true);
CREATE POLICY backend_insert ON app.cart_items FOR INSERT TO gocmay_api WITH CHECK(true);
CREATE POLICY backend_update ON app.cart_items FOR UPDATE TO gocmay_api USING(true) WITH CHECK(true);
CREATE POLICY backend_delete ON app.cart_items FOR DELETE TO gocmay_api USING(true);
