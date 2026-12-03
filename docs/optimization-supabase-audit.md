# Auditoría SQL de optimización

3 de diciembre de 2026. Proyecto `cxyzqdiwdmfxrmaneupn`, confirmado contra la configuración local. Lectura de catálogo, políticas, índices, dependencias y estadísticas; sin exportar cuerpos de clientes. Esta auditoría sustituye la comparación inicial por OpenAPI.

## Resultado y decisiones

- 34 tablas públicas, todas con RLS; 120 políticas iniciales y cuatro buckets privados, ninguno público. El inventario de Storage devolvió cero objetos: no hay archivos candidatos a purgar en este corte.
- Se retiró únicamente `ad_tracking_sites_public_key_idx`, después de comparar columnas, operador, collation, opciones, predicado y dependencias de constraints con el índice UNIQUE. Se conserva `ad_tracking_sites_public_key_key`, que garantiza unicidad.
- Se añadieron cuatro índices para FKs: conversiones por campaña/contacto dentro del tenant, automatizaciones por canal dentro del tenant y medios por creador. La nueva revisión del advisor no reporta índices duplicados ni FKs sin índice.
- Los planes antes/después están en [optimization-index-plans.json](/Users/turom1/Developer/okeo/docs/optimization-index-plans.json). Las búsquedas de control devuelven cero filas; el planner puede preferir un scan en tablas pequeñas. Estos planes comprueban estructura/elección, no demuestran una mejora p95 ni permiten generalizar la diferencia de duración.
- No se eliminan los índices marcados sin uso: incluyen FKs, límites de unicidad y tareas infrecuentes. El tamaño y la ventana de estadísticas no respaldan esa eliminación.
- Se conservan `private.consume_ai_reply(uuid)`, ledgers, compras, deduplicación, reservas de billing y rutas de compatibilidad. No hallar consumidores actuales en código/catálogo no prueba ausencia de consumidores externos ni resuelve retención.
- Hay cuatro sesiones de conexión vencidas con estado no terminal. Se documentan como candidatas a expirar/retener; no se borran secretos ni historia sin política de retención y ventana de soporte. No hay documentos processing con más de una hora.
- `waitlist_entries` y `private.ads_sync_state` tienen RLS sin políticas de cliente a propósito: acceso exclusivo de servidor. La coordinación de Ads exige service_role; los clientes autenticados no pueden reclamar leases ni leer su tabla privada.

## Verificación posterior a migraciones

RLS permanece habilitado en 34/34 tablas públicas, 0 buckets públicos, índice UNIQUE conservado, índice duplicado ausente, RPCs de coordinación restringidas al servidor y ejecución anónima de publicación KB revocada. Las RPCs de lectura usan SECURITY INVOKER, search_path vacío, RLS y membresía explícita. El reemplazo de conocimiento exige admin y versión de documento; se ignoran IDs/tenant enviados dentro de los chunks.

## Advisors restantes

- **Leaked Password Protection Disabled** (warning; 1): [remediación](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection). Configuración Auth existente pendiente de una fase de seguridad; no fue alterada por la optimización.
- **RLS Enabled No Policy** (info; 2): [remediación](https://supabase.com/docs/guides/database/database-linter?lint=0008_rls_enabled_no_policy). Dos tablas de uso exclusivo del servidor, decisión intencional.
- **Unused Index** (info; 33): [remediación](https://supabase.com/docs/guides/database/database-linter?lint=0005_unused_index). Sin eliminación automática por el motivo anterior.

Cobertura reportada: security=complete, performance=complete, health=complete.

## Historial remoto de migraciones

El historial remoto contiene 32 migraciones. Los nombres de las 25 originales corresponden al repositorio, con timestamps históricos diferentes. No ejecutar un db push que intente reaplicarlas. Las siete nuevas se aplicaron mediante MCP, después de pruebas locales; el nombre relaciona el SQL versionado con la versión remota. Se regeneraron los tipos desde Supabase.

| Nombre | Versión remota |
| --- | --- |
| ai_roi_aggregate | 20261203180439 |
| inbox_scoped_lists | 20261203181042 |
| remove_duplicate_and_cover_foreign_keys | 20261203182428 |
| ads_sync_leases | 20261203183032 |
| replace_knowledge_index_atomically | 20261203184740 |
| ads_overview_aggregate | 20261203190326 |
| inbox_community_filters | 20261203192416 |

No se cambiaron firmas de webhooks, cuotas, pausas humanas, permisos de buckets ni datos de clientes durante esta limpieza.

## Publicación de la aplicación

La aplicación que usa estas RPCs quedó publicada como `ec78bd8`, versión Cloudflare `b34885ec-9d76-4307-b692-0850fe586496` al 100 % del tráfico. Health y landing200 verificados. La base temporal de pruebas está detenida; las bases locales desechables se conservaron como evidencia reproducible.
