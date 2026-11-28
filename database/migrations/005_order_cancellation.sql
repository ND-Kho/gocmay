-- One cancellation request per order. The order row serializes request/review/shipping.
ALTER TABLE app.order_status_history ADD COLUMN actor_kind text CHECK(actor_kind IN ('customer','admin','system'));
CREATE TABLE app.order_cancellation_requests (
  order_id uuid PRIMARY KEY REFERENCES app.orders(id),
  requested_by uuid NOT NULL REFERENCES app.profiles(id),
  reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 500),
  status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')),
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_by uuid REFERENCES app.profiles(id),
  decision_reason text,
  reviewed_at timestamptz,
  CHECK ((status='pending' AND reviewed_by IS NULL AND decision_reason IS NULL AND reviewed_at IS NULL)
    OR (status<>'pending' AND reviewed_by IS NOT NULL AND length(trim(decision_reason)) BETWEEN 1 AND 500 AND reviewed_at IS NOT NULL))
);
ALTER TABLE app.order_cancellation_requests ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON app.order_cancellation_requests TO gocmay_api;
CREATE POLICY backend_read ON app.order_cancellation_requests FOR SELECT TO gocmay_api USING(true);

-- Internal helper: callable only by the function owner. Caller must hold the order lock.
CREATE FUNCTION app.cancel_locked_order(actor uuid, oid uuid, previous text, note text, who text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE item app.order_items;
BEGIN
  IF note IS NULL OR length(trim(note)) NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION 'CANCEL_REASON_REQUIRED' USING ERRCODE='P0001';
  END IF;
  PERFORM 1 FROM app.products WHERE id IN (SELECT product_id FROM app.order_items WHERE order_id=oid) ORDER BY id FOR UPDATE;
  FOR item IN SELECT * FROM app.order_items WHERE order_id=oid ORDER BY product_id LOOP
    UPDATE app.products SET stock_quantity=stock_quantity+item.quantity WHERE id=item.product_id;
    INSERT INTO app.inventory_movements(product_id,order_item_id,actor_id,kind,quantity_delta,reason)
      VALUES(item.product_id,item.id,actor,'cancel_restore',item.quantity,note);
  END LOOP;
  UPDATE app.orders SET status='cancelled',completed_at=null WHERE id=oid;
  INSERT INTO app.order_status_history(order_id,from_status,to_status,actor_id,reason,actor_kind)
    VALUES(oid,previous,'cancelled',actor,note,who);
END $$;
REVOKE ALL ON FUNCTION app.cancel_locked_order(uuid,uuid,text,text,text) FROM PUBLIC,anon,authenticated,service_role,gocmay_api;

CREATE FUNCTION app.customer_cancel_order(actor uuid, oid uuid, expected text, note text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE o app.orders; cr app.order_cancellation_requests;
BEGIN
  PERFORM 1 FROM app.profiles WHERE id=actor AND status='active' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ACCOUNT_BLOCKED' USING ERRCODE='P0001'; END IF;
  SELECT * INTO o FROM app.orders WHERE id=oid AND user_id=actor FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ORDER_NOT_FOUND' USING ERRCODE='P0001'; END IF;
  IF note IS NULL OR length(trim(note)) NOT BETWEEN 1 AND 500 THEN RAISE EXCEPTION 'CANCEL_REASON_REQUIRED' USING ERRCODE='P0001'; END IF;
  -- Safe replay after a lost response. Never restores inventory twice.
  IF o.status='cancelled' AND EXISTS(SELECT 1 FROM app.order_status_history WHERE order_id=oid AND to_status='cancelled' AND actor_kind='customer' AND actor_id=actor) THEN RETURN 'cancelled'; END IF;
  SELECT * INTO cr FROM app.order_cancellation_requests WHERE order_id=oid;
  IF FOUND THEN
    IF cr.status='pending' THEN RETURN 'requested'; END IF;
    IF cr.status='approved' THEN RETURN 'cancelled'; END IF;
    RAISE EXCEPTION 'CANCEL_ALREADY_REVIEWED' USING ERRCODE='P0001';
  END IF;
  IF o.status<>expected THEN RAISE EXCEPTION 'ORDER_CHANGED' USING ERRCODE='P0001'; END IF;
  IF o.status='pending' THEN
    PERFORM app.cancel_locked_order(actor,oid,o.status,note,'customer');
    RETURN 'cancelled';
  ELSIF o.status='confirmed' THEN
    INSERT INTO app.order_cancellation_requests(order_id,requested_by,reason) VALUES(oid,actor,note);
    RETURN 'requested';
  END IF;
  RAISE EXCEPTION 'CANCEL_NOT_ALLOWED' USING ERRCODE='P0001';
END $$;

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
  IF NOT ((expected='pending' AND target IN ('confirmed','cancelled')) OR (expected='confirmed' AND target IN ('shipping','cancelled')) OR (expected='shipping' AND target='completed')) THEN
    RAISE EXCEPTION 'INVALID_TRANSITION' USING ERRCODE='P0001';
  END IF;
  IF target='cancelled' THEN
    PERFORM app.cancel_locked_order(actor,oid,o.status,note,'admin');
  ELSE
    UPDATE app.orders SET status=target,completed_at=CASE WHEN target='completed' THEN now() ELSE null END WHERE id=oid;
    INSERT INTO app.order_status_history(order_id,from_status,to_status,actor_id,reason,actor_kind) VALUES(oid,expected,target,actor,note,'admin');
  END IF;
END $$;

CREATE FUNCTION app.review_order_cancellation(actor uuid, oid uuid, decision text, note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE o app.orders; cr app.order_cancellation_requests;
BEGIN
  PERFORM 1 FROM app.profiles WHERE id=actor AND role='admin' AND status='active' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE='P0001'; END IF;
  SELECT * INTO o FROM app.orders WHERE id=oid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ORDER_NOT_FOUND' USING ERRCODE='P0001'; END IF;
  IF decision IS NULL OR decision NOT IN ('approved','rejected') OR note IS NULL OR length(trim(note)) NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION 'INVALID_CANCEL_REVIEW' USING ERRCODE='P0001';
  END IF;
  SELECT * INTO cr FROM app.order_cancellation_requests WHERE order_id=oid;
  IF NOT FOUND THEN RAISE EXCEPTION 'CANCEL_REQUEST_NOT_FOUND' USING ERRCODE='P0001'; END IF;
  IF cr.status=decision THEN RETURN; END IF;
  IF cr.status<>'pending' THEN RAISE EXCEPTION 'CANCEL_ALREADY_REVIEWED' USING ERRCODE='P0001'; END IF;
  IF o.status<>'confirmed' THEN RAISE EXCEPTION 'ORDER_CHANGED' USING ERRCODE='P0001'; END IF;
  IF decision='approved' THEN PERFORM app.cancel_locked_order(actor,oid,o.status,note,'admin'); END IF;
  UPDATE app.order_cancellation_requests SET status=decision,reviewed_by=actor,decision_reason=note,reviewed_at=now() WHERE order_id=oid;
END $$;
REVOKE ALL ON FUNCTION app.customer_cancel_order(uuid,uuid,text,text),app.review_order_cancellation(uuid,uuid,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION app.customer_cancel_order(uuid,uuid,text,text),app.review_order_cancellation(uuid,uuid,text,text) TO gocmay_api;
