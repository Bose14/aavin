-- Batch posting: Water has no stock (no opening), so it is never checked; its balance goes negative and shows how much was used.
-- (Other products: stock is checked on the net movement of each product, so the lab sample of the milk being made does not fail against an empty stock.)
create or replace function public.mfg_post_batch(p jsonb) returns bigint
language plpgsql security definer set search_path = public as $$
declare
  v_unit bigint := (p ->> 'dairy_unit_id')::bigint;
  v_batch bigint := (p ->> 'batch_id')::bigint;
  v_user bigint := nullif(p ->> 'user_id', '')::bigint;
  v_date date := (p ->> 'date')::date;
  b record; r jsonb; rec record; v_allow boolean; v_bal numeric; v_name text; v_chart bigint;
begin
  select * into b from public.production_batches where id = v_batch and dairy_unit_id = v_unit for update;
  if not found then raise exception 'Batch not found' using errcode = 'P0001'; end if;
  if b.status = 'confirmed' then return v_batch; end if;
  v_chart := b.chart_id;
  select coalesce(allow_negative_stock, false) into v_allow from public.mfg_settings where dairy_unit_id = v_unit;

  if not coalesce(v_allow, false) then
    -- check each product on its net movement: a lab sample of the milk made in this batch is covered by the batch's own output
    for rec in
      select (e ->> 'product_id')::bigint as pid, sum((e ->> 'qty_kg')::numeric) as net, sum(least((e ->> 'qty_kg')::numeric, 0)) as outq
      from jsonb_array_elements(p -> 'ledger') e group by 1
    loop
      if rec.outq < 0 and not exists (select 1 from public.production_products w where w.id = rec.pid and w.code = 'WATER') then
        select coalesce(sum(qty_kg), 0) into v_bal from public.mfg_stock_ledger where dairy_unit_id = v_unit and product_id = rec.pid;
        if v_bal + rec.net < -0.001 then
          select name into v_name from public.production_products where id = rec.pid;
          raise exception 'Not enough % in stock (% KG available, % KG needed)', v_name, round(v_bal, 1), round(-rec.outq, 1) using errcode = 'P0001';
        end if;
      end if;
    end loop;
  end if;

  for r in select * from jsonb_array_elements(p -> 'ledger') loop
    insert into public.mfg_stock_ledger (dairy_unit_id, entry_date, product_id, qty_kg, kg_fat, kg_snf, qty_l, movement_type, doc_type, doc_id, note, created_by)
    values (v_unit, v_date, (r ->> 'product_id')::bigint, (r ->> 'qty_kg')::numeric, (r ->> 'kg_fat')::numeric, (r ->> 'kg_snf')::numeric,
            nullif(r ->> 'qty_l', '')::numeric, r ->> 'movement_type', 'batch', v_batch, r ->> 'note', v_user);
  end loop;

  for r in select * from jsonb_array_elements(coalesce(p -> 'old_lines', '[]'::jsonb)) loop
    insert into public.production_stock_lines (dairy_unit_id, product_id, entry_date, type_code, qty, reference, remark, created_by, updated_by)
    values (v_unit, (r ->> 'product_id')::bigint, v_date, r ->> 'type_code', (r ->> 'qty')::numeric, r ->> 'reference', r ->> 'remark', v_user, v_user);
  end loop;

  update public.production_batches set
    status = 'confirmed', confirmed_by = v_user, confirmed_at = now(),
    in_kg = (p -> 'batch' ->> 'in_kg')::numeric, in_kg_fat = (p -> 'batch' ->> 'in_kg_fat')::numeric, in_kg_snf = (p -> 'batch' ->> 'in_kg_snf')::numeric,
    out_kg = (p -> 'batch' ->> 'out_kg')::numeric, out_l = (p -> 'batch' ->> 'out_l')::numeric,
    out_fat_pct = (p -> 'batch' ->> 'out_fat_pct')::numeric, out_snf_pct = (p -> 'batch' ->> 'out_snf_pct')::numeric,
    out_kg_fat = (p -> 'batch' ->> 'out_kg_fat')::numeric, out_kg_snf = (p -> 'batch' ->> 'out_kg_snf')::numeric, out_source = p -> 'batch' ->> 'out_source',
    sample_l = (p -> 'batch' ->> 'sample_l')::numeric,
    loss_fat = (p -> 'batch' ->> 'loss_fat')::numeric, loss_snf = (p -> 'batch' ->> 'loss_snf')::numeric,
    loss_fat_pct = (p -> 'batch' ->> 'loss_fat_pct')::numeric, loss_snf_pct = (p -> 'batch' ->> 'loss_snf_pct')::numeric,
    norm_pct = (p -> 'batch' ->> 'norm_pct')::numeric, ended_at = coalesce(ended_at, now())
  where id = v_batch;
  update public.prep_charts set status = 'produced', version = version + 1, updated_at = now() where id = v_chart;
  insert into public.mfg_audit_log (dairy_unit_id, doc_type, doc_id, action, from_status, to_status, user_id, user_name, details)
    values (v_unit, 'batch', v_batch, 'confirm', 'open', 'confirmed', v_user, p ->> 'user_name', p -> 'batch');
  return v_batch;
end $$;
revoke all on function public.mfg_post_batch(jsonb) from public, anon, authenticated;
