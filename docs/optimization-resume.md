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

Continuación del walkthrough: recuperada la corrida completa de Safari, 330 muestras / 329 éxitos / un fallo en medios, once casos. Percentiles provisionales por visibilidad mixta; falta recuperar la causa del fallo y repetir con control de visibilidad. Safari vuelve a permitir leer pero sus acciones siguen fallando; la sesión Owner del navegador integrado ya está activa. El corte posterior documenta la corrección de hidratación y los recorridos realizados. Evidencia y acceso pendiente en `docs/authenticated-validation.md` y `docs/authenticated-read-results.recovered.json`. Script de solo lectura en `scripts/browser/authenticated-read-benchmark.js`. No hubo mutaciones ni nuevo despliegue.

Walkthrough autenticado y p50/p95 con volumen representativo; entrega real de mensajes/anuncios no ejercida. Se conservan 33 índices sin uso en este corte, cuatro sesiones de conexión vencidas y la función privada histórica hasta decidir retención/consumidores externos. Advertencia Auth preexistente documentada. Estas decisiones no autorizan purgas ni cambios de credenciales.

## Publicación

Publicación inicial de esta fase: `ec78bd8`, integrado en `main` y respaldado también en `origin/codex/optimization-phase`. Cloudflare `b34885ec-9d76-4307-b692-0850fe586496`, tag `ec78bd8`, al 100 % del tráfico, 3 de diciembre a las 13:32:52 Ciudad de México. Health200 con las nueve banderas en true y landing200 verificados después del despliegue. El commit posterior de documentación no cambia ese código.

Publicación autorizada por el usuario: push y `node_modules/.bin/wrangler deploy --keep-vars --tag COMMIT --message 'COMMIT: resumen'`, con artefacto recién construido. Verificar versión activa al 100 %, landing y health200/9flags. No imprimir secretos ni enviar mensajes/campañas de prueba reales.

PostgreSQL temporal local: socket `/private/tmp/okeo-optimization-pg`, puerto55433 sin TCP; bases desechables `postgres` y `okeo_optimization_final`. Servidor detenido y verificado tras las pruebas. Los scripts `supabase/tests/optimization-*.sql` son exclusivamente locales y no se ejecutan en Supabase real.

## Checkpoint posterior: sesión activa y error de navegación corregido

Código actual `5590b03`, origin/main respaldado. Cloudflare `1a170082-d988-4951-b77b-4c3749eb5d35` al 100 %, 3 de diciembre 17:24 Ciudad de México. Identificadores de vistas usan `okeo:` para evitar la colisión con el protocolo `app:` del navegador integrado. Google visible en beta, autorización posterior al proveedor conservada en ID-token/callback. 282 pruebas / 46 archivos, check sin errores/advertencias, build y health200/9flags aprobados; landing/login200.

Sesión Owner del navegador integrado activa, perfil abierto. Se completaron lecturas de Inbox/Pipeline/Contactos (búsqueda y ficha), calendario/rango/borradores, Medios por URL directa, Ads/Resultados/CAPI, IA y Ajustes. Algunas transiciones Content/Ads agotaron la espera: investigar con traza antes de aprobarlas; no confundir apertura directa con navegación aprobada. Falta p50/p95 controlado, ROI UI, comunidad, persistencia QA y roles agent/viewer. No hubo mutaciones de datos de clientes. La corrida de 330 muestras sigue siendo evidencia provisional del código anterior `ec78bd8`; no representa el nuevo despliegue.

## Checkpoint actual: corrección del parpadeo publicada

Código `2877e63` en origin/main, Cloudflare `abd3aa9b-3eea-417e-b227-108bae58d962` al 100 %, 3 de diciembre 17:51:51 Ciudad de México. 286 pruebas / 47 archivos, check sin errores/advertencias y build aprobado; health200/9checks y landing200. El commit de documentación posterior no cambia el runtime.

Se cortó el ciclo Realtime que resuscribía Ads/Content/Pipeline al reemplazar datos y volvía a invalidarlos por catch-up. Helper DRY `org-realtime.svelte.ts`; CAPI mantiene sus campos con slug estable; Inbox conserva historial/editor al refrescar la misma identidad. Otro workspace limpia el payload aunque coincida el ID de prueba. Regresiones ejercitan runtime cliente real de Svelte.

Comprobado antes/después: etiqueta QA sin guardar se perdía en CAPI con `5590b03`, se conserva con `2877e63`. Texto de prueba limpiado sin guardar. Transiciones normales Resultados→Content→Borradores→Medios→Ads→Resultados→Asistente IA ahora comprobadas sin aperturas directas; cero errores nuevos en consola. La pestaña temporal de prueba se cerró. No se enviaron mensajes reales ni se mutó configuración/BD.

Siguen pendientes p50/p95 controlado/volumen representativo, ROI UI, comunidad, persistencia QA y sesiones agent/viewer; ya no dejar las transiciones anteriores como bloqueadas. La corrida histórica de 330 muestras sigue provisional sobre `ec78bd8`.

## Checkpoint actual: cambio inmediato entre conversaciones

Código `4308c83`, origin/main respaldado. Cloudflare `195065e7-033a-44f1-8374-95179dee3b45` al 100 %, 3 de diciembre 22:05:20 Ciudad de México. 294 pruebas / 48 archivos, check sin errores/advertencias y build aprobado. Caché por instancia de Inbox: ocho hilos, frescura 15 s; precarga por intención de 120 ms, dos lecturas concurrentes con prioridad de selección; respuestas tardías y clear protegidos. Realtime marca entradas afectadas como antiguas sin ocultarlas. Encabezado/editor se conservan en carga inicial, el historial muestra su propio indicador. Borradores de texto/notas por conversación; envío fallido devuelve el texto a su chat original. Identidad usuario/workspace/rol y unmount limpian memoria.

Recorrido autenticado Rebe→Fer→Rebe aprobado: editor presente en primera carga, retorno a caché sin indicador, borrador QA separado y restaurado correctamente. Otra vuelta sin carga y cero errores de consola. Texto QA limpiado; no hubo envíos ni notas guardadas; pestaña temporal cerrada. No confundir esta verificación funcional con p50/p95; continúan las validaciones de rendimiento/volumen y roles alternos.
