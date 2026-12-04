# Assessment de optimización de Okeo

Assessment iniciado sobre `430062c` y actualizado el 3 de diciembre de 2026 durante la implementación de la fase de optimización. Objetivo: reducir trabajo innecesario, tener una fuente de verdad por regla y preparar módulos que puedan crecer sin concentrarlo todo en archivos grandes.

**Conclusión:** la prioridad es separar las cargas de datos según la acción y la vista, corregir diferencias entre implementaciones de un mismo contrato y después dividir los módulos por responsabilidad. La evidencia disponible no justifica eliminar ninguna tabla completa. DRY aplica a reglas, contratos, consultas y construcción de respuestas; no exige una abstracción común para funcionalidades que solo se parecen.

**Cierre técnico:** los bloques acotados de esta fase están implementados y verificados; publicado en Cloudflare como `ec78bd8`, con el 100 % del tráfico; datos de verificación al final. La auditoría SQL está en [optimization-supabase-audit.md](/Users/turom1/Developer/okeo/docs/optimization-supabase-audit.md). La medición de payloads está en [optimization-payload-measurements.json](/Users/turom1/Developer/okeo/docs/optimization-payload-measurements.json). Quedan como validación posterior el walkthrough autenticado y p50/p95 con volumen representativo; las decisiones de retención se documentan sin borrar datos.

## Seguimiento de ejecución

La columna **Estado** en las tablas de trabajo se actualizará en cada bloque: **✅ Listo** = implementado y validado; **⬜ Pendiente** = todavía no completado; **◐ Parcial** = solo se completó una parte del alcance. Los hallazgos originales se conservan como línea base. La columna de beneficio describe el resultado entregado para ✅ y el resultado esperado para los demás estados. La ejecución continúa por bloques y conserva las verificaciones de acceso, datos y proveedores.

## Estado inicial y alcance del assessment

- Al iniciar el assessment, GitHub contenía `430062c` y Cloudflare servía la versión `2da43bd4-c92d-4843-b291-260e286c3eaa`, etiquetada `430062c`, al 100 % del tráfico. Despliegue del 3 de diciembre a las 10:37, Ciudad de México.
- Tipos/Svelte/Worker: aprobados sin errores ni advertencias. Pruebas: **212 aprobadas en 33 archivos**, con Gemini desactivado para evitar llamadas externas. Build de producción aprobado.
- Landing y healthcheck respondieron HTTP 200 después del deploy; las nueve banderas del healthcheck están en `true`. Son verificaciones de publicación/configuración, no pruebas de entrega real a un cliente. El webhook firmado no se probó: el secreto local no tiene un valor disponible para esa comprobación.
- La respuesta humana espera ahora a que se persista la pausa. Si falla esa escritura, no envía; si falla el proveedor después, mantiene el control humano. El webhook reencola mensajes ya guardados tras un fallo y conserva sus adjuntos; el procesador descarta trabajos completados. No se modificó el esquema. Una petición al proveedor que ya esté en vuelo no se puede cancelar con esta pausa; un outbox durable sigue siendo una oportunidad posterior.
- Supabase se inspeccionó mediante **metadata OpenAPI con acceso de servidor y solo lectura**, sin consultar filas de clientes. Hay **34 tablas públicas**: sus nombres coinciden con los `CREATE TABLE` de las 25 migraciones y sus nombres de columnas coinciden con los tipos generados. Esta comparación no valida índices, políticas, triggers, tipos SQL, valores por defecto ni que toda migración figure aplicada en el historial.
- Los recorridos se contaron a partir de controles y rutas del código. No se hizo una sesión autenticada de usuario ni una medición p50/p95; los conteos son estructurales y las mejoras de tiempo están pendientes de medición.

## Base de datos y llamadas internas

### Cargas que hacen más trabajo del necesario

| ID | Estado | Prioridad | Hallazgo y evidencia | Cambio propuesto | Criterio de aceptación | Beneficio / cambio para el usuario |
| --- | --- | --- | --- | --- | --- | --- |
| D01 | ✅ Listo | Alta | Inbox ejecuta 12 consultas directas más miembros/canales; trae contactos, identidades, notas, deals, comentarios, reviews, posts y campañas aunque se vea un solo hilo. [Loader](/Users/turom1/Developer/okeo/src/lib/server/crm/pg/inbox.ts:40). | Separar lista, hilo/contexto seleccionado y streams de comentarios/reviews. Paginar contactos/notas/deals en vez de traer todo el workspace. | Lista de un stream, contexto por hilo/tenant y búsqueda/filtros antes de paginar. Los contadores globales usan COUNT sin descargar cuerpos de otros streams. | Inbox carga el hilo y la sección que estás usando; menos datos al abrirlo. |
| D02 | ✅ Listo | Alta | Nook y sugerencias de comunidad cargan las vistas completas de IA e Inbox para obtener ajustes, fuentes y unos comentarios. Son aproximadamente 25–26 lecturas de dominio combinadas antes de cuota/RAG/generación, según exista el demo. [Nook](/Users/turom1/Developer/okeo/src/routes/api/ai/copywriter/+server.ts), [IA](/Users/turom1/Developer/okeo/src/lib/server/crm/pg/ai.ts:42). | Crear selectores de contexto por caso de uso: ajustes mínimos, disponibilidad KB, eventos aplicables y últimas preguntas. Usar `getAiDraftContext` como precedente de carga enfocada. | Generar texto no consulta miembros, reviews, todas las conversaciones, deals ni el ledger de ROI. Mantener contexto, cuota y autorización. | Nook y Pebble preparan sus borradores con menos consultas previas. |
| D03 | ✅ Listo | Alta | La carga de IA incluye todas las conversaciones/deals y hasta 1,000 filas de consumo para calcular ROI; el consumo no se filtra al período en esa consulta. [IA](/Users/turom1/Developer/okeo/src/lib/server/crm/pg/ai.ts:42). | Cargar el panel de ROI a demanda y agregar métricas en SQL/RPC por workspace y período; diferenciar indicadores históricos y actuales. | Ajustar preferencias no calcula ROI. Métricas correctas con más de 1,000 filas y después de renovar período. | Ajustes de IA más ligeros y consumo completo del período en ROI. |
| D04 | ✅ Listo | Alta | El loader original hacía 10 lecturas para ambas pestañas; D04a publicó Campañas con 7. El selector final está en [ads-context.ts](/Users/turom1/Developer/okeo/src/lib/server/crm/ads-context.ts). | Completar selectores de detalle y separar configuración de las actualizaciones de métricas; reducir proyecciones según cada uso. | Resumen con una RPC de agregados; detalle por campaña/tenant; configuración con carga propia que no se repite al refrescar métricas. | Campañas/Resultados descargan menos datos; Reach analiza la campaña elegida, incluso fuera de las últimas 50. |
| D04a | ✅ Listo | Alta | Campañas cargaba sitios de tracking, fuentes de ventas y eventos de conversión que solo se muestran en Resultados. | Cargar esos tres conjuntos únicamente en Resultados. Lecturas PG extraídas a `pg/ads-views.ts`; memoria y PG conservan el mismo contrato por pestaña. | Campañas: 7 consultas de dominio en vez de 10; Resultados: conserva sus datos. Indicadores CAPI, listado, creación y detalle conservan sus datos compartidos. | Campañas evita tres consultas y datos exclusivos de Resultados. |
| D05 | ✅ Listo | Media | El loader anterior hacía cinco lecturas para cualquier pestaña, incluyendo CRM. Lo sustituye [content-context.ts](/Users/turom1/Developer/okeo/src/lib/server/crm/content-context.ts). | Separar calendario por rango, borradores, medios y relaciones de una publicación. | Medios no consulta deals/conversaciones; el calendario consulta su ventana visible y mantiene navegación histórica. | Medios y calendario cargan solo su contenido y fechas visibles. |
| D06 | ✅ Listo | Media | El envío manual vuelve a leer conversación/canal, luego pausa con retorno completo y vuelve a leer conversación/perfil para persistir el mensaje. [Outbound](/Users/turom1/Developer/okeo/src/lib/server/crm/outbound.ts), [Inbox PG](/Users/turom1/Developer/okeo/src/lib/server/crm/pg/inbox.ts:161). | Diseñar una preparación de envío con proyección mínima y reutilizar contexto validado dentro de la petición. La pausa confirmada sigue siendo una barrera obligatoria. | Reducir lecturas redundantes sin usar la caché como autorización ni eliminar el recheck de IA. | Enviar una respuesta requiere menos lecturas y mantiene la pausa de IA. |
| D07 | ✅ Listo | Media | Hay 107 apariciones de `select('*')` en cuatro módulos PG principales. Varias respuestas incluyen campos que solo necesita un editor. | Definir proyecciones por contrato de vista. Conservar retorno completo donde sea una decisión justificada. | Ads: 7→1 respuestas de Supabase y 12,981→1,028 bytes en el workspace actual. Medios: ID/título/URLs para referencias antiguas; sin bodies/CRM. Se conservan filas completas necesarias para editores. | Menos datos descargados por pantalla; mismos campos y acciones visibles. |
| D08 | ✅ Listo | Media | Sincronización de posts/campañas ya agrupa lecturas e inserciones, pero actualiza cada registro existente aunque no cambie y algunas escrituras no inspeccionan `error`. [Sync PG](/Users/turom1/Developer/okeo/src/lib/server/crm/pg/content-ads.ts:311). | Detectar cambios, acotar lotes/concurrencia, evaluar upsert por lote con la clave única adecuada y hacer explícitos errores parciales. | Sincronizar datos idénticos evita escrituras innecesarias; el total sincronizado no cuenta operaciones fallidas. | Sincronizar no reescribe datos idénticos ni informa éxitos ficticios. |

Los números anteriores cuentan operaciones del código, no una traza de red observada. Las consultas ya se paralelizan en varios loaders. La siguiente mejora es **evitar consultas**, no lanzar indiscriminadamente más en paralelo. Las cifras excluyen autenticación/layout, RPCs internos y llamadas externas salvo indicación expresa.

### Caché y actualizaciones

| ID | Estado | Prioridad | Hallazgo | Acción propuesta | Beneficio / cambio para el usuario |
| --- | --- | --- | --- | --- | --- |
| D09 | ✅ Listo | Alta | El warmup descarga un snapshot de 18 lecturas y luego organizaciones/eventos/automatizaciones, aunque el usuario permanezca en Inbox. El mismo contenido se repite en varios payloads del bootstrap. [Bootstrap](</Users/turom1/Developer/okeo/src/routes/api/workspace/[orgSlug]/bootstrap/+server.ts>), [snapshot](/Users/turom1/Developer/okeo/src/lib/server/crm/pg/workspaces.ts:332). | Warmup selectivo por intención de navegación o módulos frecuentes. Medir visitas a otras vistas frente a consultas/bytes anticipados; conservarlo solo donde aporte valor. | Entrar a Inbox no descarga otras pantallas que quizá no visites. |
| D10 | ✅ Listo | Alta | Los eventos Realtime de cinco tablas invalidan la vista completa de Inbox; el fallback repite esa carga cada 15 s cuando no hay conexión. [Inbox UI](</Users/turom1/Developer/okeo/src/routes/(app)/[orgSlug]/crm/inbox/+page.svelte:163>). | Separar invalidación de lista, hilo, contadores y contexto; aplicar cambios por entidad o refetch enfocado, con recuperación al reconectar. Conservar debounce y filtros por organización. | Mensajes nuevos refrescan el contexto necesario con menos recargas. |
| D11 | ✅ Listo | Media | `loadNonce` cambia con cada ejecución del layout y la caché guarda copias/fingerprints JSON de payloads grandes. [Caché](/Users/turom1/Developer/okeo/src/lib/client/workspace-cache.ts), [layout](</Users/turom1/Developer/okeo/src/routes/(app)/[orgSlug]/+layout.server.ts>). | Revisión estable para GET; aislamiento por usuario/tenant; cachés acotadas, guardas tardías y comparación estructural sin copias serializadas. Invalidación enfocada tras mutaciones y Realtime. | Navegar aprovecha datos vigentes sin perder cambios ni mezclar usuarios. |
| D12 | ✅ Listo | Media | El cliente admin de Supabase se construye cada vez que se solicita. [Cliente](/Users/turom1/Developer/okeo/src/lib/server/supabase-admin.ts). | Cliente admin reutilizado por URL/clave, sin sesión y con rotación verificada; SSR sigue por petición. La prueba demuestra menos construcciones, no una mejora p95 medida. | Menos preparación repetida del servidor; sin cambio visual. |

**Conservar:** memoización por petición, claves de caché por usuario/workspace, deduplicación de peticiones en vuelo, invalidación tras mutaciones, filtros de Realtime, historial paginado por conversación y paralelismo de consultas independientes. Una caché de permisos prolongada puede invalidar estas garantías; no es una optimización aceptable.

## APIs externas y latencia

| ID | Estado | Prioridad | Hallazgo y evidencia | Propuesta verificable | Beneficio / cambio para el usuario |
| --- | --- | --- | --- | --- | --- |
| E01 | ✅ Listo | Alta | Ads consultaba `listAdAccounts` por canal al abrir Campañas o Resultados. | Descubrimiento bajo demanda mediante una acción con validación de workspace y rol `agent`. El selector carga al mostrar el creador y permite reintentar. Campañas/Resultados hacen cero llamadas de descubrimiento; no se añadió caché persistente. | Ads no espera descubrir cuentas hasta abrir el creador; permite reintentar. |
| E02 | ✅ Listo | Media | Cada consulta RAG puede generar un embedding nuevo; existen llamadas repetidas para texto equivalente. [RAG](/Users/turom1/Developer/okeo/src/lib/server/ai/rag.ts:335). | Medir frecuencia y coste; evaluar caché de embedding por modelo/texto normalizado. La búsqueda y sus resultados siguen aislados por workspace y versión de KB. | Preguntas repetidas pueden evitar otra llamada de embedding; búsqueda vigente. |
| E03 | ✅ Listo | Media | Ingestión y backfill repiten límites de embeddings y llamadas individuales, hasta 12 en paralelo. [KB PG](/Users/turom1/Developer/okeo/src/lib/server/crm/pg/ai.ts:474). | Una política compartida de chunking/embedding y concurrencia acotada; reutilizar embeddings de contenido sin cambios. Evaluar batch solo después de confirmar soporte del proveedor. | Procesar documentos evita duplicación y picos innecesarios de llamadas. |
| E04 | ✅ Listo | Media | Estados/métricas pueden obtenerse por webhook, sincronización manual y cron; sin distinguir frescura se repite trabajo. [Sync](/Users/turom1/Developer/okeo/src/lib/server/ads/sync.ts), [webhook](/Users/turom1/Developer/okeo/src/routes/api/webhooks/zernio/+server.ts). | Webhooks actualizan estados; refrescar métricas según necesidad y edad, deduplicar sync en vuelo por workspace/cuenta y conservar botón de actualización explícita. | Actualizar campañas evita sincronizaciones simultáneas redundantes. |
| E05 | ✅ Listo | Media | El processor tiene varias fases con DB/Storage/Gemini/envío, pero no una medición uniforme por fase. El debounce de 4 s es intencional. | Separar tiempo de cola/debounce, carga, RAG, modelo, envío y persistencia. Optimizar dependencias independientes sin adelantar envíos, cuotas o autorizaciones. | Permite identificar dónde se demora una respuesta sin registrar su contenido. |

Las políticas de timeout/reintento deben distinguir lectura, escritura idempotente y escritura con resultado incierto. Un timeout no demuestra que el proveedor no recibió un mensaje. Reintentar con otra clave puede duplicarlo. Evaluar esta política de forma compartida en el adaptador, con pruebas de resultados inciertos; no agregar retries genéricos a todo `fetch`.

## DRY y consistencia

| ID | Estado | Prioridad | Duplicación o diferencia observada | Decisión propuesta | Beneficio / cambio para el usuario |
| --- | --- | --- | --- | --- | --- |
| R01 | ✅ Listo | Alta | Bootstrap y loaders por vista construyen el mismo contrato por caminos distintos. Bootstrap calcula ROI sin `usageByAgent`, mientras el loader de IA sí lo incluye. | Una fuente de verdad para construir cada payload; compartir transformaciones puras o cargar por vista. Probar paridad de campos/valores y evitar reutilizar el snapshot enorme como solución DRY. | La misma pantalla muestra los mismos datos al entrar o navegar. |
| R02 | ✅ Listo | Alta | La solicitud de rol se simula en PostgreSQL: se devuelve un objeto sin persistir, la resolución retorna sin hacer nada y settings devuelve una lista vacía. [Repositorio](/Users/turom1/Developer/okeo/src/lib/server/crm/repository.ts:1188). | Persistir y autorizar el flujo real o deshabilitarlo explícitamente hasta que exista. Evitar comunicar éxito de una operación ficticia. El checklist C07 quedó corregido a parcial. | Solicitar permisos deja de mostrar una confirmación que no se guarda. |
| R03 | ✅ Listo | Media | Reglas de plataforma/canal elegible se repiten en composer, rutas, sync y validaciones. Variantes legítimas: DM, orgánico, Ads y capacidad concreta. | Centralizar capacidades y políticas, dejando explícitos sus contextos. No usar una única condición genérica de «canal activo» para todos los productos. | Canales disponibles coherentes con la acción que quieres realizar. |
| R04 | ✅ Listo (acciones Content y 5 APIs IA) | Media | Múltiples acciones repiten parseo de formularios, comparación de organización y traducción de errores aunque ya existen `requireOrgApiRequest`, `requireMemberForAction` y `parseOrgFormData`. | Adoptar los helpers existentes gradualmente. Mantener los checks de tenant/rol en cada frontera de entrada. | Errores de formularios y permisos consistentes en cada workspace. |
| R05 | ✅ Listo | Media | El servidor PG mezcla chunking, embeddings y persistencia de KB; los límites aparecen en más de un lugar. | Mover la orquestación de conocimiento al dominio IA, dejar consultas/escrituras PG en su repositorio y usar políticas compartidas. | Conocimiento más fácil de mantener; sin cambiar cómo cargas documentos. |
| R06 | ✅ Listo | Media | Precios/modelos/límites tienen constantes compartidas pero también copias en textos, documentos y ramas de fallback. | Una política ejecutable para valores del producto, textos derivados cuando corresponda y pruebas de límites. Distinguir ejemplos del roadmap de precios contratados. | Precios, límites y mensajes coherentes entre pantallas. |
| R07 | ✅ Listo | Media | Los backends memoria y PostgreSQL implementan numerosas reglas en paralelo y no siempre coinciden. | Compartir reglas puras y probar contratos esenciales con casos equivalentes. Mantener fixtures/backend de pruebas hasta reemplazar su cobertura, sin llevarlos al runtime. | Pruebas más fiables de los comportamientos que llegan a producción. |

DRY no significa combinar todas las pantallas en un componente configurable gigante, meter todas las consultas en una RPC universal, reemplazar operaciones pequeñas por un snapshot global ni quitar validaciones repetidas que protegen fronteras distintas.

## Refactor por responsabilidad

Las longitudes son una señal de concentración, no una meta de líneas por archivo. Los tipos generados no se dividen manualmente.

| Módulo | Estado | Tamaño aproximado | División propuesta | Primer bloque seguro | Beneficio / cambio para el usuario |
| --- | --- | ---: | --- | --- | --- |
| `ai/client.ts` | ✅ Primer bloque listo | 2,307 líneas | Cliente/transporte y política de modelos; prompts y parseo por Kindred, Pebble, Nook y Reach; documentos/embeddings. | Extraer un caso de uso con sus pruebas y mantener exportaciones compatibles. | Agentes Kindred/Pebble/Nook/Reach, prompts comunes, tipos, transporte, PDF y embeddings en módulos separados; fachada compatible de 19 líneas. |
| `crm/repository.ts` | ✅ Primer bloque listo | 2,068 | Fachadas por Inbox, Pipeline/Contacts, Content, Ads, AI y Workspaces; contexto y memoización compartidos. PG ya está parcialmente separado. | Contextos específicos de IA sin mover a la vez todo el repositorio. | Facilita añadir funciones y corregir errores con cambios más acotados; sin cambio visual directo. |
| `channels/zernio.ts` | ✅ Primer bloque listo | 2,020 | OAuth/cuentas, mensajes, contenido, comunidad, Ads/conversiones y tracking. | Extraer operaciones de contenido detrás del `ChannelProvider` existente. | Facilita añadir funciones y corregir errores con cambios más acotados; sin cambio visual directo. |
| Ads `+page.svelte` | ✅ Primer bloque listo | 1,537 | Campañas, resultados, CAPI, sitios y fuentes; estados y efectos locales a cada sección. | Separar tracking/fuentes junto con sus loaders. | Facilita añadir funciones y corregir errores con cambios más acotados; sin cambio visual directo. |
| `ai/processor.ts` | ✅ Primer bloque listo | 1,390 | Carga/contexto, media, decisión, envío protegido y persistencia; orquestador legible. | Extraer media/contexto, conservando lease y orden de guardrails. | Facilita añadir funciones y corregir errores con cambios más acotados; sin cambio visual directo. |
| `pg/content-ads.ts` | ✅ Primer bloque listo | 1,283 | Repositorios de contenido, campañas, conversiones, tracking y fuentes. | Separar consultas de lectura por vista y luego mutaciones. | Facilita añadir funciones y corregir errores con cambios más acotados; sin cambio visual directo. |
| Inbox `+page.svelte` | ✅ Primer bloque listo | 1,050 | Ya usa subcomponentes; separar coordinación del hilo, optimismo y sincronización del resto. | Modelo de hilo seleccionado y carga de historial/contexto. | Facilita añadir funciones y corregir errores con cambios más acotados; sin cambio visual directo. |
| `memory.ts` / `seed.ts` | ✅ Primer bloque listo | 3,376 / 2,242 | Backend de pruebas y fixtures por dominio. | Separar fixtures cuando cambie la cobertura de un dominio; no borrarlos por su tamaño. | Facilita añadir funciones y corregir errores con cambios más acotados; sin cambio visual directo. |

Cada extracción debe conservar contratos públicos y aislamiento de proveedores, tener un diff pequeño y reducir las razones de cambio del archivo original. Evitar un refactor transversal antes de medir cargas y corregir las diferencias de contrato.

## Limpieza de base de datos y código

### Qué se puede concluir ahora

- No apareció una tabla pública ausente de las migraciones ni una columna de la API ausente de los tipos generados. No hay una tabla completa aprobada para borrado.
- `ai_credit_purchases` no tiene consultas directas `.from(...)` en el servidor, pero la usa `credit_ai_bonus_replies_rpc`. **Se conserva:** protege la idempotencia de compras.
- `private.consume_ai_reply` es candidata a revisar: la app utiliza `consume_ai_quota_rpc` y no se encontró referencia en el código de aplicación. Su eliminación necesita verificar dependencias SQL, consumidores externos y la definición final desplegada.
- `public.rls_auto_enable` aparece en la metadata; la migración `20261123171800` ya trata sus permisos. No se debe confundir con una función de producto sin uso ni llamarla desde la app.
- `stripe_ai_overage_item_id` y otras reservas del diseño no justifican borrado por ausencia de UI: necesitan una decisión de roadmap y revisión de consumidores.
- Se conservan ledgers de uso, deduplicación de webhooks, compras y conversiones. Son datos operativos con funciones distintas. Definir retención/archivo con las ventanas de replay y soporte antes de purgar.
- Revisar sesiones OAuth vencidas y payloads cifrados, documentos/medios desvinculados y archivos de storage huérfanos. Una eliminación requiere referencias verificadas, período de gracia, ejecución repetible y reporte previo; los buckets privados siguen privados.
- Las migraciones aplicadas son historia reproducible: agregar migraciones correctivas en vez de borrar/reordenar archivos antiguos para «limpiar».

### Candidatos de limpieza del código

- Las páginas `/dashboard` y `/assistant` redirigen a Inbox/configuración IA. Revisar sus componentes inaccesibles para retirarlos o reubicarlos; conservar las rutas de compatibilidad y sus redirects mientras existan enlaces antiguos.
- Retirar imports/exports sin consumidores y utilidades realmente repetidas después de trazar sus usos en runtime y pruebas. Un adaptador mock o fixture usado por Vitest no es código muerto.
- Actualizar documentos que siguen describiendo subida de medios por Zernio: el código actual utiliza storage privado de Supabase. Alinear runbook, QA y contratos con la implementación elegida.
- Separar casos solo de demo de funcionalidades prometidas en producción. Los stubs deben ser explícitos; R02 es el primer candidato.
- Mantener los assets del producto y el sistema visual de Sketch. La ausencia de una referencia textual no demuestra que una imagen sea inútil: puede venir de CSS, contenido persistido o URLs públicas existentes.

### Evidencia SQL todavía necesaria

OpenAPI no expone el catálogo completo ni estadísticas de consultas. No se midieron planes de ejecución, índices duplicados/sin uso, tamaños reales de tablas/buckets ni historial de migraciones aplicado. Está preparado [optimization-catalog-audit.sql](/Users/turom1/Developer/okeo/docs/optimization-catalog-audit.sql), exclusivamente de lectura, para una conexión SQL autorizada.

Antes de proponer un índice: fijar la consulta objetivo, capturar `EXPLAIN (ANALYZE, BUFFERS)` con datos representativos y comparar. Un índice con pocas lecturas tras un reset puede seguir siendo esencial para una FK, unicidad o una tarea poco frecuente. Antes de un `DROP`: dependencias, consumidor de app/proveedor, respaldo y migración con recuperación comprobada.

## Recorridos de usuario

Unidad: **pasos funcionales**, excluyendo tecleo de campos y navegación interna del proveedor. Los conteos parten del estado indicado; una selección puede implicar más de un clic físico. Son recorridos estructurales del código y deben validarse con usuarios en escritorio/móvil.

| Acción y punto de partida | Recorrido actual | Pasos observables | Oportunidad |
| --- | --- | --- | --- |
| Responder desde Inbox con otro hilo abierto | Seleccionar conversación → enviar respuesta | 2; 1 si ya está seleccionada | Conservarlo. Mostrar estado pendiente/fallo y pausa humana sin pantallas extra. |
| Usar Copilot con hilo abierto | Pedir borrador → revisar/editar → enviar | 3 fases; la revisión puede no requerir un clic | Mantener revisión humana; no autoenviar para ahorrar pasos. |
| Crear oportunidad desde una conversación con panel visible | Abrir «Crear oportunidad» → completar y guardar | 2 acciones de control más campos | Contacto, conversación y origen ya se precargan. Evitar volver a pedirlos; enlazar directamente el resultado. |
| Cambiar etapa desde Pipeline | Abrir tarjeta → seleccionar etapa | 2 decisiones; drag-and-drop permite 1 movimiento | Al ganar, la tarjeta sale del tablero. Añadir confirmación del importe real y acceso al resultado; no optimizar eliminando esa confirmación. |
| Conectar un canal desde Inbox sin enlace contextual | Menú → Ajustes → Canales → conectar plataforma → proveedor/selección → regreso | 4 pasos internos antes del proveedor, más pasos externos variables | Enlaces directos desde guía/recovery a Canales y plataforma. Medir reconexión por separado. |
| Añadir FAQ desde Inbox | Menú → Asistente IA → añadir conocimiento → guardar FAQ | 4 acciones más contenido | Entrada contextual desde corrección de respuesta ya existe; conservar origen y evitar navegar por ajustes generales. |
| Crear publicación desde Inbox | Content → crear publicación → guardar/programar | 3 acciones más campos/media | Canal y fecha precargados cuando se inicia desde calendario; abrir media a demanda. |
| Lanzar anuncio desde publicación abierta | Crear anuncio → revisar campaña → publicar | 3 acciones más campos/proveedor | Conservar post y canal; cargar cuentas publicitarias al entrar al wizard, no antes. |
| Comprar créditos desde Inbox | Menú → Ajustes → Plan → comprar → Checkout → retorno | 4 acciones internas y un tramo externo | CTA desde límite abre Plan directamente; distinguir pago recibido de saldo acreditado. |
| Nueva cuenta a primer canal conectado | Magic link/Google → cinco pasos de onboarding → Checkout → conexión del canal | 5 pantallas propias más autenticación, pago y OAuth externos | Diseñar y probar la ruta demo/primer valor. La cantidad total varía por proveedor y estado de cuenta; no hay un total de clics verificado. |

Fuentes: [shell](/Users/turom1/Developer/okeo/src/lib/components/shared/WorkspaceShell.svelte), [composer](/Users/turom1/Developer/okeo/src/lib/components/crm/InboxComposer.svelte), [crear oportunidad](/Users/turom1/Developer/okeo/src/lib/components/crm/InboxCreateDealModal.svelte), [Pipeline](</Users/turom1/Developer/okeo/src/routes/(app)/[orgSlug]/crm/pipeline/+page.svelte>), [onboarding](</Users/turom1/Developer/okeo/src/routes/(app)/onboarding/+page.svelte>), [wizard Ads](/Users/turom1/Developer/okeo/src/lib/components/ads/AdCampaignWizard.svelte).

En móvil, abrir el contexto del contacto puede añadir un paso y la vuelta de OAuth/Checkout puede cambiar la pantalla activa. Registrar esos casos durante el walkthrough, junto con estados vacíos, teclado y permisos de viewer/agent/admin. Menos pasos no compensa perder el origen o mostrar una acción sin permiso.

## Línea base y criterios de éxito

### Mediciones iniciales (commit `430062c`)

| Medición | Resultado | Límite |
| --- | --- | --- |
| Tipos y chequeo Svelte | 0 errores, 0 warnings | No valida integraciones reales |
| Suite de pruebas | 212/212; 33 archivos | Principalmente unidades y backend de memoria/mocks |
| Build | Aprobado | No es una medición de UX |
| Upload Worker | 5,697.06 KiB; gzip 903.94 KiB | Métrica reportada por Wrangler, no tamaño del JS descargado por una pantalla |
| Startup Worker | 12 ms | Reportado por Cloudflare en ese deploy, no p95 de peticiones |
| Metadata live | 34 tablas, 7 RPCs visibles, columnas alineadas por nombre | No valida RLS ni estadísticas/planes |
| Inbox / snapshot / Content / Ads | 14 / 18 / 5 / 10 lecturas estructurales de dominio | Excluyen auth/layout y operaciones internas de RPC; no equivalen a latencia observada |

### Instrumentación propuesta para el siguiente bloque

Por acción y vista: número de requests internos/externos, consultas DB, filas/bytes devueltos, cache hit/miss, duración por fase, errores y reintentos. Medir carga fría y navegación caliente con volúmenes pequeños y representativos, conservando el `requestId` actual y sin registrar cuerpos de mensajes o secretos.

Comparar p50/p95 y bytes con el mismo escenario antes/después. Separar debounce intencional, esperas de OAuth/Checkout y tiempo humano de la latencia evitable. Primero fijar la línea base; no prometer un porcentaje de mejora sin medir.

## Orden recomendado de ejecución

1. **Contratos y veracidad:** resolver R01/R02 y establecer mediciones por endpoint; pruebas de paridad bootstrap/vista y persistencia real de acciones críticas.
2. **Cargas mínimas:** D01/D02/D04 y E01. Reducir llamadas/datos antes de cachear más. Cambios acotados por pantalla/caso de uso.
3. **Actualización y agregación:** D03/D09/D10/D11. Métricas correctas por período, actualización de hilo enfocada y warmup basado en necesidad.
4. **Extracciones DRY:** separar módulos al tocar cada caso de uso; compartir políticas, validaciones y transformaciones, mantener contratos y adaptadores.
5. **Sync y costes:** D08, E02–E05. Evitar escrituras/embeddings repetidos, medir reintentos y resultados parciales.
6. **Limpieza comprobada:** catálogo SQL, referencias y retención; migraciones pequeñas y limpieza de código/assets con evidencia de desuso.

Cada bloque termina con pruebas de comportamiento/tenant/rol, comparación de llamadas y payloads, build, commit revisable y una verificación del recorrido afectado. La fase de assessment no elimina datos ni implementa automáticamente todas estas oportunidades.


## Ejecución 1 — E01: cuentas publicitarias bajo demanda

**Cambio visible:** Campañas y Resultados ya no esperan al descubrimiento externo de cuentas publicitarias. Al abrir el creador, el selector muestra “Cargando cuentas publicitarias…”. Si la consulta falla o no encuentra cuentas, ofrece Reintentar y Revisar canales. El resto del formulario sigue disponible y la revisión para lanzar requiere una cuenta cargada y válida.

**Comparación estructural:** antes, cada carga de Ads iniciaba una consulta `listAdAccounts` por canal publicitario activo y real, aunque no se creara una campaña. Ahora esas cargas hacen **cero** llamadas de descubrimiento. Mostrar el selector del creador hace una petición interna autorizada y una consulta por canal elegible. Reintentar vuelve a consultar; cerrar el selector cancela la espera del navegador e ignora respuestas tardías, sin prometer cancelar una petición ya iniciada en el proveedor. Se mantienen la deduplicación de cuentas y los resultados útiles ante fallos parciales.

**Legibilidad y DRY:** la consulta vive en `server/ads/accounts.ts`, con el mismo filtro de canales que la sincronización. El estado, carga y reintento del selector viven en `AdAccountSelect.svelte`; se retiró esa responsabilidad del wizard y del loader de página. La acción reutiliza los helpers existentes de membresía y validación de organización.

**Alcance:** no cambia tablas ni datos. Este bloque evita llamadas externas innecesarias; D04 (reducir las diez lecturas de dominio del loader Ads) sigue pendiente. La mejora exacta de latencia p50/p95 requiere medición en una sesión autenticada con canales reales.

**Validación:** `npm run check` aprobado sin errores ni advertencias; 224 pruebas aprobadas en 34 archivos, incluidas 12 nuevas de este bloque; build de producción aprobado. Las pruebas cubren los loaders de Campañas/Resultados sin descubrimiento, el acceso mínimo `agent`, IDs de organización inválidos, sesión/membresía, modo no live, canales elegibles, deduplicación y fallos parciales/totales. No se ejecutó una campaña publicitaria real ni una sesión autenticada de UI para esta validación.

## Ejecución 2 — D04a: separar datos exclusivos de Resultados

**Qué cambia para el usuario:** al consultar Campañas se evita descargar sitios de tracking, fuentes de ventas y el registro de conversiones. La expectativa es una carga con menos trabajo y datos; las pantallas y acciones conservan sus pasos. Al entrar en Resultados esos datos se consultan y muestran como antes. No se afirma una mejora de tiempo en milisegundos sin medir una sesión real.

**Antes/después comprobable:** las lecturas de dominio de Campañas bajan de **10 a 7** (3 menos, 30 % de ese conjunto de consultas; no 30 % de latencia). Resultados conserva 10. Los conteos excluyen autenticación/layout. Se preservan el listado, publicaciones de origen, conversaciones, contactos, oportunidades, etapas y destinos CAPI que usan los indicadores, el creador y el detalle. El descubrimiento externo de cuentas sigue bajo demanda (E01).

**DRY y legibilidad:** las lecturas de vista se extrajeron de `pg/content-ads.ts` a `pg/ads-views.ts`, conservando los mappers y helpers existentes. `AdsPageTab` comparte el contrato de pestañas. El repositorio de memoria reproduce la misma selección y el comportamiento por defecto mantiene la carga completa para consumidores como el análisis de Ads.

**Estado:** D04a listo; D04 parcial. Queda pendiente separar el detalle y las actualizaciones de métricas/configuración en Resultados. Este bloque no modifica el esquema ni elimina datos.

**Validación:** `npm run check` aprobado sin errores ni advertencias; **234 pruebas aprobadas en 35 archivos**; build de producción aprobado. Este bloque añade diez casos de prueba: conteo de requests mediante el cliente PostgREST real con transporte simulado, selección de tablas por pestaña, conservación de datos compartidos/límites, filtro de organización en cada lectura, contrato por defecto y paridad de memoria, transmisión de la pestaña por el repositorio/loader y denegación de acceso. No se consultaron filas reales de clientes ni se midió latencia de una sesión autenticada de UI.

## Checkpoint histórico anterior a Supabase MCP

El trabajo actual se guarda en la rama `codex/optimization-phase`. **Este bloque todavía no está desplegado**; producción permanece en `a99a541`. Las marcas «Listo (local)» significan implementación y validación local, pendientes de la publicación conjunta y revisión del recorrido. Este texto describe el checkpoint histórico; las migraciones posteriores se detallan en la continuación.

- D02: contexto de generación de 2 lecturas base; Nook/Reach añaden eventos vigentes y preguntas recientes (4). Comentarios/reviews se buscan por ID y organización, sin cargar páginas completas.
- D06: reutiliza conversación validada y nombre de la sesión para persistir la respuesta; conserva la pausa confirmada antes de enviar.
- D08: evita escrituras de posts/campañas sin cambios relevantes; comprueba errores de lecturas y escrituras. El conteo sincronizado refleja filas modificadas.
- D09/R01: se retiró el warmup automático completo; bootstrap selectivo y navegación comparten constructor de datos. Se conserva el preload por hover ya existente.
- R02: solicitud de acceso deshabilitada explícitamente en UI y rechazada en producción, con instrucción de pedir al administrador el cambio real de rol. El backend de prueba mantiene su simulación.
- R03: capacidades orgánicas/Ads y detección de cuentas demo se comparten entre servidor y selectores, conservando sus contextos distintos.
- En validación ampliada: ROI visible bajo demanda y paginación del período; revisión de caché tras mutaciones; reutilización del cliente admin sin sesión; caché de vectores por tenant; concurrencia de embeddings; trazas por fase; extracciones de contexto, transporte y repositorio de conocimiento.

**Continuación:** ver [optimization-resume.md](/Users/turom1/Developer/okeo/docs/optimization-resume.md). La auditoría SQL y la agregación en base de datos esperan acceso al MCP; el usuario está configurándolo y autorizó continuar con el código mientras tanto.

Validación del checkpoint: tipos/Svelte/Worker sin errores ni advertencias; 251 pruebas aprobadas en 38 archivos; build de producción aprobado. Sin deployment de este bloque.

## Continuación con Supabase MCP — implementación validada

Acceso confirmado el 3 de diciembre de 2026 al proyecto configurado. Esta sección sustituye las limitaciones de acceso del checkpoint histórico. La auditoría SQL, la validación automatizada y la publicación están completadas.

- **Inbox (D01/D10):** lista de 50 elementos por sección, búsqueda en servidor antes de paginar, contexto por hilo, notas/deals por páginas de 50 y conservación de la oportunidad activa. Historial reciente de 40 mensajes y recuperación hacia adelante por cursor, incluso >100 mensajes durante una desconexión. Los contadores globales sí consultan sus tablas; no se descargan los cuerpos de otros streams. Realtime refresca mensajes/contexto afectados, con catch-up y fallback visible/online.
- **ROI (D03):** una RPC agrega el histórico y el consumo del período vigente sin truncar a 1,000 filas. El panel carga al acercarse al viewport, distingue histórico/período y permite actualizar. La RPC conserva RLS y requiere membresía.
- **Ads (D04):** la vista final usa una RPC de agregados y un conteo CAPI dentro de la misma consulta; el detalle de campaña carga por ID y tenant y la configuración de Resultados tiene carga propia. Refrescar métricas no vuelve a consultar sitios/fuentes/destinos. Los editores CAPI, tracking, ventas y registro se separaron en componentes.
- **Content (D05/D07):** calendario consulta las fechas de su ventana (mes de 42 días o semana de 7) en la zona del workspace y pagina internamente para superar el límite PostgREST. Borradores y medios tienen selectores propios; no cargan CRM. Medios conserva referencias antiguas de publicaciones mediante una proyección de solo ID, título y URLs. Un enlace directo por postId sigue recuperando una publicación fuera del rango.
- **Sincronización (D08/E04):** cambios idénticos no reescriben filas. Lease distribuido por organización, heartbeat y verificación antes de persistir; cron respeta frescura de 10 minutos y el botón explícito puede refrescar. Concurrencia externa máxima 3 por workspace. Un fallo parcial no marca el workspace como fresco.
- **Conocimiento (E03/R05):** política única de embeddings, concurrencia 3 y máximo 12 vectores; título sin cambios de contenido no reindexa. Reemplazo de chunks y publicación de estado ready en una transacción; falla sin borrar el índice anterior y rechaza ediciones obsoletas. Los errores se muestran como tales. El coste de preparación se registra aunque falle la publicación.
- **Consistencia (R04/R06/R07):** helpers de tenant/formulario en acciones de Content; precios y límites derivados de constantes en fallbacks y mensajes de activación. Contratos de memoria conservados para pruebas; se normalizó la atribución ROI por ID y los agentes sin ledger tienen consumo cero explícito.
- **Refactor inicial:** transporte/embeddings/PDF, contexto de repositorio, selectores por vista, contexto/media del processor, proveedor Zernio por dominio, repositorios PG de Content/Ads, coordinación del hilo y fixtures de Content/comunidad separados. «Primer bloque listo» no promete que todo archivo grande del repositorio se haya dividido: conserva el alcance seguro de la columna Primer bloque.
- **E05:** fases async instrumentadas, más tiempo desde encolado, debounce intencional de 4 s y demora adicional. Sin contenido de conversaciones ni prompts en estas trazas.

Verificación intermedia: 273 pruebas en 44 archivos y tipos/Svelte/Worker sin errores ni advertencias; build Cloudflare aprobado antes de las últimas extracciones, que se volverán a validar antes de publicar. Pruebas SQL locales desechables: >1,000 filas de ROI, búsqueda/paginación y tenant, unicidad/índices, leases y reemplazo atómico de conocimiento. No se enviaron mensajes ni se ejecutaron campañas reales.

**D11/D07:** la revisión estable y las cachés con guardas contra respuestas tardías están implementadas. La evidencia de payloads y la revisión de invalidaciones se completaron en el cierre siguiente. No se afirma p50/p95 de UX con datos representativos sin una sesión autenticada; los conteos de consultas no equivalen a milisegundos.

## Cierre de implementación y evidencia

- **D07:** lectura REST real de Supabase al servidor, misma organización y datos actuales: **7 requests / 12,981 bytes → 1 request / 1,028 bytes**. No incluye headers, auth/layout, configuración consultada aparte ni payload HTML/JSON del navegador. El workspace del corte tiene cero campañas; la prueba valida el retiro de CRM innecesario, no representa una cuenta con muchas campañas. Comparación SQL equivalente: 13,717→1,028 bytes, con espacios/objeto contenedor distintos. No confundir ambas medidas. Archivo de medición sin IDs, cuerpos ni secretos.
- **D11:** caché máxima de 24 vistas y 64 contactos, además de 8 listas Inbox; sin fingerprint serializado duplicado. Comparación JSON estructural conserva la detección de cambios y evita invalidar por simple orden de claves. GET mantiene revisión; mutaciones renuevan revisión. Respuestas tardías no repueblan identidad limpiada ni se adjuntan a otro hilo. Realtime tiene filtro tenant, catch-up, límite de 200 eventos por lote y espera máxima de un segundo; ante overflow recupera con lectura completa acotada.
- **Datos correctos:** ROI agregado supera 1,000 consumos y filtra período vigente; conteos Ads superan los topes anteriores de 150/200. Comentarios abiertos/resueltos, búsqueda por handle y reseñas respondidas/sin responder se filtran antes de paginar. La oportunidad activa se conserva aunque quede fuera de la primera página del contacto.
- **DRY / limpieza:** se retiraron los loaders amplios de Ads y Content cuando dejaron de tener consumidores de producción; Reach usa detalle por campaña. Se conservaron la API Inbox anterior para compatibilidad y los redirects `/dashboard` y `/assistant`. No había un componente Dashboard grande inaccesible: la página es solo un texto de redirección. Se alineó QA con Storage privado de Supabase y se retiraron imports sin uso de los módulos tocados.
- **Legibilidad:** cliente IA de 2,307 líneas → fachada de 19; agentes de 141–616 líneas más helpers. Ads de 1,537 → aproximadamente 520 líneas, con editores separados. Zernio separado en cuentas, mensajes, contenido, Ads, comunidad y atribución; contexto/media del processor fuera del orquestador. Contexto de repositorio y fixtures por dominio extraídos sin llevar memoria al runtime. Los tipos generados permanecen en un solo archivo.
- **Auditoría:** siete migraciones correctivas/aditivas probadas antes de aplicarlas; 34/34 tablas públicas con RLS, cuatro buckets privados y cero públicos. Se conserva la unicidad al quitar el duplicado. No se borraron filas de clientes, ledgers ni archivos. Los índices sin uso y sesiones vencidas se conservan hasta decidir retención; detalle y advisors en la auditoría SQL.

**Validación pendiente deliberada:** walkthrough de UI autenticada, latencia p50/p95 con datos representativos y entrega real de proveedores. La verificación automatizada y el healthcheck no sustituyen esos recorridos; no se enviaron mensajes ni se lanzaron campañas reales para medir.

Verificación final de implementación: **276 pruebas aprobadas en 46 archivos**; chequeo de tipos/Svelte/Worker sin errores ni advertencias en la verificación final. Siete bloques SQL aprobados en PostgreSQL local desechable, incluyendo permisos admin/viewer, aislamiento, rollback, paginación, períodos y leases. El build y los datos de publicación se registran al confirmar el despliegue.

## Publicación confirmada — 3 de diciembre de 2026

- Commit de código **`ec78bd8`**, integrado por fast-forward y respaldado en `origin/main` y `origin/codex/optimization-phase`.
- Cloudflare **`b34885ec-9d76-4307-b692-0850fe586496`**, tag `ec78bd8`, **100 % del tráfico**, creado a las **13:32:52 Ciudad de México**. Se conservaron variables del dashboard, dominios, tres crons y binding productor/consumidor de la cola.
- [Healthcheck](https://app.okeo.ai/api/health): **HTTP 200**, `ok=true`, nueve comprobaciones en true. [Landing](https://okeo.ai/): **HTTP 200**, título Okeo. Comprobación de las 13:33:35 Ciudad de México.
- 276 pruebas / 46 archivos, tipos/Svelte/Worker sin errores ni advertencias, build Cloudflare y siete bloques SQL aprobados. Las cinco vistas privadas nuevas devolvieron HTTP403 sin sesión. PostgreSQL temporal detenido tras las pruebas.

| Métrica reportada por Wrangler | Línea base 430062c | Publicación ec78bd8 |
| --- | ---: | ---: |
| Upload Worker | 5,697.06 KiB | 5,730.34 KiB |
| Upload gzip | 903.94 KiB | 916.17 KiB |
| Startup reportado | 12 ms | 16 ms |

Son mediciones de dos publicaciones, no una distribución p50/p95 ni tiempos del navegador. La reducción de consultas y bytes de Ads se mide aparte en el cierre de evidencia. Los pasos funcionales del usuario se conservaron; los nuevos controles son paginación, reintento y actualización explícita de ROI.

El commit posterior que registra esta confirmación modifica documentación, sin cambiar el código desplegado.

## Validación autenticada — avance posterior

Sesión existente comprobada en Safari y API autenticada HTTP200. El reintento recuperó la corrida completa: **330 muestras en once casos, 329 exitosas y un fallo en medios**. Los percentiles siguen provisionales por visibilidad mixta y volumen pequeño. El walkthrough continúa parcial: la sesión Owner del navegador integrado ya está activa; el error de hidratación se corrigió en el corte posterior. Persistencia QA, transiciones y latencia controlada siguen pendientes. Detalles y tabla de tiempos en [authenticated-validation.md](/Users/turom1/Developer/okeo/docs/authenticated-validation.md); evidencia sin datos de clientes en [authenticated-read-results.recovered.json](/Users/turom1/Developer/okeo/docs/authenticated-read-results.recovered.json). No hubo mutaciones ni nuevos despliegues.

| Validación posterior | Estado | Beneficio para el usuario / expectativa |
| --- | --- | --- |
| Recuperar corrida autenticada | ✅ | Se conservan once casos y se identifica un fallo de medios para investigar |
| p50/p95 controlado y volumen representativo | ⬜ | Distinguir latencia real de red/servidor de pausas del navegador |
| Walkthrough completo y persistencia QA | ⬜ | Confirmar navegación y guardado en la interfaz antes de cerrar la validación |

## Correcciones del walkthrough autenticado

| Hallazgo | Estado | Beneficio / cambio para el usuario |
| --- | --- | --- |
| Error 500 al hidratar vistas en el navegador integrado | ✅ Publicado y recorrido verificado | Identificadores compartidos `okeo:workspace/...` para abrir Inbox, Pipeline, Contactos, IA y Ajustes sin colisionar con el protocolo `app:` del navegador |
| Google oculto por la pantalla de acceso anticipado | ✅ Publicado; pruebas de autorización y HTML público verificados | Botón Google también disponible en beta; cuenta verificada contra la lista autorizada después del proveedor, incluido el callback OAuth |

La sesión del usuario quedó activa por enlace de correo. El error visual 500 se reprodujo después de renderizar Inbox; la consola señaló `depends()` y se contrastó en el mismo navegador: `app:view:...` arroja Invalid URL, `okeo:workspace/...` se interpreta correctamente. La consulta acotada de logs no recuperó una excepción de servidor para esa recarga. No se trata el error visual como evidencia de un HTTP500 del Worker.

Corrección publicada en `5590b03`, Cloudflare `1a170082-d988-4951-b77b-4c3749eb5d35` al 100 %, 17:24 Ciudad de México. 282 pruebas aprobadas, tipos/Svelte/Worker y build correctos. Health200/9checks, landing200 y login200. La sesión Owner del navegador integrado está activa; Inbox, Pipeline, búsqueda/ficha de Contactos, calendario mes/semana y cambio de periodo, IA y Ajustes cargan. Perfil abierto al cerrar este corte.

**Pendientes de aquel corte:** p50/p95 controlados, guardado QA y roles alternos. Las transiciones Content/Ads se verificaron tras la corrección de parpadeo documentada abajo. Medios e IA cargaron al abrir directamente; eso no demuestra que todas las transiciones estén resueltas. Detalle en `authenticated-validation.md`. La corrección de Google conserva la lista autorizada y se comprobó con pruebas positivas/negativas; no se ejecutó otro login real con Google.

## Parpadeo y pérdida de estado al actualizar vistas

| Hallazgo | Estado | Beneficio / cambio para el usuario |
| --- | --- | --- |
| Suscripciones Realtime dependían del objeto completo de la página en Ads, Content y Pipeline | ✅ Publicado y verificado | Una suscripción por workspace montado; actualizar datos no provoca otro ciclo de conexión/catch-up/lectura |
| Configuración de conversiones se vaciaba al renovarse los props del padre | ✅ Publicado y verificado | El panel y sus campos sin guardar permanecen montados mientras se actualizan métricas |
| Recarga de hilo reemplazaba historial y editor por «Cargando conversación…» | ✅ Publicado y verificado | El chat permanece visible durante una actualización; el indicador completo queda para abrir otra conversación |

Causa: cada nueva suscripción solicita catch-up inicial. El efecto dependía de `data`, por lo que una invalidación que reemplaza el objeto de la página recreaba la suscripción y disparaba otra invalidación. Se centralizó el ciclo de vida en `observeOrgRealtime`, con identidad primitiva derivada y configuración sin dependencias reactivas incidentales. AdsConnections separa el slug estable de los datos del padre. La recarga de Inbox conserva el payload de la misma identidad y reporta fallos de actualización sin desmontarlo; otro workspace limpia el payload aunque el ID de prueba sea igual.

Antes de corregir, en el navegador integrado sobre `5590b03`, una etiqueta QA sin guardar desapareció al volver a consultar el campo; no se guardó ninguna configuración. Pruebas nuevas ejercitan el runtime cliente de Svelte: catch-up + 30 reemplazos de datos mantienen una suscripción; cambio de workspace, acceso denegado y desmontaje limpian la anterior. Se verifica también conservación del hilo durante refresh/error y ausencia de reutilización entre workspaces. Publicación y comprobación posterior se registran al terminar.

Publicación: código `2877e63`, Cloudflare `abd3aa9b-3eea-417e-b227-108bae58d962` al 100 %, 3 de diciembre 17:51:51 Ciudad de México. 286 pruebas / 47 archivos, check sin errores ni advertencias y build aprobados.

**Comprobación posterior en producción:** el campo «Etiqueta (opcional)» conservó el texto QA entre observaciones tras la actualización; antes lo perdía. Se limpió el texto sin guardar. Navegación normal comprobada: Resultados→Content→Borradores→Medios→Ads→Resultados→Asistente IA, sin usar aperturas directas entre esas pantallas y sin errores nuevos de consola. La biblioteca mostró cinco medios en este corte. Las transiciones pendientes del checkpoint anterior quedan verificadas para esta sesión; no se extrapola a todos los roles/volúmenes. El comportamiento de Inbox durante refresh/error está cubierto por pruebas sin enviar mensajes a clientes.

Health200 con nueve checks en true y landing200, verificados a las 17:52:49 Ciudad de México. Sin cambios en BD, permisos o proveedores en esta corrección. Continúan pendientes p50/p95 controlado y el resto de validaciones QA indicadas en `authenticated-validation.md`.

## Cambio inmediato entre conversaciones

| Cambio | Estado | Beneficio / cambio para el usuario |
| --- | --- | --- |
| Caché local de hasta ocho hilos visitados, frescura de 15 s y revalidación de entradas antiguas | ✅ Publicado y comprobado | Volver a un chat muestra el historial de inmediato; no repite la misma lectura reciente |
| Precarga por intención: mouse/teclado con espera de 120 ms, máximo dos lecturas concurrentes | ✅ Publicado y comprobado | Anticipa el siguiente chat sin descargar todas las conversaciones; selección comparte la lectura en curso |
| Encabezado/editor visibles durante primera carga; carga/error limitados al historial | ✅ Publicado y comprobado | La interfaz del contacto ya no desaparece al cambiar de conversación |
| Selección local independiente de la URL anterior y lecturas fuera del seguimiento reactivo incidental | ✅ Publicado y comprobado | Evita volver brevemente al chat anterior o releer por cambiar el propio payload |
| Borradores de texto/notas por conversación y restauración de envío fallido en su chat original | ✅ Publicado y comprobado | Cambiar de contacto no arrastra el texto del anterior ni pierde el borrador al volver |

La memoria es de la instancia de Inbox, sin localStorage/IndexedDB para historiales o borradores. Cambiar usuario/workspace/rol limpia el estado; salir del Inbox aborta lecturas pendientes. Realtime marca entradas afectadas como antiguas sin borrar lo visible. Respuestas tardías no cambian el hilo seleccionado ni repueblan cachés limpiadas. La primera conversación sin datos puede esperar a la red; se conserva el encabezado y el editor durante esa espera. No se promete que todo chat nunca abierto tenga el historial descargado.

**Publicación y validación:** código `4308c83`, Cloudflare `195065e7-033a-44f1-8374-95179dee3b45` al 100 %, 3 de diciembre de 2026 a las 22:05:20 Ciudad de México. 294 pruebas / 48 archivos, check sin errores/advertencias y build aprobado. Pruebas nuevas: caché fresca sin otra lectura, caché antigua visible mientras refresca, refresh explícito, precarga compartida, respuesta tardía tras clear, límite de ocho entradas, invalidación por eventos y restauración de borradores sin mezclarlos.

**Recorrido real:** primera carga mostró nombre/editor mientras solo el historial indicaba «Cargando mensajes». Rebe→Fer: editor visible y borrador vacío para Fer. Fer→Rebe: historial sin indicador de carga y borrador QA de Rebe restaurado. Otra vuelta Rebe→Fer→Rebe mostró ambos historiales sin carga; se limpió el borrador QA y se cerró la pestaña temporal. Cero errores de consola. No se enviaron mensajes ni se guardaron notas. La prueba demuestra el flujo visible, no una distribución p50/p95.
