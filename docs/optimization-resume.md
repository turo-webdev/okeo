# Estado de la fase de optimización

3 de diciembre de 2026. Los bloques acotados del assessment están implementados y validados. Publicación confirmada y respaldo en GitHub completados.

## Resultado

- Supabase MCP conectado al proyecto configurado `cxyzqdiwdmfxrmaneupn`.
- Siete migraciones aplicadas y verificadas: ROI, Inbox por sección, índices, leases Ads, índice KB atómico, resumen agregado Ads y filtros de comunidad antes de paginar. Tipos regenerados; nombres/versiones en `optimization-supabase-audit.md`. Las migraciones originales tienen timestamps remotos distintos: no reaplicarlas por un db push ciego.
- Inbox paginado/búsqueda en servidor, detalle por hilo/contacto, notas/deals paginados, oportunidad activa conservada y recuperación Realtime/cursor con guardas de identidad.
- Content por pestaña/rango en zona del workspace; biblioteca sin CRM, referencias antiguas proyectadas y enlaces fuera del rango conservados. Ads: resumen con una RPC, detalle por campaña y configuración separada de métricas. Reach consulta la campaña elegida directamente.
- Cachés acotadas sin copia JSON serializada; revisión estable para GET, invalidación en mutaciones y eventos. Cliente admin reutilizado por configuración sin sesión.
- Sync sin escrituras idénticas, lease distribuido, frescura de cron y heartbeat. Embeddings limitados/deduplicados; reemplazo KB transaccional con rechazo de versiones obsoletas.
- DRY: agentes IA, prompts, transporte, conocimiento, proveedor Zernio, repositorios PG, contexto/media del processor, coordinación Inbox y fixtures por dominio separados. Loaders amplios Ads/Content sin consumidores retirados. No se borraron tablas ni filas de clientes.

## Verificación

- Tipos/Svelte/Worker: cero errores y advertencias.
- 276 pruebas aprobadas, 46 archivos, con Gemini desactivado.
- Build Cloudflare aprobado.
- Siete bloques SQL pasaron en PostgreSQL local desechable, incluyendo admin/viewer, tenant, rollback, >1,000 filas, límites de período, filtros y leases.
- Tráfico REST Supabase→servidor para Ads en el workspace actual: 7 requests / 12,981 bytes → 1 / 1,028 bytes. No son bytes de navegador ni p50/p95 de UX. Evidencia sin IDs/cuerpos/secretos en `optimization-payload-measurements.json`.
- 34/34 tablas públicas con RLS; cuatro buckets privados, cero públicos. Se conserva el UNIQUE al retirar el duplicado. Advisors/planes/retención en la auditoría SQL.

## Validaciones posteriores y decisiones conservadas

Continuación del walkthrough: recuperada la corrida completa de Safari, 330 muestras / 329 éxitos / un fallo en medios, once casos. Percentiles provisionales por visibilidad mixta; falta recuperar la causa del fallo y repetir con control de visibilidad. Safari vuelve a permitir leer pero sus acciones siguen fallando; el navegador integrado responde y necesita su propio login. Evidencia y acceso pendiente en `docs/authenticated-validation.md` y `docs/authenticated-read-results.recovered.json`. Script de solo lectura en `scripts/browser/authenticated-read-benchmark.js`. No hubo mutaciones ni nuevo despliegue.

Walkthrough autenticado y p50/p95 con volumen representativo; entrega real de mensajes/anuncios no ejercida. Se conservan 33 índices sin uso en este corte, cuatro sesiones de conexión vencidas y la función privada histórica hasta decidir retención/consumidores externos. Advertencia Auth preexistente documentada. Estas decisiones no autorizan purgas ni cambios de credenciales.

## Publicación

Código publicado: `ec78bd8`, integrado en `main` y respaldado también en `origin/codex/optimization-phase`. Cloudflare `b34885ec-9d76-4307-b692-0850fe586496`, tag `ec78bd8`, al 100 % del tráfico, 3 de diciembre a las 13:32:52 Ciudad de México. Health200 con las nueve banderas en true y landing200 verificados después del despliegue. El commit posterior de documentación no cambia ese código.

Publicación autorizada por el usuario: push y `node_modules/.bin/wrangler deploy --keep-vars --tag COMMIT --message 'COMMIT: resumen'`, con artefacto recién construido. Verificar versión activa al 100 %, landing y health200/9flags. No imprimir secretos ni enviar mensajes/campañas de prueba reales.

PostgreSQL temporal local: socket `/private/tmp/okeo-optimization-pg`, puerto55433 sin TCP; bases desechables `postgres` y `okeo_optimization_final`. Servidor detenido y verificado tras las pruebas. Los scripts `supabase/tests/optimization-*.sql` son exclusivamente locales y no se ejecutan en Supabase real.
