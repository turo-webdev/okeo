<script lang="ts">
	import type { Message } from '$lib/types/domain';
	import { Clock, Plus, Send, ShieldAlert } from 'lucide-svelte';

	interface WaTemplateItem {
		id: string;
		name: string;
		status: string;
		category: string;
		language: string;
		bodyPreview: string;
		parameterCount: number;
	}

	interface Props {
		orgId: string;
		conversationId: string;
		channelId: string;
		canManage: boolean;
		onTemplateSent: (message: Message) => void;
	}

	let { orgId, conversationId, channelId, canManage, onTemplateSent }: Props = $props();

	let templates = $state<WaTemplateItem[]>([]);
	let loadingTemplates = $state(false);
	let loadError = $state('');
	let sendError = $state('');
	let sending = $state(false);

	let selectedTemplateKey = $state('');
	let paramValues = $state<string[]>([]);

	let createOpen = $state(false);
	let creating = $state(false);
	let createError = $state('');
	let newName = $state('');
	let newCategory = $state<'UTILITY' | 'MARKETING'>('UTILITY');
	let newLanguage = $state('es_MX');
	let newMode = $state<'custom' | 'library'>('custom');
	let newBodyText = $state('');
	let newLibraryName = $state('appointment_reminder');

	let approvedTemplates = $derived(
		templates.filter((t) => String(t.status).toUpperCase() === 'APPROVED')
	);
	let activeTemplate = $derived(
		approvedTemplates.find((t) => `${t.name}:${t.language}` === selectedTemplateKey) ??
			approvedTemplates[0] ??
			null
	);

	function renderPreviewText(tpl: WaTemplateItem | null, values: string[]): string {
		if (!tpl) return '';
		let out = tpl.bodyPreview;
		for (let i = 0; i < tpl.parameterCount; i++) {
			const val = values[i]?.trim() || `[Dato ${i + 1}]`;
			out = out.replace(new RegExp(`\\{\\{\\s*${i + 1}\\s*\\}\\}`, 'g'), val);
		}
		return out;
	}

	let renderedPreview = $derived(renderPreviewText(activeTemplate, paramValues));

	let lastLoadedKey = '';

	async function fetchTemplates(force = false) {
		if (!orgId || !channelId) return;
		const key = `${orgId}:${channelId}`;
		if (!force && key === lastLoadedKey) return;
		lastLoadedKey = key;
		loadingTemplates = true;
		loadError = '';
		try {
			const params = new URLSearchParams({
				organizationId: orgId,
				channelId
			});
			const res = await fetch(`/api/channels/whatsapp/templates?${params.toString()}`, {
				credentials: 'same-origin'
			});
			const payload = (await res.json().catch(() => ({}))) as {
				ok?: boolean;
				templates?: WaTemplateItem[];
				error?: string;
			};
			if (!res.ok || !payload.ok) {
				throw new Error(payload.error ?? 'No se pudieron cargar las plantillas');
			}
			templates = payload.templates ?? [];
			const firstApproved = templates.find((t) => t.status === 'APPROVED');
			if (firstApproved) {
				selectedTemplateKey = `${firstApproved.name}:${firstApproved.language}`;
				paramValues = Array.from({ length: firstApproved.parameterCount }, () => '');
			}
		} catch (err) {
			loadError =
				err instanceof Error ? err.message : 'No se pudieron consultar plantillas de WhatsApp.';
		} finally {
			loadingTemplates = false;
		}
	}

	$effect(() => {
		void fetchTemplates();
	});

	function handleSelectChange(nextKey: string) {
		selectedTemplateKey = nextKey;
		const found = approvedTemplates.find((t) => `${t.name}:${t.language}` === nextKey);
		paramValues = Array.from({ length: found?.parameterCount ?? 0 }, () => '');
		sendError = '';
	}

	async function handleSendTemplate(e: SubmitEvent) {
		e.preventDefault();
		if (!activeTemplate || sending) return;
		const cleanedParams = paramValues
			.slice(0, activeTemplate.parameterCount)
			.map((v) => v.trim());
		if (cleanedParams.some((v) => !v)) {
			sendError = 'Completa todas las variables {{1}}, {{2}} de la plantilla antes de enviar.';
			return;
		}
		sending = true;
		sendError = '';
		try {
			const res = await fetch('/api/messages/send-template', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					organizationId: orgId,
					conversationId,
					templateName: activeTemplate.name,
					language: activeTemplate.language,
					parameters: cleanedParams,
					renderedPreview
				})
			});
			const payload = (await res.json().catch(() => ({}))) as {
				ok?: boolean;
				message?: Message;
				error?: string;
			};
			if (!res.ok || !payload.ok || !payload.message) {
				throw new Error(payload.error ?? 'No se pudo enviar la plantilla de WhatsApp.');
			}
			paramValues = Array.from({ length: activeTemplate.parameterCount }, () => '');
			onTemplateSent(payload.message);
		} catch (err) {
			sendError = err instanceof Error ? err.message : 'Error enviando plantilla.';
		} finally {
			sending = false;
		}
	}

	async function handleCreateTemplate(e: SubmitEvent) {
		e.preventDefault();
		if (!canManage || creating) return;
		creating = true;
		createError = '';
		try {
			const res = await fetch('/api/channels/whatsapp/templates', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					organizationId: orgId,
					channelId,
					name: newName.trim().toLowerCase(),
					category: newCategory,
					language: newLanguage.trim(),
					...(newMode === 'library'
						? { libraryTemplateName: newLibraryName.trim() }
						: { bodyText: newBodyText.trim() })
				})
			});
			const payload = (await res.json().catch(() => ({}))) as {
				ok?: boolean;
				template?: WaTemplateItem;
				error?: string;
			};
			if (!res.ok || !payload.ok) {
				throw new Error(payload.error ?? 'No se pudo registrar la plantilla');
			}
			newName = '';
			newBodyText = '';
			createOpen = false;
			await fetchTemplates(true);
		} catch (err) {
			createError = err instanceof Error ? err.message : 'No se pudo crear la plantilla.';
		} finally {
			creating = false;
		}
	}
</script>

<div class="space-y-3 rounded-2xl border border-amber-ink/25 bg-amber-soft/35 p-3.5 text-xs">
	<div class="flex flex-wrap items-start justify-between gap-2">
		<div class="flex items-start gap-2">
			<Clock class="mt-0.5 size-4 shrink-0 text-amber-ink" aria-hidden="true" />
			<div>
				<p class="font-medium text-ink">Ventana de 24h de WhatsApp cerrada</p>
				<p class="mt-0.5 text-[11px] text-ink-secondary">
					Para retomar el contacto envía una plantilla aprobada. Meta cobra las plantillas directamente a tu cuenta de WhatsApp Business (Okeo no cobra comisión extra).
				</p>
			</div>
		</div>
		{#if canManage}
			<button
				type="button"
				onclick={() => (createOpen = !createOpen)}
				class="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border border-border bg-card px-2.5 text-[11px] font-medium text-ink hover:bg-surface"
			>
				<Plus class="size-3" aria-hidden="true" />
				<span>{createOpen ? 'Cerrar' : 'Nueva plantilla'}</span>
			</button>
		{/if}
	</div>

	{#if createOpen && canManage}
		<form
			onsubmit={handleCreateTemplate}
			class="space-y-2.5 rounded-xl border border-border bg-card p-3"
		>
			<div class="grid gap-2 sm:grid-cols-3">
				<div>
					<label for="wa-tpl-name" class="mb-1 block text-[11px] font-medium text-ink-secondary">
						Nombre técnico
					</label>
					<input
						id="wa-tpl-name"
						type="text"
						required
						bind:value={newName}
						placeholder="seguimiento_cotizacion"
						class="h-8 w-full rounded-lg border border-border px-2.5 text-xs text-ink"
					/>
				</div>
				<div>
					<label for="wa-tpl-cat" class="mb-1 block text-[11px] font-medium text-ink-secondary">
						Categoría
					</label>
					<select
						id="wa-tpl-cat"
						bind:value={newCategory}
						class="h-8 w-full rounded-lg border border-border bg-card px-2 text-xs text-ink"
					>
						<option value="UTILITY">Utility (seguimiento/citas)</option>
						<option value="MARKETING">Marketing (promo)</option>
					</select>
				</div>
				<div>
					<label for="wa-tpl-lang" class="mb-1 block text-[11px] font-medium text-ink-secondary">
						Idioma
					</label>
					<input
						id="wa-tpl-lang"
						type="text"
						required
						bind:value={newLanguage}
						placeholder="es_MX"
						class="h-8 w-full rounded-lg border border-border px-2.5 text-xs text-ink"
					/>
				</div>
			</div>

			<div class="flex flex-wrap items-center gap-4 text-[11px]">
				<label class="inline-flex cursor-pointer items-center gap-1.5">
					<input type="radio" bind:group={newMode} value="custom" class="accent-accent" />
					<span>Texto personalizado (revisión Meta)</span>
				</label>
				<label class="inline-flex cursor-pointer items-center gap-1.5">
					<input type="radio" bind:group={newMode} value="library" class="accent-accent" />
					<span>Biblioteca Meta (aprobación inmediata)</span>
				</label>
			</div>

			{#if newMode === 'library'}
				<div>
					<label for="wa-tpl-lib" class="mb-1 block text-[11px] font-medium text-ink-secondary">
						Nombre en Meta Library
					</label>
					<select
						id="wa-tpl-lib"
						bind:value={newLibraryName}
						class="h-8 w-full rounded-lg border border-border bg-card px-2 text-xs text-ink"
					>
						<option value="appointment_reminder">appointment_reminder</option>
						<option value="auto_pay_reminder_1">auto_pay_reminder_1</option>
						<option value="address_update">address_update</option>
					</select>
				</div>
			{:else}
				<div>
					<label for="wa-tpl-body" class="mb-1 block text-[11px] font-medium text-ink-secondary">
						{'Cuerpo (puedes usar {{1}}, {{2}} como variables)'}
					</label>
					<textarea
						id="wa-tpl-body"
						rows="2"
						required
						bind:value={newBodyText}
						placeholder={'Hola {{1}}, te confirmamos el seguimiento de {{2}}.'}
						class="w-full rounded-lg border border-border p-2 text-xs text-ink"
					></textarea>
				</div>
			{/if}

			{#if createError}
				<p role="alert" class="text-[11px] text-amber-ink">{createError}</p>
			{/if}

			<div class="flex justify-end">
				<button
					type="submit"
					disabled={creating}
					class="h-8 rounded-lg bg-cta px-3.5 text-xs font-medium text-white hover:bg-cta-hover disabled:opacity-50"
				>
					{creating ? 'Enviando...' : 'Crear plantilla'}
				</button>
			</div>
		</form>
	{/if}

	{#if loadingTemplates}
		<p class="text-[11px] text-ink-muted">Cargando plantillas aprobadas de WhatsApp...</p>
	{:else if loadError}
		<p class="flex items-center gap-1.5 text-[11px] text-amber-ink">
			<ShieldAlert class="size-3.5 shrink-0" aria-hidden="true" />
			<span>{loadError}</span>
		</p>
	{:else if approvedTemplates.length === 0}
		<p class="text-[11px] text-ink-secondary">
			No hay plantillas con estado <strong>APPROVED</strong> todavía. Crea una plantilla de biblioteca Meta o espera aprobación.
		</p>
	{:else if activeTemplate}
		<form onsubmit={handleSendTemplate} class="space-y-2.5 rounded-xl border border-border bg-card p-3">
			<div class="flex flex-wrap items-center justify-between gap-2">
				<label for="wa-tpl-select" class="text-[11px] font-medium text-ink-secondary">
					Plantilla aprobada
				</label>
				<select
					id="wa-tpl-select"
					value={`${activeTemplate.name}:${activeTemplate.language}`}
					onchange={(e) => handleSelectChange(e.currentTarget.value)}
					class="h-8 max-w-full rounded-lg border border-border bg-card px-2 text-xs font-medium text-ink"
				>
					{#each approvedTemplates as tpl (`${tpl.name}:${tpl.language}`)}
						<option value={`${tpl.name}:${tpl.language}`}>
							{tpl.name} ({tpl.language} · {tpl.category})
						</option>
					{/each}
				</select>
			</div>

			{#if activeTemplate.parameterCount > 0}
				<div class="grid gap-2 sm:grid-cols-2">
					{#each Array.from({ length: activeTemplate.parameterCount }, (_, idx) => idx) as idx (idx)}
						<div>
							<label for="wa-param-{idx}" class="mb-0.5 block text-[11px] text-ink-secondary">
								{`Variable {{${idx + 1}}}`}
							</label>
							<input
								id="wa-param-{idx}"
								type="text"
								required
								bind:value={paramValues[idx]}
								placeholder={`Valor para {{${idx + 1}}}`}
								class="h-8 w-full rounded-lg border border-border px-2.5 text-xs text-ink"
							/>
						</div>
					{/each}
				</div>
			{/if}

			<div class="rounded-lg bg-surface/60 p-2.5 text-[11px] text-ink-secondary">
				<span class="font-medium text-ink">Vista previa:</span>
				{renderedPreview}
			</div>

			{#if sendError}
				<p role="alert" class="text-[11px] text-amber-ink">{sendError}</p>
			{/if}

			<div class="flex justify-end">
				<button
					type="submit"
					disabled={sending}
					class="inline-flex h-8 items-center gap-1.5 rounded-full bg-cta px-4 text-xs font-medium text-white hover:bg-cta-hover disabled:opacity-50"
				>
					<Send class="size-3" aria-hidden="true" />
					<span>{sending ? 'Enviando...' : 'Enviar plantilla'}</span>
				</button>
			</div>
		</form>
	{/if}
</div>
