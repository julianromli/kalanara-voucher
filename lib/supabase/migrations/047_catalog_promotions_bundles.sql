-- ============================================================================
-- Migration 047: Catalog structure (promotions, bundles, locations)
-- ============================================================================
--
-- Apply manually, in order 045-052, before deploying the app code.
--
-- services stays the table of sellable offers. What used to live inside
-- services.name and services.description moves to its own place:
--   base_price          regular selling price
--   list_price          optional "harga normal" shown struck through
--   promotions +
--   promotion_prices    time-boxed sale prices per service
--   service_components  the treatments inside a bundle
--   service_locations   the floor or room where a treatment happens
--
-- services.price remains the price in effect now. Triggers and the
-- scheduled refresh_service_prices() keep it current, so the previous
-- deployment and every reader see the right price. Checkout recomputes it
-- with service_price_at(), so a late refresh can never charge a stale price.
-- ============================================================================

BEGIN;

CREATE TABLE public.service_locations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  sort_order integer NOT NULL DEFAULT 0 CHECK (sort_order >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.promotions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES public.actors (id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT promotions_window CHECK (ends_at > starts_at)
);
CREATE INDEX promotions_window_idx ON public.promotions (starts_at, ends_at) WHERE is_active;

CREATE TABLE public.promotion_prices (
  promotion_id uuid NOT NULL REFERENCES public.promotions (id) ON DELETE CASCADE,
  service_id uuid NOT NULL REFERENCES public.services (id) ON DELETE RESTRICT,
  sale_price integer NOT NULL CHECK (sale_price > 0),
  PRIMARY KEY (promotion_id, service_id)
);
CREATE INDEX promotion_prices_service_idx ON public.promotion_prices (service_id);

ALTER TABLE public.services
  ADD COLUMN kind text NOT NULL DEFAULT 'single' CHECK (kind IN ('single', 'bundle')),
  ADD COLUMN base_price integer CHECK (base_price >= 0),
  ADD COLUMN list_price integer CHECK (list_price > 0),
  ADD COLUMN active_promotion_id uuid REFERENCES public.promotions (id) ON DELETE SET NULL,
  ADD COLUMN location_id uuid REFERENCES public.service_locations (id) ON DELETE RESTRICT;
CREATE INDEX services_active_promotion_idx ON public.services (active_promotion_id) WHERE active_promotion_id IS NOT NULL;
CREATE INDEX services_location_idx ON public.services (location_id) WHERE location_id IS NOT NULL;

-- One line of a bundle. Either a catalog treatment or a free-choice label.
CREATE TABLE public.service_components (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bundle_id uuid NOT NULL REFERENCES public.services (id) ON DELETE CASCADE,
  component_id uuid REFERENCES public.services (id) ON DELETE RESTRICT,
  label text CHECK (label IS NULL OR char_length(btrim(label)) BETWEEN 1 AND 80),
  quantity smallint NOT NULL DEFAULT 1 CHECK (quantity BETWEEN 1 AND 20),
  duration integer CHECK (duration IS NULL OR duration > 0),
  unit_value integer CHECK (unit_value IS NULL OR unit_value > 0),
  sort_order smallint NOT NULL DEFAULT 0 CHECK (sort_order >= 0),
  CONSTRAINT service_components_target CHECK ((component_id IS NULL) <> (label IS NULL)),
  CONSTRAINT service_components_not_self CHECK (component_id IS DISTINCT FROM bundle_id),
  CONSTRAINT service_components_order UNIQUE (bundle_id, sort_order)
);
CREATE INDEX service_components_component_idx ON public.service_components (component_id) WHERE component_id IS NOT NULL;

-- ---------------------------------------------------------------------------
-- Backfill from the free text
-- ---------------------------------------------------------------------------

CREATE TEMP TABLE _svc ON COMMIT DROP AS
SELECT s.id, s.name, s.description, s.duration, s.price, s.is_active, s.updated_at,
  c.name AS category_name, c.sort_order AS category_sort,
  coalesce(c.slug ~* 'bundle' OR c.name ~* 'bundle', false) AS is_bundle,
  public.clean_service_name(s.name, s.duration) AS clean_name,
  substring(s.name from '(?i)flash\s*sale\s+([0-9]{1,2}[.-][0-9]{1,2})') AS promo_tag,
  nullif(left(regexp_replace(substring(s.description from '(?i)^\s*harga\s+normal\s*:?\s*rp\.?\s*([0-9][0-9.]*)'), '[^0-9]', '', 'g'), 9), '')::integer AS parsed_list
FROM public.services s
LEFT JOIN public.service_categories c ON c.id = s.category_id;

INSERT INTO public.service_locations (name, sort_order)
SELECT DISTINCT ON (btrim(category_name)) btrim(category_name), category_sort
FROM _svc WHERE category_name ~* '^\s*lantai';

UPDATE public.services s SET
  base_price = t.price,
  list_price = CASE WHEN t.parsed_list > t.price THEN t.parsed_list END,
  kind = CASE WHEN t.is_bundle THEN 'bundle' ELSE 'single' END,
  location_id = (SELECT l.id FROM public.service_locations l WHERE l.name = btrim(t.category_name)),
  name = t.clean_name,
  description = CASE WHEN t.parsed_list IS NOT NULL THEN nullif(btrim((
    SELECT string_agg(line, E'\n' ORDER BY n)
    FROM regexp_split_to_table(s.description, E'\r?\n') WITH ORDINALITY AS x(line, n)
    WHERE line !~* '^\s*harga\s+normal\s*:?\s*rp' AND line !~* '^\s*hemat\s*:?\s*rp'
  ), E' \n\r\t'), '') ELSE s.description END
FROM _svc t WHERE t.id = s.id;

-- Bundle contents written as "2x Voucher Me Time", "1x Deep Sleep 120 menit"
-- or "1x Bebas Pilih @280 rb", in the description or in the name.
DO $$
DECLARE
  b record;
  m text[];
  v_source text;
  v_qty int;
  v_text text;
  v_comp uuid;
  v_label text;
  v_dur int;
  v_val int;
  v_pos int;
  v_total int;
BEGIN
  FOR b IN SELECT * FROM _svc WHERE is_bundle LOOP
    v_pos := 0;
    v_total := 0;
    FOREACH v_source IN ARRAY ARRAY[coalesce(b.description, ''), b.clean_name] LOOP
      EXIT WHEN v_pos > 0;
      FOR m IN
        SELECT regexp_matches(v_source, '(?:^|[\n(])\s*([0-9]{1,2})\s*x\s+([^\n(]+)', 'gi')
        UNION ALL
        SELECT regexp_matches(v_source, '^([A-Za-z][^\n0-9]*?)\s+([0-9]{1,2})\s*x\s+voucher', 'i')
        WHERE v_source = b.clean_name
      LOOP
        IF m[1] ~ '^[0-9]+$' THEN
          v_qty := m[1]::int; v_text := m[2];
        ELSE
          v_qty := m[2]::int; v_text := regexp_replace(m[1], '(?i)^\s*best\s+deal\s+', '');
        END IF;
        CONTINUE WHEN v_qty < 1 OR v_qty > 20;
        v_text := btrim(regexp_replace(regexp_replace(v_text, '\)\s*$', ''), '(?i)^voucher\s+', ''));
        v_dur := substring(v_text from '(?i)([0-9]{2,3})\s*menit')::int;
        v_val := substring(v_text from '(?i)@\s*([0-9]{2,4})\s*(rb|k)')::int * 1000;
        v_text := btrim(regexp_replace(regexp_replace(v_text, '(?i)\s*@.*$', ''), '(?i)\s*[0-9]{2,3}\s*menit.*$', ''));
        CONTINUE WHEN v_text !~ '[A-Za-z]';

        SELECT s.id INTO v_comp FROM public.services s
        WHERE s.kind = 'single' AND public.service_name_key(s.name) = public.service_name_key(v_text)
        ORDER BY s.is_active DESC, s.created_at DESC LIMIT 1;
        v_label := CASE WHEN v_comp IS NULL THEN left(v_text, 80) END;

        INSERT INTO public.service_components (bundle_id, component_id, label, quantity, duration, unit_value, sort_order)
        VALUES (b.id, v_comp, v_label, v_qty, CASE WHEN v_comp IS NULL THEN v_dur END,
                CASE WHEN v_comp IS NULL THEN v_val END, v_pos);
        v_pos := v_pos + 1;
        v_total := v_total + v_qty;
      END LOOP;
    END LOOP;

    -- A bundle needs at least two sessions to be one.
    IF v_total < 2 THEN
      DELETE FROM public.service_components WHERE bundle_id = b.id;
      UPDATE public.services SET kind = 'single' WHERE id = b.id;
    END IF;
  END LOOP;
END
$$;

-- A running flash sale becomes a promotion that ends with the countdown.
-- Single treatments return to their "harga normal" afterwards. Bundles keep
-- their own price, because their "harga normal" is the sum of the parts.
DO $$
DECLARE
  v_end timestamptz;
  v_raw text;
  v_tag text;
  v_promo uuid;
BEGIN
  SELECT value INTO v_raw FROM public.site_settings WHERE key = 'announcement_countdown_end_at';
  BEGIN
    v_end := v_raw::timestamptz;
  EXCEPTION WHEN others THEN
    v_end := NULL;
  END;

  SELECT promo_tag INTO v_tag FROM _svc
  WHERE promo_tag IS NOT NULL AND is_active AND NOT is_bundle AND parsed_list > price AND price > 0
  GROUP BY promo_tag ORDER BY count(*) DESC LIMIT 1;

  IF v_tag IS NULL OR v_end IS NULL OR v_end <= now() THEN
    RETURN;
  END IF;

  INSERT INTO public.promotions (name, starts_at, ends_at, created_by)
  SELECT 'Flash Sale ' || v_tag, least(min(updated_at), now()), v_end, '00000000-0000-0000-0000-000000000001'
  FROM _svc WHERE promo_tag = v_tag
  RETURNING id INTO v_promo;

  INSERT INTO public.promotion_prices (promotion_id, service_id, sale_price)
  SELECT v_promo, id, price FROM _svc
  WHERE promo_tag = v_tag AND is_active AND NOT is_bundle AND parsed_list > price AND price > 0;

  UPDATE public.services s
  SET base_price = s.list_price, list_price = NULL, active_promotion_id = v_promo
  FROM public.promotion_prices p
  WHERE p.promotion_id = v_promo AND p.service_id = s.id;
END
$$;

ALTER TABLE public.services ALTER COLUMN base_price SET NOT NULL;

-- ---------------------------------------------------------------------------
-- Effective price
-- ---------------------------------------------------------------------------

-- The lowest active sale price below the base price wins.
CREATE FUNCTION public.service_price_at(p_service_id uuid, p_base_price integer, p_at timestamptz DEFAULT now())
RETURNS TABLE (price integer, promotion_id uuid)
LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT coalesce(best.sale_price, p_base_price), best.promotion_id
  FROM (SELECT 1) AS one
  LEFT JOIN LATERAL (
    SELECT pp.sale_price, pp.promotion_id
    FROM public.promotion_prices pp
    JOIN public.promotions p ON p.id = pp.promotion_id
    WHERE pp.service_id = p_service_id AND p.is_active
      AND p.starts_at <= p_at AND p_at < p.ends_at
      AND pp.sale_price < p_base_price
    ORDER BY pp.sale_price, p.ends_at, p.id
    LIMIT 1
  ) best ON true;
$$;

CREATE FUNCTION public.services_apply_price()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  v record;
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.base_price := coalesce(NEW.base_price, NEW.price);
  ELSIF NEW.price IS DISTINCT FROM OLD.price
    AND NEW.base_price IS NOT DISTINCT FROM OLD.base_price
    AND coalesce(current_setting('kalanara.price_refresh', true), '') <> 'on' THEN
    -- Rollout compatibility: the previous deployment edits services.price.
    IF OLD.active_promotion_id IS NOT NULL AND NEW.price > 0 AND NEW.price < NEW.base_price THEN
      PERFORM set_config('kalanara.price_refresh', 'on', true);
      UPDATE public.promotion_prices SET sale_price = NEW.price
      WHERE promotion_id = OLD.active_promotion_id AND service_id = NEW.id;
      PERFORM set_config('kalanara.price_refresh', 'off', true);
    ELSE
      NEW.base_price := NEW.price;
    END IF;
  END IF;

  SELECT * INTO v FROM public.service_price_at(NEW.id, NEW.base_price, now());
  NEW.price := v.price;
  NEW.active_promotion_id := v.promotion_id;
  RETURN NEW;
END;
$$;

CREATE TRIGGER services_apply_price
  BEFORE INSERT OR UPDATE ON public.services
  FOR EACH ROW EXECUTE FUNCTION public.services_apply_price();

CREATE FUNCTION public.refresh_service_prices()
RETURNS integer LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  v_count integer;
BEGIN
  PERFORM set_config('kalanara.price_refresh', 'on', true);
  UPDATE public.services s SET price = e.price
  FROM public.services cur
  CROSS JOIN LATERAL public.service_price_at(cur.id, cur.base_price, now()) e
  WHERE cur.id = s.id
    AND (s.price IS DISTINCT FROM e.price OR s.active_promotion_id IS DISTINCT FROM e.promotion_id);
  GET DIAGNOSTICS v_count = ROW_COUNT;
  PERFORM set_config('kalanara.price_refresh', 'off', true);
  RETURN v_count;
END;
$$;

CREATE FUNCTION public.promotions_refresh_prices()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF coalesce(current_setting('kalanara.price_refresh', true), '') <> 'on' THEN
    PERFORM public.refresh_service_prices();
  END IF;
  RETURN NULL;
END;
$$;

CREATE TRIGGER promotions_refresh_prices AFTER INSERT OR UPDATE OR DELETE ON public.promotions
  FOR EACH STATEMENT EXECUTE FUNCTION public.promotions_refresh_prices();
CREATE TRIGGER promotion_prices_refresh_prices AFTER INSERT OR UPDATE OR DELETE ON public.promotion_prices
  FOR EACH STATEMENT EXECUTE FUNCTION public.promotions_refresh_prices();
CREATE TRIGGER promotions_updated_at BEFORE UPDATE ON public.promotions
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Create or replace a promotion and its prices in one transaction.
-- p_prices: [{"service_id": uuid, "sale_price": int}]
CREATE FUNCTION public.save_promotion(
  p_id uuid, p_name text, p_starts_at timestamptz, p_ends_at timestamptz,
  p_is_active boolean, p_prices jsonb, p_actor_id uuid
) RETURNS uuid LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  v_id uuid := p_id;
BEGIN
  IF jsonb_typeof(p_prices) <> 'array' OR jsonb_array_length(p_prices) = 0 THEN
    RAISE EXCEPTION 'promotion_needs_prices' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_to_recordset(p_prices) AS x(service_id uuid, sale_price int)
    LEFT JOIN public.services s ON s.id = x.service_id
    WHERE s.id IS NULL OR x.sale_price IS NULL OR x.sale_price <= 0 OR x.sale_price >= s.base_price
  ) THEN
    RAISE EXCEPTION 'promotion_price_invalid' USING ERRCODE = 'check_violation';
  END IF;

  IF v_id IS NULL THEN
    INSERT INTO public.promotions (name, starts_at, ends_at, is_active, created_by)
    VALUES (btrim(p_name), p_starts_at, p_ends_at, coalesce(p_is_active, true), p_actor_id)
    RETURNING id INTO v_id;
  ELSE
    UPDATE public.promotions
    SET name = btrim(p_name), starts_at = p_starts_at, ends_at = p_ends_at, is_active = coalesce(p_is_active, true)
    WHERE id = v_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'promotion_not_found';
    END IF;
    DELETE FROM public.promotion_prices WHERE promotion_id = v_id;
  END IF;

  INSERT INTO public.promotion_prices (promotion_id, service_id, sale_price)
  SELECT v_id, x.service_id, x.sale_price
  FROM jsonb_to_recordset(p_prices) AS x(service_id uuid, sale_price int);
  RETURN v_id;
END;
$$;

-- ---------------------------------------------------------------------------
-- Bundles
-- ---------------------------------------------------------------------------

CREATE FUNCTION public.service_components_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.component_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.services WHERE id = NEW.component_id AND kind <> 'single'
  ) THEN
    RAISE EXCEPTION 'bundle_component_must_be_single' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER service_components_guard BEFORE INSERT OR UPDATE ON public.service_components
  FOR EACH ROW EXECUTE FUNCTION public.service_components_guard();

-- Replace a bundle's contents. An empty array turns it back into a single.
-- p_components: [{"component_id": uuid|null, "label": text|null,
--                 "quantity": int, "duration": int|null, "unit_value": int|null}]
CREATE FUNCTION public.save_service_components(p_service_id uuid, p_components jsonb)
RETURNS void LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  v_total int;
BEGIN
  PERFORM 1 FROM public.services WHERE id = p_service_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'service_not_found';
  END IF;
  IF jsonb_typeof(p_components) <> 'array' THEN
    RAISE EXCEPTION 'invalid_components' USING ERRCODE = 'check_violation';
  END IF;
  SELECT coalesce(sum(coalesce((e->>'quantity')::int, 1)), 0) INTO v_total
  FROM jsonb_array_elements(p_components) e;

  DELETE FROM public.service_components WHERE bundle_id = p_service_id;
  IF v_total = 0 THEN
    UPDATE public.services SET kind = 'single' WHERE id = p_service_id AND kind <> 'single';
    RETURN;
  END IF;
  IF v_total < 2 OR v_total > 20 THEN
    RAISE EXCEPTION 'bundle_size_invalid' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM public.service_components WHERE component_id = p_service_id) THEN
    RAISE EXCEPTION 'service_used_in_bundle' USING ERRCODE = 'check_violation';
  END IF;

  UPDATE public.services SET kind = 'bundle' WHERE id = p_service_id;
  INSERT INTO public.service_components (bundle_id, component_id, label, quantity, duration, unit_value, sort_order)
  SELECT p_service_id,
    nullif(e->>'component_id', '')::uuid,
    CASE WHEN nullif(e->>'component_id', '') IS NULL THEN nullif(btrim(e->>'label'), '') END,
    coalesce((e->>'quantity')::int, 1),
    nullif(e->>'duration', '')::int,
    nullif(e->>'unit_value', '')::int,
    (n - 1)::smallint
  FROM jsonb_array_elements(p_components) WITH ORDINALITY AS x(e, n);
END;
$$;

-- The sessions one purchase of a service gives, resolved now.
CREATE FUNCTION public.service_session_plan(p_service_id uuid)
RETURNS TABLE (sort_order smallint, component_id uuid, treatment_name text, duration integer, quantity smallint, unit_value integer)
LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT c.sort_order, c.component_id, coalesce(t.name, c.label),
    coalesce(c.duration, t.duration, b.duration), c.quantity,
    greatest(coalesce(c.unit_value, t.base_price, b.base_price / nullif((SELECT sum(quantity) FROM public.service_components WHERE bundle_id = b.id), 0)::int, 1), 1)
  FROM public.service_components c
  JOIN public.services b ON b.id = c.bundle_id
  LEFT JOIN public.services t ON t.id = c.component_id
  WHERE c.bundle_id = p_service_id AND b.kind = 'bundle'
  ORDER BY c.sort_order;
$$;

-- ---------------------------------------------------------------------------
-- Field rules and candidate keys
-- ---------------------------------------------------------------------------

-- The legacy enum is derived from category_id and no longer drives it.
CREATE OR REPLACE FUNCTION public.sync_service_category_id_from_legacy()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  v_slug text;
BEGIN
  IF NEW.category_id IS NULL THEN
    IF TG_OP = 'UPDATE' THEN
      NEW.category_id := OLD.category_id;
    END IF;
    IF NEW.category_id IS NULL THEN
      SELECT id INTO NEW.category_id FROM public.service_categories
      WHERE slug = replace(lower(NEW.category::text), '_', '-');
    END IF;
    IF NEW.category_id IS NULL THEN
      SELECT id INTO NEW.category_id FROM public.service_categories
      ORDER BY is_active DESC, sort_order, created_at LIMIT 1;
    END IF;
  END IF;
  SELECT slug INTO v_slug FROM public.service_categories WHERE id = NEW.category_id;
  NEW.category := CASE
    WHEN NEW.kind = 'bundle' OR v_slug ~* 'package|bundle' THEN 'PACKAGE'
    WHEN v_slug = 'facial' THEN 'FACIAL'
    WHEN v_slug = 'body-treatment' THEN 'BODY_TREATMENT'
    WHEN v_slug = 'massage' THEN 'MASSAGE'
    ELSE coalesce(NEW.category, 'MASSAGE')
  END::public.service_category;
  RETURN NEW;
END;
$$;
DROP TRIGGER trigger_services_sync_category_id ON public.services;
CREATE TRIGGER trigger_services_sync_category_id BEFORE INSERT OR UPDATE ON public.services
  FOR EACH ROW EXECUTE FUNCTION public.sync_service_category_id_from_legacy();

UPDATE public.services SET category_id = category_id;
ALTER TABLE public.services
  ALTER COLUMN category SET DEFAULT 'MASSAGE',
  ALTER COLUMN category_id SET NOT NULL,
  ADD CONSTRAINT services_name_length CHECK (char_length(btrim(name)) BETWEEN 1 AND 120),
  ADD CONSTRAINT services_duration_max CHECK (duration <= 1440),
  ADD CONSTRAINT services_sync_status_known CHECK (scalev_sync_status IS NULL OR scalev_sync_status IN ('synced', 'pending', 'failed'));

-- Retired duplicates may share a name with a live service.
CREATE UNIQUE INDEX services_active_name_unique ON public.services (lower(btrim(name))) WHERE is_active;
DROP INDEX IF EXISTS public.idx_services_scalev_variant_unique_id;
CREATE UNIQUE INDEX services_scalev_variant_unique ON public.services (scalev_variant_unique_id)
  WHERE scalev_variant_unique_id IS NOT NULL;

ALTER TABLE public.service_locations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.promotions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.promotion_prices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_components ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.service_locations, public.promotions, public.promotion_prices, public.service_components
  FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.service_locations, public.promotions, public.promotion_prices, public.service_components TO service_role;

REVOKE EXECUTE ON FUNCTION
  public.service_price_at(uuid, integer, timestamptz), public.services_apply_price(),
  public.refresh_service_prices(), public.promotions_refresh_prices(),
  public.save_promotion(uuid, text, timestamptz, timestamptz, boolean, jsonb, uuid),
  public.service_components_guard(), public.save_service_components(uuid, jsonb),
  public.service_session_plan(uuid), public.sync_service_category_id_from_legacy()
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION
  public.service_price_at(uuid, integer, timestamptz), public.services_apply_price(),
  public.refresh_service_prices(), public.promotions_refresh_prices(),
  public.save_promotion(uuid, text, timestamptz, timestamptz, boolean, jsonb, uuid),
  public.service_components_guard(), public.save_service_components(uuid, jsonb),
  public.service_session_plan(uuid), public.sync_service_category_id_from_legacy()
TO service_role;

COMMIT;
