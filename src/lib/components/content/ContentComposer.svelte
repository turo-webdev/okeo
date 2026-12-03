<script lang="ts">
	import { enhance } from '$app/forms';
	import {
		formatBytesCompact,
		isVideoMediaUrl,
		uploadOptimizedContentMedia
	} from '$lib/client/image-optimizer';
	import type { ConnectedChannel, ContentPost, MediaAsset } from '$lib/types/domain';
	import { getComposerPlatformOptions } from '$lib/utils/content-platforms';
	import {
		formatDayKeyInTimezone,
		formatScheduledSummary,
		formatTimeInTimezone,
		getDefaultScheduleSlot,
		zonedDateTimeToIso
	} from '$lib/utils/content-schedule';
	import { formatPlatformLabel } from '$lib/utils/format';
	import { Image as ImageIcon, Check, X, Trash2, Upload } from 'lucide-svelte';

	interface Props {
		orgId: string;
		orgSlug: string;
		timezone: string;
		zernioLive?: boolean;
		connectedSocialChannels?: ConnectedChannel[];
		demoChannels?: ConnectedChannel[];
		availableMedia: string[];
		editingPost?: ContentPost | null;
		initialMediaUrl?: string | null;
		initialDay?: string | null;
		onCancel: () => void;
		onSaved: (post: ContentPost) => void;
		onDeleted?: () => void;
		onMediaUploaded?: (asset: MediaAsset) => void;
	}

	let {
		orgId,
		orgSlug,
		timezone,
		zernioLive = false,
		connectedSocialChannels = [],
		demoChannels = [],
		availableMedia,
		editingPost = null,
		initialMediaUrl = null,
		initialDay = null,
		onCancel,
		onSaved,
		onDeleted,
		onMediaUploaded
	}: Props = $props();

	let title = $state('');
	let caption = $state('');
	let platform = $state<ContentPost['platform']>('instagram');
	let selectedMedia = $state('');
	let customMediaUrl = $state('');
	let recentUploadedUrls = $state<string[]>([]);
	let scheduledDate = $state('');
	let scheduledTime = $state('10:00');
	let errorMsg = $state('');
	let submitting = $state(false);
	let uploadingMedia = $state(false);
	let uploadError = $state('');
	let uploadNotice = $state('');
	let fileInputEl = $state<HTMLInputElement | null>(null);
	let initializedKey = '';
	let nookTopic = $state('');
	let nookGoal = $state<'sell' | 'educate' | 'community' | 'launch'>('educate');
	let nookGenerating = $state(false);
	let nookError = $state('');
	let nookNotice = $state('');

	async function generateCopyWithNook() {
		if (nookGenerating || !nookTopic.trim() || platform === 'whatsapp') return;
		nookGenerating = true;
		nookError = '';
		nookNotice = '';
		try {
			const res = await fetch('/api/ai/copywriter', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					organizationId: orgId,
					platform,
					topic: nookTopic.trim(),
					goal: nookGoal
				})
			});
			const payload = (await res.json().catch(() => ({}))) as {
				ok?: boolean;
				error?: string;
				draft?: { title: string; caption: string; hook: string; cta: string; hashtags: string[] };
			};
			if (!res.ok || !payload.ok || !payload.draft) {
				throw new Error(payload.error ?? 'No se pudo generar el texto con Nook');
			}
			title = payload.draft.title || title;
			const tags =
				payload.draft.hashtags.length > 0 ? `\n\n${payload.draft.hashtags.join(' ')}` : '';
			caption = `${payload.draft.caption}${tags}`.trim();
			nookNotice = 'Nook redactó el borrador con el conocimiento de tu negocio.';
		} catch (err) {
			nookError = err instanceof Error ? err.message : 'Error consultando a Nook.';
		} finally {
			nookGenerating = false;
		}
	}

	$effect(() => {
		const nextKey = `${editingPost?.id ?? 'new'}:${editingPost?.updated_at ?? ''}:${initialDay ?? ''}:${initialMediaUrl ?? ''}`;
		if (nextKey === initializedKey) return;
		initializedKey = nextKey;

		const defaultSlot = getDefaultScheduleSlot(timezone);
		if (editingPost) {
			title = editingPost.title;
			caption = editingPost.caption;
			platform = editingPost.platform;
			selectedMedia = editingPost.media_urls[0] ?? '';
			const refIso =
				editingPost.status === 'published'
					? (editingPost.published_at ?? editingPost.scheduled_at)
					: (editingPost.scheduled_at ?? editingPost.published_at);
			if (refIso) {
				const dayKey = formatDayKeyInTimezone(refIso, timezone);
				const timeKey = formatTimeInTimezone(refIso, timezone);
				scheduledDate = dayKey || defaultSlot.date;
				scheduledTime = timeKey || defaultSlot.time;
			} else {
				scheduledDate = defaultSlot.date;
				scheduledTime = defaultSlot.time;
			}
		} else {
			title = '';
			caption = '';
			const initialOptions = getComposerPlatformOptions({
				connectedChannels: connectedSocialChannels,
				zernioLive,
				demoChannels
			});
			platform = initialOptions[0]?.id ?? 'instagram';
			selectedMedia = initialMediaUrl ?? availableMedia[0] ?? '';
			const todayKey = formatDayKeyInTimezone(new Date(), timezone);
			const chosenDate = initialDay || defaultSlot.date;
			scheduledDate = chosenDate;
			scheduledTime = chosenDate === todayKey ? defaultSlot.time : '10:00';
		}
		customMediaUrl = '';
		errorMsg = '';
		uploadError = '';
		uploadNotice = '';
	});

	let activeMedia = $derived(customMediaUrl.trim() || selectedMedia);
	let visiblePlatformOptions = $derived(
		getComposerPlatformOptions({
			connectedChannels: connectedSocialChannels,
			zernioLive,
			editingPlatform: editingPost?.platform ?? null,
			demoChannels
		})
	);
	let hasPublishableChannel = $derived(!zernioLive || visiblePlatformOptions.some((o) => !o.legacyDisconnected));
	let matchedLiveChannel = $derived(
		connectedSocialChannels.find((c) => c.platform === platform) ?? null
	);

	async function handleFileSelected(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		if (!file) return;
		uploadingMedia = true;
		uploadError = '';
		uploadNotice = '';
		try {
			const { asset, publicUrl, optimization } = await uploadOptimizedContentMedia(orgId, file);
			if (!recentUploadedUrls.includes(publicUrl)) {
				recentUploadedUrls = [publicUrl, ...recentUploadedUrls];
			}
			selectedMedia = publicUrl;
			customMediaUrl = '';
			const dims =
				optimization.width && optimization.height
					? ` (${optimization.width}×${optimization.height})`
					: '';
			uploadNotice = optimization.optimized
				? `Optimizado de ${formatBytesCompact(optimization.originalSizeBytes)} a ${formatBytesCompact(optimization.finalSizeBytes)}${dims}`
				: `Subido (${formatBytesCompact(optimization.finalSizeBytes)})${dims}`;
			onMediaUploaded?.(asset);
		} catch (err) {
			uploadError = err instanceof Error ? err.message : 'No se pudo subir el archivo.';
		} finally {
			uploadingMedia = false;
			input.value = '';
		}
	}

	let mediaChoices = $derived.by(() => {
		const set = new Set<string>(recentUploadedUrls);
		for (const url of availableMedia) set.add(url);
		if (initialMediaUrl) set.add(initialMediaUrl);
		return Array.from(set);
	});

	let computedScheduledAt = $derived.by(() => {
		if (!scheduledDate) return '';
		return zonedDateTimeToIso(scheduledDate, scheduledTime || '10:00', timezone);
	});

	let scheduledSummaryLabel = $derived(formatScheduledSummary(computedScheduledAt, timezone));
</script>

<div class="space-y-5">
	<div class="flex flex-wrap items-start justify-between gap-3">
		<div>
			<h1 class="text-2xl font-semibold tracking-tight text-ink">
				{editingPost ? 'Editar publicación' : 'Nueva publicación'}
			</h1>
			<p class="mt-1 text-sm text-ink-secondary">
				Un mensaje, a tu manera. Conserva el vínculo directo hacia campañas y CRM.
			</p>
		</div>
		<button
			type="button"
			onclick={onCancel}
			class="inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-card px-4 text-xs font-medium text-ink hover:bg-surface"
		>
			<X class="size-3.5" aria-hidden="true" />
			<span>Cerrar</span>
		</button>
	</div>

	<div class="grid gap-6 lg:grid-cols-[1.25fr_0.9fr]">
		<!-- Editor card (Frame 25) -->
		<form
			method="POST"
			action={editingPost ? '?/updatePost' : '?/createPost'}
			use:enhance={({ formData, submitter }) => {
				const chosenStatus =
					(submitter instanceof HTMLButtonElement && submitter.value
						? submitter.value
						: null) ??
					(editingPost?.status === 'published' ? 'published' : 'scheduled');
				formData.set('status', chosenStatus);
				formData.set(
					'scheduledAt',
					chosenStatus === 'scheduled' ? computedScheduledAt : ''
				);
				submitting = true;
				errorMsg = '';
				return async ({ result }) => {
					submitting = false;
					if (result.type === 'success') {
						const payload = result.data as { post?: ContentPost } | undefined;
						if (payload?.post) {
							onSaved(payload.post);
						}
					} else if (result.type === 'failure') {
						errorMsg =
							(result.data as { error?: string } | undefined)?.error ??
							'No se pudo guardar la publicación.';
					}
				};
			}}
			class="space-y-5 rounded-[24px] border border-border bg-card p-6"
		>
			<input type="hidden" name="organizationId" value={orgId} />
			{#if editingPost}
				<input type="hidden" name="postId" value={editingPost.id} />
			{/if}
			<input type="hidden" name="platform" value={platform} />
			{#if matchedLiveChannel}
				<input type="hidden" name="channelId" value={matchedLiveChannel.id} />
			{/if}
			<input type="hidden" name="mediaUrl" value={activeMedia} />
			<input type="hidden" name="scheduledAt" value={computedScheduledAt} />
			<input type="hidden" name="timezone" value={timezone} />

			<!-- Platform pills -->
			<div>
				<div class="flex flex-wrap items-center justify-between gap-2">
					<span class="block text-xs font-medium text-ink-secondary">Canal</span>
					<a
						href="/{orgSlug}/settings?panel=canales"
						class="text-[11px] font-medium text-ink-secondary underline-offset-2 hover:text-ink hover:underline"
					>
						+ Conectar más redes
					</a>
				</div>
				{#if visiblePlatformOptions.length > 0}
					<div class="mt-2 flex flex-wrap gap-2">
						{#each visiblePlatformOptions as ch (ch.id)}
							<button
								type="button"
								onclick={() => (platform = ch.id)}
								class="inline-flex h-8 items-center gap-1.5 rounded-full px-3.5 text-xs font-medium transition-colors {platform === ch.id
									? 'bg-mint-soft text-sage-ink'
									: 'border border-border bg-canvas text-ink-secondary hover:text-ink'}"
							>
								{#if platform === ch.id}
									<Check class="size-3" aria-hidden="true" />
								{/if}
								<span>{ch.label}{ch.legacyDisconnected ? ' (desconectado)' : ''}</span>
							</button>
						{/each}
					</div>
				{:else}
					<div class="mt-2 rounded-xl border border-dashed border-border bg-canvas p-3.5 text-xs">
						<p class="font-medium text-ink">Aún no tienes redes publicables conectadas</p>
						<p class="mt-0.5 text-ink-secondary">
							Conecta Instagram, Facebook, TikTok, YouTube, LinkedIn o Google Business para programar o publicar desde aquí.
						</p>
						<a
							href="/{orgSlug}/settings?panel=canales"
							class="mt-2 inline-flex h-8 items-center rounded-full bg-cta px-3.5 text-[11px] font-semibold text-white hover:bg-cta-hover"
						>
							Conectar tu primera red →
						</a>
					</div>
				{/if}
				{#if zernioLive && visiblePlatformOptions.length > 0}
					<div class="mt-2 text-[11px]">
						{#if platform === 'whatsapp'}
							<p class="text-ink-secondary">
								WhatsApp es mensajería directa; elige Instagram, Facebook, TikTok, YouTube, LinkedIn o Google Business para publicar desde aquí.
							</p>
						{:else if matchedLiveChannel}
							<span class="inline-flex items-center gap-1.5 rounded-full bg-mint-soft/70 px-2.5 py-0.5 font-medium text-sage-ink">
								<Check class="size-3" aria-hidden="true" />
								<span>{formatPlatformLabel(platform)} conectado · {matchedLiveChannel.display_name}</span>
							</span>
						{:else}
							<p class="text-amber-ink">
								Sin cuenta de {formatPlatformLabel(platform)} conectada.
								<a href="/{orgSlug}/settings?panel=canales" class="font-semibold underline">
									Conectar canal →
								</a>
							</p>
						{/if}
					</div>
				{/if}
			</div>

			<!-- Redactar con Nook (Copywriter IA) -->
			{#if platform !== 'whatsapp'}
				<div class="rounded-2xl border border-border bg-surface/50 p-3.5 text-xs">
					<div class="flex flex-wrap items-center justify-between gap-2">
						<div class="flex items-center gap-2">
							<img
								src="/landing/characters/nook.webp"
								alt="Nook"
								width="24"
								height="24"
								class="size-6 rounded-lg object-contain"
							/>
							<span class="font-medium text-ink">Redactar con Nook (Copywriter IA)</span>
						</div>
						<select
							aria-label="Objetivo del copy"
							bind:value={nookGoal}
							class="h-7 rounded-lg border border-border bg-card px-2 text-[11px] font-medium text-ink"
						>
							<option value="educate">Educar / tips</option>
							<option value="sell">Vender / promocionar</option>
							<option value="community">Comunidad / interacción</option>
							<option value="launch">Lanzamiento / anuncio</option>
						</select>
					</div>
					<div class="mt-2.5 flex flex-wrap gap-2">
						<input
							type="text"
							bind:value={nookTopic}
							maxlength={300}
							placeholder="¿De qué trata este post? Ej. Promo del mes o duda frecuente..."
							class="h-9 min-w-[200px] flex-1 rounded-xl border border-border bg-card px-3 text-xs text-ink placeholder:text-ink-muted focus:outline-none"
						/>
						<button
							type="button"
							disabled={nookGenerating || !nookTopic.trim()}
							onclick={generateCopyWithNook}
							class="h-9 rounded-full bg-ink px-4 text-xs font-medium text-white transition-colors hover:bg-ink/90 disabled:opacity-45"
						>
							{nookGenerating ? 'Redactando...' : 'Generar copy'}
						</button>
					</div>
					{#if nookNotice}
						<p class="mt-1.5 text-[11px] text-sage-ink">{nookNotice}</p>
					{/if}
					{#if nookError}
						<p role="alert" class="mt-1.5 text-[11px] text-amber-ink">{nookError}</p>
					{/if}
				</div>
			{/if}

			<div>
				<label for="post-title" class="block text-xs font-medium text-ink-secondary">
					Título
				</label>
				<input
					id="post-title"
					name="title"
					type="text"
					required
					bind:value={title}
					placeholder="Ej. Crece a tu ritmo."
					class="mt-1.5 h-10 w-full rounded-xl border border-border bg-canvas px-3.5 text-sm font-medium text-ink placeholder:text-ink-muted focus:outline-none"
				/>
			</div>

			<div>
				<label for="post-caption" class="block text-xs font-medium text-ink-secondary">
					Texto de la publicación
				</label>
				<textarea
					id="post-caption"
					name="caption"
					rows="4"
					bind:value={caption}
					placeholder="Escribe un mensaje claro y cercano..."
					class="mt-1.5 w-full rounded-xl border border-border bg-canvas p-3.5 text-sm leading-relaxed text-ink placeholder:text-ink-muted focus:outline-none"
				></textarea>
			</div>

			<!-- Media selector -->
			<div>
				<span class="block text-xs font-medium text-ink-secondary">Imagen o medio</span>
				{#if mediaChoices.length > 0}
					<div class="mt-2 flex flex-wrap gap-2.5">
						{#each mediaChoices as mediaUrl (mediaUrl)}
							<button
								type="button"
								onclick={() => {
									selectedMedia = mediaUrl;
									customMediaUrl = '';
								}}
								aria-label="Seleccionar imagen"
								class="overflow-hidden rounded-xl border-2 transition-all {activeMedia === mediaUrl
									? 'border-accent ring-2 ring-accent/20'
									: 'border-border hover:border-border-strong'}"
							>
								{#if isVideoMediaUrl(mediaUrl)}
									<video
										src={mediaUrl}
										muted
										playsinline
										preload="metadata"
										class="size-16 bg-black object-cover"
									></video>
								{:else}
									<img
										src={mediaUrl}
										alt=""
										width="64"
										height="64"
										class="size-16 object-cover"
									/>
								{/if}
							</button>
						{/each}
						{#if selectedMedia}
							<button
								type="button"
								onclick={() => {
									selectedMedia = '';
									customMediaUrl = '';
								}}
								class="inline-flex h-16 items-center rounded-xl border border-dashed border-border px-3 text-xs text-ink-muted hover:text-ink"
							>
								Sin imagen
							</button>
						{/if}
					</div>
				{/if}
				<div class="mt-2.5 flex flex-wrap items-center gap-2">
					<input
						bind:this={fileInputEl}
						type="file"
						accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/quicktime"
						onchange={handleFileSelected}
						class="hidden"
					/>
					<button
						type="button"
						disabled={uploadingMedia}
						onclick={() => fileInputEl?.click()}
						class="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl border border-border bg-canvas px-3 text-xs font-medium text-ink transition-colors hover:bg-surface disabled:opacity-50"
					>
						<Upload class="size-3.5" aria-hidden="true" />
						<span>{uploadingMedia ? 'Optimizando y subiendo...' : 'Subir archivo'}</span>
					</button>
					<label for="post-media-url" class="visually-hidden">URL externa de imagen (https)</label>
					<input
						id="post-media-url"
						type="url"
						bind:value={customMediaUrl}
						placeholder="O pega una URL segura https://..."
						class="h-9 min-w-[200px] flex-1 rounded-xl border border-border bg-canvas px-3 text-xs text-ink placeholder:text-ink-muted focus:outline-none"
					/>
				</div>
				{#if uploadNotice}
					<p role="status" class="mt-1.5 text-[11px] font-medium text-sage-ink">
						{uploadNotice}
					</p>
				{/if}
				{#if uploadError}
					<p role="alert" class="mt-1.5 text-[11px] font-medium text-amber-ink">
						{uploadError}
					</p>
				{/if}
			</div>

			{#if editingPost?.status === 'published'}
				<p class="rounded-xl bg-mint-soft/70 px-3.5 py-2.5 text-[11px] text-sage-ink">
					Publicada el <strong>{formatScheduledSummary(editingPost.published_at ?? editingPost.created_at, timezone)}</strong> ({timezone}).
				</p>

				{#if errorMsg}
					<p role="alert" class="rounded-xl bg-peach-soft px-3.5 py-2 text-xs font-medium text-amber-ink">
						{errorMsg}
					</p>
				{/if}

				<div class="flex flex-wrap items-center justify-end gap-2.5 pt-2">
					<button
						type="submit"
						name="status"
						value="published"
						disabled={submitting}
						class="h-10 rounded-full bg-cta px-5 text-xs font-semibold text-white transition-colors hover:bg-cta-hover disabled:opacity-50"
					>
						{submitting ? 'Guardando...' : 'Guardar cambios'}
					</button>
				</div>
			{:else}
				<!-- Schedule Date & Time -->
				<div class="grid gap-3 sm:grid-cols-2">
					<div>
						<label for="post-date" class="block text-xs font-medium text-ink-secondary">
							Fecha
						</label>
						<input
							id="post-date"
							type="date"
							bind:value={scheduledDate}
							class="mt-1.5 h-10 w-full rounded-xl border border-border bg-canvas px-3 text-xs font-medium text-ink"
						/>
					</div>
					<div>
						<label for="post-time" class="block text-xs font-medium text-ink-secondary">
							Hora ({timezone})
						</label>
						<input
							id="post-time"
							type="time"
							bind:value={scheduledTime}
							class="mt-1.5 h-10 w-full rounded-xl border border-border bg-canvas px-3 text-xs font-medium text-ink"
						/>
					</div>
				</div>

				<p class="rounded-xl bg-surface px-3.5 py-2.5 text-[11px] text-ink-secondary">
					{#if scheduledSummaryLabel}
						Se programará para el <strong>{scheduledSummaryLabel}</strong> ({timezone}).
					{:else}
						Se guarda en el calendario de Okeo respetando la zona horaria <strong>{timezone}</strong>.
					{/if}
					Podrás promoverla como anuncio apenas quede guardada.
				</p>

				{#if errorMsg}
					<p role="alert" class="rounded-xl bg-peach-soft px-3.5 py-2 text-xs font-medium text-amber-ink">
						{errorMsg}
					</p>
				{/if}

				<div class="flex flex-wrap items-center justify-between gap-2.5 pt-2">
					<div class="flex flex-wrap items-center gap-2">
						<button
							type="submit"
							name="status"
							value="draft"
							disabled={submitting}
							class="h-10 rounded-full border border-border bg-canvas px-4 text-xs font-medium text-ink transition-colors hover:bg-surface disabled:opacity-50"
						>
							Guardar borrador
						</button>
						<button
							type="submit"
							name="status"
							value="published"
							disabled={submitting || !hasPublishableChannel || (zernioLive && !matchedLiveChannel)}
							class="h-10 rounded-full border border-border bg-canvas px-4 text-xs font-medium text-ink transition-colors hover:bg-surface disabled:opacity-50"
						>
							Publicar ahora
						</button>
					</div>

					<button
						type="submit"
						name="status"
						value="scheduled"
						disabled={submitting || !hasPublishableChannel || (zernioLive && !matchedLiveChannel)}
						class="h-10 rounded-full bg-accent px-5 text-xs font-semibold text-white transition-colors hover:bg-accent-hover disabled:opacity-50"
					>
						{submitting ? 'Guardando...' : 'Programar publicación'}
					</button>
				</div>
			{/if}
		</form>

		<!-- Live Preview card + delete option -->
		<div class="space-y-4">
			<div class="rounded-[24px] border border-border bg-card p-6">
				<p class="text-[11px] font-medium uppercase tracking-wide text-ink-muted">
					Vista previa · {platform}
				</p>
				<div class="mt-3 flex items-center gap-2.5">
					<span class="inline-flex size-7 items-center justify-center rounded-full bg-accent-soft text-xs font-semibold text-accent-ink">
						{orgSlug.slice(0, 1).toUpperCase()}
					</span>
					<span class="text-xs font-semibold text-ink">{orgSlug}</span>
				</div>

				{#if activeMedia}
					{#if isVideoMediaUrl(activeMedia)}
						<video
							src={activeMedia}
							controls
							playsinline
							preload="metadata"
							class="mt-4 aspect-[4/3] w-full rounded-2xl bg-black object-cover"
						>
							<track kind="captions" />
						</video>
					{:else}
						<img
							src={activeMedia}
							alt={title || 'Vista previa'}
							width="400"
							height="320"
							class="mt-4 aspect-[4/3] w-full rounded-2xl object-cover"
						/>
					{/if}
				{:else}
					<div class="mt-4 flex aspect-[4/3] w-full items-center justify-center rounded-2xl bg-surface text-ink-muted">
						<ImageIcon class="size-7" aria-hidden="true" />
					</div>
				{/if}

				<p class="mt-4 text-sm font-semibold text-ink">{title || 'Título de tu publicación'}</p>
				<p class="mt-1 whitespace-pre-line text-xs leading-relaxed text-ink-secondary">
					{caption || 'Tu texto aparecerá aquí.'}
				</p>
			</div>

			{#if editingPost && onDeleted}
				<form
					method="POST"
					action="?/deletePost"
					use:enhance={() => {
						return async ({ result }) => {
							if (result.type === 'success') onDeleted?.();
						};
					}}
					class="flex justify-end"
				>
					<input type="hidden" name="organizationId" value={orgId} />
					<input type="hidden" name="postId" value={editingPost.id} />
					<button
						type="submit"
						class="inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-card px-3.5 text-xs font-medium text-amber-ink hover:bg-peach-soft/40"
					>
						<Trash2 class="size-3.5" aria-hidden="true" />
						<span>Eliminar publicación</span>
					</button>
				</form>
			{/if}
		</div>
	</div>
</div>
