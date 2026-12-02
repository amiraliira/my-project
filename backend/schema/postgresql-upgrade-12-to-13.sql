-- Explicit owner-run PostgreSQL core schema 12 -> 13.
-- Stop writers and verify a restorable native backup before running this file.
-- Set pak.runtime_user when the limited runtime role has a name other than pak.
DO $pak_locations_upgrade$
DECLARE
 runtime_user TEXT := COALESCE(NULLIF(current_setting('pak.runtime_user',true),''),'pak');
 versions INTEGER[];
BEGIN
 PERFORM set_config('search_path','pg_catalog,public',true);
 PERFORM pg_advisory_xact_lock(7421989);
 IF runtime_user !~ '^[A-Za-z_][A-Za-z0-9_]{0,62}$' OR runtime_user=current_user
  OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=runtime_user
               AND NOT(rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls)) THEN
  RAISE EXCEPTION 'a separate limited PostgreSQL runtime role is required';
 END IF;
 IF NOT has_schema_privilege(runtime_user,'public','USAGE') OR has_schema_privilege(runtime_user,'public','CREATE')
  OR EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
            WHERE n.nspname='public' AND c.relkind IN ('r','p')
              AND pg_has_role(runtime_user,c.relowner,'MEMBER')) THEN
  RAISE EXCEPTION 'the runtime role requires schema USAGE without CREATE or application table ownership';
 END IF;
 LOCK TABLE public.schema_version,public.assets,public.orders,public.pm_templates IN ACCESS EXCLUSIVE MODE;
 SELECT array_agg(version) INTO versions FROM public.schema_version;
 IF versions IS DISTINCT FROM ARRAY[12] AND versions IS DISTINCT FROM ARRAY[13] THEN
  RAISE EXCEPTION 'exactly one schema-12 or already-applied schema-13 marker is required';
 END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.orders'::regclass
                AND conname='ck_orders_work_type' AND convalidated
                AND position('GENERAL' in pg_get_constraintdef(oid))>0
                AND position('CM' in pg_get_constraintdef(oid))>0) THEN
  RAISE EXCEPTION 'the validated schema-12 work-type constraint is required';
 END IF;
 IF versions=ARRAY[12] THEN
  IF to_regclass('public.maintenance_locations') IS NOT NULL
   OR EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public'
             AND ((table_name='assets' AND column_name='active')
               OR (table_name='orders' AND column_name IN ('location_hall','location_line')))) THEN
   RAISE EXCEPTION 'partial maintenance location schema exists; restore or inspect it before proceeding';
  END IF;
  CREATE TABLE public.maintenance_locations(
   name TEXT PRIMARY KEY CHECK(btrim(name)<>''),
   scope TEXT NOT NULL CONSTRAINT ck_maintenance_locations_scope CHECK(scope IN ('onsite','offsite')),
   active INTEGER NOT NULL DEFAULT 1 CONSTRAINT ck_maintenance_locations_active CHECK(active IN (0,1)),
   version INTEGER NOT NULL DEFAULT 1 CHECK(version>0)
  );
  INSERT INTO public.maintenance_locations(name,scope)
  SELECT hall,'onsite' FROM (
   SELECT hall FROM public.assets
   UNION
   SELECT hall FROM public.pm_templates
  ) known_locations WHERE btrim(hall)<>'';

  ALTER TABLE public.assets ADD COLUMN active INTEGER NOT NULL DEFAULT 1
   CONSTRAINT ck_assets_active_state CHECK(active IN (0,1));
  ALTER TABLE public.orders ADD COLUMN location_hall TEXT, ADD COLUMN location_line TEXT;
  UPDATE public.orders o SET location_hall=a.hall, location_line=a.line
   FROM public.assets a WHERE a.id=o.asset_id;

  CREATE FUNCTION public.pak_capture_order_location() RETURNS trigger
  LANGUAGE plpgsql SET search_path = pg_catalog, public AS $new_order_location$
  BEGIN
   IF NEW.location_hall IS NULL THEN
    SELECT a.hall,a.line INTO NEW.location_hall,NEW.location_line
    FROM public.assets a WHERE a.id=NEW.asset_id;
   ELSE
    NEW.location_line := COALESCE(NEW.location_line,'');
   END IF;
   RETURN NEW;
  END;
  $new_order_location$;
  CREATE TRIGGER capture_order_location BEFORE INSERT ON public.orders
   FOR EACH ROW EXECUTE FUNCTION public.pak_capture_order_location();

  REVOKE ALL ON public.maintenance_locations FROM PUBLIC;
  EXECUTE format('GRANT SELECT,INSERT,UPDATE,DELETE ON public.maintenance_locations TO %I',runtime_user);
  UPDATE public.schema_version SET version=13 WHERE version=12;
 END IF;

 IF to_regclass('public.maintenance_locations') IS NULL OR NOT EXISTS(
  SELECT 1 FROM pg_trigger WHERE tgrelid='public.orders'::regclass
   AND tgname='capture_order_location' AND NOT tgisinternal AND tgenabled IN ('O','A')
 ) THEN
  RAISE EXCEPTION 'maintenance location registry or order snapshot trigger is missing';
 END IF;
 IF NOT has_table_privilege(runtime_user,'public.maintenance_locations','SELECT')
  OR NOT has_table_privilege(runtime_user,'public.maintenance_locations','INSERT')
  OR NOT has_table_privilege(runtime_user,'public.maintenance_locations','UPDATE')
  OR NOT has_table_privilege(runtime_user,'public.maintenance_locations','DELETE')
  OR has_table_privilege(runtime_user,'public.maintenance_locations','TRUNCATE')
  OR has_table_privilege(runtime_user,'public.maintenance_locations','TRIGGER') THEN
  RAISE EXCEPTION 'unexpected runtime privileges on the maintenance location registry';
 END IF;
END;
$pak_locations_upgrade$;
