<script lang="ts">
	import { enhance } from '$app/forms';
	import SidePanel from '$lib/components/ui/SidePanel.svelte';
	import type { AiSettings } from '$lib/types/domain';

	interface Props {
		open: boolean;
		orgId: string;
		canManage: boolean;
		aiSettings: AiSettings;
		formError?: string;
		onClose: () => void;
	}

	let {
		open,
		orgId,
		canManage,
		aiSettings,
		formError,
		onClose
	}: Props = $props();
</script>

<SidePanel {open} title="Preferencias" widthClass="lg:w-[440px]" {onClose}>
	<form
		method="POST"
		action="?/updatePreferences"
		use:enhance={() => {
			return async ({ result, update }) => {
				if (result.type === 'success') onClose();
				await update();
			};
		}}
		class="space-y-4 text-sm"
	>
		<input type="hidden" name="organizationId" value={orgId} />
		<div class="flex items-center justify-between border-b border-border pb-3">
			<label for="pref-goal" class="text-ink-secondary">Objetivo principal</label>
			<select
				id="pref-goal"
				name="botGoal"
				value={aiSettings.bot_goal ?? 'quote_and_sell'}
				disabled={!canManage}
				class="max-w-[220px] bg-transparent text-right font-medium text-ink disabled:opacity-60"
			>
				<option value="quote_and_sell">Cotizar y cerrar ventas</option>
				<option value="book_appointments">Agendar citas o visitas</option>
				<option value="qualify_leads">Calificar prospectos</option>
				<option value="support_and_handoff">Resolver dudas y escalar</option>
				<option value="grow_community">Crecer comunidad y seguidores</option>
			</select>
		</div>

		<div class="flex items-center justify-between border-b border-border pb-3">
			<label for="pref-offer" class="text-ink-secondary">Tipo de oferta</label>
			<select
				id="pref-offer"
				name="offerType"
				value={aiSettings.offer_type ?? 'services'}
				disabled={!canManage}
				class="bg-transparent font-medium text-ink disabled:opacity-60"
			>
				<option value="services">Servicios</option>
				<option value="products">Productos</option>
				<option value="both">Ambos</option>
				<option value="other">Otro (SaaS, cursos, etc.)</option>
			</select>
		</div>

		<div class="flex items-center justify-between border-b border-border pb-3">
			<label for="pref-tone" class="text-ink-secondary">Tono</label>
			<select
				id="pref-tone"
				name="tone"
				value={aiSettings.tone}
				disabled={!canManage}
				class="bg-transparent font-medium text-ink disabled:opacity-60"
			>
				<option value="professional">Profesional</option>
				<option value="friendly">Cercano</option>
				<option value="direct">Directo</option>
			</select>
		</div>

		<div class="flex items-center justify-between gap-3 border-b border-border pb-3">
			<label for="pref-assistant-name" class="text-ink-secondary">
				Nombre del asistente
			</label>
			<input
				id="pref-assistant-name"
				name="assistantName"
				type="text"
				maxlength={40}
				placeholder="Ej. Sofía (opcional)"
				disabled={!canManage}
				value={aiSettings.assistant_name ?? ''}
				class="w-44 bg-transparent text-right font-medium text-ink placeholder:font-normal placeholder:text-ink-muted focus:outline-none disabled:opacity-60"
			/>
		</div>

		<div class="flex items-center justify-between gap-2 border-b border-border pb-3">
			<label for="pref-disclose-ai" class="text-ink-secondary">
				Presentarse como asistente virtual
			</label>
			<input
				id="pref-disclose-ai"
				name="discloseAiIdentity"
				type="checkbox"
				checked={Boolean(aiSettings.disclose_ai_identity)}
				disabled={!canManage}
				class="size-4 accent-accent disabled:opacity-60"
			/>
		</div>

		<div class="flex items-center justify-between border-b border-border pb-3">
			<label for="pref-qualify" class="text-ink-secondary">Calificar leads</label>
			<input
				id="pref-qualify"
				name="autoQualifyEnabled"
				type="checkbox"
				checked={aiSettings.auto_qualify_enabled}
				disabled={!canManage}
				class="size-4 accent-accent disabled:opacity-60"
			/>
		</div>

		<div class="border-b border-border pb-3">
			<div class="flex items-center justify-between gap-2">
				<label for="pref-interactive-buttons" class="text-ink-secondary">
					Botones interactivos en DM
				</label>
				<input
					id="pref-interactive-buttons"
					name="interactiveButtonsEnabled"
					type="checkbox"
					checked={aiSettings.interactive_buttons_enabled !== false}
					disabled={!canManage}
					class="size-4 accent-accent disabled:opacity-60"
				/>
			</div>
			<p class="mt-1 text-[11px] text-ink-muted">
				Envía opciones tocables (hasta 3 botones) o tu enlace principal como botón nativo en WhatsApp e Instagram ($0 extra).
			</p>
		</div>

		<div class="flex items-center justify-between border-b border-border pb-3">
			<label for="pref-max" class="text-ink-secondary">Respuestas seguidas</label>
			<select
				id="pref-max"
				name="maxAiRepliesPerThread"
				value={String(aiSettings.max_ai_replies_per_thread)}
				disabled={!canManage}
				class="bg-transparent font-medium text-ink disabled:opacity-60"
			>
				<option value="5">5</option>
				<option value="10">10</option>
				<option value="15">15</option>
				<option value="20">20</option>
			</select>
		</div>

		<div class="flex items-center justify-between border-b border-border pb-3">
			<label for="pref-resume-bot" class="text-ink-secondary">
				Auto-retomar tras pausa del bot
			</label>
			<select
				id="pref-resume-bot"
				name="autoResumeAfterHours"
				value={aiSettings.auto_resume_after_hours == null ? '' : String(aiSettings.auto_resume_after_hours)}
				disabled={!canManage}
				class="bg-transparent font-medium text-ink disabled:opacity-60"
			>
				<option value="">Nunca (manual)</option>
				<option value="1">1 hora</option>
				<option value="4">4 horas</option>
				<option value="12">12 horas</option>
				<option value="24">24 horas</option>
				<option value="48">48 horas</option>
				<option value="72">72 horas</option>
			</select>
		</div>

		<div class="border-b border-border pb-3">
			<div class="flex items-center justify-between gap-2">
				<label for="pref-resume-human" class="text-ink-secondary">
					Auto-retomar tras intervención humana
				</label>
				<select
					id="pref-resume-human"
					name="autoResumeAfterHumanHours"
					value={aiSettings.auto_resume_after_human_hours == null
						? ''
						: String(aiSettings.auto_resume_after_human_hours)}
					disabled={!canManage}
					class="bg-transparent font-medium text-ink disabled:opacity-60"
				>
					<option value="">Nunca (manual)</option>
					<option value="1">1 hora</option>
					<option value="4">4 horas</option>
					<option value="12">12 horas</option>
					<option value="24">24 horas</option>
					<option value="48">48 horas</option>
					<option value="72">72 horas</option>
				</select>
			</div>
			<p class="mt-1 text-[11px] text-ink-muted">
				Al retomar, el bot lee lo que respondió tu equipo para continuar sin contradecirlo.
			</p>
		</div>

		<div>
			<label for="pref-cta-url" class="block text-xs font-medium text-ink-secondary">
				Enlace principal (opcional)
			</label>
			<input
				id="pref-cta-url"
				name="primaryCtaUrl"
				type="url"
				maxlength={500}
				placeholder="https://... (tienda, agenda o pago)"
				disabled={!canManage}
				value={aiSettings.primary_cta_url ?? ''}
				class="mt-1.5 w-full rounded-lg border border-border px-3 py-2 text-xs text-ink disabled:bg-surface/50 disabled:opacity-75"
			/>
		</div>

		<div>
			<label for="pref-context" class="block text-xs font-medium text-ink-secondary">
				Contexto del negocio
			</label>
			<p class="mt-0.5 text-[11px] text-ink-muted">
				Describe tu negocio, oferta, objetivo principal y reglas comerciales globales del asistente.
			</p>
			<textarea
				id="pref-context"
				name="businessContext"
				rows="5"
				maxlength={4000}
				disabled={!canManage}
				value={aiSettings.business_context}
				class="mt-1.5 w-full rounded-lg border border-border p-3 text-xs leading-relaxed text-ink disabled:bg-surface/50 disabled:opacity-75"
			></textarea>
		</div>

		<div>
			<label for="pref-handoff" class="block text-xs font-medium text-ink-secondary">
				Pasar a una persona cuando...
			</label>
			<textarea
				id="pref-handoff"
				name="handoffRules"
				rows="3"
				disabled={!canManage}
				value={aiSettings.handoff_rules}
				class="mt-1.5 w-full rounded-lg border border-border p-3 text-xs disabled:bg-surface/50 disabled:opacity-75"
			></textarea>
		</div>

		<div>
			<label for="pref-handoff-msg" class="block text-xs font-medium text-ink-secondary">
				Mensaje al pasar a humano (opcional)
			</label>
			<textarea
				id="pref-handoff-msg"
				name="handoffMessage"
				rows="2"
				maxlength={500}
				placeholder="Te paso con alguien de nuestro equipo para continuar atendiéndote enseguida."
				disabled={!canManage}
				value={aiSettings.handoff_message ?? ''}
				class="mt-1.5 w-full rounded-lg border border-border p-3 text-xs disabled:bg-surface/50 disabled:opacity-75"
			></textarea>
		</div>

		<div class="space-y-3 rounded-xl border border-border bg-surface/40 p-3.5">
			<div class="flex items-center justify-between gap-2">
				<div>
					<label for="pref-followup-enabled" class="text-xs font-medium text-ink">
						Seguimiento proactivo antes de 24h
					</label>
					<p class="text-[11px] text-ink-muted">
						Envía un único recordatorio amable antes de que cierre la ventana de Meta.
					</p>
				</div>
				<input
					id="pref-followup-enabled"
					name="followupEnabled"
					type="checkbox"
					checked={Boolean(aiSettings.followup_enabled)}
					disabled={!canManage}
					class="size-4 shrink-0 accent-accent disabled:opacity-60"
				/>
			</div>
			<div class="flex items-center justify-between gap-2">
				<label for="pref-followup-delay" class="text-xs text-ink-secondary">
					Esperar sin respuesta del cliente
				</label>
				<select
					id="pref-followup-delay"
					name="followupDelayHours"
					value={String(aiSettings.followup_delay_hours ?? 6)}
					disabled={!canManage}
					class="bg-transparent text-xs font-medium text-ink disabled:opacity-60"
				>
					<option value="2">2 horas</option>
					<option value="4">4 horas</option>
					<option value="6">6 horas</option>
					<option value="12">12 horas</option>
					<option value="18">18 horas</option>
				</select>
			</div>
			<div>
				<label for="pref-followup-msg" class="block text-[11px] font-medium text-ink-secondary">
					Mensaje de seguimiento (opcional)
				</label>
				<textarea
					id="pref-followup-msg"
					name="followupMessage"
					rows="2"
					maxlength={500}
					placeholder={'Hola {{nombre}}, ¿pudiste revisar la información o tienes alguna duda en que te ayude?'}
					disabled={!canManage}
					value={aiSettings.followup_message ?? ''}
					class="mt-1 w-full rounded-lg border border-border bg-card p-2.5 text-xs disabled:opacity-75"
				></textarea>
			</div>
		</div>

		{#if formError}
			<p role="alert" class="text-xs text-amber-ink">{formError}</p>
		{/if}

		{#if canManage}
			<button type="submit" class="h-10 w-full rounded-lg bg-cta text-sm font-medium text-white hover:bg-cta-hover">
				Guardar preferencias
			</button>
		{:else}
			<p class="text-[11px] text-ink-muted">
				Solo administradores pueden modificar las preferencias.
			</p>
		{/if}
	</form>
</SidePanel>
