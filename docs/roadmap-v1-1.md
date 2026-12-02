# Roadmap Técnico y Diseño de Expansión — Okeo (v1.1 → v2+)

> **Contexto:** Documento técnico derivado del brainstorming de producto y validado contra la arquitectura actual de Okeo (`docs/design-document.md`, `AGENTS.md`, migraciones en `supabase/migrations/` y servicios en `src/lib/server/`).
> **Principios inamovibles (`AGENTS.md`):** SvelteKit 2 + Svelte 5 (Runes), Cloudflare Workers + Queues, Supabase con RLS (`private.user_org_ids()` + `InitPlan` + FKs compuestas), aislamiento estricto de proveedores (`src/lib/server/channels/`, `src/lib/server/ai/`, `src/lib/server/billing/`) y `thinkingBudget: 0` en `gemini-2.5-flash`.

---

## 1. Investigación Técnica — Hallazgos y Decisiones

| Área | Capacidad verificada | Costo / Modelo económico | Impacto arquitectónico y decisión en Okeo |
| :--- | :--- | :--- | :--- |
| **Zernio: Automatizaciones y Comment-to-DM** | API nativa `POST /v1/comment-automations` (y `/v1/automations`, `/v1/workflows`). Soporta Meta Private Reply DM en **Instagram** y **Facebook** (texto, botones, tarjetas/enlaces) + respuesta pública opcional. En TikTok, Threads, LinkedIn y YouTube soporta auto-respuesta pública. Reglas nativas: `contains`, `word`, `exact`, tolerancia a typos, exclusiones, **follower gating** y deduplicación integrada. | Primeras **2,000 ejecuciones (runs)/mes gratis** por cuenta; después **$2 USD por cada 1,000 runs** ($0.002/run). | Altamente rentable frente al plan de **$9 USD/canal/mes**. Encapsular en `ChannelProvider` (`src/lib/server/channels/`), incluir una cuota base por canal (ej. 500 triggers/canal/mes) y proteger margen con contador por período. |
| **Zernio: Etiquetado (`userTags`) y Colaboradores (`collaborators`)** | Soportado en `POST /v1/posts` dentro de `platforms[].platformSpecificData`: `userTags` (`username`, `x`/`y` `0.0–1.0` obligatorios en imágenes, ignorados en Reels/video, `mediaIndex` 0-based en carruseles) y `collaborators` (hasta 3 usernames públicos Business/Creator en Reels, feed y carruseles; no Stories). Estado consultable vía `GET /v1/accounts/{accountId}/instagram/media/{mediaId}/collaborators`. | Incluido en el costo base de publicación/cuenta conectada de Zernio. | **Restricción crítica:** `collaborators` requiere cuenta de Instagram conectada vía **Facebook Login** (`loginMethod: "facebook_login"`), no `instagram_login`. Documentar y validar este flag en `src/lib/server/channels/config.ts` y mostrar aviso claro en el composer al programar colaboradores. |
| **Zernio: Hub de UGC y Payouts de Creadores** | **Creator Campaigns API** (`POST /v1/creator-campaigns`, `.../activate`, `.../report` y webhooks `campaign_submission.received`, `campaign_payout.payable`, `campaign_participant.joined`). Soporta CPM/pago por vistas (con tope/presupuesto), pools proporcionales, retainers y comisiones Shopify/Ads. Lectura oficial de vistas en 7 redes (TikTok, IG, YT, FB, X, Threads, Pinterest), *authenticity & fraud scoring*, onboarding OAuth solo lectura, **payouts masivos vía Stripe Connect** y escalado directo a Meta Partnership Ads / TikTok Spark Ads. | Depende del volumen/uso sobre Zernio + comisiones de Stripe Connect. | **Decisión clave:** No construir infraestructura propia de tracking de vistas, antifraude ni escrow desde cero. Para el Hub UGC (v2+), usar Zernio Creator Campaigns como motor transaccional detrás de un adaptador en `src/lib/server/channels/` y enfocar Okeo en el directorio de creadores, matching y UX. |
| **Zernio: Conversions API (CAPI) unificado** | Endpoint único `POST /v1/events` (`zernio.conversions.sendEvents`) que distribuye eventos server-side (`Lead`, `Purchase`, etc.) simultáneamente a **Meta CAPI**, **Google Ads Offline Conversions**, **TikTok Offline Events API**, LinkedIn, etc. Aplica normalización E.164 y **hash SHA-256 automático** de PII (`email`, `phone`) más deduplicación por `eventId`. | Incluido en plataforma Zernio (sujeto a límites del plan). | Evita mantener 3+ integraciones separadas de CAPI en Cloudflare Workers. Todo el envío del **Ads Round-Trip** pasa por un método único en `ChannelProvider`. |
| **Stripe Connect Express en México (Afiliados y Payouts)** | Soporta onboarding hospedado (KYC), validación de **RFC** (13 chars Persona Física / 12 Persona Moral) y depósitos automáticos en MXN vía **SPEI** con **CLABE de 18 dígitos** (sin selección manual de banco). | Si la plataforma define sus propios precios/comisiones: **MXN $35 por cuenta activa mensual** (mes con payout) + **0.25% + MXN $12 por payout** (+ procesamiento estándar ~3.6% + MXN $3). | **Alerta de margen:** Para pagos pequeños en lanzamiento (ej. $3 USD por 3 referidos), el costo fijo (~$2.50 USD) absorbe casi toda la comisión. **Estrategia en 2 fases:** Fase 1 con links/códigos en Stripe Checkout + **umbral mínimo de retiro** (ej. $50 USD / $1,000 MXN) y pago mensual por lote; Fase 2 con Stripe Connect Express al escalar o en UGC. |
| **Higgsfield API (Generación creativa IA)** | API asíncrona en `https://api.higgsfield.ai` (`POST` -> `request_id` -> polling o webhook -> URL de video/imagen) para modelos de video e imagen. Concurrencia base baja (2 simultáneos), escalable según fondeo. | **Wallet prepagada en USD** (recarga mínima ~$5 USD), separada totalmente de las suscripciones web de creador. Cobro *pay-as-you-go* por segundo de video y por imagen. | **Regla de margen:** Nunca incluir generación de video dentro del plan de **$9 USD/canal/mes**. Modelarlo en v2+ como **add-on o paquetes de créditos creativos** prepagados con ledger independiente. |

---

## 2. Roadmap Técnico de Quick Wins (v1.1 Pre-Lanzamiento)

Objetivos de alto impacto y bajo riesgo diseñados para aprovechar las tablas, rutas y servicios que ya existen en Okeo sin bloquear el lanzamiento.

| ID | Quick Win | Archivos / Módulos afectados | Especificación técnica | Criterio de verificación |
| :--- | :--- | :--- | :--- | :--- |
| **QW-1** | **Mostrar solo redes conectadas en Calendario y Composer** | `src/lib/components/content/ContentComposer.svelte`<br>`src/lib/components/content/ContentCalendar.svelte`<br>`src/routes/(app)/[orgSlug]/content/+page.svelte` | 1. En `ContentComposer.svelte` (líneas 227–242), filtrar `CONTENT_PLATFORM_OPTIONS` contra `connectedSocialChannels` (excluyendo `whatsapp` para publicaciones orgánicas y preservando `editingPost.platform` si se edita un borrador legacy).<br>2. Añadir enlace/botón discreto *"Conectar más redes"* hacia `/${orgSlug}/settings?panel=canales` (o empty state guiado si no hay canales activos).<br>3. En `ContentCalendar.svelte` (líneas 418–427), recibir `connectedPlatforms` por prop para poblar `#cal-plat-filter` solo con redes conectadas (más `"Todos los canales"` y plataformas con posts históricos existentes). | Con 1 sola red conectada (ej. Instagram), ni el selector de filtro ni las pills del composer listan redes desconectadas, y el CTA redirige a Ajustes → Canales. `npm run check` sin errores. |
| **QW-2** | **IA consciente de etapa del funnel + Eventos activos** | Nueva migración `supabase/migrations/*_workspace_events_and_stage_outcomes.sql`<br>`src/lib/server/ai/processor.ts`<br>`src/lib/server/ai/client.ts`<br>`src/routes/(app)/[orgSlug]/ai/knowledge/` | Implementación detallada en la **Sección 3A**. Inyecta ciclo de vida del contacto (`new_lead`, `returning_lead`, `existing_customer`), etapa actual del deal y hasta 5 eventos vigentes (`ends_at >= now()`) en el prompt del sistema con `thinkingBudget: 0`. | Tests unitarios en `src/lib/server/ai/__tests__/` validando cambio de comportamiento para cliente ganado vs lead nuevo y exclusión automática de eventos vencidos. |
| **QW-3** | **Compra sencilla de créditos extra de IA (Top-Up Packs)** | Nueva migración (`bonus_ai_replies` + `ai_credit_purchases`)<br>`src/lib/server/billing/plans.ts`<br>`src/lib/server/billing/stripe.ts`<br>`src/routes/api/billing/` + `POST /api/webhooks/stripe`<br>`src/lib/components/settings/SettingsPlanPanel.svelte` | En lugar de activar Billing Meters complejos en v1.1, habilitar **paquetes prepagados one-time** (`mode: 'payment'`) en Stripe Checkout (ej. **+1,000 respuestas IA** por $5–$7 USD, >70% margen bruto).<br>1. Agregar `bonus_ai_replies int not null default 0` a `org_usage_periods` y sumar `included_ai_replies + bonus_ai_replies` en `private.consume_ai_reply` y `getUsageSummary()` (`plans.ts`).<br>2. Crear tabla `ai_credit_purchases` con `stripe_checkout_session_id text unique` para idempotencia.<br>3. Nuevo endpoint `POST /api/billing/ai-credits/checkout` (`admin+`, `organizationId` explícito) con `metadata: { kind: 'ai_credit_pack', organization_id, pack_replies }`.<br>4. En `POST /api/webhooks/stripe`, al recibir `checkout.session.completed` con `kind = 'ai_credit_pack'`, acreditar `bonus_ai_replies` atómicamente sobre el período vigente.<br>5. Botón *"Comprar +1,000 respuestas IA"* en `SettingsPlanPanel.svelte`. | Al simular/ejecutar el webhook `checkout.session.completed` dos veces (replay), el saldo de `bonus_ai_replies` aumenta una sola vez y `getUsageSummary` refleja la nueva capacidad disponible. |
| **QW-4** | **Perfil de usuario (Nombre y Avatar)** | `src/routes/(app)/[orgSlug]/settings/+page.svelte` (y `+page.server.ts`)<br>Nuevo componente `SettingsProfilePanel.svelte`<br>`src/lib/client/image-optimizer.ts` | La tabla `profiles` (`full_name`, `avatar_url`, `email`) ya existe en Supabase.<br>1. Añadir pestaña/panel *"Mi perfil"* en Ajustes.<br>2. FormAction `updateProfile` validada con Zod que actualiza únicamente el registro donde `id = auth.uid()`.<br>3. Subida de avatar optimizada en cliente (reutilizando `image-optimizer`) y almacenamiento bajo ruta aislada del usuario con Signed URL o bucket de avatares controlado. | El usuario actualiza nombre y foto, se reflejan en el sidebar/Inbox (`assigned_to`) y ningún usuario puede editar el perfil de otro. |
| **QW-5** | **Validación real de Ads (`/[orgSlug]/ads`)** | `src/lib/server/ads/sync.ts`<br>`src/routes/api/internal/ads/sync-metrics/`<br>`docs/manual-qa-checklist.md` | Conectar una cuenta real de Meta Ads en workspace de prueba, verificar `isLiveAdsChannel`, ejecutar `syncOrgAdCampaigns` y documentar métricas reales y errores de permisos Meta en `docs/manual-qa-checklist.md` antes de activar CAPI (Sección 3C). | Sincronización exitosa de al menos 1 campaña real en `ad_campaigns` con `is_demo = false` y registro verificado en QA checklist. |

---

## 3. Diseño Técnico Profundo (Deep-Dives)

### 3A. IA Consciente de Etapa del Funnel + Eventos Temporales Activos

#### Diagnóstico sobre el código actual
En `src/lib/server/ai/processor.ts` (`loadContext`, líneas 423–546), el procesador ya consulta `contacts`, `pipelines`, `pipeline_stages` y `deals` (`latestDeal`), pero **solo envía al LLM la lista de etapas disponibles**, sin informarle:
1. Si quien escribe ya es un cliente cerrado (`existing_customer`), un lead con conversación/deal previo (`returning_lead`) o un prospecto nuevo (`new_lead`).
2. Qué etapa exacta tiene su `latestDeal` actual y qué `tags` o `lead_summary` acumula.
3. Qué promociones, lanzamientos o **eventos temporales activos** están vigentes hoy en el negocio.

#### 1. Extensión de esquema SQL (Supabase + RLS estricta)

```sql
-- 1. Distinguir explícitamente etapas terminales ganadas vs perdidas
ALTER TABLE public.pipeline_stages
  ADD COLUMN IF NOT EXISTS terminal_outcome text
    CHECK (terminal_outcome IN ('won', 'lost'));

-- 2. Eventos temporales activos del workspace
CREATE TABLE public.workspace_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  title text NOT NULL,
  description text NOT NULL,
  location_or_url text,
  cta_instructions text,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at >= starts_at),
  UNIQUE (organization_id, id)
);

CREATE INDEX workspace_events_org_active_window_idx
  ON public.workspace_events (organization_id, is_active, ends_at, starts_at);

REVOKE ALL ON TABLE public.workspace_events FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.workspace_events TO authenticated;
GRANT ALL ON TABLE public.workspace_events TO service_role;

ALTER TABLE public.workspace_events ENABLE ROW LEVEL SECURITY;

CREATE POLICY workspace_events_select_member
  ON public.workspace_events FOR SELECT
  TO authenticated
  USING (organization_id IN (SELECT private.user_org_ids('viewer')));

CREATE POLICY workspace_events_insert_admin
  ON public.workspace_events FOR INSERT
  TO authenticated
  WITH CHECK (organization_id IN (SELECT private.user_org_ids('admin')));

CREATE POLICY workspace_events_update_admin
  ON public.workspace_events FOR UPDATE
  TO authenticated
  USING (organization_id IN (SELECT private.user_org_ids('admin')))
  WITH CHECK (organization_id IN (SELECT private.user_org_ids('admin')));

CREATE POLICY workspace_events_delete_admin
  ON public.workspace_events FOR DELETE
  TO authenticated
  USING (organization_id IN (SELECT private.user_org_ids('admin')));
```

#### 2. Ampliación de contexto e inyección en el Prompt (`processor.ts` + `client.ts`)

```mermaid
flowchart LR
    Msg["Mensaje entrante (Webhook -> CF Queue)"] --> Load["processor.ts: loadContext()"]
    Load --> ContactQ["contacts (tags, lead_score, lead_summary)"]
    Load --> DealQ["deals (latestDeal + check deal ganado previo)"]
    Load --> EventsQ["workspace_events (is_active=true AND ends_at >= now, max 5)"]
    Load --> RagQ["RAG Hibrido (fts + pgvector, top 5 chunks)"]

    ContactQ --> Lifecycle{"Derivar Lifecycle"}
    DealQ --> Lifecycle
    Lifecycle -->|"Deal ganado o tag cliente"| Cust["Modo Customer Service"]
    Lifecycle -->|"Deal abierto previo"| Ret["Modo Seguimiento"]
    Lifecycle -->|"Sin historial previo"| New["Modo Prospeccion y Calificacion"]

    Cust --> Prompt["client.ts: buildSystemInstruction()"]
    Ret --> Prompt
    New --> Prompt
    EventsQ --> Prompt
    RagQ --> Prompt
    Prompt --> Gemini["gemini-2.5-flash (thinkingBudget: 0)"]
```

- **En `src/lib/server/ai/processor.ts`:**
  - Ampliar el `select` de `contacts` a `'id, name, email, phone, tags, lead_score, lead_summary'`.
  - Consultar en paralelo:
    - Si existe algún `deal` previo del contacto cuya etapa tenga `terminal_outcome = 'won'` (o fallback por `slug IN ('won', 'ganado', 'cliente')`).
    - Los próximos **5 eventos vigentes** (`is_active = true AND ends_at >= now()`, ordenados por `starts_at ASC`).
  - Calcular `contactLifecycle`:
    - `'existing_customer'` si tiene deal ganado previo o el array `tags` incluye `'cliente'`.
    - `'returning_lead'` si tiene `latestDeal` abierto o `lead_score > 0`.
    - `'new_lead'` en caso contrario.
- **En `src/lib/server/ai/client.ts`:**
  - Extender `InboundAutoReplyInput` con `contactContext` (lifecycle, etapa actual, tags, `lead_summary`) y `activeEvents` (máximo 5).
  - Inyectar en `buildSystemInstruction`:
    - Bloque `[Contexto CRM del contacto]` con regla explícita por estado:
      - `existing_customer`: *"Ya es cliente actual. Prioriza soporte, post-venta y retención; no repitas pitch introductorio de venta. Si pide cambios de cuenta, reembolsos o facturación, marca `needs_human_handoff = true`."*
      - `returning_lead`: *"Ya interactuó antes. Retoma desde su resumen previo sin volver a pedir datos que ya compartió."*
      - `new_lead`: *"Es prospecto nuevo. Responde dudas con base en la KB y califica hacia la etapa correspondiente."*
    - Bloque `[Eventos vigentes del negocio]` formateado en la `timezone` de la organización (`title`, fechas, `location_or_url`, `description`, `cta_instructions`).
  - **Protección de margen (`AGENTS.md` §5):** El tope de 5 eventos cortos agrega ~300–500 tokens de input (~$0.00015 USD/respuesta en `gemini-2.5-flash`), manteniendo `thinkingBudget: 0` y sin romper el margen unitario.

---

### 3B. Flujos Automatizados Simples (*Comment-to-DM*)

#### Arquitectura sobre Zernio + Okeo (`ChannelProvider`)
Dado que Zernio ofrece `POST /v1/comment-automations` con *follower gating*, matching por palabras clave, respuesta pública + DM privado y deduplicación, Okeo no debe reescribir el motor de polling de comentarios de Meta, sino orquestarlo detrás de `ChannelProvider` (`src/lib/server/channels/provider.ts`) y reflejar cada ejecución en el CRM.

#### 1. Contrato en `ChannelProvider` (`src/lib/server/channels/provider.ts`)
Agregar métodos aislados (implementados únicamente en `zernio.ts` y `mock.ts`, cumpliendo `AGENTS.md` §4):
- `createCommentAutomation(input: CreateCommentAutomationInput): Promise<{ externalAutomationId: string }>`
- `updateCommentAutomation(externalAutomationId: string, patch: Partial<CreateCommentAutomationInput> & { active?: boolean }): Promise<void>`
- `deleteCommentAutomation(externalAutomationId: string): Promise<void>`
- `listCommentAutomations(externalAccountId: string): Promise<ExternalCommentAutomation[]>`

#### 2. Esquema SQL (`comment_automations` + `comment_automation_runs`)

```sql
CREATE TABLE public.comment_automations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  channel_id uuid NOT NULL,
  post_id uuid, -- NULL = aplica a cualquier publicacion del canal
  external_automation_id text,
  name text NOT NULL,
  trigger_keywords text[] NOT NULL DEFAULT '{}',
  match_mode text NOT NULL DEFAULT 'contains'
    CHECK (match_mode IN ('contains', 'word', 'exact')),
  require_follow boolean NOT NULL DEFAULT false,
  public_reply_text text,
  dm_body text NOT NULL,
  dm_attachment_url text,
  apply_tag text,
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'paused', 'error')),
  runs_count integer NOT NULL DEFAULT 0,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, id),
  FOREIGN KEY (organization_id, channel_id)
    REFERENCES public.connected_channels(organization_id, id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id, post_id)
    REFERENCES public.content_posts(organization_id, id) ON DELETE SET NULL (post_id)
);

CREATE INDEX comment_automations_org_status_idx
  ON public.comment_automations (organization_id, status, created_at DESC);

CREATE TABLE public.comment_automation_runs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  automation_id uuid NOT NULL,
  public_comment_id uuid,
  conversation_id uuid,
  external_event_id text,
  outcome text NOT NULL CHECK (outcome IN ('dm_sent', 'blocked_not_following', 'deduped', 'failed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (organization_id, automation_id)
    REFERENCES public.comment_automations(organization_id, id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id, public_comment_id)
    REFERENCES public.public_comments(organization_id, id) ON DELETE SET NULL,
  FOREIGN KEY (organization_id, conversation_id)
    REFERENCES public.conversations(organization_id, id) ON DELETE SET NULL
);

CREATE UNIQUE INDEX comment_automation_runs_org_ext_event_uidx
  ON public.comment_automation_runs (organization_id, external_event_id)
  WHERE external_event_id IS NOT NULL;
```
*(Aplicar RLS `TO authenticated` con `SELECT private.user_org_ids('viewer')` / `'admin'` y `InitPlan` en ambas tablas.)*

#### 3. Trazabilidad en el CRM y UX Minimalista
- **Enlace con Origin Chain existente:** `conversations` y `deals` ya tienen `source_comment_id`, `source_post_id` y `origin_type = 'comment'` desde `20261201000000_minipm_core_and_origin_chain.sql`. Al procesar el webhook de Zernio cuando se dispara la automatización:
  1. Registrar el run en `comment_automation_runs` (idempotente por `external_event_id`).
  2. Vincular `public_comments.dm_conversation_id` y `conversations.source_comment_id` + `source_post_id`.
  3. Añadir `apply_tag` a `contacts.tags` (útil para que **QW-2** sepa de qué dinámica viene el contacto).
- **UX sin constructores complejos de nodos:** Mostrar **3 plantillas prearmadas** (*"Entregar PDF / Receta"*, *"Enviar link de compra/cita"*, *"Dinámica / Giveaway con Follow obligatorio"*) + editor lineal de 3 tarjetas:
  1. **Cuándo:** Canal (IG/FB) + Post específico o Todos + Palabras clave (ej. `hamburguesa`).
  2. **Condición:** Switch simple *"Requiere seguir la cuenta para entregar el mensaje"* (cuando aplique).
  3. **Acción:** Respuesta pública opcional + Mensaje DM + PDF/URL + Etiqueta CRM.
- **Protección de costos:** Zernio cobra $2/1,000 runs tras los primeros 2,000 gratis globales. Incluir tope mensual por canal en Okeo (ej. 500 ejecuciones incluidas/canal/mes) y pausa automática o paquete extra si se excede.

---

### 3C. Ads Round-Trip / Conversion Feedback Loop (CAPI)

#### Por qué es el diferencial más fuerte de Okeo
Okeo ya posee la cadena de atribución en base de datos (`ad_campaigns`, `conversations.source_ad_id`, `deals.source_ad_id`), la calificación automática con Gemini y el Pipeline Kanban. Cerrar el ciclo enviando la señal de conversión **calificada por IA o por humano** de vuelta a Meta/TikTok/Google permite que los algoritmos optimicen por **leads calificados reales** y no solo por mensajes basura.

#### 1. Extensión de esquema SQL

```sql
-- 1. Mapear etapas del Pipeline a eventos de conversion (CAPI)
ALTER TABLE public.pipeline_stages
  ADD COLUMN IF NOT EXISTS capi_event_name text
    CHECK (capi_event_name IN ('Lead', 'QualifiedLead', 'Purchase', 'Disqualified'));

-- 2. Destinos CAPI configurados por workspace (Pixel ID / Conversion Action ID)
CREATE TABLE public.ad_capi_destinations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  channel_id uuid NOT NULL,
  platform text NOT NULL CHECK (platform IN ('metaads', 'tiktokads', 'googleads')),
  destination_id text NOT NULL,
  enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, platform, destination_id),
  FOREIGN KEY (organization_id, channel_id)
    REFERENCES public.connected_channels(organization_id, id) ON DELETE CASCADE
);

-- 3. Bitacora idempotente de eventos enviados (append-only)
CREATE TABLE public.ad_conversion_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  deal_id uuid NOT NULL,
  contact_id uuid NOT NULL,
  ad_campaign_id uuid,
  event_id text NOT NULL, -- ej. 'okeo_deal_<dealId>_<stageSlug>' para deduplicacion
  event_name text NOT NULL,
  value_cents bigint NOT NULL DEFAULT 0,
  currency text NOT NULL DEFAULT 'MXN',
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'sent', 'failed', 'skipped')),
  provider_response jsonb NOT NULL DEFAULT '{}'::jsonb,
  sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, event_id),
  FOREIGN KEY (organization_id, deal_id)
    REFERENCES public.deals(organization_id, id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id, contact_id)
    REFERENCES public.contacts(organization_id, id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id, ad_campaign_id)
    REFERENCES public.ad_campaigns(organization_id, id) ON DELETE SET NULL
);

CREATE INDEX ad_conversion_events_org_status_idx
  ON public.ad_conversion_events (organization_id, status, created_at DESC);
```
*(Aplicar RLS `TO authenticated` con `InitPlan` en `ad_capi_destinations` y `ad_conversion_events`.)*

#### 2. Flujo técnico del Round-Trip

```mermaid
sequenceDiagram
    participant Ad as Anuncio (Meta / TikTok / Google)
    participant WH as Webhook Zernio
    participant AI as AI Processor (Gemini)
    participant DB as Supabase (Deals + CAPI Log)
    participant Q as Cloudflare Queue
    participant Z as Zernio POST /v1/events

    Ad->>WH: Usuario entra a WA o IG DM desde anuncio
    WH->>DB: Guarda conversation + deal con source_ad_id
    AI->>DB: Califica lead y mueve deal a etapa con capi_event_name
    Note over DB: Si capi_event_name = Disqualified, NO enviar evento positivo
    DB->>DB: Insert ad_conversion_events (ON CONFLICT event_id DO NOTHING)
    DB->>Q: Encola job send_capi_event
    Q->>Z: ChannelProvider.sendConversionEvents (email, phone, value, eventId)
    Z->>Ad: Zernio normaliza E.164, aplica SHA-256 y envia a Meta/TikTok/Google
    Z-->>Q: 200 OK
    Q->>DB: Marca ad_conversion_events.status = sent
```

#### 3. Reglas clave de negocio y privacidad
- **Manejo de leads descalificados:** Los algoritmos publicitarios optimizan maximizando el evento de conversión que reciben. Por lo tanto, cuando un lead cae en etapa `Disqualified`, **no debe enviarse** como conversión estándar (`Lead`/`Purchase`); opcionalmente puede enviarse un evento separado `DisqualifiedLead` solo si se usa para audiencias negativas/exclusión, manteniendo limpia la señal principal de optimización.
- **Deduplicación estricta:** El formato determinista `okeo_deal_{dealId}_{stageSlug}` con `UNIQUE (organization_id, event_id)` garantiza que aunque la IA o un humano re-evalúen la misma etapa, el evento nunca se duplique en Meta/TikTok/Google.
- **Disparo manual + automático:** El mismo hook de envío corre tanto desde `processor.ts` (`saveQualification`) como desde la acción de drag-and-drop en `/[orgSlug]/pipeline` (ej. cuando un vendedor mueve un deal a `Ganado` con valor real en `value_cents` para enviar evento `Purchase` con ROAS exacto).

---

## 4. Hoja de Ruta Posterior (v1.2 → v2+)

| Horizonte | Iniciativa | Decisiones arquitectónicas ya cerradas |
| :--- | :--- | :--- |
| **v1.2 — Growth y Lanzamiento** | **Programa de Afiliados (MVP)** | Enlaces/códigos de referido con metadata en Stripe Checkout + dashboard de referidos en Okeo + umbral mínimo de retiro ($50 USD / $1,000 MXN) antes de activar Stripe Connect Express para proteger márgenes. |
| **v1.2 — Growth y Lanzamiento** | **Auto-programación Drag & Drop + Analíticas por módulo + Asistente IA** | Drag & drop en `ContentCalendar.svelte` conectado a endpoint de distribución sugerida (15/30 días); vistas analíticas separadas para Inbox, Contenido (`GET /v1/metrics/posts` + webhook `analytics.synced`), Ads y UGC; `/[orgSlug]/assistant` conectado a RPCs agregadas por `organization_id`. |
| **v1.5 — Diferenciación** | **Plugin de Citas / Agenda** | Módulo activable/desactivable por workspace. Lógica nativa de disponibilidad y **capacidad multi-slot por horario** (ej. 3–4 citas simultáneas) en PostgreSQL + sincronización bidireccional opcional con **Google Calendar** vía OAuth. |
| **v1.5 — Diferenciación** | **Permisos granulares + Panel de Agencias + Catálogo IG/Shopify** | Tabla `member_module_permissions` sobre `organization_members` (ej. rol `designer` limitado a `content` y `brand_kit`); vista agregada `/workspaces` para agencias; importación de productos de Shopify/IG hacia `knowledge_documents`. |
| **v2+ — Nuevas Verticales** | **Brand Kit + Generación Creativa (Higgsfield)** | Sección `brand_kit` (logos, colores, moodboard) en Ajustes + créditos creativos prepagados independientes del plan de $9/canal, consumiendo `api.higgsfield.ai` vía cola asíncrona y webhook. |
| **v2+ — Nuevas Verticales** | **Hub / Marketplace de UGC** | Construido sobre **Zernio Creator Campaigns API** (verificación de vistas en 7 redes, antifraude y payouts masivos vía Stripe Connect), aportando Okeo el directorio de creadores, filtros (ubicación, nicho, tamaño) y gestión de proyectos. |
