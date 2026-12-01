import { describe, expect, it } from 'vitest';
import { computeOnboardingChecklist } from '$lib/utils/onboarding';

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
