# Checkpoint de optimización — Supabase conectado

3 de diciembre de 2026. Continuar hasta cerrar los bloques, push y Cloudflare; el usuario no quiere pausas entre bloques. No presentar este checkpoint como fin de la misión.

## Estado

- Rama `codex/optimization-phase`, desde `main` a99a541. Producción sigue en a99a541; este conjunto aún no está desplegado.
- Supabase MCP funciona para el proyecto cxyzqdiwdmfxrmaneupn, coincidente con configuración local.
- Assessment con columnas Estado y Beneficio: `docs/optimization-assessment.md`. Auditoría SQL: `docs/optimization-supabase-audit.md`; planes de control JSON adjuntos.
- Cinco migraciones nuevas ya aplicadas por MCP: ROI agregado, Inbox por sección/página, índice duplicado/FKs, leases Ads y publicación atómica KB. Tipos regenerados. Los timestamps remotos difieren de filenames; mapa en auditoría. No reaplicar migraciones históricas por CLI.
- PostgreSQL desechable local sigue activo: socket `/private/tmp/okeo-optimization-pg`, puerto 55433, sin TCP. Necesita escalación de sandbox para psql/pg_ctl. Detener al acabar. SQL fixtures en `supabase/tests`; no ejecutarlos en la base real. Los cinco pasaron (ROI >1,000, Inbox, índices, sync, KB).

## Implementado adicional al checkpoint 49c5920

Inbox lista RPC50 por sección/filtros/búsqueda antes de paginar; hilo por ID/tenant, historial40, recuperación afterId completa y controlador Rune con guardas tardías. Contexto notas/deals paginado50, conserva oportunidad activa PG y botón cargar anteriores. Realtime por entidad/hilo, catch-up/fallback visible online. Parser de form actions usa deserialize de SvelteKit.

ROI SQL agregado por período, lazy visible y refresh manual/revisión. Ads overview5 lecturas, detalle lazy y configuración independiente; CAPI/tracking/ventas/log en componentes. Content por pestaña/rango42d/7d con zona workspace, legado de medios proyectado a tres campos y enlace postId fuera del rango. Sin CRM en Media/calendario.

Ads lease distribuido180s, heartbeat45s, frescura10min para cron y force manual; concurrencia externa3. Sync sin reescribir idénticos, errores explícitos. KB index reemplazado atómicamente con versión actualizada y estado processing/error/ready. Embeddings en dominio IA y coste registrado previo a publicar.

Zernio dividido por dominio; processor-context y processor-media extraídos conservando orden; trazas de queue/debounce y fases; PG Content/Ads separado por dominio con fachada compatible. Fixtures Content/comunidad separados. Precios/activación/fallbacks usan constantes. Cuatro acciones Content usan parseOrgFormData. ROI JS atribución determinista por ID, memoria devuelve agentes con cero consumo sin ledger.

## Pendiente para cerrar

1. Revisión de regresiones y carreras: paginación notas/deals (memoria debe conservar oportunidad activa como PG); controlador loadMore y cambios de hilo; navegación calendario mes/semana; configuración Ads mientras se refrescan métricas; ROI tras cambios.
2. D07: evidencia de bytes/campos. Ads overview todavía descarga conversaciones/deals completos solo para conteos; evaluar proyección/SQL agregado y migrar análisis Reach a detalle por campaña para evitar lista limitada50. No convertir selects completos necesarios para editores en proyecciones incompletas.
3. D11: cachés con revisión estable/guardas están implementadas; revisar invalidaciones de acciones nuevas y límites. Fingerprints JSON siguen ocupando espacio; no reemplazar por hash débil. Medición p50/p95 de UX representativa requiere sesión/datos apropiados, todavía no realizada.
4. Mejorar pruebas específicas de publicación KB (SQL rollback ya probado), contexto paginado, ROI igualdad determinista y timestamp de cola. Suite existente273 en44 archivos aprobada, tipos0errores/warnings y build Cloudflare aprobado antes del checkpoint.
5. Limpiar imports extraídos (organizeImports TS se utilizó en Zernio/processor, falta PG/fixtures); formatear archivos nuevos de forma coherente. La prioridad es legibilidad, no reducir líneas mecánicamente.
6. Auditoría completada: se conservan tablas/ledgers/private.consume_ai_reply(uuid),35 índices sin uso y4sesiones OAuth vencidas a falta de retención. Cero objetos Storage en corte. Auth leaked-password protection warning es configuración existente fuera del refactor; documentada. No eliminar filas a ciegas.
7. Actualizar assessment/resume con verificación final y beneficios precisos, commit/push y publicar main/Cloudflare. Verificar versión al100%, landing y health200/9flags. No enviar mensajes ni ejecutar anuncios de prueba reales.

## Publicación autorizada

`node_modules/.bin/wrangler deploy --keep-vars --tag COMMIT --message 'COMMIT: resumen'` desde artefacto recién construido. Push y deploy autorizados por el usuario; red requiere sandbox escalation. Gemini desactivado en tests: `GEMINI_API_KEY='' npm test`. Build y checks del proyecto obligatorios. No imprimir secretos de .env.
