-- Auditoría pendiente para SQL Editor/psql con acceso autorizado al catálogo.
-- Solo lectura. No elimina objetos ni consulta filas de clientes.
-- La ausencia de uso reciente o dependencias catalogadas NO basta para borrar.
BEGIN READ ONLY;

-- Tablas, tamaños aproximados y RLS. Las estimaciones no son conteos exactos.
SELECT n.nspname AS schema_name, c.relname AS table_name,
       c.relrowsecurity AS rls_enabled, c.relforcerowsecurity AS rls_forced,
       c.reltuples::bigint AS estimated_rows,
       pg_total_relation_size(c.oid) AS total_bytes
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind = 'r'
ORDER BY total_bytes DESC;

-- Políticas y roles: contrastar USING/WITH CHECK con las acciones de la app.
SELECT schemaname, tablename, policyname, roles, cmd, qual, with_check
FROM pg_policies WHERE schemaname IN ('public', 'storage')
ORDER BY schemaname, tablename, policyname;

-- Índices existentes y uso acumulado desde el último reset de estadísticas.
SELECT i.tablename, i.indexname, i.indexdef,
       s.idx_scan, s.idx_tup_read, s.idx_tup_fetch
FROM pg_indexes i
LEFT JOIN pg_stat_user_indexes s
  ON s.schemaname = i.schemaname AND s.indexrelname = i.indexname
WHERE i.schemaname = 'public'
ORDER BY i.tablename, i.indexname;

-- PK/FK/UNIQUE/CHECK. Conservar integridad y referencias entre tenants.
SELECT c.conrelid::regclass AS table_name, c.conname,
       c.contype, pg_get_constraintdef(c.oid) AS definition
FROM pg_constraint c JOIN pg_namespace n ON n.oid = c.connamespace
WHERE n.nspname = 'public'
ORDER BY c.conrelid::regclass::text, c.conname;

-- Funciones: firma, permisos y configuración. No se ejecutan funciones.
SELECT n.nspname AS schema_name, p.proname,
       pg_get_function_identity_arguments(p.oid) AS arguments,
       p.prosecdef AS security_definer, p.proconfig, p.proacl
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname IN ('public', 'private')
ORDER BY n.nspname, p.proname;

-- Dependencias catalogadas de la función antigua de cuota.
-- Llamadas dinámicas/PLpgSQL y consumidores externos pueden requerir otra revisión.
SELECT p.oid::regprocedure AS referenced_function,
       pg_describe_object(d.classid, d.objid, d.objsubid) AS dependent_object,
       d.deptype
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
JOIN pg_depend d ON d.refobjid = p.oid AND d.refclassid = 'pg_proc'::regclass
WHERE n.nspname = 'private' AND p.proname = 'consume_ai_reply';

-- Triggers e inscripción en Realtime.
SELECT event_object_schema, event_object_table, trigger_name,
       action_timing, event_manipulation, action_statement
FROM information_schema.triggers
WHERE event_object_schema IN ('public', 'auth')
ORDER BY event_object_table, trigger_name;

SELECT pubname, schemaname, tablename
FROM pg_publication_tables WHERE schemaname = 'public'
ORDER BY pubname, tablename;

SELECT extname, extversion FROM pg_extension ORDER BY extname;
SELECT stats_reset FROM pg_stat_database WHERE datname = current_database();

ROLLBACK;
