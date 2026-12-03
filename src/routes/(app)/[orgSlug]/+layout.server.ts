import { reconcileCheckoutSessionForOrg } from '$lib/server/billing/lifecycle';
import {
	isOrganizationOnboardingComplete,
	isOrganizationSubscriptionBlocked
} from '$lib/server/billing/plans';
import { isStripeConfigured } from '$lib/server/billing/stripe';
import { extractOrgPublicId } from '$lib/server/crm/org-slug';
import { getLayoutWorkspaceData, listUserOrganizations } from '$lib/server/crm/repository';
import { WORKSPACE_REVISION_COOKIE } from '$lib/server/workspace-revision';
import { hasMinRole } from '$lib/types/domain';
import { redirect } from '@sveltejs/kit';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async ({ params, locals, url, cookies, depends }) => {
	depends('okeo:workspace-layout');
	const auth = await locals.safeGetAuth();
	if (auth.authMode !== 'supabase' || !auth.userId) {
		const nextPath = `${url.pathname}${url.search}`;
		throw redirect(302, `/login?next=${encodeURIComponent(nextPath)}`);
	}

	let [{ user }, organizations] = await Promise.all([
		locals.safeGetSession(),
		listUserOrganizations(auth.userId, locals)
	]);
	if (!user) {
		const nextPath = `${url.pathname}${url.search}`;
		throw redirect(302, `/login?next=${encodeURIComponent(nextPath)}`);
	}

	if (organizations.length === 0) {
		throw redirect(302, '/onboarding');
	}

	const pubId = extractOrgPublicId(params.orgSlug);
	let matched =
		organizations.find((o) => o.slug === params.orgSlug) ??
		(pubId ? organizations.find((o) => o.public_id === pubId) : undefined);

	if (!matched) {
		return {
			accessDenied: true as const,
			deniedOrgName: params.orgSlug,
			user,
			organizations
		};
	}

	if (matched.slug !== params.orgSlug) {
		const suffix = url.pathname.slice(`/${params.orgSlug}`.length);
		throw redirect(302, `/${matched.slug}${suffix}${url.search}`);
	}

	let effectiveRole = matched.role;
	const billingParam = url.searchParams.get('billing');
	const sessionId = url.searchParams.get('session_id')?.trim() ?? '';
	const needsSubReconcile =
		billingParam === 'success' &&
		(!matched.stripe_subscription_id || !isOrganizationOnboardingComplete(matched));
	const needsCreditsReconcile = billingParam === 'credits_success';
	if (
		(needsSubReconcile || needsCreditsReconcile) &&
		sessionId.startsWith('cs_') &&
		hasMinRole(effectiveRole, 'admin') &&
		isStripeConfigured()
	) {
		try {
			const res = await reconcileCheckoutSessionForOrg({
				organizationId: matched.id,
				sessionId
			});
			if (res.synced) {
				locals.requestCache.clear();
				organizations = await listUserOrganizations(auth.userId, locals);
				matched =
					organizations.find((o) => o.id === matched?.id) ??
					organizations.find((o) => o.slug === params.orgSlug) ??
					matched;
				effectiveRole = matched.role;
			}
		} catch {
			// Nunca bloquear carga de pantalla si Stripe devuelve error transitorio; el webhook sincronizará en paralelo.
		}
	}

	if (!isOrganizationOnboardingComplete(matched)) {
		throw redirect(302, `/onboarding?org=${encodeURIComponent(matched.slug)}`);
	}

	const { role: _matchedRole, ...org } = matched;
	const layoutData = await getLayoutWorkspaceData(org, locals);

	const unreadBadge = layoutData.unreadBadge;
	const disconnectedChannel = layoutData.channels.find((c) => c.status === 'disconnected') ?? null;
	const quotaExhausted = Boolean(
		layoutData.usageSummary &&
			!org.ai_overage_enabled &&
			layoutData.usageSummary.usedAiReplies >= layoutData.usageSummary.includedAiReplies
	);
	const billingInactive = isOrganizationSubscriptionBlocked(org);

	return {
		accessDenied: false as const,
		loadNonce: `${user.id}:${org.id}:${effectiveRole}:${cookies.get(WORKSPACE_REVISION_COOKIE) || 'initial'}`,
		user,
		organizations,
		org,
		effectiveRole,
		unreadBadge,
		disconnectedChannel,
		quotaExhausted,
		billingInactive,
		members: layoutData.members,
		channels: layoutData.channels,
		usageSummary: layoutData.usageSummary
	};
};
