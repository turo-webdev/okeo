<script lang="ts">
	import { enhance } from '$app/forms';
	import type { CommentAutomation, ConnectedChannel } from '$lib/types/domain';
	import { MessageSquareShare, Pause, Play, Plus, Trash2 } from 'lucide-svelte';

	interface Props {
		orgId: string;
		orgSlug: string;
		canManage: boolean;
		channels: ConnectedChannel[];
		automations: CommentAutomation[];
		formError?: string;
	}

	let { orgId, orgSlug, canManage, channels, automations, formError }: Props = $props();

	let creating = $state(false);
	let eligibleChannels = $derived(
		channels.filter((c) => c.platform === 'instagram' || c.platform === 'facebook')
	);
	let selectedChannelId = $state('');
	let effectiveChannelId = $derived(
		eligibleChannels.some((c) => c.id === selectedChannelId)
			? selectedChannelId
			: (eligibleChannels[0]?.id ?? '')
	);
	let selectedTriggerType = $state<'comment' | 'story_reply' | 'story_mention' | 'live_comment'>(
		'comment'
	);

	const triggerLabel: Record<string, string> = {
		comment: 'Comentario en post/reel',
		story_reply: 'Respuesta a historia (IG)',
		story_mention: 'Mención en historia (IG)',
		live_comment: 'Comentario en vivo (IG)'
	};

	const matchLabel: Record<string, string> = {
		contains: 'Contiene',
		word: 'Palabra exacta',
		exact: 'Mensaje exacto'
	};
</script>

<section class="rounded-2xl border border-border bg-card p-6 sm:p-8">
	<div class="flex flex-wrap items-start justify-between gap-4">
		<div>
			<div class="flex flex-wrap items-center gap-2">
				<h2 class="text-base font-medium text-ink">Automatizaciones Comentario a DM</h2>
				<span class="rounded-full bg-sage-soft px-2.5 py-0.5 text-[11px] font-medium text-sage-ink">
					Incluido en tu plan · DM inicial sin cuota IA
				</span>
			</div>
			<p class="mt-1 text-sm text-ink-secondary">
				Envía un DM automático (y una respuesta pública opcional) cuando alguien comente tus palabras clave en Instagram o Facebook. Si el cliente responde al DM, entra tu asistente IA.
			</p>
		</div>
		{#if canManage && eligibleChannels.length > 0}
			<button
				type="button"
				onclick={() => (creating = !creating)}
				class="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border px-3 text-xs font-medium text-ink transition-colors hover:bg-surface"
			>
				<Plus class="size-3.5" aria-hidden="true" />
				<span>{creating ? 'Cancelar' : 'Nueva regla'}</span>
			</button>
		{/if}
	</div>

	{#if eligibleChannels.length === 0}
		<div class="mt-5 rounded-xl border border-dashed border-border p-4 text-xs text-ink-secondary">
			Conecta una cuenta de <strong class="text-ink">Instagram</strong> o
			<strong class="text-ink">Facebook</strong> en
			<a href="/{orgSlug}/settings?tab=channels" class="font-medium text-accent-ink hover:underline">
				Ajustes &gt; Canales
			</a>
			para activar reglas Comentario a DM.
		</div>
	{:else}
		{#if creating && canManage}
			<form
				method="POST"
				action="?/createCommentAutomation"
				use:enhance={() => {
					return async ({ result, update }) => {
						if (result.type === 'success') creating = false;
						await update();
					};
				}}
				class="mt-5 space-y-3 rounded-xl border border-border bg-surface/40 p-4 text-xs"
			>
				<input type="hidden" name="organizationId" value={orgId} />

				<div class="grid gap-3 sm:grid-cols-2">
					<div>
						<label for="ca-channel" class="mb-1 block font-medium text-ink-secondary">Canal</label>
						<select
							id="ca-channel"
							name="channelId"
							bind:value={selectedChannelId}
							class="h-9 w-full rounded-lg border border-border bg-card px-2.5 text-ink"
						>
							{#each eligibleChannels as ch (ch.id)}
								<option value={ch.id} selected={ch.id === effectiveChannelId}>
									{ch.display_name} ({ch.platform === 'instagram' ? 'Instagram' : 'Facebook'})
								</option>
							{/each}
						</select>
					</div>
					<div>
						<label for="ca-name" class="mb-1 block font-medium text-ink-secondary">Nombre de regla</label>
						<input
							id="ca-name"
							name="name"
							type="text"
							required
							maxlength={100}
							placeholder="Ej. Guía gratis por comentario PRECIO"
							class="h-9 w-full rounded-lg border border-border bg-card px-2.5 text-ink"
						/>
					</div>
				</div>

				<div class="grid gap-3 sm:grid-cols-3">
					<div>
						<label for="ca-trigger" class="mb-1 block font-medium text-ink-secondary">Disparador</label>
						<select
							id="ca-trigger"
							name="triggerType"
							bind:value={selectedTriggerType}
							class="h-9 w-full rounded-lg border border-border bg-card px-2.5 text-ink"
						>
							<option value="comment">Comentario en post/reel</option>
							<option value="story_reply">Respuesta a historia (IG)</option>
							<option value="story_mention">Mención en historia (IG)</option>
							<option value="live_comment">Comentario en vivo (IG)</option>
						</select>
					</div>
					<div>
						<label for="ca-match" class="mb-1 block font-medium text-ink-secondary">Coincidencia</label>
						<select
							id="ca-match"
							name="matchMode"
							class="h-9 w-full rounded-lg border border-border bg-card px-2.5 text-ink"
						>
							<option value="contains">Contiene keyword</option>
							<option value="word">Palabra completa</option>
							<option value="exact">Texto exacto</option>
						</select>
					</div>
					<div>
						<label for="ca-post" class="mb-1 block font-medium text-ink-secondary">
							ID de post (opcional)
						</label>
						<input
							id="ca-post"
							name="platformPostId"
							type="text"
							placeholder="Vacío = cualquier publicación"
							class="h-9 w-full rounded-lg border border-border bg-card px-2.5 text-ink"
						/>
					</div>
				</div>

				<div>
					<label for="ca-keywords" class="mb-1 block font-medium text-ink-secondary">
						Palabras clave separadas por coma (vacío = cualquier comentario)
					</label>
					<input
						id="ca-keywords"
						name="keywordsRaw"
						type="text"
						placeholder="precio, info, quiero, enlace"
						class="h-9 w-full rounded-lg border border-border bg-card px-2.5 text-ink"
					/>
				</div>

				<div>
					<label for="ca-public-reply" class="mb-1 block font-medium text-ink-secondary">
						Respuesta pública al comentario (opcional)
					</label>
					<input
						id="ca-public-reply"
						name="publicReply"
						type="text"
						maxlength={400}
						placeholder="¡Listo! Revisa tus mensajes privados, ahí te envié toda la info."
						class="h-9 w-full rounded-lg border border-border bg-card px-2.5 text-ink"
					/>
				</div>

				<div>
					<label for="ca-dm" class="mb-1 block font-medium text-ink-secondary">
						Mensaje privado (DM) automático
					</label>
					<textarea
						id="ca-dm"
						name="dmMessage"
						rows="3"
						required
						maxlength={640}
						placeholder="¡Hola! Gracias por comentar. Aquí tienes los detalles y precios..."
						class="w-full rounded-lg border border-border bg-card p-2.5 text-ink"
					></textarea>
				</div>

				<div class="grid gap-3 sm:grid-cols-2">
					<div>
						<label for="ca-cta-title" class="mb-1 block font-medium text-ink-secondary">
							Botón del DM (opcional, máx 20 chars)
						</label>
						<input
							id="ca-cta-title"
							name="ctaTitle"
							type="text"
							maxlength={20}
							placeholder="Ver catálogo"
							class="h-9 w-full rounded-lg border border-border bg-card px-2.5 text-ink"
						/>
					</div>
					<div>
						<label for="ca-cta-url" class="mb-1 block font-medium text-ink-secondary">
							Enlace del botón (https://...)
						</label>
						<input
							id="ca-cta-url"
							name="ctaUrl"
							type="url"
							placeholder="https://tusitio.com/oferta"
							class="h-9 w-full rounded-lg border border-border bg-card px-2.5 text-ink"
						/>
					</div>
				</div>

				{#if formError}
					<p role="alert" class="text-xs text-amber-ink">{formError}</p>
				{/if}

				<div class="flex justify-end">
					<button
						type="submit"
						class="h-9 rounded-lg bg-cta px-4 text-xs font-medium text-white hover:bg-cta-hover"
					>
						Activar automatización
					</button>
				</div>
			</form>
		{/if}

		{#if automations.length === 0}
			<div class="mt-5 rounded-xl border border-dashed border-border p-4 text-xs text-ink-secondary">
				Aún no tienes reglas Comentario-a-DM configuradas. Crea una para capturar leads desde Reels y publicaciones sin gastar cuota de IA en el disparo inicial.
			</div>
		{:else}
			<ul class="mt-5 space-y-2.5">
				{#each automations as rule (rule.id)}
					<li class="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-border bg-canvas p-4">
						<div class="min-w-0 flex-1 space-y-1">
							<div class="flex flex-wrap items-center gap-2">
								<MessageSquareShare class="size-3.5 text-ink-secondary" aria-hidden="true" />
								<span class="text-sm font-medium text-ink">{rule.name}</span>
								<span class="rounded-md bg-surface px-2 py-0.5 text-[10px] font-medium text-ink-secondary">
									{rule.platform === 'instagram' ? 'Instagram' : 'Facebook'}
								</span>
								<span class="rounded-md bg-surface px-2 py-0.5 text-[10px] text-ink-muted">
									{triggerLabel[rule.trigger_type] ?? rule.trigger_type} · {matchLabel[rule.match_mode] ?? rule.match_mode}
								</span>
								<span
									class="rounded-full px-2 py-0.5 text-[10px] font-medium {rule.is_active
										? 'bg-sage-soft text-sage-ink'
										: 'bg-surface text-ink-muted'}"
								>
									{rule.is_active ? 'Activa' : 'Pausada'}
								</span>
							</div>
							<p class="text-xs text-ink-secondary">
								Keywords:
								<strong class="font-medium text-ink">
									{rule.keywords.length > 0 ? rule.keywords.join(', ') : 'Cualquier comentario'}
								</strong>
								{#if rule.trigger_count > 0}
									· <span class="text-sage-ink">{rule.trigger_count} DMs enviados</span>
								{/if}
							</p>
							<p class="line-clamp-2 text-xs text-ink-muted">
								DM: {rule.dm_message}
							</p>
						</div>

						{#if canManage}
							<div class="flex shrink-0 items-center gap-1.5">
								<form method="POST" action="?/toggleCommentAutomation" use:enhance>
									<input type="hidden" name="organizationId" value={orgId} />
									<input type="hidden" name="automationId" value={rule.id} />
									<input type="hidden" name="isActive" value={String(!rule.is_active)} />
									<button
										type="submit"
										class="inline-flex h-8 items-center gap-1 rounded-lg border border-border px-2.5 text-xs font-medium text-ink hover:bg-surface"
									>
										{#if rule.is_active}
											<Pause class="size-3" aria-hidden="true" />
											<span>Pausar</span>
										{:else}
											<Play class="size-3" aria-hidden="true" />
											<span>Activar</span>
										{/if}
									</button>
								</form>
								<form method="POST" action="?/deleteCommentAutomation" use:enhance>
									<input type="hidden" name="organizationId" value={orgId} />
									<input type="hidden" name="automationId" value={rule.id} />
									<button
										type="submit"
										class="inline-flex size-8 items-center justify-center rounded-lg border border-border text-ink-muted hover:text-coral"
										title="Eliminar automatización"
										aria-label="Eliminar automatización"
									>
										<Trash2 class="size-3.5" aria-hidden="true" />
									</button>
								</form>
							</div>
						{/if}
					</li>
				{/each}
			</ul>
		{/if}
	{/if}
</section>
