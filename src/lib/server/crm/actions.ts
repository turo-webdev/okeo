import { error, fail, type ActionFailure } from '@sveltejs/kit';
import type { z } from 'zod';
import { getOrganizationBySlug, requireOrgMembership } from './repository';
import type { OrgRole } from '$lib/types/domain';

export async function requireMemberForAction(
	slug: string,
	locals: App.Locals,
	minRole: OrgRole
) {
	const { user } = await locals.safeGetSession();
	if (!user) throw error(401, 'Sesión requerida');
	const org = await getOrganizationBySlug(slug, locals);
	if (!org) throw error(404, 'Workspace no encontrado');
	return {
		user,
		...(await requireOrgMembership(org.id, user.id, minRole, undefined, locals))
	};
}

export function parseOrgFormData<TSchema extends z.ZodTypeAny>(
	orgId: string,
	schema: TSchema,
	rawInput: Record<string, unknown>,
	options?: { actionName?: string; fallbackError?: string }
):
	| { ok: true; data: z.infer<TSchema> }
	| { ok: false; failure: ActionFailure<{ action?: string; error: string }> } {
	const parsed = schema.safeParse(rawInput);
	const parsedOrgId =
		parsed.success && typeof (parsed.data as { organizationId?: unknown }).organizationId === 'string'
			? (parsed.data as { organizationId: string }).organizationId
			: null;

	if (!parsed.success || parsedOrgId !== orgId) {
		const message = parsed.success
			? 'Organización inválida'
			: (parsed.error.issues[0]?.message ?? options?.fallbackError ?? 'Datos inválidos');
		return {
			ok: false,
			failure: fail(400, {
				...(options?.actionName ? { action: options.actionName } : {}),
				error: message
			})
		};
	}

	return { ok: true, data: parsed.data };
}
