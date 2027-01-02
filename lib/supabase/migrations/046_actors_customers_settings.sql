-- ============================================================================
-- Migration 046: Shared foundations (actors, customers, typed settings)
-- ============================================================================
--
-- Apply manually, in order 045-052, before deploying the app code.
-- See docs/database-rollout.md.
--
-- actors        Everyone who can act on a record: admins (same id as
--               admins.id), cashier panel users, and the system. Actor rows
--               outlive a deleted admin, so history keeps its author.
-- customers     One person per normalized phone. orders and members link to
--               it. orders keeps the contact details used at checkout.
-- app_settings  One typed row for the settings the database enforces.
-- ============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- Shared field rules
-- ---------------------------------------------------------------------------

-- Same rule as lib/email-address.ts.
CREATE FUNCTION public.is_valid_email(p_value text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT p_value IS NOT NULL
    AND char_length(p_value) <= 254
    AND p_value ~ '^[^[:space:]@]+@[^[:space:]@.]+(\.[^[:space:]@.]+)*\.[A-Za-z]{2,}$';
$$;

-- Normalized phone digits. Indonesian numbers follow the members rule;
-- foreign numbers keep 8-15 digits (E.164).
CREATE FUNCTION public.is_valid_phone(p_value text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT p_value IS NOT NULL AND CASE
    WHEN p_value LIKE '62%' THEN p_value ~ '^62[0-9]{8,13}$'
    ELSE p_value ~ '^[1-9][0-9]{7,14}$'
  END;
$$;

-- Customer identity key: normalize_admin_phone plus the 0062 / 620 forms
-- that lib/membership/phone.ts accepts, so a buyer and a member match.
CREATE FUNCTION public.customer_phone_key(p_value text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE
    WHEN d LIKE '620%' THEN '62' || substr(d, 4)
    ELSE public.normalize_admin_phone(d)
  END
  FROM (
    SELECT CASE WHEN raw LIKE '00%' THEN substr(raw, 3) ELSE raw END AS d
    FROM (SELECT regexp_replace(coalesce(p_value, ''), '[^0-9]', '', 'g') AS raw) AS r
  ) AS s;
$$;

-- ---------------------------------------------------------------------------
-- Service name helpers (used by the catalog backfill and by membership)
-- ---------------------------------------------------------------------------

-- Removes promotion labels ("Flash Sale 1.1 · ", " - Flash Sale 12-12",
-- "11.11") and a trailing "(90 menit)" that repeats the duration.
CREATE FUNCTION public.clean_service_name(p_name text, p_duration integer DEFAULT NULL)
RETURNS text LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $$
DECLARE
  v text := coalesce(p_name, '');
BEGIN
  v := regexp_replace(v, '^\s*flash\s*sale\s+[0-9]{1,2}[.-][0-9]{1,2}\s*[·:|-]\s*', '', 'i');
  v := regexp_replace(v, '\s*[-·|]\s*flash\s*sale\s+[0-9]{1,2}[.-][0-9]{1,2}', '', 'gi');
  v := regexp_replace(v, '\s+(1\.1|9\.9|10\.10|11\.11|12\.12)(?=\s|$)', '', 'g');
  IF p_duration IS NOT NULL THEN
    v := regexp_replace(v, '\s*\(\s*' || p_duration::text || '\s*menit\s*\)\s*$', '', 'i');
  END IF;
  v := btrim(regexp_replace(v, '\s+', ' ', 'g'));
  RETURN CASE WHEN v = '' THEN btrim(coalesce(p_name, '')) ELSE v END;
END;
$$;

-- Comparison key for matching historical service names to services.
CREATE FUNCTION public.service_name_key(p_name text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT lower(btrim(regexp_replace(public.clean_service_name(p_name), '\s*\(\s*[0-9]+\s*menit\s*\)\s*$', '', 'i')));
$$;

-- ---------------------------------------------------------------------------
-- Actors
-- ---------------------------------------------------------------------------

CREATE TABLE public.actors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('admin', 'panel', 'system', 'external')),
  display_name text NOT NULL CHECK (char_length(btrim(display_name)) BETWEEN 1 AND 120),
  role text,
  email text,
  external_key text UNIQUE,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.actors (id, kind, display_name, role)
VALUES ('00000000-0000-0000-0000-000000000001', 'system', 'Sistem', 'system');

INSERT INTO public.actors (id, kind, display_name, role, email, created_at)
SELECT id, 'admin', left(coalesce(nullif(btrim(name), ''), email), 120), role::text, email, created_at
FROM public.admins;

CREATE FUNCTION public.sync_admin_actor()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    UPDATE public.actors SET is_active = false, updated_at = now() WHERE id = OLD.id;
    RETURN OLD;
  END IF;
  INSERT INTO public.actors (id, kind, display_name, role, email)
  VALUES (NEW.id, 'admin', left(coalesce(nullif(btrim(NEW.name), ''), NEW.email), 120), NEW.role::text, NEW.email)
  ON CONFLICT (id) DO UPDATE
    SET kind = 'admin', display_name = EXCLUDED.display_name, role = EXCLUDED.role,
        email = EXCLUDED.email, is_active = true, updated_at = now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER admins_sync_actor
  AFTER INSERT OR UPDATE OR DELETE ON public.admins
  FOR EACH ROW EXECUTE FUNCTION public.sync_admin_actor();

-- One actor per cashier name under the configured panel identity.
CREATE FUNCTION public.ensure_panel_actor(p_panel_id uuid, p_name text, p_role text)
RETURNS uuid LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  v_name text := btrim(coalesce(p_name, ''));
  v_key text;
  v_id uuid;
BEGIN
  IF p_panel_id IS NULL OR char_length(v_name) NOT BETWEEN 1 AND 60 THEN
    RAISE EXCEPTION 'invalid_panel_actor';
  END IF;
  v_key := 'panel:' || p_panel_id::text || ':' || lower(v_name);
  SELECT id INTO v_id FROM public.actors WHERE external_key = v_key AND role IS NOT DISTINCT FROM p_role;
  IF v_id IS NOT NULL THEN
    RETURN v_id;
  END IF;
  -- A derived id stays valid in server caches even after a database restore.
  INSERT INTO public.actors (id, kind, display_name, role, external_key)
  VALUES (md5(v_key)::uuid, 'panel', v_name, p_role, v_key)
  ON CONFLICT (external_key) DO UPDATE SET role = EXCLUDED.role, updated_at = now()
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

-- Rollout compatibility: the previous deployment writes PANEL_ACTOR_ID, an
-- id that only exists in its environment. Register unknown ids as external
-- actors so those writes keep working. Remove this trigger in the cleanup
-- migration (docs/database-rollout.md).
CREATE FUNCTION public.register_unknown_actors()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  v_row jsonb := to_jsonb(NEW);
  v_col text;
  v_id uuid;
BEGIN
  FOREACH v_col IN ARRAY TG_ARGV LOOP
    v_id := (v_row ->> v_col)::uuid;
    IF v_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.actors WHERE id = v_id) THEN
      INSERT INTO public.actors (id, kind, display_name)
      VALUES (v_id, 'external', 'Panel kasir')
      ON CONFLICT (id) DO NOTHING;
    END IF;
  END LOOP;
  RETURN NEW;
END;
$$;

-- ---------------------------------------------------------------------------
-- Customers
-- ---------------------------------------------------------------------------

CREATE TABLE public.customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  phone text NOT NULL UNIQUE CHECK (phone ~ '^[0-9]+$'),
  name text NOT NULL CHECK (btrim(name) <> ''),
  email text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX customers_email_idx ON public.customers (lower(email)) WHERE email IS NOT NULL;

INSERT INTO public.customers (phone, name, email, created_at, updated_at)
SELECT DISTINCT ON (public.customer_phone_key(o.customer_phone))
  public.customer_phone_key(o.customer_phone),
  coalesce(nullif(btrim(o.customer_name), ''), 'Pelanggan'),
  nullif(lower(btrim(o.customer_email)), ''),
  min(o.created_at) OVER (PARTITION BY public.customer_phone_key(o.customer_phone)),
  o.created_at
FROM public.orders o
WHERE public.customer_phone_key(o.customer_phone) <> ''
ORDER BY public.customer_phone_key(o.customer_phone), o.created_at DESC, o.id DESC;

INSERT INTO public.customers (phone, name, created_at, updated_at)
SELECT public.customer_phone_key(m.phone), m.name, m.created_at, m.created_at
FROM public.members m
ON CONFLICT (phone) DO NOTHING;

CREATE FUNCTION public.ensure_customer(p_phone text, p_name text, p_email text, p_refresh boolean DEFAULT true)
RETURNS uuid LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  v_phone text := public.customer_phone_key(p_phone);
  v_name text := coalesce(nullif(btrim(p_name), ''), 'Pelanggan');
  v_email text := nullif(lower(btrim(coalesce(p_email, ''))), '');
  v_id uuid;
BEGIN
  IF v_phone = '' THEN
    RETURN NULL;
  END IF;
  INSERT INTO public.customers AS c (phone, name, email)
  VALUES (v_phone, v_name, v_email)
  ON CONFLICT (phone) DO UPDATE
    SET name = CASE WHEN p_refresh THEN EXCLUDED.name ELSE c.name END,
        email = CASE WHEN p_refresh THEN coalesce(EXCLUDED.email, c.email) ELSE coalesce(c.email, EXCLUDED.email) END,
        updated_at = CASE WHEN p_refresh THEN now() ELSE c.updated_at END
  RETURNING c.id INTO v_id;
  RETURN v_id;
END;
$$;

ALTER TABLE public.orders ADD COLUMN customer_id uuid REFERENCES public.customers (id) ON DELETE RESTRICT;
ALTER TABLE public.members ADD COLUMN customer_id uuid REFERENCES public.customers (id) ON DELETE RESTRICT;

UPDATE public.orders o SET customer_id = c.id
FROM public.customers c WHERE c.phone = public.customer_phone_key(o.customer_phone);

ALTER TABLE public.members DISABLE TRIGGER members_set_updated_at_trg;
UPDATE public.members m SET customer_id = c.id
FROM public.customers c WHERE c.phone = public.customer_phone_key(m.phone);
ALTER TABLE public.members ENABLE TRIGGER members_set_updated_at_trg;

ALTER TABLE public.orders ALTER COLUMN customer_id SET NOT NULL;
ALTER TABLE public.members ALTER COLUMN customer_id SET NOT NULL;
CREATE INDEX orders_customer_id_idx ON public.orders (customer_id, created_at DESC);
CREATE INDEX members_customer_id_idx ON public.members (customer_id);

-- ---------------------------------------------------------------------------
-- Typed settings
-- ---------------------------------------------------------------------------

CREATE TABLE public.app_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  voucher_validity_days integer NOT NULL DEFAULT 90 CHECK (voucher_validity_days BETWEEN 1 AND 365),
  pending_order_expiry_hours integer NOT NULL DEFAULT 48 CHECK (pending_order_expiry_hours BETWEEN 1 AND 720),
  member_min_age_years integer NOT NULL DEFAULT 12 CHECK (member_min_age_years BETWEEN 0 AND 21),
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.app_settings (voucher_validity_days)
SELECT coalesce((
  SELECT CASE WHEN btrim(value) ~ '^[0-9]{1,3}$' THEN CASE WHEN btrim(value)::int BETWEEN 1 AND 365 THEN btrim(value)::int END END
  FROM public.site_settings WHERE key = 'voucher_default_expiration_days'
), 90);

-- Keep the legacy key and the typed column equal in both directions.
CREATE FUNCTION public.sync_voucher_validity_setting()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF pg_trigger_depth() > 1 THEN
    RETURN NEW;
  END IF;
  IF TG_TABLE_NAME = 'site_settings' THEN
    IF NEW.key = 'voucher_default_expiration_days' THEN
      IF (CASE WHEN btrim(NEW.value) ~ '^[0-9]{1,3}$' THEN btrim(NEW.value)::int NOT BETWEEN 1 AND 365 ELSE true END) THEN
        RAISE EXCEPTION 'invalid_voucher_validity_days' USING ERRCODE = 'check_violation';
      END IF;
      UPDATE public.app_settings SET voucher_validity_days = btrim(NEW.value)::int, updated_at = now();
    END IF;
  ELSIF NEW.voucher_validity_days IS DISTINCT FROM OLD.voucher_validity_days THEN
    INSERT INTO public.site_settings (key, value)
    VALUES ('voucher_default_expiration_days', NEW.voucher_validity_days::text)
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER site_settings_sync_validity
  AFTER INSERT OR UPDATE ON public.site_settings
  FOR EACH ROW EXECUTE FUNCTION public.sync_voucher_validity_setting();
CREATE TRIGGER app_settings_sync_validity
  AFTER UPDATE ON public.app_settings
  FOR EACH ROW EXECUTE FUNCTION public.sync_voucher_validity_setting();

ALTER TABLE public.actors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.actors, public.customers, public.app_settings FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.actors, public.customers, public.app_settings TO service_role;

REVOKE EXECUTE ON FUNCTION
  public.is_valid_email(text), public.is_valid_phone(text),
  public.clean_service_name(text, integer), public.service_name_key(text), public.customer_phone_key(text),
  public.sync_admin_actor(), public.ensure_panel_actor(uuid, text, text),
  public.register_unknown_actors(), public.ensure_customer(text, text, text, boolean),
  public.sync_voucher_validity_setting()
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION
  public.is_valid_email(text), public.is_valid_phone(text),
  public.clean_service_name(text, integer), public.service_name_key(text), public.customer_phone_key(text),
  public.sync_admin_actor(), public.ensure_panel_actor(uuid, text, text),
  public.register_unknown_actors(), public.ensure_customer(text, text, text, boolean),
  public.sync_voucher_validity_setting()
TO service_role;

COMMIT;
