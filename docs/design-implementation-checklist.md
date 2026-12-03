# Okeo design and implementation checklist

Comparison of **Okeo — Producto.sketch**, saved December 2, 2026 at 12:43, with the local Okeo working tree reviewed December 3, 2026. The code baseline is commit `f1c9edf` plus the uncommitted changes present during review.

The core CRM, publishing, billing, and Ads conversion plumbing exist. Most remaining launch work concerns detailed workflows and alignment with the updated UI. The design also specifies substantial future modules that do not yet have application implementations.

| Category | Checklist items |
| --- | ---: |
| To implement or update | 61 |
| Implemented | 48 |
| In development, absent from design | 23 |

These are feature/workflow groups, not screen counts or a completion percentage. A feature can have an implemented foundation and a separate unfinished interaction; each is described separately below.

**How to read this checklist**

- **To implement or update:** unchecked items identify missing functionality, partial implementations, or a design/code decision. Version labels come from Sketch; future work is not automatically a launch requirement.
- **Implemented:** checked items have an application implementation supported by UI and relevant server/data code. This is a code comparison, not certification of live integrations or exact visual fidelity. Specific remaining differences appear in the first category.
- **In development, absent from design:** features found in the working tree without a corresponding drawn workflow in this product Sketch file. Checked means code is present; unchecked means only part of the capability is present. This category does not imply that every feature needs another screen.

Sketch contains **30 pages and 424 top-level groups**, including screen variants, references, assets, and review guides. All groups were inventoried and their text inspected; 60 representative groups were exported with Sketch and visually reviewed. References below use the Sketch page number and screen/group name. Page 06 is explicitly historical; page 07 provides current tokens. Later contextual navigation on pages 28–29 expands the earlier navigation. Review maps and state guides are references, not application features to recreate.

Scope is the product file, not the separate Landing Page or Brandbook files. The working tree already contained edits and continued changing during review; this document does not claim those edits are deployed. Live provider credentials, payments, DNS, mobile keyboard behavior, and external deliveries still need runtime QA.

## To implement or update

### Navigation and shared UI

Sketch: 07 current tokens, 28 contextual navigation, 29 mobile navigation. Code: [WorkspaceShell.svelte](/Users/turom1/Developer/okeo/src/lib/components/shared/WorkspaceShell.svelte), [app.css](/Users/turom1/Developer/okeo/src/app.css), [settings page](</Users/turom1/Developer/okeo/src/routes/(app)/[orgSlug]/settings/+page.svelte>).

- [ ] **A01 — Expanded contextual navigation.** Extend CRM beyond Inbox/Pipeline/Contacts to the designed Agenda/Analíticas entries; Content to Planificador/Creativo/UGC/Analíticas; Ads to Campañas/Resultados/Actividad/Conexiones. Current navigation exposes the earlier, smaller tab sets. Gate future modules until implemented. **Mixed versions.**
- [ ] **A02 — Mobile section menus.** Implement the CRM, Content, and Ads tool menus drawn on page 29. Responsive links and the bottom dock already exist, but the complete menu destinations do not. **Mixed versions.**
- [ ] **A03 — Account and workspace hubs.** Add the drawn “Mi cuenta,” “Workspace · Herramientas,” and dedicated workspace list experiences. Current profile, workspace switching, creation, and logout are combined in the gear menu. **Partial; pages 11 and 28.**
- [ ] **A04 — Extensions hub.** Add the “Ajustes · Extensiones” entry and module cards, with availability controlled by each module's implementation. There is no extensions panel in the current settings panel union. **Missing; page 28.**
- [ ] **A05 — Primary actions and surfaces.** Reconcile the blue primary buttons in the updated screens with the dark `--color-cta` used throughout the app. Check surface roles against page 07, which labels its white surface differently from the current cream `surface` token. Preserve the matching cream canvas, text, border, and pastel colors. **UI alignment.**
- [ ] **A06 — Page versus panel composition.** Review the full-page tabbed Settings and Copiloto layouts against the implemented settings/AI side panels and cards. Features should be retained while resolving their placement. **UI alignment; pages 11–12 and 20.**

### Access and onboarding

Sketch: 16 Acceso/Crear cuenta/Onboarding, 21 Acceso · Recuperar/Enlace enviado/Datos inválidos. Code: [login actions](</Users/turom1/Developer/okeo/src/routes/(auth)/login/+page.server.ts>), [signup redirect](</Users/turom1/Developer/okeo/src/routes/(auth)/signup/+page.server.ts>), [onboarding actions](</Users/turom1/Developer/okeo/src/routes/(app)/onboarding/+page.server.ts>), [onboarding UI](</Users/turom1/Developer/okeo/src/routes/(app)/onboarding/+page.svelte>).

- [ ] **A07 — Resolve the authentication contract.** Sketch shows email/password login, account registration with a password, and password recovery. Current login uses Google or an emailed magic link; `/signup` redirects to login. Either implement the password flows and their validation/recovery states or update the design to the intended passwordless product. **Decision; v1.1.**
- [ ] **A08 — Demo before payment.** Provide the drawn “Explorar demo” path into the workspace without completing checkout. The current onboarding action creates/updates the workspace and starts Stripe checkout; the workspace layout requires onboarding completion. A demo lead and simulator exist, but this does not provide the designed onboarding bypass. **Partial; v1.1.**
- [ ] **A09 — Three-step onboarding UX.** Reconcile Sketch's workspace → explore/connect → business context sequence with the five-step questionnaire and channel/plan selection in code. Preserve useful captured business information. **UI/flow alignment; v1.1.**

### Inbox and contact context

Sketch: 01 Inbox, 12 CRM lifecycle and human attention, 16 operational states, 21 handoff closure, 28 attention filter. Code: [Inbox page](</Users/turom1/Developer/okeo/src/routes/(app)/[orgSlug]/crm/inbox/+page.svelte>), [conversation list](/Users/turom1/Developer/okeo/src/lib/components/crm/InboxConversationList.svelte), [contact panel](/Users/turom1/Developer/okeo/src/lib/components/crm/InboxContactPanel.svelte), [thread header](/Users/turom1/Developer/okeo/src/lib/components/crm/InboxThreadHeader.svelte).

- [ ] **A10 — Attention filters.** Add explicit “Requiere una persona” and “Resueltas” views matching page 28. Current filters are pending, needs reply, mine, and all; `needs_reply` is not the same as an AI handoff, and there is no closed-only filter. **Partial; v1.1.**
- [ ] **A11 — Visible contact lifecycle.** Surface the designed “Prospecto nuevo,” “Prospecto que regresa,” and “Cliente actual” context, with a “Ver contexto IA” entry. Lifecycle derivation and prompt context exist on the server; the contact panel primarily shows summaries and qualification. **Partial; v1.1.**
- [ ] **A12 — Explicit handoff resolution.** Match the “Atención humana” → assign → “Solicitud resuelta” journey and make the continuing AI pause clear before manual reactivation. Assignment, resolve, pause/resume, and handoff-reason controls exist; the dedicated request-resolution presentation is not complete. **Partial; v1.1.**

### Pipeline and sales

Sketch: 04 Pipeline, 15 Confirmar venta/Venta en cola/Venta sincronizada/Descalificado, 21 Pipeline · Detalle/Descalificar. Code: [Pipeline UI](</Users/turom1/Developer/okeo/src/routes/(app)/[orgSlug]/crm/pipeline/+page.svelte>), [Pipeline actions](</Users/turom1/Developer/okeo/src/routes/(app)/[orgSlug]/crm/pipeline/+page.server.ts>), [Pipeline loader](</Users/turom1/Developer/okeo/src/routes/(app)/[orgSlug]/crm/pipeline/+page.ts>).

- [ ] **A13 — Visible closed opportunities.** Add a way to browse won/lost opportunities consistent with the drawn Ganados column and closed outcomes. Current board stage/deal filters exclude terminal stages, although the detail stage selector can move a deal into one. **Partial; v1.1.**
- [ ] **A14 — Confirm the actual sale value.** Add “Marcar como ganada” with estimated versus actual amount, currency, and conversion summary before committing the win. The current stage update does not accept a replacement sale amount. **Missing; v1.1.**
- [ ] **A15 — Sale result states in Pipeline.** Display queued, sent, failed, and omitted conversion feedback on the opportunity, with navigation to Ads. Events exist in Ads, but Pipeline does not load/render those result states. **Partial; v1.1.**
- [ ] **A16 — Disqualification confirmation.** Add the reason/confirmation step and the explicit “No se envía conversión positiva” result. The backend already suppresses positive conversion dispatch for disqualified outcomes. **Partial; v1.1.**
- [ ] **A17 — Pipeline period filter.** Implement the drawn “Este mes”/period control. Current filters cover stages and owners, without the designed date-range filtering. **Missing; page 04.**
- [ ] **A18 — Direct opportunity navigation.** Make the contact's “Ver oportunidad” open the relevant deal. Current contact links lead to Pipeline generally, and its loader does not consume a selected deal identifier. **Partial; page 16 Contacto · Detalle.**
- [ ] **A19 — Stage outcome editor.** Complete the drawn editable stage result/terminal outcome controls. AI qualification hints and CAPI event mappings can be saved; the visible actions do not provide the full stage/outcome editor shown in “Etapas y resultados.” **Partial; pages 12 and 15.**

### Content and publishing

Sketch: 02 calendar/content, 14 tagging and collaborators, 17/23 auto scheduling, 22/29 mobile scheduling. Code: [ContentComposer.svelte](/Users/turom1/Developer/okeo/src/lib/components/content/ContentComposer.svelte), [ContentCalendar.svelte](/Users/turom1/Developer/okeo/src/lib/components/content/ContentCalendar.svelte), [content actions](</Users/turom1/Developer/okeo/src/routes/(app)/[orgSlug]/content/+page.server.ts>).

- [ ] **A20 — Tag people on individual images.** Add usernames, image coordinates, and per-image placement matching “Etiquetar personas.” The current composer selects a single active media URL and has no tagging editor. The “Imagen 1 de 3” experience also needs multi-image/carrusel authoring support. **Missing; v1.1.**
- [ ] **A21 — Instagram collaborators.** Add up to three collaborators, supported-format checks, connection-method detection, and the Facebook Login reconnection/continue-without-collaborators state. No composer fields or corresponding route payload currently implement this workflow. **Missing; v1.1.**
- [ ] **A22 — Suggest a 15/30-day publishing distribution.** Select drafts/channels and generate a proposed schedule in workspace time. Current calendar scheduling is per post. **Missing; v1.2.**
- [ ] **A23 — Drag or move proposed posts.** Implement the designed distribution adjustment and rescheduling interactions. Pipeline drag-and-drop exists; calendar/distribution drag-and-drop does not. **Missing; v1.2.**
- [ ] **A24 — Review and confirm a batch.** Add the batch review, save/schedule action, and 15-/30-day success states, including mobile. Nothing should publish before confirmation. **Missing; v1.2.**

### AI and knowledge

Sketch: 05 assistant, 12 Copiloto/conocimiento/eventos, 21 AI modes and context test. Code: [AI page](</Users/turom1/Developer/okeo/src/routes/(app)/[orgSlug]/ai/+page.svelte>), [AI actions](</Users/turom1/Developer/okeo/src/routes/(app)/[orgSlug]/ai/+page.server.ts>), [test panel](/Users/turom1/Developer/okeo/src/lib/components/ai/AiTestAssistantPanel.svelte), [simulation endpoint](/Users/turom1/Developer/okeo/src/routes/api/ai/simulate/+server.ts), [events panel](/Users/turom1/Developer/okeo/src/lib/components/ai/AiEventsPanel.svelte).

- [ ] **A25 — Select lifecycle context in the simulator.** Add the designed new prospect/returning lead/current customer selection and pass it through the simulation request. Current scenario chips test greetings, prices, objections, and frustration; the simulator does not expose that lifecycle choice. Production inbound replies already derive lifecycle context. **Partial; v1.1.**
- [ ] **A26 — Edit an existing business event.** Add the “Editar evento” form and update action. Current events support create, pause/reactivate, and delete; there is no edit action for title, dates, description, location, or instructions. **Partial; v1.1.**
- [ ] **A27 — Knowledge error recovery presentation.** Align the error panel's retry/replace/FAQ alternatives with Sketch. Retry and replacement entry points exist, while the direct “Añadir FAQ” alternative and the exact drawn recovery layout are incomplete. **Partial; v1.1.**
- [ ] **A28 — Resolve event start-date semantics.** Sketch says an active event is used only within its validity window, while the code includes enabled upcoming events whose end date has not passed. Decide whether prompts should include upcoming events, and align the copy and behavior. Keep the five-event cap and exclusion of expired events. **Decision; page 12.**

### Comment automations

Sketch: 13 automations and templates, 20 mobile editor/history, 21 active/paused/error/test/recovery variants, 22 mobile variants. Code: [automation panel](/Users/turom1/Developer/okeo/src/lib/components/ai/AiCommentAutomationsPanel.svelte), [AI actions](</Users/turom1/Developer/okeo/src/routes/(app)/[orgSlug]/ai/+page.server.ts>), [automation data functions](/Users/turom1/Developer/okeo/src/lib/server/crm/pg/comment-automations.ts), [webhook](/Users/turom1/Developer/okeo/src/routes/api/webhooks/zernio/+server.ts).

- [ ] **A29 — Template chooser.** Add the PDF/recipe, purchase/appointment link, and giveaway templates. Current UI begins with a blank rule form. **Missing; v1.1.**
- [ ] **A30 — Guided editor and preview.** Replace the manual post-ID field with a workspace post selector and the designed three-step editor/live preview. Keep existing keyword matching and public/private reply controls. **Partial; v1.1.**
- [ ] **A31 — Require following the account.** Add the follower-gating field and its execution/status handling. Current schema, adapter inputs, and form do not provide the drawn requirement. **Missing; v1.1.**
- [ ] **A32 — Deliver a PDF and apply a CRM tag.** Add resource selection/upload and the contact-tag action. The current automation supports text and URL buttons, without the drawn PDF attachment/tag fields. **Missing; v1.1.**
- [ ] **A33 — Edit rule content.** Add loading/editing/saving an existing automation. Current application actions create, toggle, and delete rules; the adapter's update capability is used for active state, not a complete editor. **Partial; v1.1.**
- [ ] **A34 — Execution history and recovery.** Persist/render per-run outcomes, link each run to its conversation/comment, and support the designed test and failed-run retry actions. Current rule counters and last-triggered time do not constitute the drawn run history. **Missing; v1.1.**
- [ ] **A35 — Automation quota and reached-limit state.** Add monthly per-channel counting, enforcement, pause/recovery behavior, and usage UI. Sketch's 500 activations is explicitly illustrative/configurable, not a final commercial limit to hard-code. Current AI quota and cumulative automation trigger counters do not implement this separate allowance. **Missing; v1.1.**

### Ads and conversion reporting

Sketch: 03 campaigns/results, 15 Round Trip, 21 result errors/retries, 29 Ads activity/connections. Code: [Ads UI](</Users/turom1/Developer/okeo/src/routes/(app)/[orgSlug]/ads/+page.svelte>), [Ads actions](</Users/turom1/Developer/okeo/src/routes/(app)/[orgSlug]/ads/+page.server.ts>), [campaign detail](/Users/turom1/Developer/okeo/src/lib/components/ads/AdCampaignDetail.svelte), [conversion processor](/Users/turom1/Developer/okeo/src/lib/server/ads/capi.ts).

- [ ] **A36 — Sales and ROAS dashboard.** Add the designed deterministic investment, confirmed sales value, won sales, qualified/disqualified counts, and ROAS view. Current Results emphasizes committed budget, attributed conversations, and opportunities; synced spend in campaign detail and Reach's AI analysis do not replace this dashboard. **Partial; v1.1.**
- [ ] **A37 — Dedicated conversion activity.** Add the drawn contact/campaign/actor context and failed-event retry journey. A basic recent conversion table exists, but it does not provide the complete “Actividad de resultados” experience or retry action. **Partial; v1.1.**
- [ ] **A38 — Dedicated Ads connections experience.** Separate the drawn permissions, account connection, sync, and destinations flow into the designed contextual destination. Today related configuration is distributed across general channel settings and the Results page; the Ads navigation only has campaigns/results. **Partial; v1.1.**
- [ ] **A39 — Reporting period and account controls.** Wire the designed reporting period/account filtering through the campaign and results aggregates. Current campaign filtering primarily uses status, and the Results totals do not implement the drawn “Últimos 30 días” report scope. **Partial; page 03.**

### Settings and billing

Sketch: 11 Plan y uso and credit purchase states, 21 payment cancellation/failure, 22 mobile payment states. Code: [plan panel](/Users/turom1/Developer/okeo/src/lib/components/settings/SettingsPlanPanel.svelte), [workspace layout](</Users/turom1/Developer/okeo/src/routes/(app)/[orgSlug]/+layout.server.ts>), [billing lifecycle](/Users/turom1/Developer/okeo/src/lib/server/billing/lifecycle.ts).

- [ ] **A40 — Credit purchase state confirmation.** Distinguish payment return, pending accreditation, successful crediting, cancellation, and failure in the designed flow. Reconciliation and idempotent crediting exist, but the panel displays a success message directly for `credits_success` rather than an explicit verified/pending accreditation state. **Partial; v1.1.**
- [ ] **A41 — Expired-trial and quota-limit presentation.** Match the dedicated limit/expired-trial recovery screens and mobile variants. Usage meters, blocking logic, purchase/plan actions, and recovery banners exist; the exact designed state-specific journeys remain to be aligned. **Partial; v1.1.**

### CRM summary and analytics

Sketch: 16 CRM · Resumen, 17 analytics/business assistant, 23 metrics/source/recovery states. Code: [dashboard redirect](</Users/turom1/Developer/okeo/src/routes/(app)/[orgSlug]/dashboard/+page.server.ts>), [assistant redirect](</Users/turom1/Developer/okeo/src/routes/(app)/[orgSlug]/assistant/+page.server.ts>), [workspace navigation](/Users/turom1/Developer/okeo/src/lib/components/shared/WorkspaceShell.svelte).

- [ ] **A42 — CRM daily summary.** Build the drawn pending attention, new contacts, active pipeline value, confirmed sales, and next-action overview. The dashboard route redirects to Inbox; an existing dashboard component does not make it an accessible implemented feature. **Missing; v1.1.**
- [ ] **A43 — CRM analytics.** Add period-based conversations, first-response time, qualified leads, won sales, weekly activity, refresh, empty, loading, and error states. Existing counts and AI ROI metrics cover different reports. **Missing; v1.2.**
- [ ] **A44 — Content analytics.** Add post reach, interactions, saves, weekly activity, and synchronization/recovery states. The publishing calendar and Ads metrics do not implement this report. **Missing; v1.2.**
- [ ] **A45 — Business assistant with data sources.** Build a workspace-scoped questions/results experience with links to supporting CRM/Ads data. `/assistant` currently redirects to AI configuration; Reach campaign analysis is narrower than the designed cross-module business assistant. **Missing; v1.2.**

### Affiliates

Sketch: 17 referral summary/withdrawal, 23 onboarding/payment/history, 22 and 29 mobile variants. No affiliate module, commission ledger, referral route, or payout workflow was found in application routes/server modules/migrations. The roadmap describes future work.

- [ ] **A46 — Referral program.** Add personal links/codes, attribution, active referrals, pending/available commission balances, and history. **Missing; v1.2.**
- [ ] **A47 — Withdrawal and payout lifecycle.** Add threshold handling, payout account setup/verification, missing-data recovery, request/confirm withdrawal, and paid/history states. The Stripe connection used for Ads sales attribution is a different feature. **Missing; v1.2.**

### Appointments and calendar synchronization

Sketch: 18 capacity/availability/reservations, 24 complete booking/recovery flows, 20/22 mobile variants. No booking/availability module or corresponding database model was found. The AI goal `book_appointments` is conversation intent, not a booking engine.

- [ ] **A48 — Availability and capacity.** Add services, durations, business hours, workspace activation, per-slot simultaneous capacity, and occupied/full states. **Missing; v1.5.**
- [ ] **A49 — Reservation lifecycle.** Add contact/service selection, create, detail, reschedule, cancel with reason, capacity release, block/unblock, and success/conflict states. **Missing; v1.5.**
- [ ] **A50 — Google Calendar integration.** Add optional OAuth, bidirectional reservations/blocks sync, connection state, and conflict resolution. Google sign-in is already supported but does not implement Calendar synchronization. **Missing; v1.5.**

### Agencies and module permissions

Sketch: 18 agency summary/module permissions, 24 agency details/designer view, 28 workspace tools, 29 mobile. Current access is workspace membership with owner/admin/agent/viewer roles; see [workspace shell](/Users/turom1/Developer/okeo/src/lib/components/shared/WorkspaceShell.svelte) and [domain types](/Users/turom1/Developer/okeo/src/lib/types/domain.ts).

- [ ] **A51 — Agency overview.** Add aggregate per-brand attention, connections, usage, and workspace drilldowns. Workspace switching exists; a cross-workspace operating dashboard does not. **Missing; v1.5.**
- [ ] **A52 — Permissions by module.** Add per-member access to CRM, Content, Ads, and Brand Kit, persist/enforce it on the server, and provide the designed restricted designer view. The four existing membership roles do not implement module-level permissions. **Missing; v1.5.**

### Product catalog

Sketch: 18 catalog import, 24 source selection/import/progress/partial error, 29 mobile catalog. No product-import/catalog module was found. Existing Shopify-compatible conversion webhooks are sales signals, not product imports.

- [ ] **A53 — Catalog import and knowledge synchronization.** Connect Shopify/Instagram Shop, select products, import price/details into workspace knowledge, show product availability, and recover partial/failed imports. **Missing; v1.5.**

### Brand Kit and creative generation

Sketch: 19 Brand Kit/generation/credits, 25 edit/reference/generation/payment states, 20/22 mobile. No workspace Brand Kit, creative-generation adapter/jobs, or separate creative-credit ledger was found. Nook writes text; the media library stores files.

- [ ] **A54 — Editable Brand Kit.** Add workspace logos, palette, typography/voice, moodboard references, upload, edit, and saved states. Existing app branding assets are not a per-workspace Brand Kit. **Missing; v2+.**
- [ ] **A55 — Image/video generation.** Add prompt, format/type/reference/Brand Kit selection, quoted cost, queue/progress/result/error/retry states, and saving the result into Medios/Content. **Missing; v2+.**
- [ ] **A56 — Separate creative credits.** Add balance, purchase/payment states, reserve/consume/refund behavior, and activity. AI response top-ups already exist but must not be mistaken for the separate creative balance drawn here. **Missing; v2+.**

### UGC

Sketch: 19 creator/project/results overview, 25 profiles/invitations/revisions/verification/payments, 20/22 mobile. No creator/project/deliverable/payout application module was found.

- [ ] **A57 — Creator discovery and project setup.** Add filters, profiles/portfolio, brief, budget, deliverables, deadlines, creator selection, and invitations. **Missing; v2+.**
- [ ] **A58 — Delivery review and publication verification.** Add submission versions, requested revisions, content approval, pending publication, verified views, and review/hold states. **Missing; v2+.**
- [ ] **A59 — Creator payments and results.** Add payment approval after verification, scheduled/completed/held outcomes, receipts/history, and project aggregates. Existing SaaS billing is not a creator payout system. **Missing; v2+.**

### Superadmin

Sketch: 26 monitoring pages, 28 internal portal entry, 29 mobile admin. Code contains [health checks](/Users/turom1/Developer/okeo/src/routes/api/health/+server.ts), [structured logging](/Users/turom1/Developer/okeo/src/lib/server/observability.ts), and workspace usage data, but no internal admin portal or platform-admin authorization model was found.

- [ ] **A60 — Internal workspace and usage monitoring.** Build the internal portal, platform access control, cross-workspace overview/search, workspace support details, AI consumption/cost, and near-limit alerts. Supabase service-role access alone does not define a human platform-admin role. **Missing; version not specified in Sketch.**
- [ ] **A61 — System status and incident management.** Add service status, incident creation/detail, affected workspaces, resolution, and retained history. Logs/health checks provide ingredients, not the drawn incident application. **Missing; version not specified in Sketch.**

## Implemented

### Navigation and shared UI

Sketch: 01–04, 07 and the shared desktop/mobile shell. Code: [workspace shell](/Users/turom1/Developer/okeo/src/lib/components/shared/WorkspaceShell.svelte), [global styles](/Users/turom1/Developer/okeo/src/app.css), [workspace access layout](</Users/turom1/Developer/okeo/src/routes/(app)/[orgSlug]/+layout.server.ts>).

- [x] **B01 — Core module navigation.** CRM, Content, and Ads dock; contextual links for the implemented core views; active state and workspace context.
- [x] **B02 — Shared visual foundation.** Inter fonts, cream canvas, white cards, blue accents, pastel stage colors, floating/translucent navigation, and shared dialogs/panels. Remaining color/composition differences are A05–A06.
- [x] **B03 — Workspace isolation and access states.** Workspace-scoped routing, membership/role checks, denied access UI, canonical slug redirection, and workspace switching.

### Access and workspace setup

Sketch: 11 workspace setup, 16 invitation/onboarding. Code: [invite actions](</Users/turom1/Developer/okeo/src/routes/(auth)/invite/[token]/+page.server.ts>), [onboarding actions](</Users/turom1/Developer/okeo/src/routes/(app)/onboarding/+page.server.ts>), [workspace data functions](/Users/turom1/Developer/okeo/src/lib/server/crm/pg/workspaces.ts).

- [x] **B04 — Authenticated invitation acceptance.** Token-based invitation lookup, account/email checks, acceptance, and membership creation. The entry UI differs from the inline name/email form drawn in Sketch.
- [x] **B05 — Create and configure a workspace.** Business identity/context, industry, language/timezone information, channel selection, persistent workspace setup, and plan checkout. The demo and step-sequence differences are A08–A09.

### Inbox

Sketch: 01 messages/comments/reviews and connected journeys, 12 human attention, 16 operational states, 21 assignment/reactivation. Code: [Inbox UI](</Users/turom1/Developer/okeo/src/routes/(app)/[orgSlug]/crm/inbox/+page.svelte>), [Inbox actions](</Users/turom1/Developer/okeo/src/routes/(app)/[orgSlug]/crm/inbox/+page.server.ts>), [comment view](/Users/turom1/Developer/okeo/src/lib/components/crm/InboxCommentsView.svelte), [review view](/Users/turom1/Developer/okeo/src/lib/components/crm/InboxReviewsView.svelte).

- [x] **B06 — Unified messaging workspace.** Conversation list, thread, contact context, search, channel/attention filtering, and selected conversation state.
- [x] **B07 — Send manual replies.** Composer and server delivery through the channel adapter, with conversation/channel checks and persisted messages.
- [x] **B08 — Assign and resolve conversations.** Team assignment, conversation status changes, and contact/next-step updates.
- [x] **B09 — AI pause and reactivation.** Conversation-level control and automatic pause on human intervention, with handoff-reason feedback. The more explicit request closure UI is A12.
- [x] **B10 — Messaging recovery foundations.** Closed 24-hour window handling, channel-disconnected restrictions, empty Inbox states, and reconnect guidance. WhatsApp's additional template path is C06.
- [x] **B11 — Public comments.** Load/synchronize comments, reply publicly, resolve, prepare/send a private DM, and continue in the resulting conversation with origin context.
- [x] **B12 — Reviews.** Load/synchronize reviews, see rating/text, draft/edit and publish a public reply, and show answered/unanswered state.
- [x] **B13 — Create a deal from Inbox.** Validate and create an opportunity linked to the contact/conversation and preserve post/ad/comment origin references.
- [x] **B14 — Ads-origin conversations.** Campaign filtering and origin links connect Ads, Inbox, Content, and Pipeline.
- [x] **B15 — Responsive Inbox structure.** Separate mobile list/thread states and desktop multi-column composition exist in code; exact device/keyboard behavior still needs visual runtime QA.

### Pipeline and contacts

Sketch: 04 board/contact directory and origin details, 16 contact detail, 21 Pipeline detail. Code: [Pipeline UI](</Users/turom1/Developer/okeo/src/routes/(app)/[orgSlug]/crm/pipeline/+page.svelte>), [Pipeline actions](</Users/turom1/Developer/okeo/src/routes/(app)/[orgSlug]/crm/pipeline/+page.server.ts>), [contact directory](</Users/turom1/Developer/okeo/src/routes/(app)/[orgSlug]/crm/contacts/+page.svelte>), [contact detail](</Users/turom1/Developer/okeo/src/routes/(app)/[orgSlug]/crm/contacts/[id]/+page.svelte>).

- [x] **B16 — Open-deal Kanban.** Stage columns, card values/totals, owner filtering, drag-and-drop, and stage updates.
- [x] **B17 — Deal creation and detail.** Contact, owner, stage, value on creation, next step, notes, and origin/history information. Sale-value confirmation is A14.
- [x] **B18 — Origin traceability.** Deal detail retains and links the original conversation, ad, publication, and comment where available.
- [x] **B19 — Contact directory.** Search, owner/channel/follow-up/data filters, contact list, and navigation to a contact record.
- [x] **B20 — Contact relationship detail.** Linked channel identities, conversations, opportunities, team notes, history, and editable contact information.

### Content and media

Sketch: 02 month/week/day/drafts/media/composer, 14 connected channels/history, 21/22 publishing completion. Code: [calendar](/Users/turom1/Developer/okeo/src/lib/components/content/ContentCalendar.svelte), [composer](/Users/turom1/Developer/okeo/src/lib/components/content/ContentComposer.svelte), [Content UI](</Users/turom1/Developer/okeo/src/routes/(app)/[orgSlug]/content/+page.svelte>), [Content actions](</Users/turom1/Developer/okeo/src/routes/(app)/[orgSlug]/content/+page.server.ts>).

- [x] **B21 — Calendar navigation.** Month/week views, today/previous/next navigation, selected-day detail, status/platform filters, and workspace timezone display.
- [x] **B22 — Drafts and publishing lifecycle.** Create/edit/delete drafts, schedule/publish individual posts, synchronize provider posts, and display publishing failures/status feedback.
- [x] **B23 — Composer and preview.** Text, image/video selection/upload, date/time, platform-specific preview, and draft/publish/schedule actions. Tagging/collaborator/multi-image gaps are A20–A21.
- [x] **B24 — Connected-channel filtering.** Offer connected organic platforms, exclude WhatsApp publishing, retain historical platform context, and link to channel connection/recovery.
- [x] **B25 — Media library.** Upload, browse, delete, and reuse media in the composer, with private storage and signed delivery URLs.
- [x] **B26 — Publish to Ads journey.** A source publication can be carried into campaign creation and retained as the campaign's origin.

### AI and knowledge

Sketch: 05 assistant, 12 modes/knowledge/context/rules/events, 21 mode/context/recovery variants. Code: [AI page/actions](</Users/turom1/Developer/okeo/src/routes/(app)/[orgSlug]/ai/+page.server.ts>), [AI processor](/Users/turom1/Developer/okeo/src/lib/server/ai/processor.ts), [knowledge ingestion](/Users/turom1/Developer/okeo/src/lib/server/ai/knowledge-ingest.ts), [AI panels](/Users/turom1/Developer/okeo/src/lib/components/ai/AiPreferencesPanel.svelte).

- [x] **B27 — Response modes and preferences.** Disabled, Copilot, and Automatic settings, tone, qualification toggle, and consecutive-response limits.
- [x] **B28 — Context-aware inbound assistance.** New/returning/customer lifecycle, CRM stage/tags/summary, business knowledge, and non-expired enabled event context influence replies. Visible lifecycle selection/presentation is A11/A25.
- [x] **B29 — Human handoff and closed-stage protection.** Handoff rules and escalation pause AI; qualification validates available stages and preserves terminal deals.
- [x] **B30 — Knowledge sources.** Add FAQ, URL, PDF, and TXT sources; extract/index content; retrieve relevant workspace knowledge; edit/delete sources.
- [x] **B31 — Knowledge processing and recovery.** Source states and error details, retry processing, and a replacement upload entry point exist. A27 covers the remaining drawn recovery presentation.
- [x] **B32 — Business events.** Create dated events with location/URL and instructions, show active/upcoming/expired status, pause/reactivate/delete, and cap AI context to five events. Existing-event editing is A26.
- [x] **B33 — Qualification rules and Ads signals.** Edit stage qualification hints and CAPI mappings; save them in the workspace. Full outcome editing is A19.
- [x] **B34 — Assistant test chat.** A knowledge-aware simulator, conversation reset, and contextual prompt scenarios exist. The designed lifecycle selector is A25.

### Comment automations

Sketch: 13 core rules/active states, 21 pause/reactivation. Code: [automation UI](/Users/turom1/Developer/okeo/src/lib/components/ai/AiCommentAutomationsPanel.svelte), [automation data functions](/Users/turom1/Developer/okeo/src/lib/server/crm/pg/comment-automations.ts), [webhook execution](/Users/turom1/Developer/okeo/src/routes/api/webhooks/zernio/+server.ts).

- [x] **B35 — Basic comment-to-DM rules.** Instagram/Facebook channel selection, optional post scope, keywords, contains/word/exact matching, optional public reply, private text, and URL button.
- [x] **B36 — Rule management foundations.** List, create, pause/reactivate, and delete rules; retain trigger count and last-triggered time. Templates, full editing, run history, follower checks, resources, tags, and quota are A29–A35.

### Ads and conversion feedback

Sketch: 03 campaign creation/detail/results and connected journeys, 15 destinations/mapping/round trip, 21 conversion states. Code: [Ads actions](</Users/turom1/Developer/okeo/src/routes/(app)/[orgSlug]/ads/+page.server.ts>), [campaign wizard](/Users/turom1/Developer/okeo/src/lib/components/ads/AdCampaignWizard.svelte), [Ads synchronization](/Users/turom1/Developer/okeo/src/lib/server/ads/sync.ts), [CAPI processing](/Users/turom1/Developer/okeo/src/lib/server/ads/capi.ts).

- [x] **B37 — Campaign lifecycle.** List campaigns, create/edit local drafts, select account/objective/budget, review/launch through the wizard, pause/reactivate, and delete drafts.
- [x] **B38 — Campaign context and metrics.** Source post preview, attributed conversations/deals, provider campaign synchronization, last-sync feedback, and synced spend/impressions/clicks in campaign detail.
- [x] **B39 — Conversion destinations.** Configure/delete workspace destinations for supported Ads platforms and save stage-to-event mappings.
- [x] **B40 — CRM-to-Ads round trip.** Queue conversions from human/AI stage updates, dispatch through the channel adapter, record status, deduplicate deterministic events, and suppress disqualified positive signals.
- [x] **B41 — Basic conversion log.** Recent events show event/source/value/status/detail/time, with realtime refresh. The richer activity and retry UI is A37.

### Settings and billing

Sketch: 11 settings/channels/team/profile/plan, 21 profile/payment/channel states, 20/22 mobile variants. Code: [settings actions](</Users/turom1/Developer/okeo/src/routes/(app)/[orgSlug]/settings/+page.server.ts>), [profile panel](/Users/turom1/Developer/okeo/src/lib/components/settings/SettingsProfilePanel.svelte), [channel connection](/Users/turom1/Developer/okeo/src/routes/api/channels/connect/+server.ts), [plan panel](/Users/turom1/Developer/okeo/src/lib/components/settings/SettingsPlanPanel.svelte), [billing lifecycle](/Users/turom1/Developer/okeo/src/lib/server/billing/lifecycle.ts).

- [x] **B42 — Workspace preferences.** Update workspace name, industry, currency, language, and timezone; preserve canonical workspace identity after a name/slug change.
- [x] **B43 — User profile.** Edit the current user's name and upload/preview an avatar, with save/error feedback and identity reflected in the shell.
- [x] **B44 — Team and invitations.** Unlimited members, owner/admin/agent/viewer roles, invitation links/email, resend/revoke, and member role management.
- [x] **B45 — Channel connection and recovery.** Channel inventory/status, connection/disconnection, OAuth callbacks, account/page/phone selection, reconnect/error feedback, and role/capacity checks. The designed full-page composition differs from the panels used in code.
- [x] **B46 — Subscription management.** Per-channel pricing, channel quantities, Checkout, billing portal, usage meter, pool renewal/remaining responses, and admin restrictions.
- [x] **B47 — AI response top-ups.** One-time purchases in 1,000-response packs, configured at $6 USD per pack, atomic/idempotent accreditation, and inclusion in current-period capacity. Payment UI confirmation refinements are A40.
- [x] **B48 — Billing and quota safeguards.** Trial/subscription state checks, AI quota enforcement, paused billing channel handling, lifecycle sweeps, and recovery guidance. Dedicated designed state presentation is A41.

## In development, absent from design

These are additions to reconcile with the design, rather than reasons to remove working features. “Absent” refers to a specific drawn product workflow; general words such as “Asistente,” “Conexiones,” or “Plantilla” do not specify all of these capabilities.

### Access and onboarding

- [x] **C01 — Google sign-in and emailed magic links.** Implemented entry methods, unlike the password forms in Sketch. Include beta-locked, email-sent, callback, and invalid-session states in the intended design. Code: [login actions](</Users/turom1/Developer/okeo/src/routes/(auth)/login/+page.server.ts>), [Google auth](/Users/turom1/Developer/okeo/src/routes/auth/google/+server.ts).
- [x] **C02 — Private-beta access gate.** Allowlist/access-key/cookie checks and waitlist API exist. The product file does not draw the beta-access workflow; the separate landing file was not assessed. Code: [beta access](/Users/turom1/Developer/okeo/src/lib/server/beta-access.ts), [waitlist API](/Users/turom1/Developer/okeo/src/routes/api/waitlist/+server.ts).
- [x] **C03 — Business questionnaire.** The five-step onboarding captures goals, offer type, business context, and channel/plan choices beyond the three-step flow drawn in Sketch. Reconcile it with A09. Code: [onboarding UI](</Users/turom1/Developer/okeo/src/routes/(app)/onboarding/+page.svelte>), [onboarding definitions](/Users/turom1/Developer/okeo/src/lib/constants/onboarding.ts).

### Inbox and CRM

- [x] **C04 — Message attachments.** Image display, audio playback, file links, attachment uploads, private signed access, and failed-message retry are present without corresponding media conversation/composer states in the product design. Code: [message attachments](/Users/turom1/Developer/okeo/src/lib/components/inbox/MessageAttachments.svelte), [Inbox composer](/Users/turom1/Developer/okeo/src/lib/components/crm/InboxComposer.svelte), [Inbox page](</Users/turom1/Developer/okeo/src/routes/(app)/[orgSlug]/crm/inbox/+page.svelte>).
- [x] **C05 — Teach the AI a corrected response.** Inbox can submit a corrected answer into workspace knowledge. Sketch draws general FAQ creation, but not correction from an actual AI reply. Code: [correction modal](/Users/turom1/Developer/okeo/src/lib/components/crm/InboxCorrectAiModal.svelte), [correction endpoint](/Users/turom1/Developer/okeo/src/routes/api/ai/correct-reply/+server.ts).
- [x] **C06 — WhatsApp approved templates.** List approved templates, fill variables, send outside the freeform reply window, and submit new/library templates. Sketch's closed-window state only says to wait for the customer. Code: [template bar](/Users/turom1/Developer/okeo/src/lib/components/crm/InboxWhatsAppTemplateBar.svelte), [template API](/Users/turom1/Developer/okeo/src/routes/api/channels/whatsapp/templates/+server.ts), [send-template API](/Users/turom1/Developer/okeo/src/routes/api/messages/send-template/+server.ts).
- [ ] **C07 — Request a higher workspace role.** UI and the in-memory test backend support requesting/approving a role change, but the PostgreSQL branch returns an unsaved request and approval is a no-op; settings returns an empty request list. **Partial; corrected during the optimization assessment on December 3.** This differs from the drawn human customer-support request and future module permissions. Code: [request modal](/Users/turom1/Developer/okeo/src/lib/components/crm/InboxRequestAccessModal.svelte), [repository implementation](/Users/turom1/Developer/okeo/src/lib/server/crm/repository.ts:1188), [team panel](/Users/turom1/Developer/okeo/src/lib/components/settings/SettingsTeamPanel.svelte).
- [x] **C08 — Persistent demo lead from test chat.** Simulator output can update a demo contact/opportunity and reset it across CRM views. Sketch shows a demo entry/context test, but does not draw the simulator-to-live-CRM synchronization toggle and effects. Code: [simulator panel](/Users/turom1/Developer/okeo/src/lib/components/ai/AiTestAssistantPanel.svelte), [demo lead](/Users/turom1/Developer/okeo/src/lib/server/crm/demo-lead.ts).

### AI team and behavior

- [x] **C09 — Four-person AI team.** Kindred, Pebble, Nook, and Reach have dedicated roles/settings and a unified usage pool. Sketch contains a generic Copiloto/assistant, without these named agents or their configuration cards. Code: [AI team page](</Users/turom1/Developer/okeo/src/routes/(app)/[orgSlug]/ai/+page.svelte>), [agent settings actions](</Users/turom1/Developer/okeo/src/routes/(app)/[orgSlug]/ai/+page.server.ts>).
- [x] **C10 — Pebble community policies.** Configurable automatic/draft behavior for comments/reviews, personality, positive/playful responses, complaint/risk escalation, and rotated public DM-handoff wording. The manual comment/review reply screens do not draw this policy configuration. Code: [community settings](/Users/turom1/Developer/okeo/src/lib/components/ai/AiCommunityPanel.svelte), [community processing](/Users/turom1/Developer/okeo/src/lib/server/ai/community.ts).
- [x] **C11 — Nook text generation for Content.** Topic/goal/style/instructions and AI-written captions, with audience/context inputs. This is separate from the future image/video generation drawn under Creativo. Code: [Nook settings](/Users/turom1/Developer/okeo/src/lib/components/ai/AiCopywriterPanel.svelte), [copywriter endpoint](/Users/turom1/Developer/okeo/src/routes/api/ai/copywriter/+server.ts), [composer](/Users/turom1/Developer/okeo/src/lib/components/content/ContentComposer.svelte).
- [x] **C12 — Reach advertising assistance.** Generate ad copy and analyze campaign/CRM performance with configurable strategy. This is narrower than the cross-workspace-module business assistant in Sketch. Code: [Reach settings](/Users/turom1/Developer/okeo/src/lib/components/ai/AiAdsStrategistPanel.svelte), [ad copy API](/Users/turom1/Developer/okeo/src/routes/api/ai/ads-copy/+server.ts), [analysis API](/Users/turom1/Developer/okeo/src/routes/api/ai/ads-analyze/+server.ts).
- [x] **C13 — Proactive AI follow-ups.** Enable timed follow-ups, set delay/message, run an hourly sweep, and report responses recovered. Sketch's next-step reminders and returning-lead context do not draw outbound follow-up configuration. Code: [preferences](/Users/turom1/Developer/okeo/src/lib/components/ai/AiPreferencesPanel.svelte), [follow-up processor](/Users/turom1/Developer/okeo/src/lib/server/ai/followups.ts), [worker crons](/Users/turom1/Developer/okeo/workers/entry.ts).
- [x] **C14 — Assistant identity and timed resumption.** Configure assistant name, disclosure as virtual assistant, handoff wording, separate auto-resume delays, CTA URLs, and interactive DM buttons. Sketch draws manual pause/reactivation and basic tone/limits, not these settings. Code: [preferences](/Users/turom1/Developer/okeo/src/lib/components/ai/AiPreferencesPanel.svelte), [qualification/resume logic](/Users/turom1/Developer/okeo/src/lib/server/ai/qualification.ts).
- [x] **C15 — AI performance and ROI.** Show agent-level usage, automation/qualification activity, follow-up recovery, and estimated time/value metrics. Sketch's Ads ROAS and future CRM analytics are different reports. Code: [ROI panel](/Users/turom1/Developer/okeo/src/lib/components/ai/AiRoiDashboardPanel.svelte), [ROI calculations](/Users/turom1/Developer/okeo/src/lib/server/ai/roi.ts).
- [x] **C16 — Additional knowledge formats.** MD, CSV, and direct text sources extend the drawn PDF/TXT/URL/FAQ inputs. Code: [knowledge source form](/Users/turom1/Developer/okeo/src/lib/components/ai/AiAddKnowledgePanel.svelte), [knowledge ingestion](/Users/turom1/Developer/okeo/src/lib/server/ai/knowledge-ingest.ts).

### Comment automations

- [ ] **C17 — Story and live triggers.** The rule UI/schema/adapter support Instagram story replies, story mentions, and live comments beyond the drawn post-comment triggers. The local webhook fallback shown in the application handles `comment.received`; end-to-end execution of the extra triggers depends on provider support and is not established by the selector alone. **Partial capability.** Code: [automation panel](/Users/turom1/Developer/okeo/src/lib/components/ai/AiCommentAutomationsPanel.svelte), [provider contract](/Users/turom1/Developer/okeo/src/lib/server/channels/provider.ts), [webhook](/Users/turom1/Developer/okeo/src/routes/api/webhooks/zernio/+server.ts).

### Ads tracking and sales sources

- [x] **C18 — Website conversion tracking.** Register websites, copy pixel/snippet code, inspect installation checks, configure custom tracking hostnames, and handle DNS/status refresh. Sketch draws ad destinations/connections but not website installation. Code: [Ads UI/actions](</Users/turom1/Developer/okeo/src/routes/(app)/[orgSlug]/ads/+page.server.ts>), [tracking script](/Users/turom1/Developer/okeo/src/routes/t/p.js/+server.ts), [event ingestion](/Users/turom1/Developer/okeo/src/routes/api/t/event/+server.ts). Provider and DNS behavior require live verification.
- [x] **C19 — External sales attribution.** Connect a Stripe sales source or create/rotate a protected sales webhook for ecommerce/POS/automation systems. This is distinct from Okeo subscription billing, affiliate payouts, and future catalog import. Code: [Stripe sales connection](/Users/turom1/Developer/okeo/src/routes/api/ads/sales-sources/stripe/+server.ts), [conversion webhook](/Users/turom1/Developer/okeo/src/routes/api/webhooks/conversions/[token]/+server.ts), [tracking/attribution migration](/Users/turom1/Developer/okeo/supabase/migrations/20261202170000_tracking_sites_and_attribution.sql).
- [x] **C20 — Multiple attribution signals and diagnostics.** Website/click/UTM/visitor/WhatsApp-ad signals feed conversion matching, and the UI exposes signal/error details. Sketch illustrates the post→ad→conversation→sale origin chain without drawing this installation/diagnostic workflow. Code: [attribution](/Users/turom1/Developer/okeo/src/lib/server/ads/attribution.ts), [CAPI processing](/Users/turom1/Developer/okeo/src/lib/server/ads/capi.ts), [Ads UI](</Users/turom1/Developer/okeo/src/routes/(app)/[orgSlug]/ads/+page.svelte>).

### Billing and operational behavior

- [x] **C21 — Channel downgrade selection.** When reducing channel capacity, the plan panel selects which active channels to pause and shows the effect. Sketch draws the quantity control but not this decision state. Code: [plan panel](/Users/turom1/Developer/okeo/src/lib/components/settings/SettingsPlanPanel.svelte), [quantity endpoint](/Users/turom1/Developer/okeo/src/routes/api/billing/channels-quantity/+server.ts).
- [x] **C22 — Multiple AI credit packs and local currency.** The plan panel supports purchasing multiple packs, and pricing supports USD/MXN. Sketch illustrates one 1,000-response pack in USD, without the multi-pack interaction. Code: [plan panel](/Users/turom1/Developer/okeo/src/lib/components/settings/SettingsPlanPanel.svelte), [plan constants](/Users/turom1/Developer/okeo/src/lib/constants/plans.ts), [credit checkout](/Users/turom1/Developer/okeo/src/routes/api/billing/ai-credits/checkout/+server.ts).
- [x] **C23 — Runtime recovery and support diagnostics.** Offline/recovery banners, navigation progress, request/error IDs, health checks, structured logs, and background lifecycle/synchronization jobs exist beyond the drawn product states. These support the app; they do not constitute the missing Superadmin portal. Code: [recovery banner](/Users/turom1/Developer/okeo/src/lib/components/shared/RecoveryBanner.svelte), [workspace layout](</Users/turom1/Developer/okeo/src/routes/(app)/[orgSlug]/+layout.svelte>), [observability](/Users/turom1/Developer/okeo/src/lib/server/observability.ts), [health endpoint](/Users/turom1/Developer/okeo/src/routes/api/health/+server.ts), [worker entry](/Users/turom1/Developer/okeo/workers/entry.ts).

## Reference and verification notes

- Sketch source: [Okeo — Producto.sketch](</Users/turom1/Developer/okeo-ux/Okeo — Producto.sketch>).
- Product/engineering contract: [AGENTS.md](/Users/turom1/Developer/okeo/AGENTS.md), [design document](/Users/turom1/Developer/okeo/docs/design-document.md), [roadmap](/Users/turom1/Developer/okeo/docs/roadmap-v1-1.md). Sketch includes changes beyond the older written contract; passwordless access, demo/payment entry, and event-date semantics are decisions to reconcile rather than silently overwrite.
- Absence checks covered application routes, components, server services, domain/database types, and SQL migrations. A route redirect, a named AI goal, a provider SDK capability, or a roadmap description was not counted as an implemented product workflow.
- Future-module false positives were excluded: `book_appointments` is an AI goal; Shopify-compatible sales webhooks are not catalog import; Google sign-in is not Calendar synchronization; Nook is text generation; media storage is not a Brand Kit; Stripe SaaS billing is not affiliate/UGC payouts; a service-role client is not an internal admin portal.
- External integration readiness remains subject to the [manual QA checklist](/Users/turom1/Developer/okeo/docs/manual-qa-checklist.md). No live messages, ad campaigns, charges, payouts, or production configuration were changed for this comparison.
