# Checklist de Pruebas Manuales E2E (Okeo + Zernio + IA + Stripe)

Guía práctica paso a paso para validar en vivo (`https://app.okeo.ai` y `https://okeo.ai`) que toda la plataforma, la API de Zernio, la cola de IA, Supabase Realtime y los crons funcionen punta a punta.

> [!TIP]
> **Antes de empezar (en otra terminal):** abre un stream de logs en tiempo real de Cloudflare Workers para ver los eventos JSON (`webhook.zernio.processed`, `cron.*`, errores, etc.):
> ```bash
> npx wrangler tail --format pretty
> ```

---

## 0. Chequeo rápido de infraestructura (2 min)

- [ ] **Landing y SEO:** Abre `https://okeo.ai` en navegador o incógnito. Verifica que cargue rápido, los assets (`Inter`, ilustraciones, favicon) se vean nítidos y no haya errores en consola.
- [ ] **Healthcheck en vivo:**
  ```bash
  curl -sS https://app.okeo.ai/api/health
  ```
  - **Esperado:** `"ok": true` y los 9 campos dentro de `checks` en `true` (`supabase`, `supabaseAdmin`, `zernio`, `zernioWebhook`, `gemini`, `stripe`, `stripeWebhook`, `email`, `internalCronSecret`).
- [ ] **Webhook de Zernio activo:** En **Zernio Dashboard → Webhooks**, confirma que `https://app.okeo.ai/api/webhooks/zernio` esté `Active` y al presionar **Test** devuelva **200 OK**.

---

## 1. Auth, Onboarding, Checklist Inicial y Slugs Canónicos

- [ ] **Registro / Login:**
  1. Entra a `https://app.okeo.ai/signup` (o **Continuar con Google** en `/login`).
  2. Registra una cuenta de prueba (ej. `tu+qa@dominio.com`).
  - **Esperado:** redirección a `/onboarding` sin errores de cookie ni dominio.
- [ ] **Creación de Workspace + Perfil en Zernio:**
  1. En `/onboarding`, crea un negocio (ej. `"Tacos Fer"`, industria `"Alimentos"`).
  - **Esperado:**
    - La URL final tiene formato `/{nombre}-{publicId6}/crm/inbox` (ej. `/tacos-fer-xxxxxx/crm/inbox`).
    - Se creó automáticamente un `zernio_profile_id` para ese workspace.
- [ ] **Checklist inicial en Inbox vacío:**
  1. En `/[orgSlug]/crm/inbox` (sin conversaciones aún), revisa el panel central.
  - **Esperado:** aparece **«Pon en marcha Tacos Fer»** con barra `0 de 4 completados`, CTA primario **«Conectar canal»**, y puedes ocultarlo/restaurarlo con **«Ocultar guía»** → **«Ver guía de inicio»**.
- [ ] **Slug canónico y cambio de nombre:**
  1. Ve a **Ajustes → General** (`/[orgSlug]/settings`), cambia el nombre a `"Taquería Fer Centro"` y guarda.
  - **Esperado:** el slug cambia manteniendo el mismo `public_id` de 6 caracteres. Si abres manualmente la URL anterior (`/tacos-fer-xxxxxx/crm/inbox`), redirige con `302` a la nueva URL canónica sin perder acceso.

---

## 2. Conexión OAuth de Canales Reales en Zernio

Ve a **Ajustes → Canales** (`/[orgSlug]/settings?panel=canales`) y conecta los canales que tengas disponibles para pruebas:

- [ ] **Instagram:**
  1. Haz clic en **Conectar** en la tarjeta de Instagram.
  2. Completa el flujo OAuth en Zernio/Meta.
  - **Esperado:** regresas a Ajustes con el canal en estado **Activo**, nombre de cuenta visible, y en el Checklist del Inbox el paso 1 pasa a **Listo** (`1 de 4`).
- [ ] **Facebook Messenger (Headless Page Selector):**
  1. Haz clic en **Conectar** en Facebook Messenger.
  2. Autoriza en Meta y regresa a `/[orgSlug]/settings/channels/connect/[sessionId]` mostrando el selector nativo de Páginas de Okeo.
  3. Elige la página deseada y confirma.
  - **Esperado:** la página queda vinculada como canal activo sin mostrar branding externo de Zernio.
- [ ] **WhatsApp:**
  1. Haz clic en **Conectar** en WhatsApp (`hosted signup`).
  2. Completa o vincula tu número de prueba.
  - **Esperado:** el canal queda activo y listo para recibir/enviar mensajes.
- [ ] **Google Business Profile:**
  1. Haz clic en **Conectar** en Google Business Profile.
  2. Autoriza la ficha de negocio con Google.
  - **Esperado:** canal activo en Ajustes → Canales (listo para sincronizar y responder reseñas).
- [ ] **Desconexión / Reconexión:**
  - Prueba desconectar un canal y volver a conectarlo: debe reutilizar/actualizar el estado limpio sin duplicar filas ni romper conversaciones previas.

---

## 3. Mensajería Bidireccional en Vivo, Adjuntos y Realtime

Con un canal conectado (WhatsApp, Instagram o Messenger) y una cuenta externa tuya (otro teléfono o cuenta personal):

- [ ] **Inbound DM → Webhook → Supabase Realtime:**
  1. Mantén abierto `/[orgSlug]/crm/inbox` en la computadora (no recargues la página).
  2. Desde tu teléfono/cuenta externa, envía un mensaje de texto: `"Hola, ¿tienen servicio hoy?"`.
  - **Esperado:**
    - En `wrangler tail` aparece `webhook.zernio.processed` con `"eventType":"message.received"` en menos de 1–2s.
    - La conversación y el contacto aparecen en el Inbox automáticamente vía Realtime sin recargar (`F5`).
- [ ] **Adjuntos entrantes y salientes:**
  1. Envía una **imagen** y/o **nota de voz** desde el teléfono externo hacia el canal conectado.
  - **Esperado:** llega al Inbox con vista previa/reproductor (servido vía Signed URL privada de `dm-media`).
  2. Desde el Inbox en Okeo, adjunta una imagen local pequeña (< 5 MB) y envíala con texto.
  - **Esperado:** llega al teléfono externo con el texto y la imagen.
- [ ] **Respuesta manual + Pausa automática de IA (`ai_paused = true`):**
  1. Responde manualmente desde el Inbox de Okeo.
  - **Esperado:** el mensaje llega al teléfono externo, y en la conversación el estado de IA cambia a **Pausada** (human takeover).
- [ ] **Eco saliente externo (`message.sent`):**
  1. Con la IA activa en una conversación, responde al cliente **directamente desde WhatsApp App / Instagram App / Meta Business Suite** (fuera de Okeo).
  - **Esperado:** Okeo recibe `message.sent`, registra el mensaje como saliente externo y marca `ai_paused = true` de inmediato para que la IA no hable encima del humano.

---

## 4. Asistente IA, Base de Conocimiento (RAG) y Debounce Queue

Ve a **Asistente** (`/[orgSlug]/ai`):

- [ ] **Base de conocimiento:**
  1. Agrega un documento/texto con datos específicos ficticios pero verificables (ej. `"Horario especial de prueba: martes de 10:00 a 14:30. Envío gratis arriba de $799 MXN."`).
  - **Esperado:** documento indexado y visible en la lista; el paso 2 del Checklist cambia a **Listo**.
- [ ] **Simulador de IA:**
  1. En el simulador, pregunta `"¿Cuál es su horario de prueba y cuánto cuesta el envío?"`.
  - **Esperado:** responde usando exactamente los datos del documento que acabas de subir.
- [ ] **Borrador en modo Copiloto:**
  1. Cambia el asistente a **Copiloto**, abre un chat en Inbox y presiona **Sugerir borrador**.
  - **Esperado:** redacta la respuesta en el composer sin enviarla hasta que tú des clic en Enviar.
- [ ] **Auto-respuesta con Debounce de 4 segundos (`okeo-ai-jobs`):**
  1. Cambia el asistente a **Automático**.
  2. En una conversación donde `ai_paused = false`, desde tu teléfono externo envía **2 mensajes seguidos en menos de 2 segundos** (ej. `"Hola"` y luego `"¿Cuál es su horario de prueba?"`).
  - **Esperado:**
    - Los mensajes se agrupan después de ~4 segundos en **una sola respuesta coherente** enviada por `okeo-ai-jobs` (revisa `wrangler tail` para ver la ejecución del consumer).
    - El contador de uso de IA en **Ajustes → Plan** incrementa en `1` respuesta consumida.

---

## 5. Comentarios Públicos, Comment-to-DM y Reseñas

Ve a **Inbox** y cambia la pestaña superior de **Mensajes** a **Comentarios** y **Reseñas**:

- [ ] **Comentarios en tiempo real + Sync manual:**
  1. Desde una cuenta externa, comenta una publicación de tu cuenta conectada de Instagram o Facebook (`"¿Tienen precio por mayor?"`).
  - **Esperado:** entra por webhook `comment.received` (o al presionar el botón **Sincronizar** en la vista de Comentarios).
- [ ] **Responder públicamente y pasar a DM privado:**
  1. Responde públicamente al comentario desde Okeo (`action="?/replyComment"`). Verifica que la respuesta aparezca en Instagram/Facebook.
  2. Haz clic en **Enviar DM desde comentario** (`action="?/sendCommentDm"`).
  - **Esperado:** al cliente le llega el DM privado en Instagram/Messenger, se crea la conversación en **Inbox → Mensajes** con el vínculo al post original y `ai_paused = true`.
  3. Marca el comentario como **Resuelto**.
- [ ] **Reseñas (Google Business / Facebook):**
  1. Cambia a la pestaña **Reseñas** y presiona **Sincronizar** (o publica una reseña nueva si tienes acceso a una cuenta de prueba).
  2. Envía una respuesta pública a una reseña desde Okeo.
  - **Esperado:** la respuesta se refleja en Google Business / Facebook y el estado cambia de *Sin responder* a *Respondida*.

---

## 6. Calendario de Contenido y Publicación Real en Zernio

Ve a **Contenido** (`/[orgSlug]/content`):

- [ ] **Subida de media y Borrador:**
  1. Crea una publicación nueva, sube una imagen (usa `/api/content/media-upload` → bucket privado `content-media` de Supabase; acceso autorizado y URL temporal al publicar) y guárdala como **Borrador**.
  - **Esperado:** la publicación aparece en *Sin programar*; el paso 3 del Checklist queda en **Listo**.
- [ ] **Programar publicación (`scheduled`):**
  1. Edita o crea una publicación programada para **+15 minutos en el futuro** en Instagram o Facebook.
  - **Esperado:** aparece en el día correspondiente del calendario con `external_post_id` asignado en Zernio.
- [ ] **Publicar ahora + Webhook + Realtime:**
  1. Crea un post de prueba y elige **Publicar ahora**.
  - **Esperado:**
    - Se publica en la red social real (verifica en Instagram/Facebook).
    - El webhook `post.published` actualiza el estado a **Publicado** en el calendario sin recargar la página (vía Realtime `content_posts`).
- [ ] **Sincronizar y Eliminar:**
  1. Crea un post o edítalo directamente en Zernio/red social o prueba el botón **Sincronizar** en Contenido.
  2. Elimina un borrador o post programado de prueba desde Okeo y verifica que desaparezca también en Zernio.

---

## 7. Meta Ads: Borradores, Lanzamiento, Sync y Cron

Ve a **Ads** (`/[orgSlug]/ads`):

- [ ] **Cuentas publicitarias reales (`listAdAccounts`):**
  1. Haz clic en **Crear campaña**.
  - **Esperado:** el selector **Cuenta publicitaria** carga tus Meta Ad Accounts reales desde Zernio (si no tienes permisos de Ads en esa cuenta de Meta, debe mostrar el mensaje claro sin romper la página).
- [ ] **Borrador local: Editar y Eliminar:**
  1. Crea una campaña y guárdala como **Borrador**.
  2. Entra al detalle del borrador y verifica que aparecen los botones **Editar / Lanzar** y **Eliminar borrador**.
  3. Edita el presupuesto con **Editar / Lanzar** y guarda; luego prueba **Eliminar borrador** en otro borrador de prueba.
  - **Esperado:** se actualiza o elimina limpiamente en Supabase y UI.
- [ ] **Lanzar, Pausar/Activar y Sincronizar (solo si tienes Ad Account con método de pago):**
  1. Lanza una campaña real vinculada a una publicación (`status = paused` o presupuesto mínimo y luego páusala enseguida para no gastar).
  2. Alterna entre **Pausar campaña** y **Activar campaña**, y luego presiona **Sincronizar**.
  - **Esperado:** Zernio actualiza el estado y trae métricas (`spend`, `impressions`, `clicks`, `lastSyncedAt`).
- [ ] **Prueba manual del Cron de Ads (`0 */6 * * *`) desde terminal:**
  1. Verifica que rechaza llamadas sin secreto (`401`):
     ```bash
     curl -i -X POST https://app.okeo.ai/api/internal/ads/sync-metrics
     ```
  2. Ejecútalo con tu secreto interno (sustituye `TU_QUEUE_INTERNAL_SECRET`):
     ```bash
     curl -sS -X POST https://app.okeo.ai/api/internal/ads/sync-metrics \
       -H "x-okeo-queue-secret: TU_QUEUE_INTERNAL_SECRET"
     ```
  - **Esperado:** HTTP `200`, `{"ok":true,"summary":{"skipped":false,...}}` y en `wrangler tail` aparece `"event":"cron.ads_metrics_sync.completed"`.

---

## 8. CRM (Pipeline, Contactos, Equipo) y Billing (Stripe)

- [ ] **Oportunidad con trazabilidad:** Desde una conversación o comentario en Inbox, crea una oportunidad en **Pipeline** (`/[orgSlug]/crm/pipeline`), muévela entre columnas (*drag & drop* o menú) y abre el **Contacto** (`/[orgSlug]/crm/contacts`). Verifica que conserve su canal/post/anuncio de origen.
- [ ] **Invitación de equipo (`Resend`):** En **Ajustes → Equipo**, invita un segundo correo como `agent`. Verifica recepción del email y aceptación en `/invite/[token]`.
- [ ] **Checkout Stripe (modo Test/Live según tus llaves):** En **Ajustes → Plan**, abre **Activar suscripción** o **Portal de facturación** para comprobar que Stripe Checkout / Billing Portal abre sin error.

---

## 9. Guía Rápida de Diagnóstico (si algo falla)

| Síntoma | Dónde revisar | Causa más probable |
| --- | --- | --- |
| Webhook de Zernio da `401` | `wrangler tail` (`webhook.zernio.invalid_signature`) | `ZERNIO_WEBHOOK_SECRET` no coincide byte a byte con el Secret en Zernio |
| Llega `message.received`, no responde IA | `ai_paused`, ventana 24h (`last_inbound_at`), cuota o `wrangler tail` | Ya hubo respuesta humana (`ai_paused = true`), pasaron >24h desde último inbound o `AI_JOBS` no está vinculado |
| Ads no lista Ad Accounts | Permisos de Meta Business / token Zernio | La cuenta de IG/FB conectada no tiene permisos `ads_management` o no está vinculada a un Ad Account en Meta |
| Error `429` al sincronizar mucho | Respuesta inline en UI | Límite de tasa temporal de Zernio (tier 0–2 cuentas: 60 req/min; 3+ cuentas: 600 req/min); esperar segundos indicados |
| Error `500` inesperado en pantalla | `wrangler tail` filtrando por el `errorId` mostrado en pantalla | Buscar el `requestId` exacto en los logs JSON para ver el stack/mensaje |

---

## 10. QW-5 y Deep Dive 3C — Ads en vivo + Conversiones CAPI (Round-Trip)

Ejecuta esta verificación en producción cuando tengas al menos una cuenta publicitaria real (Meta Ads / Google Ads / TikTok Ads) conectada vía Zernio y las migraciones hasta `20261202100000_ads_capi_roundtrip.sql` aplicadas:

- [ ] **Conectar cuenta publicitaria real (QW-5):**
  1. En **Ajustes → Canales**, conecta tu cuenta de **Meta Ads** (o **Google Ads** / **TikTok Ads**) con permisos `ads_management`.
  2. Entra a `/[orgSlug]/ads` y abre **Crear campaña**.
  - **Esperado:** el selector **Cuenta publicitaria** carga tus Ad Accounts reales desde Zernio (`listAdAccounts`).
- [ ] **Ciclo de vida real de campaña y sincronización (QW-5):**
  1. Guarda una campaña como **Borrador**, edítala, y opcionalmente lánzala en estado **Pausada** (para no gastar presupuesto real).
  2. Pulsa **Sincronizar** y valida también el cron `/api/internal/ads/sync-metrics`.
  - **Esperado:** la campaña aparece con `external_campaign_id` y métricas sincronizadas sin errores en `wrangler tail`.
- [ ] **Configurar destino CAPI y mapeo de etapas (Deep Dive 3C):**
  1. Entra a `/[orgSlug]/ads?tab=results#capi`.
  2. Registra un destino CAPI (ej. plataforma `metaads`, `externalAccountId` de tu canal conectado y `destinationId` = Pixel / Dataset ID real).
  3. Verifica el mapeo de etapas del pipeline: `Nuevo → Lead`, `Calificado → QualifiedLead`, `Ganado → Purchase`, `Perdido → Disqualified`.
  - **Esperado:** el destino queda listado como activo y las etapas guardan su `capi_event_name`.
- [ ] **Round-Trip de conversión e idempotencia:**
  1. Crea o selecciona un contacto de prueba con email o teléfono real (ej. `+52...` o correo de prueba) y una oportunidad en **Pipeline**.
  2. Mueve la oportunidad a **Calificado** (`QualifiedLead`) y luego a **Ganado** (`Purchase`).
  3. Vuelve a moverla atrás y otra vez a **Ganado**, y mueve otra oportunidad de prueba a **Perdido** (`Disqualified`).
  - **Esperado:**
    - En **Resultados → Registro reciente de conversiones** (y tabla `ad_conversion_events`) aparecen `QualifiedLead` y `Purchase` con estado `sent` (o `skipped` con razón explícita si falta PII o destino).
    - El segundo movimiento a **Ganado** NO genera un segundo registro gracias a `UNIQUE (organization_id, event_id)` (`okeo_<dealId>_<stageSlug>`).
    - El movimiento a **Perdido** (`Disqualified`) **nunca** se envía como conversión positiva a Zernio.
    - En Meta Events Manager → *Test Events* / *Overview*, verifica la llegada del evento con `event_id` deduplicado.
