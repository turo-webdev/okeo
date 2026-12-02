<script lang="ts">
	import { enhance } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import { optimizeContentMediaFile } from '$lib/client/image-optimizer';
	import { markWorkspaceViewsStale } from '$lib/client/workspace-cache';
	import SidePanel from '$lib/components/ui/SidePanel.svelte';
	import type { Profile } from '$lib/types/domain';
	import { Upload } from 'lucide-svelte';

	interface Props {
		open: boolean;
		onClose: () => void;
		orgSlug: string;
		user: Profile;
		form?: { ok?: boolean; action?: string; error?: string } | null;
	}

	let { open, onClose, orgSlug, user, form }: Props = $props();

	let fullName = $state('');
	let avatarPreviewUrl = $state<string | null>(null);
	let uploadingAvatar = $state(false);
	let avatarNotice = $state<string | null>(null);
	let avatarError = $state<string | null>(null);
	let fileInputEl = $state<HTMLInputElement | null>(null);

	$effect(() => {
		if (open) {
			fullName = user.full_name;
			avatarPreviewUrl = user.avatar_url;
		}
	});

	async function handleAvatarSelected(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		if (!file || uploadingAvatar) return;

		uploadingAvatar = true;
		avatarNotice = null;
		avatarError = null;
		try {
			const optimized = await optimizeContentMediaFile(file);
			const fd = new FormData();
			fd.set('file', optimized.file);

			const res = await fetch('/api/profile/avatar', {
				method: 'POST',
				body: fd
			});
			const payload = (await res.json().catch(() => ({}))) as {
				ok?: boolean;
				avatarUrl?: string;
				error?: string;
			};
			if (!res.ok || !payload.ok || !payload.avatarUrl) {
				avatarError = payload.error ?? 'No se pudo subir la foto de perfil.';
				return;
			}

			avatarPreviewUrl = payload.avatarUrl;
			avatarNotice = 'Foto de perfil actualizada.';
			markWorkspaceViewsStale(orgSlug, ['settings', 'inbox']);
			await invalidateAll();
		} catch {
			avatarError = 'Error de red al subir la foto de perfil.';
		} finally {
			uploadingAvatar = false;
			input.value = '';
		}
	}
</script>

<SidePanel {open} title="Mi perfil" onClose={onClose}>
	<div class="space-y-6">
		<div class="flex items-center gap-4 rounded-xl border border-border bg-canvas p-4">
			{#if avatarPreviewUrl}
				<img
					src={avatarPreviewUrl}
					alt={user.full_name}
					width="56"
					height="56"
					class="size-14 shrink-0 rounded-full border border-border object-cover"
				/>
			{:else}
				<span
					class="inline-flex size-14 shrink-0 items-center justify-center rounded-full bg-accent-soft text-base font-semibold text-accent-ink"
				>
					{user.initials}
				</span>
			{/if}

			<div class="min-w-0 flex-1">
				<p class="truncate text-sm font-semibold text-ink">{user.full_name}</p>
				<p class="truncate text-xs text-ink-muted">{user.email}</p>
				<div class="mt-2.5">
					<input
						bind:this={fileInputEl}
						type="file"
						accept="image/jpeg,image/png,image/webp"
						onchange={handleAvatarSelected}
						class="hidden"
					/>
					<button
						type="button"
						disabled={uploadingAvatar}
						onclick={() => fileInputEl?.click()}
						class="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-medium text-ink transition-colors hover:bg-surface disabled:opacity-50"
					>
						<Upload class="size-3.5" aria-hidden="true" />
						<span>{uploadingAvatar ? 'Subiendo...' : 'Cambiar foto'}</span>
					</button>
				</div>
			</div>
		</div>

		{#if avatarNotice}
			<p role="status" class="rounded-lg bg-sage-soft px-3 py-2 text-xs text-ink">
				✓ {avatarNotice}
			</p>
		{/if}
		{#if avatarError}
			<p role="alert" class="rounded-lg border border-note-border bg-note-soft px-3 py-2 text-xs text-amber-ink">
				{avatarError}
			</p>
		{/if}

		<form
			method="POST"
			action="?/updateProfile"
			use:enhance={() => {
				return async ({ result, update }) => {
					if (result.type === 'success') {
						markWorkspaceViewsStale(orgSlug, ['settings', 'inbox']);
						await invalidateAll();
					}
					await update();
				};
			}}
			class="space-y-4"
		>
			<div>
				<label for="profile-full-name" class="block text-xs font-medium text-ink-secondary">
					Nombre completo
				</label>
				<input
					id="profile-full-name"
					name="fullName"
					type="text"
					required
					minlength="2"
					maxlength="120"
					bind:value={fullName}
					class="mt-1 h-10 w-full rounded-lg border border-border px-3 text-sm text-ink"
				/>
			</div>

			<div>
				<span class="block text-xs font-medium text-ink-secondary">Correo</span>
				<p class="mt-1 rounded-lg border border-border bg-surface/50 px-3 py-2.5 text-sm text-ink-muted">
					{user.email}
				</p>
			</div>

			{#if form?.error && form?.action === 'updateProfile'}
				<p role="alert" class="text-xs text-amber-ink">{form.error}</p>
			{:else if form?.ok && form?.action === 'updateProfile'}
				<p role="status" class="text-xs text-sage-ink">✓ Nombre actualizado.</p>
			{/if}

			<button
				type="submit"
				class="h-10 w-full rounded-lg bg-cta text-sm font-medium text-white hover:bg-cta-hover"
			>
				Guardar perfil
			</button>
		</form>
	</div>
</SidePanel>
