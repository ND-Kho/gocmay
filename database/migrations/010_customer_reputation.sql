ALTER TABLE app.order_cancellation_requests ADD COLUMN reputation_cause text
  CHECK (reputation_cause IN ('customer_choice', 'other'));

CREATE TABLE app.customer_reputation_events (
  order_id uuid PRIMARY KEY REFERENCES app.orders(id) ON DELETE RESTRICT,
  customer_id uuid NOT NULL REFERENCES app.profiles(id) ON DELETE RESTRICT,
  kind text NOT NULL CHECK (kind IN ('customer_cancel', 'refused_delivery')),
  deduction smallint NOT NULL CHECK (
    (kind='customer_cancel' AND deduction IN (0,1)) OR (kind='refused_delivery' AND deduction=3)
  ),
  reason text NOT NULL CHECK (length(trim(reason)) BETWEEN 1 AND 500),
  recorded_at timestamptz NOT NULL,
  restored_at timestamptz,
  restored_by uuid REFERENCES app.profiles(id) ON DELETE RESTRICT,
  restore_reason text,
  CHECK ((restored_at IS NULL AND restored_by IS NULL AND restore_reason IS NULL)
    OR (restored_at IS NOT NULL AND restored_by IS NOT NULL AND restore_reason IS NOT NULL))
);
CREATE INDEX customer_reputation_history ON app.customer_reputation_events(customer_id, recorded_at DESC, order_id);
ALTER TABLE app.customer_reputation_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON app.customer_reputation_events FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON app.customer_reputation_events TO gocmay_api;
CREATE POLICY backend_read ON app.customer_reputation_events FOR SELECT TO gocmay_api USING (true);

CREATE FUNCTION app.reputation_quarter(moment timestamptz)
RETURNS timestamptz LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT date_trunc('quarter', moment AT TIME ZONE 'Asia/Ho_Chi_Minh') AT TIME ZONE 'Asia/Ho_Chi_Minh'
$$;

CREATE FUNCTION app.customer_reputation(customer uuid, moment timestamptz)
RETURNS TABLE(points integer, reset_at timestamptz) LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT greatest(0, 10 - coalesce(sum(e.deduction),0))::int,
    ((app.reputation_quarter(moment) AT TIME ZONE 'Asia/Ho_Chi_Minh') + interval '3 months') AT TIME ZONE 'Asia/Ho_Chi_Minh'
  FROM app.customer_reputation_events e
  WHERE e.customer_id=customer AND e.restored_at IS NULL
    AND e.recorded_at>=app.reputation_quarter(moment) AND e.recorded_at<=moment
$$;

-- Serialize scoring, restoration and checkout for each customer before any order/stock locks.
CREATE FUNCTION app.lock_customer_reputation(customer uuid)
RETURNS void LANGUAGE sql SET search_path='' AS $$
  SELECT pg_advisory_xact_lock(hashtextextended(customer::text, 682610))
$$;

CREATE FUNCTION app.record_reputation_event(customer uuid, oid uuid, event_kind text, note text)
RETURNS void LANGUAGE plpgsql SET search_path='' AS $$
DECLARE moment timestamptz := clock_timestamp();
DECLARE points smallint;
BEGIN
  IF event_kind='refused_delivery' THEN
    points:=3;
  ELSE
    SELECT CASE WHEN count(*)>=2 THEN 1 ELSE 0 END INTO points
    FROM app.customer_reputation_events e
    WHERE e.customer_id=customer AND e.kind='customer_cancel' AND e.restored_at IS NULL
      AND e.recorded_at>=moment-interval '168 hours' AND e.recorded_at<=moment;
  END IF;
  INSERT INTO app.customer_reputation_events(order_id,customer_id,kind,deduction,reason,recorded_at)
    VALUES(oid,customer,event_kind,points,trim(note),moment)
    ON CONFLICT (order_id) DO NOTHING;
END
$$;

-- Preserve the previous signatures while the older Render release is still serving.
CREATE FUNCTION app.customer_cancel_order(actor uuid, oid uuid, expected text, note text, cause text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE result text;
DECLARE previous text;
BEGIN
  IF cause IS NULL OR cause NOT IN ('customer_choice','other') THEN
    RAISE EXCEPTION 'INVALID_REPUTATION_CAUSE' USING ERRCODE='P0001';
  END IF;
  PERFORM app.lock_customer_reputation(actor);
  PERFORM 1 FROM app.profiles WHERE id=actor AND status='active' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ACCOUNT_BLOCKED' USING ERRCODE='P0001'; END IF;
  SELECT status INTO previous FROM app.orders WHERE id=oid AND user_id=actor FOR UPDATE;
  result:=app.customer_cancel_order(actor,oid,expected,note);
  IF previous='pending' AND result='cancelled' AND cause='customer_choice' THEN
    PERFORM app.record_reputation_event(actor,oid,'customer_cancel',note);
  ELSIF result='requested' THEN
    UPDATE app.order_cancellation_requests SET reputation_cause=cause
      WHERE order_id=oid AND reputation_cause IS NULL;
  END IF;
  RETURN result;
END
$$;

CREATE FUNCTION app.review_order_cancellation(actor uuid, oid uuid, decision text, note text, cause text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE customer uuid;
DECLARE previous text;
BEGIN
  IF cause IS NULL OR cause NOT IN ('customer_choice','other') THEN
    RAISE EXCEPTION 'INVALID_REPUTATION_CAUSE' USING ERRCODE='P0001';
  END IF;
  SELECT user_id INTO customer FROM app.orders WHERE id=oid;
  PERFORM app.lock_customer_reputation(customer);
  PERFORM 1 FROM app.profiles WHERE id=actor AND role='admin' AND status='active' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE='P0001'; END IF;
  PERFORM 1 FROM app.orders WHERE id=oid FOR UPDATE;
  SELECT status INTO previous FROM app.order_cancellation_requests WHERE order_id=oid;
  PERFORM app.review_order_cancellation(actor,oid,decision,note);
  IF previous='pending' AND decision='approved' AND cause='customer_choice' THEN
    PERFORM app.record_reputation_event(customer,oid,'customer_cancel',note);
  END IF;
END
$$;

CREATE FUNCTION app.receive_failed_delivery(actor uuid, oid uuid, note text, lines jsonb, cause text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE customer uuid;
DECLARE previous text;
BEGIN
  IF cause IS NULL OR cause NOT IN ('refused_delivery','other') THEN
    RAISE EXCEPTION 'INVALID_REPUTATION_CAUSE' USING ERRCODE='P0001';
  END IF;
  SELECT user_id INTO customer FROM app.orders WHERE id=oid;
  PERFORM app.lock_customer_reputation(customer);
  PERFORM 1 FROM app.profiles WHERE id=actor AND role='admin' AND status='active' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE='P0001'; END IF;
  SELECT status INTO previous FROM app.orders WHERE id=oid FOR UPDATE;
  PERFORM app.receive_failed_delivery(actor,oid,note,lines);
  IF previous='returning' AND cause='refused_delivery' THEN
    PERFORM app.record_reputation_event(customer,oid,'refused_delivery',note);
  END IF;
END
$$;

CREATE FUNCTION app.restore_reputation(actor uuid, customer uuid, oid uuid, note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF note IS NULL OR length(trim(note)) NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION 'REPUTATION_NOTE_REQUIRED' USING ERRCODE='P0001';
  END IF;
  PERFORM app.lock_customer_reputation(customer);
  PERFORM 1 FROM app.profiles WHERE id=actor AND role='admin' AND status='active' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE='P0001'; END IF;
  UPDATE app.customer_reputation_events SET restored_at=clock_timestamp(),restored_by=actor,restore_reason=trim(note)
    WHERE order_id=oid AND customer_id=customer AND restored_at IS NULL;
  IF NOT FOUND AND NOT EXISTS (
    SELECT 1 FROM app.customer_reputation_events WHERE order_id=oid AND customer_id=customer
  ) THEN RAISE EXCEPTION 'REPUTATION_EVENT_NOT_FOUND' USING ERRCODE='P0001'; END IF;
END
$$;

CREATE FUNCTION app.set_customer_status(actor uuid, customer uuid, new_status text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF new_status IS NULL OR new_status NOT IN ('active','blocked') THEN
    RAISE EXCEPTION 'INVALID_CUSTOMER_STATUS' USING ERRCODE='P0001';
  END IF;
  PERFORM app.lock_customer_reputation(customer);
  PERFORM 1 FROM app.profiles WHERE id=actor AND role='admin' AND status='active' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE='P0001'; END IF;
  UPDATE app.profiles SET status=new_status WHERE id=customer AND role='customer';
  IF NOT FOUND THEN RAISE EXCEPTION 'CUSTOMER_NOT_FOUND' USING ERRCODE='P0001'; END IF;
END
$$;

REVOKE ALL ON FUNCTION app.reputation_quarter(timestamptz), app.customer_reputation(uuid,timestamptz),
  app.lock_customer_reputation(uuid), app.record_reputation_event(uuid,uuid,text,text),
  app.customer_cancel_order(uuid,uuid,text,text,text), app.review_order_cancellation(uuid,uuid,text,text,text),
  app.receive_failed_delivery(uuid,uuid,text,jsonb,text), app.restore_reputation(uuid,uuid,uuid,text),
  app.set_customer_status(uuid,uuid,text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION app.customer_reputation(uuid,timestamptz),
  app.customer_cancel_order(uuid,uuid,text,text,text), app.review_order_cancellation(uuid,uuid,text,text,text),
  app.receive_failed_delivery(uuid,uuid,text,jsonb,text), app.restore_reputation(uuid,uuid,uuid,text),
  app.set_customer_status(uuid,uuid,text) TO gocmay_api;

CREATE OR REPLACE FUNCTION app.place_order(actor uuid, request_key uuid, fingerprint text, recipient text, phone text, address text, lines jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE existing app.orders; oid uuid:=gen_random_uuid(); line jsonb; p app.products; c app.cart_items; subtotal bigint:=0; iid uuid;
BEGIN
  PERFORM app.lock_customer_reputation(actor);
  PERFORM 1 FROM app.profiles WHERE id=actor AND status='active' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ACCOUNT_BLOCKED' USING ERRCODE='P0001'; END IF;
  SELECT * INTO existing FROM app.orders WHERE user_id=actor AND idempotency_key=request_key;
  IF FOUND THEN
    IF existing.request_hash<>fingerprint THEN RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT' USING ERRCODE='P0001'; END IF;
    RETURN existing.id;
  END IF;
  IF (SELECT points FROM app.customer_reputation(actor,clock_timestamp()))=0 THEN
    RAISE EXCEPTION 'ORDER_REPUTATION_BLOCKED' USING ERRCODE='P0001';
  END IF;
  IF jsonb_array_length(lines)<1 OR jsonb_array_length(lines)>100 THEN RAISE EXCEPTION 'INVALID_CART' USING ERRCODE='P0001'; END IF;
  -- All writers of stock lock product rows before cart rows, in UUID order.
  PERFORM 1 FROM app.products WHERE id IN (SELECT (v->>'productId')::uuid FROM jsonb_array_elements(lines) v) ORDER BY id FOR UPDATE;
  FOR line IN SELECT v FROM jsonb_array_elements(lines) v ORDER BY v->>'productId' LOOP
    SELECT * INTO p FROM app.products WHERE id=(line->>'productId')::uuid;
    IF NOT FOUND OR p.status<>'active' OR p.stock_quantity<(line->>'quantity')::int THEN RAISE EXCEPTION 'PRODUCT_UNAVAILABLE' USING ERRCODE='P0001'; END IF;
    PERFORM 1 FROM app.categories WHERE id=p.category_id AND is_active=true FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'PRODUCT_UNAVAILABLE' USING ERRCODE='P0001'; END IF;
    SELECT * INTO c FROM app.cart_items WHERE id=(line->>'id')::uuid AND user_id=actor AND product_id=p.id FOR UPDATE;
    IF NOT FOUND OR c.version<>(line->>'version')::int OR c.quantity<>(line->>'quantity')::int THEN RAISE EXCEPTION 'CART_CHANGED' USING ERRCODE='P0001'; END IF;
    IF p.price_vnd<>(line->>'unitPriceVnd')::bigint THEN RAISE EXCEPTION 'PRICE_CHANGED' USING ERRCODE='P0001'; END IF;
    subtotal:=subtotal+p.price_vnd*c.quantity;
  END LOOP;
  INSERT INTO app.orders(id,order_number,user_id,recipient_name,recipient_phone,shipping_address,subtotal_vnd,shipping_fee_vnd,total_vnd,idempotency_key,request_hash)
    VALUES(oid,'GM-'||upper(replace(oid::text,'-','')),actor,recipient,phone,address,subtotal,30000,subtotal+30000,request_key,fingerprint);
  FOR line IN SELECT v FROM jsonb_array_elements(lines) v ORDER BY v->>'productId' LOOP
    SELECT * INTO p FROM app.products WHERE id=(line->>'productId')::uuid;
    INSERT INTO app.order_items(order_id,product_id,sku_snapshot,product_name_snapshot,unit_price_vnd,quantity)
      VALUES(oid,p.id,p.sku,p.name,p.price_vnd,(line->>'quantity')::int) RETURNING id INTO iid;
    UPDATE app.products SET stock_quantity=stock_quantity-(line->>'quantity')::int WHERE id=p.id;
    INSERT INTO app.inventory_movements(product_id,order_item_id,actor_id,kind,quantity_delta,reason)
      VALUES(p.id,iid,actor,'order_reserve',-(line->>'quantity')::int,'Giữ hàng cho đơn COD');
    DELETE FROM app.cart_items WHERE id=(line->>'id')::uuid AND user_id=actor;
  END LOOP;
  INSERT INTO app.order_status_history(order_id,from_status,to_status,actor_id,reason) VALUES(oid,null,'pending',actor,'Khách đặt hàng COD');
  RETURN oid;
END $$;
