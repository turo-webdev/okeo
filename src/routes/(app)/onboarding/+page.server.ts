import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { isOrganizationOnboardingComplete } from '$lib/server/billing/plans';
import { createChannelCheckoutSession, isStripeConfigured } from '$lib/server/billing/stripe';
import { listUserOrganizations, upsertOnboardingWorkspace } from '$lib/server/crm/repository';
import { completeOnboardingSchema } from '$lib/validation/schemas';

export const load: PageServerLoad = async ({ locals, url }) => {
	const { user } = await locals.safeGetSession();
	if (!user || locals.authMode !== 'supabase') {
		throw redirect(302, '/login?next=/onboarding');
	}

	const orgs = await listUserOrganizations(user.id, locals);
	const requestedOrg = url.searchParams.get('org')?.trim() ?? '';
	const isNewWorkspace = url.searchParams.get('new') === '1';

	const draftOrg = isNewWorkspace
		? null
		: (requestedOrg
				? orgs.find((o) => o.slug === requestedOrg || o.public_id === requestedOrg)
				: undefined) ??
			orgs.find((o) => !isOrganizationOnboardingComplete(o)) ??
			null;

	if (draftOrg && isOrganizationOnboardingComplete(draftOrg)) {
		throw redirect(302, `/${draftOrg.slug}/crm/inbox`);
	}

	const rawStep = Number(url.searchParams.get('step') ?? '1');
	const initialStep =
		Number.isInteger(rawStep) && rawStep >= 1 && rawStep <= 5
			? (rawStep as 1 | 2 | 3 | 4 | 5)
			: url.searchParams.get('billing') === 'canceled'
				? 5
				: 1;

	return {
		user,
		draftOrg,
		initialStep,
		billingCanceled: url.searchParams.get('billing') === 'canceled',
		stripeConfigured: isStripeConfigured()
	};
};

export const actions: Actions = {
	default: async ({ request, locals, url }) => {
		const { user } = await locals.safeGetSession();
		if (!user || locals.authMode !== 'supabase') {
			return fail(401, { error: 'Inicia sesión primero para continuar.' });
		}

		const fd = await request.formData();
		const rawJson = fd.get('onboardingJson');
		let payloadRaw: unknown = null;
		if (typeof rawJson === 'string' && rawJson.trim().length > 0) {
			try {
				payloadRaw = JSON.parse(rawJson);
			} catch {
				return fail(400, { error: 'No pudimos leer tus respuestas. Intenta de nuevo.' });
			}
		}

		const parsed = completeOnboardingSchema.safeParse(payloadRaw);
		if (!parsed.success) {
			return fail(400, { error: parsed.error.issues[0]?.message ?? 'Revisa tus datos antes de continuar.' });
		}

		const firstPlatform = parsed.data.selectedPlatforms.includes(parsed.data.firstPlatform)
			? parsed.data.firstPlatform
			: parsed.data.selectedPlatforms[0];

		const org = await upsertOnboardingWorkspace(
			{
				userId: user.id,
				payload: {
					...parsed.data,
					firstPlatform
				}
			},
			locals
		);

		if (org.stripe_subscription_id && org.subscription_status === 'active') {
			throw redirect(
				303,
				`/${org.slug}/settings?panel=canales&first=${encodeURIComponent(firstPlatform)}`
			);
		}

		if (!isStripeConfigured()) {
			return fail(503, {
				error: 'La pasarela de pagos (Stripe) no está disponible en este momento. Intenta más tarde.'
			});
		}

		try {
			const session = await createChannelCheckoutSession({
				organizationId: org.id,
				organizationName: org.name,
				email: parsed.data.ownerEmail,
				existingCustomerId: org.stripe_customer_id,
				channelSlots: parsed.data.selectedPlatforms.length,
				successUrl: `${url.origin}/${org.slug}/settings?panel=canales&billing=success&session_id={CHECKOUT_SESSION_ID}&first=${encodeURIComponent(firstPlatform)}`,
				cancelUrl: `${url.origin}/onboarding?org=${encodeURIComponent(org.slug)}&step=5&billing=canceled`
			});

			return {
				ok: true as const,
				checkoutUrl: session.checkoutUrl,
				orgSlug: org.slug
			};
		} catch (err) {
			console.error('[onboarding] createChannelCheckoutSession failed:', err);
			return fail(502, {
				error: 'No pudimos abrir el pago en Stripe. Intenta de nuevo en unos segundos.'
			});
		}
	}
};
