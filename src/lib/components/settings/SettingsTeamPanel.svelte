<script lang="ts">
	import { enhance } from '$app/forms';
	import { markWorkspaceViewsStale } from '$lib/client/workspace-cache';
	import SidePanel from '$lib/components/ui/SidePanel.svelte';
	import type {
		Organization,
		OrganizationInvitation,
		OrganizationMember,
		RoleChangeRequest
	} from '$lib/types/domain';
	import { formatRoleLabel } from '$lib/utils/format';
	import { Check, Copy } from 'lucide-svelte';

	interface TeamFormState {
		error?: string;
		action?: string;
		createdInvitation?: OrganizationInvitation;
		emailDelivery?: {
			provider?: string;
			sent?: boolean;
			error?: string;
		};
	}

	interface Props {
		open: boolean;
		onClose: () => void;
		org: Organization;
		members: OrganizationMember[];
		invitations: OrganizationInvitation[];
		roleChangeRequests: RoleChangeRequest[];
		canManage: boolean;
		form: TeamFormState | null | undefined;
	}

	let {
		open,
		onClose,
		org,
		members,
		invitations,
		roleChangeRequests,
		canManage,
		form
	}: Props = $props();

	let copiedInviteId = $state<string | null>(null);
	let inviteEmail = $state('');
	let sendingInvite = $state(false);
	let resendingInviteId = $state<string | null>(null);

	let pendingInvs = $derived(invitations.filter((i) => i.status === 'pending'));

	async function copyInviteLink(id: string, inviteToken: string) {
		const url = `${window.location.origin}/invite/${inviteToken}`;
		await navigator.clipboard?.writeText(url);
		copiedInviteId = id;
		setTimeout(() => (copiedInviteId = null), 2000);
	}
</script>

<SidePanel
	{open}
	title="Equipo"
	subtitle="Usuarios ilimitados incluidos sin costo por asiento."
	widthClass="lg:w-[370px]"
	{onClose}
>
	<div class="space-y-6">
		<div class="divide-y divide-border">
			{#each members as member (member.user_id)}
				<div class="flex items-center justify-between gap-2 py-3 text-sm">
					<div class="min-w-0">
						<p class="truncate font-medium text-ink">{member.profile.full_name}</p>
						<p class="truncate text-[11px] text-ink-muted">{member.profile.email}</p>
					</div>
					{#if canManage && member.role !== 'owner'}
						<form method="POST" action="?/updateRole" use:enhance>
							<input type="hidden" name="organizationId" value={org.id} />
							<input type="hidden" name="userId" value={member.user_id} />
							<select
								name="role"
								aria-label="Rol de {member.profile.full_name}"
								onchange={(e) => e.currentTarget.form?.requestSubmit()}
								class="bg-transparent text-right text-xs text-ink-secondary"
							>
								<option value="admin" selected={member.role === 'admin'}>Admin</option>
								<option value="agent" selected={member.role === 'agent'}>Agente</option>
								<option value="viewer" selected={member.role === 'viewer'}>Solo lectura</option>
							</select>
						</form>
					{:else}
						<span class="text-xs text-ink-muted">{formatRoleLabel(member.role)}</span>
					{/if}
				</div>
			{/each}
		</div>

		{#if canManage && roleChangeRequests.length > 0}
			<div class="rounded-xl border border-border bg-sidebar p-4">
				<p class="text-xs font-semibold text-ink">Solicitudes de acceso</p>
				{#each roleChangeRequests as req (req.id)}
					<div class="mt-2.5 flex items-center justify-between gap-2 text-xs">
						<div>
							<p class="font-medium text-ink">{req.user_name}</p>
							<p class="text-ink-muted">Solicita {formatRoleLabel(req.requested_role)}</p>
						</div>
						<div class="flex items-center gap-1.5">
							<form method="POST" action="?/resolveRoleRequest" use:enhance>
								<input type="hidden" name="organizationId" value={org.id} />
								<input type="hidden" name="requestId" value={req.id} />
								<input type="hidden" name="approve" value="true" />
								<button type="submit" class="rounded-md bg-cta px-2.5 py-1 text-white">
									Aprobar
								</button>
							</form>
							<form method="POST" action="?/resolveRoleRequest" use:enhance>
								<input type="hidden" name="organizationId" value={org.id} />
								<input type="hidden" name="requestId" value={req.id} />
								<input type="hidden" name="approve" value="false" />
								<button type="submit" class="px-2 py-1 text-ink-muted hover:text-ink">
									Rechazar
								</button>
							</form>
						</div>
					</div>
				{/each}
			</div>
		{/if}

		{#if canManage}
			<form
				method="POST"
				action="?/inviteMember"
				use:enhance={() => {
					sendingInvite = true;
					return async ({ result, update }) => {
						sendingInvite = false;
						if (result.type === 'success') {
							inviteEmail = '';
							markWorkspaceViewsStale(org.slug, ['settings']);
						}
						await update();
					};
				}}
				class="space-y-3"
			>
				<input type="hidden" name="organizationId" value={org.id} />
				<p class="text-xs font-medium text-ink">Invita a tu equipo</p>
				<div class="flex gap-2">
					<label for="invite-email" class="visually-hidden">Correo de la persona</label>
					<input
						id="invite-email"
						name="email"
						type="email"
						required
						autocorrect="off"
						autocapitalize="none"
						spellcheck="false"
						bind:value={inviteEmail}
						placeholder="Correo de la persona"
						class="h-10 flex-1 rounded-lg border border-border px-3 text-xs"
					/>
					<select
						name="role"
						aria-label="Rol para invitación"
						class="h-10 rounded-lg border border-border px-2 text-xs"
					>
						<option value="agent">Agente</option>
						<option value="admin">Admin</option>
						<option value="viewer">Solo lectura</option>
					</select>
				</div>
				<button
					type="submit"
					disabled={sendingInvite}
					class="h-10 w-full rounded-lg bg-cta text-xs font-medium text-white hover:bg-cta-hover disabled:opacity-60"
				>
					{sendingInvite ? 'Creando invitación...' : 'Enviar invitación'}
				</button>
			</form>

			{#if form?.error && (form?.action === 'resendInvitation' || !form?.action)}
				<p
					role="alert"
					class="rounded-lg border border-note-border bg-note-soft px-3 py-2 text-xs text-amber-ink"
				>
					{form.error}
				</p>
			{/if}

			{#if form?.createdInvitation}
				{@const createdInv = form.createdInvitation}
				{@const delivery = form.emailDelivery}
				<div
					role="status"
					class="rounded-xl border border-border p-3.5 text-xs {delivery?.provider === 'resend' && !delivery.sent
						? 'border-note-border bg-note-soft/70'
						: 'bg-sage-soft/70'}"
				>
					<div
						class="flex items-center gap-1.5 font-medium {delivery?.provider === 'resend' && !delivery.sent
							? 'text-amber-ink'
							: 'text-sage-ink'}"
					>
						<Check class="size-3.5" aria-hidden="true" />
						<span>
							{#if delivery?.sent}
								Correo de invitación enviado
							{:else if delivery?.provider === 'resend'}
								Invitación creada, pero falló el envío por correo
							{:else}
								Enlace de invitación listo para compartir
							{/if}
						</span>
					</div>
					<p class="mt-1 text-ink">{createdInv.email}</p>
					<p class="text-ink-muted">
						{formatRoleLabel(createdInv.role)} · El enlace vence en 7 días.
					</p>
					{#if delivery?.provider === 'resend' && !delivery.sent && delivery.error}
						<p class="mt-1.5 text-[11px] text-amber-ink">
							{delivery.error}. Comparte el enlace manualmente:
						</p>
					{:else if !delivery?.sent}
						<p class="mt-1.5 text-[11px] text-ink-muted">
							Comparte este enlace directamente con la persona invitada.
						</p>
					{/if}
					<div class="mt-2.5 flex items-center gap-2">
						<button
							type="button"
							onclick={() => copyInviteLink(createdInv.id, createdInv.demo_token)}
							class="inline-flex items-center gap-1 rounded-md border border-border bg-canvas px-2.5 py-1 text-[11px]"
						>
							<Copy class="size-3" aria-hidden="true" />
							<span>{copiedInviteId === createdInv.id ? 'Copiado' : 'Copiar enlace'}</span>
						</button>
						<a
							href="/invite/{createdInv.demo_token}"
							class="text-[11px] font-medium text-ink hover:underline"
						>
							Probar enlace
						</a>
					</div>
				</div>
			{/if}

			{#if pendingInvs.length > 0}
				<div class="border-t border-border pt-4">
					<p class="text-xs text-ink-muted">Invitaciones pendientes</p>
					<div class="mt-2 space-y-2.5">
						{#each pendingInvs as inv (inv.id)}
							<div class="flex items-center justify-between gap-2 text-xs">
								<div class="min-w-0">
									<p class="truncate font-medium text-ink">{inv.email}</p>
									<p class="text-ink-muted">{formatRoleLabel(inv.role)}</p>
								</div>
								<div class="flex items-center gap-2.5">
									{#if inv.demo_token}
										<button
											type="button"
											onclick={() => copyInviteLink(inv.id, inv.demo_token)}
											class="text-ink-secondary hover:text-ink"
										>
											{copiedInviteId === inv.id ? 'Copiado' : 'Copiar'}
										</button>
									{/if}
									<form
										method="POST"
										action="?/resendInvitation"
										use:enhance={() => {
											resendingInviteId = inv.id;
											return async ({ result, update }) => {
												resendingInviteId = null;
												if (result.type === 'success') {
													markWorkspaceViewsStale(org.slug, ['settings']);
												}
												await update();
											};
										}}
									>
										<input type="hidden" name="organizationId" value={org.id} />
										<input type="hidden" name="invitationId" value={inv.id} />
										<button
											type="submit"
											disabled={resendingInviteId === inv.id}
											class="text-ink-secondary hover:text-ink disabled:opacity-50"
										>
											{resendingInviteId === inv.id ? 'Enviando...' : 'Reenviar'}
										</button>
									</form>
									<form
										method="POST"
										action="?/revokeInvitation"
										use:enhance={() => {
											return async ({ result, update }) => {
												if (result.type === 'success') {
													markWorkspaceViewsStale(org.slug, ['settings']);
												}
												await update();
											};
										}}
									>
										<input type="hidden" name="organizationId" value={org.id} />
										<input type="hidden" name="invitationId" value={inv.id} />
										<button type="submit" class="text-amber-ink hover:underline">
											Revocar
										</button>
									</form>
								</div>
							</div>
						{/each}
					</div>
				</div>
			{/if}
		{/if}

		<div class="border-t border-border pt-4 text-[11px] text-ink-secondary">
			<p class="font-medium text-ink">Roles en Equipo</p>
			<ul class="mt-2 space-y-1.5">
				<li><strong>Solo lectura:</strong> Consultar conversaciones y contactos.</li>
				<li><strong>Agente:</strong> Responder y gestionar oportunidades.</li>
				<li><strong>Admin:</strong> Gestionar equipo, canales y asistente.</li>
				<li><strong>Owner:</strong> Administrar el espacio y la suscripción.</li>
			</ul>
		</div>
	</div>
</SidePanel>
