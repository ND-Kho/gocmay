-- Trusted Express identity only; browser roles cannot execute these functions.
CREATE FUNCTION app.place_order(actor uuid, request_key uuid, fingerprint text, recipient text, phone text, address text, lines jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE existing app.orders; oid uuid:=gen_random_uuid(); line jsonb; p app.products; c app.cart_items; subtotal bigint:=0; iid uuid;
BEGIN
  PERFORM 1 FROM app.profiles WHERE id=actor AND status='active' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ACCOUNT_BLOCKED' USING ERRCODE='P0001'; END IF;
  SELECT * INTO existing FROM app.orders WHERE user_id=actor AND idempotency_key=request_key;
  IF FOUND THEN
    IF existing.request_hash<>fingerprint THEN RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT' USING ERRCODE='P0001'; END IF;
    RETURN existing.id;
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
CREATE FUNCTION app.transition_order(actor uuid, oid uuid, expected text, target text, note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE current_order app.orders; item app.order_items;
BEGIN
  PERFORM 1 FROM app.profiles WHERE id=actor AND role='admin' AND status='active' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE='P0001'; END IF;
  SELECT * INTO current_order FROM app.orders WHERE id=oid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ORDER_NOT_FOUND' USING ERRCODE='P0001'; END IF;
  IF current_order.status=target THEN RETURN; END IF;
  IF current_order.status<>expected THEN RAISE EXCEPTION 'ORDER_CHANGED' USING ERRCODE='P0001'; END IF;
  IF NOT ((expected='pending' AND target IN ('confirmed','cancelled')) OR (expected='confirmed' AND target IN ('shipping','cancelled')) OR (expected='shipping' AND target='completed')) THEN
    RAISE EXCEPTION 'INVALID_TRANSITION' USING ERRCODE='P0001';
  END IF;
  IF target='cancelled' THEN
    IF length(trim(note))<1 THEN RAISE EXCEPTION 'CANCEL_REASON_REQUIRED' USING ERRCODE='P0001'; END IF;
    PERFORM 1 FROM app.products WHERE id IN (SELECT product_id FROM app.order_items WHERE order_id=oid) ORDER BY id FOR UPDATE;
    FOR item IN SELECT * FROM app.order_items WHERE order_id=oid ORDER BY product_id LOOP
      UPDATE app.products SET stock_quantity=stock_quantity+item.quantity WHERE id=item.product_id;
      INSERT INTO app.inventory_movements(product_id,order_item_id,actor_id,kind,quantity_delta,reason)
        VALUES(item.product_id,item.id,actor,'cancel_restore',item.quantity,note);
    END LOOP;
  END IF;
  UPDATE app.orders SET status=target,completed_at=CASE WHEN target='completed' THEN now() ELSE null END WHERE id=oid;
  INSERT INTO app.order_status_history(order_id,from_status,to_status,actor_id,reason) VALUES(oid,expected,target,actor,note);
END $$;
REVOKE ALL ON FUNCTION app.place_order(uuid,uuid,text,text,text,text,jsonb),app.transition_order(uuid,uuid,text,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION app.place_order(uuid,uuid,text,text,text,text,jsonb),app.transition_order(uuid,uuid,text,text,text) TO gocmay_api;
GRANT SELECT ON app.orders,app.order_items,app.order_status_history TO gocmay_api;
CREATE POLICY backend_read ON app.orders FOR SELECT TO gocmay_api USING(true);
CREATE POLICY backend_read ON app.order_items FOR SELECT TO gocmay_api USING(true);
CREATE POLICY backend_read ON app.order_status_history FOR SELECT TO gocmay_api USING(true);
