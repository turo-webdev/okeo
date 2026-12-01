<script lang="ts">
	import { enhance } from '$app/forms';
	import SidePanel from '$lib/components/ui/SidePanel.svelte';
	import type { OrgRole, Organization } from '$lib/types/domain';
	import { formatRoleLabel } from '$lib/utils/format';

	const TIMEZONES = [
		'America/Mexico_City',
		'America/Monterrey',
		'America/Cancun',
		'America/Tijuana',
		'America/Bogota',
		'America/Lima',
		'America/Santiago',
		'America/Argentina/Buenos_Aires',
		'America/New_York',
		'America/Los_Angeles',
		'Europe/Madrid',
		'UTC'
	] as const;

	interface WorkspaceOrgItem {
		id: string;
		name: string;
		slug: string;
		role: OrgRole;
	}

	interface Props {
		open: boolean;
		onClose: () => void;
		org: Organization;
		organizations: WorkspaceOrgItem[];
		canManage: boolean;
	}

	let { open, onClose, org, organizations, canManage }: Props = $props();
</script>

<SidePanel {open} title="Workspace" {onClose}>
	<form method="POST" action="?/updateWorkspace" use:enhance class="space-y-4">
		<input type="hidden" name="organizationId" value={org.id} />
		<div>
			<label for="ws-name" class="block text-xs text-ink-muted">Nombre</label>
			<input
				id="ws-name"
				name="name"
				type="text"
				required
				disabled={!canManage}
				value={org.name}
				class="mt-1.5 h-10 w-full rounded-lg border border-border px-3 text-sm"
			/>
		</div>
		<div>
			<label for="ws-ind" class="block text-xs text-ink-muted">Rubro</label>
			<input
				id="ws-ind"
				name="industry"
				type="text"
				required
				disabled={!canManage}
				value={org.industry}
				class="mt-1.5 h-10 w-full rounded-lg border border-border px-3 text-sm"
			/>
		</div>
		<div class="grid grid-cols-2 gap-3">
			<div>
				<label for="ws-cur" class="block text-xs text-ink-muted">Moneda</label>
				<select
					id="ws-cur"
					name="currency"
					disabled={!canManage}
					value={org.currency}
					class="mt-1.5 h-10 w-full rounded-lg border border-border px-2.5 text-sm"
				>
					<option value="MXN">MXN</option>
					<option value="USD">USD</option>
				</select>
			</div>
			<div>
				<label for="ws-lang" class="block text-xs text-ink-muted">Idioma</label>
				<select
					id="ws-lang"
					name="language"
					disabled={!canManage}
					value={org.language}
					class="mt-1.5 h-10 w-full rounded-xl border border-border bg-canvas px-2.5 text-sm"
				>
					<option value="es">Español</option>
					<option value="en">English</option>
				</select>
			</div>
		</div>
		<div>
			<label for="ws-tz" class="block text-xs text-ink-muted">Zona horaria (IANA)</label>
			<select
				id="ws-tz"
				name="timezone"
				disabled={!canManage}
				value={org.timezone || 'America/Mexico_City'}
				class="mt-1.5 h-10 w-full rounded-xl border border-border bg-canvas px-2.5 text-sm"
			>
				{#each TIMEZONES as tz (tz)}
					<option value={tz}>{tz}</option>
				{/each}
				{#if org.timezone && !(TIMEZONES as readonly string[]).includes(org.timezone)}
					<option value={org.timezone}>{org.timezone}</option>
				{/if}
			</select>
		</div>
		{#if canManage}
			<button
				type="submit"
				class="h-10 w-full rounded-full bg-cta text-sm font-medium text-white hover:bg-cta-hover"
			>
				Guardar workspace
			</button>
		{/if}
	</form>

	<div class="mt-8 border-t border-border pt-5">
		<p class="text-xs text-ink-muted">Tus espacios</p>
		<ul class="mt-2 space-y-1.5">
			{#each organizations as o (o.id)}
				<li>
					<a
						href="/{o.slug}/settings?panel=workspace"
						class="flex items-center justify-between rounded-lg px-3 py-2 text-xs hover:bg-surface {o.id === org.id ? 'bg-accent-soft font-medium' : ''}"
					>
						<span>{o.name}</span>
						<span class="text-ink-muted">{formatRoleLabel(o.role)}</span>
					</a>
				</li>
			{/each}
		</ul>
		<a href="/onboarding" class="mt-3 inline-block text-xs font-medium text-ink hover:underline">
			+ Nuevo workspace
		</a>
	</div>
</SidePanel>
