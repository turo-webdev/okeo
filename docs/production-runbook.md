# Runbook de Producción — Okeo (Cloudflare Workers + Supabase + Zernio + Stripe)

Guía operativa para desplegar, verificar y operar **Okeo** en producción.

---

## 1. Secretos Requeridos en Cloudflare Workers

Configurar mediante `wrangler secret put <NOMBRE>`:

| Variable | Uso | Notas |
| --- | --- | --- |
| `SUPABASE_SERVICE_ROLE_KEY` | Webhooks, cron sweeps, Signed URLs, creación de workspaces | Solo servidor (`AGENTS.md §2`) |
| `ZERNIO_API_KEY` | SDK `@zernio/node` (`ChannelProvider`) | Solo dentro de `src/lib/server/channels/` |
| `ZERNIO_WEBHOOK_SECRET` | Verificación HMAC-SHA256 de `/api/webhooks/zernio` | Secreto personalizado definido al registrar el webhook en Zernio |
| `GEMINI_API_KEY` | Respuestas, calificación y embeddings con Gemini 2.5 Flash | Solo dentro de `src/lib/server/ai/` |
| `STRIPE_SECRET_KEY` | Checkout, Customer Portal y actualización de `quantity` | Solo dentro de `src/lib/server/billing/` |
| `STRIPE_WEBHOOK_SECRET` | Verificación de firma en `/api/webhooks/stripe` | Obtenido del endpoint registrado en Stripe |
| `STRIPE_CHANNEL_PRICE_ID` | Precio mensual de $9 USD por canal (`per_channel`) | Price ID de Stripe |
| `OAUTH_STATE_SECRET` | Firma de `state` OAuth y fallback interno de crons | Cadena aleatoria >= 32 bytes |
| `QUEUE_INTERNAL_SECRET` | Autenticación de Queue consumer y endpoints `/api/internal/*` | Recomendado distinto de `OAUTH_STATE_SECRET` |
| `RESEND_API_KEY` / `EMAIL_FROM` | Envío de invitaciones de equipo | Opcional si no se usan correos salientes |

Variables públicas ya declaradas en `wrangler.jsonc` (`vars`): `PUBLIC_APP_ORIGIN`, `PUBLIC_MARKETING_ORIGIN`, `PUBLIC_GOOGLE_CLIENT_ID`, y adicionalmente en Cloudflare Dashboard `PUBLIC_SUPABASE_URL` y `PUBLIC_SUPABASE_PUBLISHABLE_KEY`.

---

## 2. Configuración de Webhooks en Zernio

Registrar el endpoint en Zernio (`POST /v1/webhooks/settings` o Dashboard → Webhooks):

- **URL:** `https://app.okeo.ai/api/webhooks/zernio`
- **Secret:** el mismo valor guardado en `ZERNIO_WEBHOOK_SECRET`.
- **Eventos requeridos (17):**
  - Mensajería: `message.received`, `message.sent`, `message.delivered`, `message.read`, `message.played`, `message.failed`
  - Canales: `account.disconnected`
  - Contenido: `post.published`, `post.failed`, `post.partial`, `post.scheduled`, `post.cancelled`
  - Ads y Atribución: `campaign.status_changed`, `referral.received`
  - Comentarios y Reseñas: `comment.received`, `review.new`
  - Prueba: `webhook.test`

### Comportamiento y resiliencia ante fallos (contrato Zernio)
- **Firma criptográfica:** Zernio envía `X-Zernio-Signature` (o alias legado `X-Late-Signature`) como HMAC-SHA256 hex en minúsculas sobre el raw body. Okeo valida con Web Crypto en tiempo constante antes de parsear JSON.
- **SLA de respuesta:** Zernio espera HTTP `2xx` en **menos de 5 segundos** (`message.received` solo encola en Cloudflare Queues con `delaySeconds: 4`).
- **Reintentos e idempotencia:** Zernio reintenta hasta **7 veces durante ~51 horas**. Okeo reclama `eventId` en `zernio_webhook_events`, pero **libera el reclamo automáticamente si el handler lanza error (HTTP 500)** para permitir los reintentos legítimos sin falsa deduplicación.
- **Regla de auto-deshabilitación de Zernio:** si un endpoint no tiene entregas exitosas en 3 días y alcanza 20 fallos terminales consecutivos o 3 días continuos fallando, Zernio marca `isActive: false`. Tras corregir el incidente, reactivar enviando `isActive: true` y probar con `POST /v1/webhooks/test` (`webhook.test`).

---

## 3. Configuración de Colas y Crons en Cloudflare

Definidos en `wrangler.jsonc` y enrutados en `workers/entry.ts`:

- **Queue `okeo-ai-jobs`:** debounce de 4 s antes de invocar `/api/internal/ai/process-job`.
- **Cron `0 6 * * *`:** ejecuta `/api/internal/billing/lifecycle-sweep` (expiración de trials vencidos y desconexión en Zernio tras gracia).
- **Cron `0 */6 * * *`:** ejecuta `/api/internal/ads/sync-metrics` (actualiza estado y métricas de campañas activas/pausadas en Meta Ads desde Zernio).

---

## 4. Seguridad en Supabase (Security Advisor)

Antes de abrir tráfico público:
1. En **Supabase Dashboard → Authentication → Settings → Password Security**, habilitar **Leaked Password Protection** (única advertencia pendiente del Security Advisor).
2. Confirmar que Redirect URLs incluyan `https://app.okeo.ai/auth/callback`.

---

## 5. Verificación Post-Deploy

1. **Healthcheck de configuración:**
   ```bash
   curl -i https://app.okeo.ai/api/health
   ```
   Verificar HTTP `200`, `status: "ok"`, y todas las banderas esperadas en `checks: { ...: true }`, además de las cabeceras de seguridad (`X-Request-Id`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Strict-Transport-Security`, `X-Robots-Tag: noindex, nofollow`).
2. **Prueba de webhook Zernio:** disparar `POST /v1/webhooks/test` hacia `https://app.okeo.ai/api/webhooks/zernio` y confirmar `{"received":true,"ok":true,"type":"webhook.test"}`.
3. **Logs estructurados:** observar `webhook.zernio.*`, `webhook.stripe.*`, `cron.billing_lifecycle.*`, `cron.ads_metrics_sync.*` y `http.unhandled_error` en Cloudflare Workers Logs (correlacionados por `requestId` / `cf-ray`, sin secretos ni firmas expuestas).

## 6. Intervención humana y recuperación de mensajes

- Inbox persiste `ai_paused = true` antes de solicitar el envío manual o de una plantilla de WhatsApp. Si falla la pausa, devuelve `AI_PAUSE_FAILED` sin contactar al proveedor. Si falla el envío posterior, conserva la pausa para que el equipo pueda reintentar; no reactiva automáticamente a la IA.
- Si un webhook guardó el mensaje pero falló al encolarlo, libera el reclamo del evento y responde `500`. El reintento vuelve a encolar el mismo `messageId` y los adjuntos del evento, aunque el mensaje ya exista. El lease y `last_processed_inbound_message_id` del procesador descartan trabajos ya completados. Los eventos entregados con éxito siguen deduplicados.
- Estas correcciones no requieren migraciones. No cancelan una solicitud al proveedor que ya estuviera en vuelo antes de la intervención humana, ni sustituyen un outbox durable para recuperar trabajos tras agotar los reintentos externos.
- Regresión local sin llamadas a Gemini: `GEMINI_API_KEY='' npm test`. Las pruebas de `crm/__tests__/outbound.test.ts` y `channels/__tests__/webhook-recovery.test.ts` cubren pausa pendiente/fallida, fallo del proveedor, recuperación de adjuntos y replay completado.
