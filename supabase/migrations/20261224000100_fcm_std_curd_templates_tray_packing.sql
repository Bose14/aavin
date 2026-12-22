-- Production: preparation templates for FCM, STD, sachet curd and cup curd, and tray-wise packing for FCM and STD.
-- A tray holds 12 L, so it takes 24 packets of 500 ml or 60 of 200 ml. Safe to run again.
do $$
declare
  u record; p record; s record; v_t bigint; v_milk bigint; v_pack bigint; v_film bigint; v_crate bigint; v_ing bigint; v_code text;
begin
  for u in select distinct dairy_unit_id from public.production_products where code = 'DELITE' and kind = 'milk_variant' loop
    insert into public.production_products (dairy_unit_id, code, name, unit, sort_order, is_active, kind)
      values (u.dairy_unit_id, 'SACHET_CURD', 'Sachet Curd', 'L', 910, true, 'milk_variant') on conflict do nothing;

    -- code, batch SG, target fat, target SNF (targets and batch SG of the workings sheet's charts)
    for p in select * from (values ('FCM', 1.02976, 6.0, 9.0), ('STD', 1.02896, 4.5, 8.5), ('SACHET_CURD', 1.03, 1.5, 11.5), ('TONED_MILK', 1.03, 1.5, 11.5)) as x(code, sg, fat, snf) loop
      update public.production_products set kind = 'milk_variant', is_active = true where dairy_unit_id = u.dairy_unit_id and code = p.code and (kind is null or kind = 'milk_variant');
      select id into v_pack from public.production_products where dairy_unit_id = u.dairy_unit_id and code = p.code and kind = 'milk_variant';
      select id into v_milk from public.production_products where dairy_unit_id = u.dairy_unit_id and code = 'WHOLE_MILK';
      if v_pack is null or v_milk is null then continue; end if;
      -- a template the unit has already made is left as it is
      if exists (select 1 from public.product_templates where dairy_unit_id = u.dairy_unit_id and product_id = v_pack) then continue; end if;
      insert into public.product_templates (dairy_unit_id, product_id, batch_sg, target_fat_pct, target_snf_pct, allowance_factor, balancing_product_id)
        values (u.dairy_unit_id, v_pack, p.sg, p.fat, p.snf, 100.2, v_milk) returning id into v_t;
      for s in select * from (values
          ('WHOLE_MILK', 'balancing', 'L', 'formula', null::numeric, 'entered', 1),
          ('SKIM_MILK', 'free', 'L', 'formula', null, 'entered', 2),
          ('SMP', 'free', 'kg', 'formula', null, 'entered', 3),
          ('CREAM', 'free', 'L', 'formula', null, 'cream_formula', 4),
          ('MILK_2', 'free', 'L', 'formula', null, 'entered', 5),
          ('WATER', 'free', 'L', 'fixed', 1, 'entered', 6)) as x(code, role, uom, sg_mode, fixed_sg, snf_mode, o) loop
        select id into v_ing from public.production_products where dairy_unit_id = u.dairy_unit_id and code = s.code;
        if v_ing is null then continue; end if;
        update public.production_products set kind = 'ingredient' where id = v_ing and kind is null;
        -- SMP fat and SNF as each chart has them
        insert into public.product_template_ingredients (template_id, product_id, role, qty_uom, sg_mode, fixed_sg, snf_mode, sort_order, default_fat_pct, default_snf_pct)
          values (v_t, v_ing, s.role, s.uom, s.sg_mode, s.fixed_sg, s.snf_mode, s.o,
            case when s.code = 'SMP' then case when p.code in ('FCM', 'STD') then 0.65 else 0.5 end end,
            case when s.code = 'SMP' then case p.code when 'SACHET_CURD' then 96.18 when 'TONED_MILK' then 96.3 else 96.21 end end);
      end loop;
    end loop;

    -- packing: FCM and STD in 500 ml and 200 ml; the film standard is not known yet and stays blank
    select id into v_film from public.production_products where dairy_unit_id = u.dairy_unit_id and code = 'FILM';
    select id into v_crate from public.production_products where dairy_unit_id = u.dairy_unit_id and code = 'CRATE';
    for p in select * from (values ('FCM', 500, 24, 920), ('FCM', 200, 60, 921), ('STD', 500, 24, 922), ('STD', 200, 60, 923)) as x(milk, ml, per_tray, o) loop
      select id into v_milk from public.production_products where dairy_unit_id = u.dairy_unit_id and code = p.milk and kind = 'milk_variant';
      if v_milk is null then continue; end if;
      v_code := p.milk || '_' || p.ml;
      insert into public.production_products (dairy_unit_id, code, name, unit, sort_order, kind)
        values (u.dairy_unit_id, v_code, p.milk || ' ' || p.ml || ' ml Pouch', 'Nos', p.o, 'finished') on conflict do nothing;
      select id into v_pack from public.production_products where dairy_unit_id = u.dairy_unit_id and code = v_code;
      insert into public.mfg_pack_templates (dairy_unit_id, milk_product_id, pack_product_id, film_product_id, crate_product_id, name, pack_ml, pouches_per_crate)
        values (u.dairy_unit_id, v_milk, v_pack, v_film, v_crate, p.milk || ' ' || p.ml || ' ml', p.ml, p.per_tray) on conflict do nothing;
    end loop;
  end loop;
end $$;

-- Delite 500 ml was set up with 12 packets per tray; a 12 L tray takes 24.
update public.mfg_pack_templates set pouches_per_crate = 24 where pack_ml = 500 and pouches_per_crate = 12;
