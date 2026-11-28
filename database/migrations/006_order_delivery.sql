ALTER TABLE app.orders DROP CONSTRAINT orders_status_check;
ALTER TABLE app.orders ADD CONSTRAINT orders_status_check CHECK(status IN ('pending','confirmed','shipping','delivered','completed','cancelled','returning','returned'));
ALTER TABLE app.order_status_history DROP CONSTRAINT order_status_history_from_status_check;
ALTER TABLE app.order_status_history DROP CONSTRAINT order_status_history_to_status_check;
ALTER TABLE app.order_status_history ADD CHECK(from_status IN ('pending','confirmed','shipping','delivered','completed','cancelled','returning','returned'));
ALTER TABLE app.order_status_history ADD CHECK(to_status IN ('pending','confirmed','shipping','delivered','completed','cancelled','returning','returned'));
ALTER TABLE app.order_status_history ALTER COLUMN actor_id DROP NOT NULL;
ALTER TABLE app.orders ADD COLUMN delivered_at timestamptz, ADD COLUMN auto_complete_at timestamptz,
 ADD COLUMN payment_status text NOT NULL DEFAULT 'unpaid' CHECK(payment_status IN ('unpaid','paid','legacy_unknown'));
-- Do not invent a delivery time or collection record for pre-upgrade completed orders.
UPDATE app.orders SET payment_status='legacy_unknown' WHERE status='completed';
ALTER TABLE app.order_items ADD COLUMN returned_received int CHECK(returned_received BETWEEN 0 AND quantity),
 ADD COLUMN returned_sellable int CHECK(returned_sellable BETWEEN 0 AND returned_received);
CREATE TABLE app.order_delivery_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),order_id uuid NOT NULL REFERENCES app.orders(id),
 request_key uuid NOT NULL,actor_id uuid NOT NULL REFERENCES app.profiles(id),
 reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 500),created_at timestamptz NOT NULL DEFAULT now(),UNIQUE(order_id,request_key)
);
ALTER TABLE app.order_delivery_events ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON app.order_delivery_events TO gocmay_api;
CREATE POLICY backend_read ON app.order_delivery_events FOR SELECT TO gocmay_api USING(true);
CREATE OR REPLACE FUNCTION app.transition_order(actor uuid, oid uuid, expected text, target text, note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE o app.orders;
BEGIN
  PERFORM 1 FROM app.profiles WHERE id=actor AND role='admin' AND status='active' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE='P0001'; END IF;
  SELECT * INTO o FROM app.orders WHERE id=oid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ORDER_NOT_FOUND' USING ERRCODE='P0001'; END IF;
  IF o.status=target THEN RETURN; END IF;
  IF o.status<>expected THEN RAISE EXCEPTION 'ORDER_CHANGED' USING ERRCODE='P0001'; END IF;
  IF EXISTS(SELECT 1 FROM app.order_cancellation_requests WHERE order_id=oid AND status='pending') THEN
    RAISE EXCEPTION 'CANCEL_REVIEW_REQUIRED' USING ERRCODE='P0001';
  END IF;
  IF NOT ((expected='pending' AND target IN ('confirmed','cancelled')) OR (expected='confirmed' AND target IN ('shipping','cancelled')) OR (expected='shipping' AND target IN ('delivered','returning'))) THEN
    RAISE EXCEPTION 'INVALID_TRANSITION' USING ERRCODE='P0001';
  END IF;
  IF target='returning' AND (note IS NULL OR length(trim(note)) NOT BETWEEN 1 AND 500) THEN RAISE EXCEPTION 'DELIVERY_REASON_REQUIRED' USING ERRCODE='P0001'; END IF;
  IF target='cancelled' THEN
    PERFORM app.cancel_locked_order(actor,oid,o.status,note,'admin');
  ELSE
    UPDATE app.orders SET status=target,completed_at=null,delivered_at=CASE WHEN target='delivered' THEN now() ELSE delivered_at END,auto_complete_at=CASE WHEN target='delivered' THEN now()+interval '7 days' ELSE auto_complete_at END,payment_status=CASE WHEN target='delivered' THEN 'paid' ELSE payment_status END WHERE id=oid;
    INSERT INTO app.order_status_history(order_id,from_status,to_status,actor_id,reason,actor_kind) VALUES(oid,expected,target,actor,note,'admin');
  END IF;
END $$;

CREATE FUNCTION app.confirm_order_received(actor uuid,oid uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE o app.orders;
BEGIN
 PERFORM 1 FROM app.profiles WHERE id=actor AND status='active' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'ACCOUNT_BLOCKED' USING ERRCODE='P0001'; END IF;
 SELECT * INTO o FROM app.orders WHERE id=oid AND user_id=actor FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'ORDER_NOT_FOUND' USING ERRCODE='P0001'; END IF;
 IF o.status='completed' THEN RETURN; END IF;
 IF o.status<>'delivered' THEN RAISE EXCEPTION 'ORDER_CHANGED' USING ERRCODE='P0001'; END IF;
 UPDATE app.orders SET status='completed',completed_at=now() WHERE id=oid;
 INSERT INTO app.order_status_history(order_id,from_status,to_status,actor_id,reason,actor_kind) VALUES(oid,'delivered','completed',actor,'Khách xác nhận đã nhận hàng','customer');
END $$;
CREATE FUNCTION app.record_delivery_failure(actor uuid,oid uuid,request_key uuid,note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE o app.orders; prior app.order_delivery_events;
BEGIN
 PERFORM 1 FROM app.profiles WHERE id=actor AND role='admin' AND status='active' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE='P0001'; END IF;
 SELECT * INTO o FROM app.orders WHERE id=oid FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'ORDER_NOT_FOUND' USING ERRCODE='P0001'; END IF;
 IF note IS NULL OR length(trim(note)) NOT BETWEEN 1 AND 500 THEN RAISE EXCEPTION 'DELIVERY_REASON_REQUIRED' USING ERRCODE='P0001'; END IF;
 SELECT * INTO prior FROM app.order_delivery_events e WHERE e.order_id=oid AND e.request_key=record_delivery_failure.request_key;
 IF FOUND THEN
  IF prior.reason<>note THEN RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT' USING ERRCODE='P0001'; END IF;
  RETURN;
 END IF;
 IF o.status<>'shipping' THEN RAISE EXCEPTION 'ORDER_CHANGED' USING ERRCODE='P0001'; END IF;
 INSERT INTO app.order_delivery_events(order_id,request_key,actor_id,reason) VALUES(oid,request_key,actor,note);
END $$;
CREATE FUNCTION app.receive_failed_delivery(actor uuid,oid uuid,note text,lines jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE o app.orders; item app.order_items; line jsonb;
BEGIN
 PERFORM 1 FROM app.profiles WHERE id=actor AND role='admin' AND status='active' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE='P0001'; END IF;
 SELECT * INTO o FROM app.orders WHERE id=oid FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'ORDER_NOT_FOUND' USING ERRCODE='P0001'; END IF;
 IF note IS NULL OR length(trim(note)) NOT BETWEEN 1 AND 500 THEN RAISE EXCEPTION 'DELIVERY_REASON_REQUIRED' USING ERRCODE='P0001'; END IF;
 IF jsonb_typeof(lines)<>'array' OR jsonb_array_length(lines)<>(SELECT count(*) FROM app.order_items WHERE order_id=oid)
 OR (SELECT count(DISTINCT v->>'id') FROM jsonb_array_elements(lines) v)<>jsonb_array_length(lines) THEN
  RAISE EXCEPTION 'INVALID_RETURN_COUNTS' USING ERRCODE='P0001';
 END IF;
 FOR line IN SELECT v FROM jsonb_array_elements(lines) v LOOP
  SELECT * INTO item FROM app.order_items WHERE id=(line->>'id')::uuid AND order_id=oid;
  IF NOT FOUND OR (line->>'received') IS NULL OR (line->>'sellable') IS NULL OR (line->>'received')::int NOT BETWEEN 0 AND item.quantity OR (line->>'sellable')::int NOT BETWEEN 0 AND (line->>'received')::int THEN
   RAISE EXCEPTION 'INVALID_RETURN_COUNTS' USING ERRCODE='P0001';
  END IF;
  IF o.status='returned' AND (item.returned_received IS DISTINCT FROM (line->>'received')::int OR item.returned_sellable IS DISTINCT FROM (line->>'sellable')::int) THEN
   RAISE EXCEPTION 'ORDER_CHANGED' USING ERRCODE='P0001';
  END IF;
 END LOOP;
 IF o.status='returned' THEN RETURN; END IF;
 IF o.status<>'returning' THEN RAISE EXCEPTION 'ORDER_CHANGED' USING ERRCODE='P0001'; END IF;
 PERFORM 1 FROM app.products WHERE id IN (SELECT product_id FROM app.order_items WHERE order_id=oid) ORDER BY id FOR UPDATE;
 FOR line IN SELECT v FROM jsonb_array_elements(lines) v LOOP
  UPDATE app.order_items SET returned_received=(line->>'received')::int,returned_sellable=(line->>'sellable')::int WHERE id=(line->>'id')::uuid RETURNING * INTO item;
  IF item.returned_sellable>0 THEN
   UPDATE app.products SET stock_quantity=stock_quantity+item.returned_sellable WHERE id=item.product_id;
   INSERT INTO app.inventory_movements(product_id,order_item_id,actor_id,kind,quantity_delta,reason) VALUES(item.product_id,item.id,actor,'return_restore',item.returned_sellable,note);
  END IF;
 END LOOP;
 UPDATE app.orders SET status='returned' WHERE id=oid;
 INSERT INTO app.order_status_history(order_id,from_status,to_status,actor_id,reason,actor_kind) VALUES(oid,'returning','returned',actor,note,'admin');
END $$;
CREATE FUNCTION app.complete_due_orders()
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE o app.orders; processed int:=0;
BEGIN
 FOR o IN SELECT * FROM app.orders WHERE status='delivered' AND auto_complete_at<=now() ORDER BY id LIMIT 500 FOR UPDATE SKIP LOCKED LOOP
  UPDATE app.orders SET status='completed',completed_at=now() WHERE id=o.id;
  INSERT INTO app.order_status_history(order_id,from_status,to_status,actor_id,reason,actor_kind) VALUES(o.id,'delivered','completed',null,'Tự hoàn tất sau thời gian chờ xác nhận nhận hàng','system');
  processed:=processed+1;
 END LOOP;
 RETURN processed;
END $$;
REVOKE ALL ON FUNCTION app.confirm_order_received(uuid,uuid),app.record_delivery_failure(uuid,uuid,uuid,text),app.receive_failed_delivery(uuid,uuid,text,jsonb),app.complete_due_orders() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION app.confirm_order_received(uuid,uuid),app.record_delivery_failure(uuid,uuid,uuid,text),app.receive_failed_delivery(uuid,uuid,text,jsonb),app.complete_due_orders() TO gocmay_api;
