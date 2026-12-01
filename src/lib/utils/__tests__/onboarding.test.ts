import { describe, expect, it } from 'vitest';
import { buildOnboardingAiSeed } from '$lib/constants/onboarding';
import {
	calculateMonthlyTotal,
	CHANNEL_PRICE_MXN,
	formatCurrencyAmount,
	getChannelUnitPrice
} from '$lib/constants/plans';
import { isOrganizationOnboardingComplete } from '$lib/server/billing/plans';
import { computeOnboardingChecklist } from '$lib/utils/onboarding';
import { completeOnboardingSchema } from '$lib/validation/schemas';

describe('computeOnboardingChecklist', () => {
	it('computes 0/4 on empty workspace and gates channel setup for non-admin users', () => {
		const adminState = computeOnboardingChecklist({
			orgSlug: 'tacos-fer-abc123',
			activeChannelsCount: 0,
			knowledgeDocsCount: 0,
			postsCount: 0,
			conversationsCount: 0,
			canManage: true,
			canAct: true
		});

		expect(adminState.completedCount).toBe(0);
		expect(adminState.totalCount).toBe(4);
		expect(adminState.percent).toBe(0);
		expect(adminState.isComplete).toBe(false);
		expect(adminState.steps[0]).toMatchObject({
			id: 'channel',
			completed: false,
			ctaHref: '/tacos-fer-abc123/settings?panel=canales'
		});
		expect(adminState.steps[3]).toMatchObject({
			id: 'conversation',
			completed: false,
			ctaHref: '/tacos-fer-abc123/settings?panel=canales'
		});

		const viewerState = computeOnboardingChecklist({
			orgSlug: 'tacos-fer-abc123',
			activeChannelsCount: 0,
			knowledgeDocsCount: 0,
			postsCount: 0,
			conversationsCount: 0,
			canManage: false,
			canAct: false
		});

		expect(viewerState.steps[0]).toMatchObject({
			id: 'channel',
			ctaHref: null,
			ctaLabel: 'Requiere admin'
		});
		expect(viewerState.steps[1].ctaLabel).toBe('Ver asistente');
		expect(viewerState.steps[2].ctaHref).toBe('/tacos-fer-abc123/content');
		expect(viewerState.steps[3].ctaHref).toBeNull();
	});

	it('tracks partial progress and switches conversation CTA to refresh once a channel is active', () => {
		const partial = computeOnboardingChecklist({
			orgSlug: 'studio-nube-xyz789',
			activeChannelsCount: 1,
			knowledgeDocsCount: 2,
			postsCount: 0,
			conversationsCount: 0,
			canManage: true,
			canAct: true
		});

		expect(partial.completedCount).toBe(2);
		expect(partial.percent).toBe(50);
		expect(partial.isComplete).toBe(false);
		expect(partial.steps.map((s) => s.completed)).toEqual([true, true, false, false]);
		expect(partial.steps[3]).toMatchObject({
			id: 'conversation',
			ctaLabel: 'Actualizar Inbox',
			ctaHref: null
		});
	});

	it('marks isComplete=true and percent=100 when all 4 steps are done', () => {
		const done = computeOnboardingChecklist({
			orgSlug: 'studio-nube-xyz789',
			activeChannelsCount: 2,
			knowledgeDocsCount: 3,
			postsCount: 4,
			conversationsCount: 1,
			canManage: true,
			canAct: true
		});

		expect(done.completedCount).toBe(4);
		expect(done.percent).toBe(100);
		expect(done.isComplete).toBe(true);
		expect(done.steps.every((s) => s.completed)).toBe(true);
	});
});

describe('Typeform onboarding schema, gate and AI context seed', () => {
	it('validates complete onboarding answers, rejects bad WhatsApp, and generates AI KB context', () => {
		const valid = completeOnboardingSchema.safeParse({
			ownerName: 'Ana López',
			ownerEmail: 'ana@clinica.mx',
			ownerWhatsapp: '+52 55 1234 5678',
			businessName: 'Clínica Sonrisa',
			industry: 'Salud y clínicas',
			offerType: 'services',
			currency: 'MXN',
			language: 'es',
			offerSummary: 'Limpieza dental, resinas y ortodoncia invisible.',
			priceRange: 'Limpieza $700 MXN, ortodoncia desde $18,000 MXN',
			businessHours: 'Lunes a viernes de 9:00 a 18:00',
			botGoal: 'book_appointments',
			tone: 'professional',
			autoReplyEnabled: true,
			usedPlatforms: ['whatsapp', 'instagram', 'metaads'],
			selectedPlatforms: ['whatsapp', 'instagram'],
			firstPlatform: 'whatsapp'
		});

		expect(valid.success).toBe(true);
		if (valid.success) {
			const seed = buildOnboardingAiSeed(valid.data);
			expect(seed.businessContext).toContain('Clínica Sonrisa');
			expect(seed.kbContent).toContain('Limpieza dental');
			expect(seed.aiMode).toBe('auto');
			expect(seed.onboardingProfile.first_platform).toBe('whatsapp');
		}

		const badPhone = completeOnboardingSchema.safeParse({
			ownerName: 'Ana López',
			ownerEmail: 'ana@clinica.mx',
			ownerWhatsapp: 'abc',
			businessName: 'Clínica Sonrisa',
			industry: 'Salud y clínicas',
			offerType: 'services',
			offerSummary: 'Limpieza dental',
			botGoal: 'book_appointments',
			usedPlatforms: ['whatsapp'],
			selectedPlatforms: ['whatsapp'],
			firstPlatform: 'whatsapp'
		});
		expect(badPhone.success).toBe(false);
	});

	it('requires onboarding_completed_at or active Stripe subscription in isOrganizationOnboardingComplete', () => {
		expect(
			isOrganizationOnboardingComplete({
				onboarding_completed_at: null,
				billing_mode: 'trial',
				stripe_subscription_id: null,
				subscription_status: 'trialing'
			})
		).toBe(false);

		expect(
			isOrganizationOnboardingComplete({
				onboarding_completed_at: '2026-12-01T12:00:00.000Z',
				billing_mode: 'per_channel',
				stripe_subscription_id: null,
				subscription_status: 'active'
			})
		).toBe(true);

		expect(
			isOrganizationOnboardingComplete({
				onboarding_completed_at: null,
				billing_mode: 'per_channel',
				stripe_subscription_id: 'sub_live_1',
				subscription_status: 'active'
			})
		).toBe(true);
	});

	it('supports offerType="other" with custom model and calculates MXN pricing at 21x rate', () => {
		const saas = completeOnboardingSchema.safeParse({
			ownerName: 'Arturo Chavero',
			ownerEmail: 'arturo@okeo.ai',
			ownerWhatsapp: '+52 55 1234 5678',
			businessName: 'Okeo SaaS',
			industry: 'Software y SaaS',
			offerType: 'other',
			offerTypeCustom: 'Suscripción mensual SaaS B2B',
			currency: 'MXN',
			language: 'es',
			offerSummary: 'CRM omnicanal y asistente IA por canal conectado.',
			priceRange: 'Desde $189 MXN por canal',
			businessHours: 'Lunes a viernes de 9:00 a 18:00',
			botGoal: 'qualify_leads',
			tone: 'professional',
			autoReplyEnabled: true,
			usedPlatforms: ['instagram', 'tiktok'],
			selectedPlatforms: ['instagram', 'tiktok'],
			firstPlatform: 'instagram'
		});
		expect(saas.success).toBe(true);
		if (saas.success) {
			const seed = buildOnboardingAiSeed(saas.data);
			expect(seed.businessContext).toContain('Otro (Suscripción mensual SaaS B2B)');
			expect(seed.onboardingProfile.offer_type_custom).toBe('Suscripción mensual SaaS B2B');
		}

		expect(CHANNEL_PRICE_MXN).toBe(189);
		expect(getChannelUnitPrice('MXN')).toBe(189);
		expect(getChannelUnitPrice('USD')).toBe(9);
		expect(calculateMonthlyTotal(2, 'MXN')).toBe(378);
		expect(formatCurrencyAmount(378, 'MXN')).toBe('$378 MXN');
		expect(formatCurrencyAmount(18, 'USD')).toBe('$18 USD');
	});
});
