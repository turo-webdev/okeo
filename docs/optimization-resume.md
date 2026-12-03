# Continuación de la fase de optimización

Punto de recuperación del 3 de diciembre de 2026, antes de reiniciar Codex para habilitar Supabase MCP.

## Acuerdo con el usuario

- Completar los bloques del assessment sin detenerse ni pedir autorización después de cada uno. Consultar solo decisiones/accesos indispensables.
- Mantener una mentalidad DRY y evitar archivos gigantes, consultas/API innecesarias y confirmaciones de operaciones ficticias.
- Actualizar Estado y Beneficio / cambio para el usuario en `docs/optimization-assessment.md`, distinguiendo listo, parcial y pendiente.
- Al terminar: verificaciones, push y deployment de Cloudflare. No presentar este checkpoint como toda la misión terminada.
- Supabase MCP no apareció en `ALL_TOOLS` durante la última comprobación. El usuario ya configuró acceso y va a reiniciar Codex. Al volver, descubrir herramientas Supabase antes de pedir credenciales o usar alternativas.
- No borrar tablas, funciones o datos sin la evidencia SQL descrita en el assessment. El acceso actual previo era REST/OpenAPI; no validaba índices/RLS/dependencias.

## Git y producción

- Rama de continuación: `codex/optimization-phase`, creada desde `main` en `a99a541`.
- Producción sigue en `a99a541`, Cloudflare versión `fbfb4f9a-0f54-44ca-a9d9-13ef03c5d403` al 100 % (última verificación del bloque anterior).
- Este checkpoint contiene trabajo adicional **sin desplegar**. No hacer rollback de las correcciones de pausa humana ni del reencolado de webhooks.
- E01 y D04a ya estaban publicados: descubrimiento de cuentas Ads bajo demanda; Campañas 10→7 lecturas de dominio.

## Trabajo incluido en el checkpoint

- R01/D09: `server/workspace-views.ts` construye los payloads que comparten navegación y bootstrap selectivo (`?views=...`, por defecto Inbox). Se retiró warmup automático de todas las pantallas y su código cliente sin consumidor. El preload nativo por hover de `app.html` permanece.
- D02/R04: `crm/ai-context.ts` carga ajustes y fuentes listas (2 consultas); eventos vigentes y cuerpos de preguntas recientes solo cuando se necesitan (4). Nook, Reach copy y sugerencias de comentario/review usan este contexto y objetivos por ID/tenant. Cinco endpoints adoptan `requireOrgApiRequest`.
- R02: se eliminó el éxito ficticio de solicitudes de rol PG. UI explica pedir el cambio real al administrador; acciones reales devuelven 501 y repositorio PG rechaza la operación. Se mantiene el backend de prueba en memoria.
- D11 (parcial): revisión de datos estable en GET y cookie nueva para mutaciones de navegadores autenticados; descubrir cuentas Ads no la cambia. No se cachean permisos. La caché evita repoblarse tras limpiar identidad y deduplica cargas iniciales. Revisar carreras y recorridos de invalidación antes de declarar completo.
- D12 (parcial): cliente admin reutilizable por URL/clave, sin persistencia/refresco de sesión y con invalidación al cambiar configuración. Falta prueba específica de rotación y evaluación de coste; cliente SSR sigue por petición.
- D06: persistencia manual reutiliza la conversación validada y nombre de sesión (si coincide userId). El contexto preparado debe coincidir con conversación/tenant. La pausa de IA confirmada sigue ocurriendo antes del proveedor.
- D08: sync de posts/campañas compara los campos del proveedor, ignora `lastSyncedAt` para cambios de negocio y evita reescribir filas idénticas. Comprueba errores y cuenta modificaciones reales; concurrencia de updates 4. Completar revisión de lotes/errores parciales y memoria si aplica.
- R03: `utils/channel-capabilities.ts` centraliza plataformas orgánicas/Ads y detección de cuentas demo. Servidor, sync y selectores reutilizan las capacidades, manteniendo diferencias entre demo/edición y envío real.
- E02: caché de vectores de consulta, por tenant/modelo/hash, TTL 60 s, capacidad 32 y deduplicación en vuelo; nunca cachea resultados de KB. Cada búsqueda consulta la KB vigente. No guarda texto crudo como clave. Revisar rotación de configuración si cambia en el mismo isolate.
- E03/R05: política de embeddings compartida, máximo 12 y concurrencia 3. Backfill consulta los primeros 12 chunks y genera solo vectores ausentes; restaura chunks si no hay ninguno. Cambios de solo título no regeneran embeddings. `pg/knowledge.ts` separa CRUD de conocimiento de `pg/ai.ts`; falta revisión más amplia de orquestación y errores.
- Refactor IA: transporte/modelos en `ai/transport.ts`, embeddings en `ai/embeddings.ts`, PDF en `ai/documents.ts`, con reexports compatibles desde `client.ts`. Contexto/repositorio común en `crm/context.ts`; el backend memoria sigue solo registrado por Vitest.
- E05 (parcial): `processor-timing.ts` mide 13 fronteras async conservando el orden; registra IDs, fase, outcome y duración, sin texto/prompts/argumentos. Falta medir cola/debounce y extracción de media/contexto; lease, recheck y cuotas no se adelantaron.
- D03 (parcial): ROI carga con `AiRoiLazyPanel.svelte` al acercarse al viewport. Endpoint autorizado `view?name=ai-roi`; ajustes normales omiten cuatro lecturas de ROI. `crm/ai-roi.ts` pagina proyecciones explícitas, suma consumo del período actual y evita truncar >1,000 filas. Conversaciones/ventas son históricas y se etiquetan así. Agregación SQL y consistencia transaccional esperan Supabase; comprobar paridad de memoria (consumo por agente) y recarga del panel tras cambios.

## Pendiente principal

1. Completar D01/D10: Inbox por sección, lista y detalle seleccionado; búsqueda/paginación sin perder registros fuera de la primera página; refresh por entidad/hilo y recuperación Realtime. Actualmente sigue cargando el Inbox amplio y es la prioridad siguiente.
2. Completar D04: detalle Ads a demanda y configuración de Resultados independiente de refresh de métricas; preservar indicadores y editor. No se empezó la extracción de las secciones grandes de Ads.
3. D05: Content por pestaña/rango visible, medios sin deals/conversaciones y relaciones por publicación. Aún sin cambios de datos; solo usa la capacidad orgánica compartida.
4. E04: deduplicación de sincronizaciones y política de frescura. Aún sin implementar; `syncOrgAdCampaigns` no recibe organización ni usa lock de sync. Considerar aislamiento multi-worker antes de prometer deduplicación distribuida.
5. D07: proyecciones por contrato y evidencia de bytes. Se añadieron algunas proyecciones enfocadas; no se revisaron los 107 `select('*')` ni se justifica cambiarlos mecánicamente.
6. R04/R05/R06/R07: completar adopción acotada de helpers, separación de orquestación KB, textos/límites de pricing y paridad de backends. Evitar abstracciones universales o duplicar políticas.
7. Refactors restantes: proveedor Zernio por dominio, UI Ads y coordinación Inbox, media/contexto del processor. Memoria/seed: separar fixtures si aporta cobertura; no borrar por tamaño. No se tocó Zernio ni se realizó una división grande de UI en este checkpoint.
8. Supabase: ejecutar `docs/optimization-catalog-audit.sql` solo lectura, revisar historial, índices, RLS/funciones/triggers/dependencias y planes representativos. No hay tabla aprobada para eliminar. Preparar agregación SQL de ROI si la evidencia lo permite; cualquier migración debe cumplir AGENTS.md y aplicarse/verificarse antes de depender de ella en producción.
9. Revisar rutas muertas, imports sin uso, assets y documentación de storage con evidencia. Mantener redirects, adaptadores de prueba, ledgers, compras y deduplicación.
10. Medición final: p50/p95 y payloads con sesión autenticada y datos representativos siguen pendientes. No presentar conteos estructurales como mejoras de latencia medidas.

## Verificación del checkpoint

- `npm run check`: 0 errores y 0 advertencias, incluyendo Worker.
- `GEMINI_API_KEY='' npm test`: **251 pruebas aprobadas en 38 archivos**.
- `npm run build`: aprobado, adapter Cloudflare.
- `git diff --check`: aprobado; columnas de tablas del assessment verificadas.
- No se ejecutaron campañas, mensajes a clientes, cambios SQL ni deploy de este checkpoint.
- Pruebas nuevas: contratos de bootstrap/vistas/tenant/revisión, contexto IA mínimo, sync sin cambios/errores, persistencia preparada, paginación >1,000 filas, caché de vectores y concurrencia de embeddings.

## Operación conocida para publicar al final

Desde `/Users/turom1/Developer/okeo`; usar artefacto recién construido y no sobrescribir variables del dashboard:

```sh
node_modules/.bin/wrangler deploy --keep-vars --tag COMMIT --message 'COMMIT: resumen del cambio'
```

Push y Cloudflare requieren red/escalación del sandbox, ya autorizados por el usuario. Verificar versión/tag activo con `wrangler deployments list`, healthcheck `https://app.okeo.ai/api/health` y landing `https://okeo.ai/`. No imprimir secretos de `.env` ni tokens de proveedores.
