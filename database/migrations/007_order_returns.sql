ALTER TABLE app.orders DROP CONSTRAINT orders_payment_status_check;
ALTER TABLE app.orders ADD CONSTRAINT orders_payment_status_check
  CHECK (payment_status IN ('unpaid','paid','legacy_unknown','refund_pending','refunded'));

CREATE TABLE app.order_return_requests (
  order_id uuid PRIMARY KEY REFERENCES app.orders(id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','received')),
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 500),
  photo_url text CHECK (length(photo_url) <= 2048 AND photo_url ~ '^https://[^[:space:]]+$'),
  requested_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  approved_by uuid REFERENCES app.profiles(id),
  approved_at timestamptz,
  approval_reason text,
  rejected_by uuid REFERENCES app.profiles(id),
  rejected_at timestamptz,
  rejection_reason text,
  inspected_by uuid REFERENCES app.profiles(id),
  inspected_at timestamptz,
  inspection_note text,
  received_at timestamptz,
  refund_amount_vnd bigint CHECK (refund_amount_vnd >= 0),
  refunded_by uuid REFERENCES app.profiles(id),
  refunded_at timestamptz,
  refund_note text,
  CHECK ((status = 'received') = (received_at IS NOT NULL AND refund_amount_vnd IS NOT NULL))
);
ALTER TABLE app.order_return_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE app.order_return_requests FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON app.order_return_requests TO gocmay_api;
CREATE POLICY backend_read ON app.order_return_requests FOR SELECT TO gocmay_api USING (true);

CREATE FUNCTION app.request_order_return(actor uuid, oid uuid, note text, evidence_url text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  o app.orders;
  prior app.order_return_requests;
BEGIN
  PERFORM 1 FROM app.profiles WHERE id=actor AND status='active' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE='P0001'; END IF;
  SELECT * INTO o FROM app.orders WHERE id=oid AND user_id=actor FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ORDER_NOT_FOUND' USING ERRCODE='P0001'; END IF;

  SELECT * INTO prior FROM app.order_return_requests WHERE order_id=oid;
  IF FOUND THEN
    IF prior.reason=btrim(note) AND prior.photo_url IS NOT DISTINCT FROM evidence_url THEN RETURN; END IF;
    RAISE EXCEPTION 'RETURN_ALREADY_REQUESTED' USING ERRCODE='P0001';
  END IF;
  IF o.status NOT IN ('delivered','completed') OR o.payment_status<>'paid' OR o.delivered_at IS NULL THEN
    RAISE EXCEPTION 'RETURN_NOT_ELIGIBLE' USING ERRCODE='P0001';
  END IF;
  IF clock_timestamp() >= o.delivered_at+interval '168 hours' THEN
    RAISE EXCEPTION 'RETURN_WINDOW_CLOSED' USING ERRCODE='P0001';
  END IF;

  INSERT INTO app.order_return_requests(order_id,reason,photo_url) VALUES(oid,btrim(note),evidence_url);
END;
$$;

CREATE FUNCTION app.review_order_return(actor uuid, oid uuid, decision text, note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r app.order_return_requests;
BEGIN
  PERFORM 1 FROM app.profiles WHERE id=actor AND role='admin' AND status='active' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE='P0001'; END IF;
  IF decision IS NULL OR decision NOT IN ('approved','rejected') OR note IS NULL OR length(btrim(note)) NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION 'RETURN_INVALID_NOTE' USING ERRCODE='P0001';
  END IF;
  PERFORM 1 FROM app.orders WHERE id=oid FOR UPDATE;
  SELECT * INTO r FROM app.order_return_requests WHERE order_id=oid;
  IF NOT FOUND THEN RAISE EXCEPTION 'RETURN_NOT_FOUND' USING ERRCODE='P0001'; END IF;

  IF decision='approved' AND r.status='approved' AND r.approval_reason=btrim(note) THEN RETURN; END IF;
  IF decision='rejected' AND r.status='rejected' AND r.rejection_reason=btrim(note) THEN RETURN; END IF;
  IF decision='approved' AND r.status='pending' THEN
    UPDATE app.order_return_requests
      SET status='approved',approved_by=actor,approved_at=clock_timestamp(),approval_reason=btrim(note)
      WHERE order_id=oid;
  ELSIF decision='rejected' AND (r.status='pending' OR (r.status='approved' AND r.inspected_at IS NOT NULL)) THEN
    UPDATE app.order_return_requests
      SET status='rejected',rejected_by=actor,rejected_at=clock_timestamp(),rejection_reason=btrim(note)
      WHERE order_id=oid;
  ELSE
    RAISE EXCEPTION 'RETURN_STATE_CHANGED' USING ERRCODE='P0001';
  END IF;
END;
$$;

CREATE FUNCTION app.inspect_order_return(actor uuid, oid uuid, note text, lines jsonb, accept_all boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  o app.orders;
  r app.order_return_requests;
  line_order app.order_items;
  line jsonb;
  actual int;
  sellable int;
BEGIN
  PERFORM 1 FROM app.profiles WHERE id=actor AND role='admin' AND status='active' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE='P0001'; END IF;
  IF note IS NULL OR length(btrim(note)) NOT BETWEEN 1 AND 500 OR accept_all IS NULL THEN
    RAISE EXCEPTION 'RETURN_INVALID_NOTE' USING ERRCODE='P0001';
  END IF;
  SELECT * INTO o FROM app.orders WHERE id=oid FOR UPDATE;
  SELECT * INTO r FROM app.order_return_requests WHERE order_id=oid;
  IF NOT FOUND THEN RAISE EXCEPTION 'RETURN_NOT_FOUND' USING ERRCODE='P0001'; END IF;
  IF NOT ((r.status='approved' AND o.payment_status='paid') OR (r.status='received' AND accept_all AND r.inspection_note=btrim(note))) THEN
    RAISE EXCEPTION 'RETURN_STATE_CHANGED' USING ERRCODE='P0001';
  END IF;
  IF jsonb_typeof(lines) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'INVALID_RETURN_COUNTS' USING ERRCODE='P0001'; END IF;
  IF jsonb_array_length(lines) NOT BETWEEN 1 AND 100
      OR jsonb_array_length(lines)<>(SELECT count(*) FROM app.order_items WHERE order_id=oid)
      OR jsonb_array_length(lines)<>(SELECT count(DISTINCT element->>'id') FROM jsonb_array_elements(lines) element) THEN
    RAISE EXCEPTION 'INVALID_RETURN_COUNTS' USING ERRCODE='P0001';
  END IF;

  FOR line IN SELECT element FROM jsonb_array_elements(lines) element LOOP
    SELECT * INTO line_order FROM app.order_items WHERE order_id=oid AND id=(line->>'id')::uuid;
    actual=(line->>'received')::int;
    sellable=(line->>'sellable')::int;
    IF actual IS NULL OR sellable IS NULL OR line_order.id IS NULL
        OR actual NOT BETWEEN 0 AND line_order.quantity OR sellable NOT BETWEEN 0 AND actual THEN
      RAISE EXCEPTION 'INVALID_RETURN_COUNTS' USING ERRCODE='P0001';
    END IF;
    IF accept_all AND actual<>line_order.quantity THEN
      RAISE EXCEPTION 'RETURN_INCOMPLETE' USING ERRCODE='P0001';
    END IF;
    IF r.status='received' AND (actual IS DISTINCT FROM line_order.returned_received OR sellable IS DISTINCT FROM line_order.returned_sellable) THEN
      RAISE EXCEPTION 'RETURN_STATE_CHANGED' USING ERRCODE='P0001';
    END IF;
  END LOOP;
  IF r.status='received' THEN RETURN; END IF;

  IF accept_all THEN
    PERFORM 1 FROM app.products WHERE id IN (SELECT product_id FROM app.order_items WHERE order_id=oid) ORDER BY id FOR UPDATE;
  END IF;
  FOR line IN SELECT element FROM jsonb_array_elements(lines) element LOOP
    UPDATE app.order_items
      SET returned_received=(line->>'received')::int,returned_sellable=(line->>'sellable')::int
      WHERE order_id=oid AND id=(line->>'id')::uuid RETURNING * INTO line_order;
    IF accept_all AND line_order.returned_sellable>0 THEN
      UPDATE app.products SET stock_quantity=stock_quantity+line_order.returned_sellable WHERE id=line_order.product_id;
      INSERT INTO app.inventory_movements(product_id,order_item_id,actor_id,kind,quantity_delta,reason)
        VALUES(line_order.product_id,line_order.id,actor,'return_restore',line_order.returned_sellable,btrim(note));
    END IF;
  END LOOP;

  UPDATE app.order_return_requests
    SET inspected_by=actor,inspected_at=clock_timestamp(),inspection_note=btrim(note),
        status=CASE WHEN accept_all THEN 'received' ELSE status END,
        received_at=CASE WHEN accept_all THEN clock_timestamp() END,
        refund_amount_vnd=CASE WHEN accept_all THEN o.subtotal_vnd END
    WHERE order_id=oid;
  IF accept_all THEN UPDATE app.orders SET payment_status='refund_pending' WHERE id=oid; END IF;
END;
$$;

CREATE FUNCTION app.confirm_order_refund(actor uuid, oid uuid, note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  o app.orders;
  r app.order_return_requests;
BEGIN
  PERFORM 1 FROM app.profiles WHERE id=actor AND role='admin' AND status='active' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE='P0001'; END IF;
  IF note IS NULL OR length(btrim(note)) NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION 'RETURN_INVALID_NOTE' USING ERRCODE='P0001';
  END IF;
  SELECT * INTO o FROM app.orders WHERE id=oid FOR UPDATE;
  SELECT * INTO r FROM app.order_return_requests WHERE order_id=oid;
  IF NOT FOUND THEN RAISE EXCEPTION 'RETURN_NOT_FOUND' USING ERRCODE='P0001'; END IF;
  IF o.payment_status='refunded' AND r.refunded_at IS NOT NULL AND r.refund_note=btrim(note) THEN RETURN; END IF;
  IF o.payment_status<>'refund_pending' OR r.status<>'received' OR r.refunded_at IS NOT NULL THEN
    RAISE EXCEPTION 'RETURN_STATE_CHANGED' USING ERRCODE='P0001';
  END IF;
  UPDATE app.order_return_requests SET refunded_by=actor,refunded_at=clock_timestamp(),refund_note=btrim(note) WHERE order_id=oid;
  UPDATE app.orders SET payment_status='refunded' WHERE id=oid;
END;
$$;

CREATE OR REPLACE FUNCTION app.confirm_order_received(actor uuid,oid uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE o app.orders;
BEGIN
 PERFORM 1 FROM app.profiles WHERE id=actor AND status='active' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'ACCOUNT_BLOCKED' USING ERRCODE='P0001'; END IF;
 SELECT * INTO o FROM app.orders WHERE id=oid AND user_id=actor FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'ORDER_NOT_FOUND' USING ERRCODE='P0001'; END IF;
 IF o.status='completed' THEN RETURN; END IF;
 IF o.status<>'delivered' THEN RAISE EXCEPTION 'ORDER_CHANGED' USING ERRCODE='P0001'; END IF;
 IF EXISTS(SELECT 1 FROM app.order_return_requests WHERE order_id=oid AND status='received') THEN
   RAISE EXCEPTION 'RETURN_STATE_CHANGED' USING ERRCODE='P0001';
 END IF;
 UPDATE app.orders SET status='completed',completed_at=now() WHERE id=oid;
 INSERT INTO app.order_status_history(order_id,from_status,to_status,actor_id,reason,actor_kind) VALUES(oid,'delivered','completed',actor,'Khách xác nhận đã nhận hàng','customer');
END $$;

CREATE OR REPLACE FUNCTION app.complete_due_orders()
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  oid uuid;
  processed int:=0;
BEGIN
  FOR oid IN
    SELECT o.id FROM app.orders o
      WHERE o.status='delivered' AND o.auto_complete_at<=now()
        AND NOT EXISTS(SELECT 1 FROM app.order_return_requests r WHERE r.order_id=o.id AND r.status<>'rejected')
      ORDER BY o.id LIMIT 500 FOR UPDATE OF o SKIP LOCKED
  LOOP
    -- Recheck after locking the order, which also serializes creation and decisions.
    IF EXISTS(SELECT 1 FROM app.order_return_requests WHERE order_id=oid AND status<>'rejected') THEN CONTINUE; END IF;
    UPDATE app.orders SET status='completed',completed_at=now() WHERE id=oid;
    INSERT INTO app.order_status_history(order_id,from_status,to_status,actor_id,reason,actor_kind)
      VALUES(oid,'delivered','completed',null,'Tự hoàn tất sau thời gian chờ xác nhận nhận hàng','system');
    processed:=processed+1;
  END LOOP;
  RETURN processed;
END;
$$;

REVOKE ALL ON FUNCTION app.request_order_return(uuid,uuid,text,text),
  app.review_order_return(uuid,uuid,text,text),app.inspect_order_return(uuid,uuid,text,jsonb,boolean),
  app.confirm_order_refund(uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION app.request_order_return(uuid,uuid,text,text),
  app.review_order_return(uuid,uuid,text,text),app.inspect_order_return(uuid,uuid,text,jsonb,boolean),
  app.confirm_order_refund(uuid,uuid,text) TO gocmay_api;
