import { describe, expect, it, vi } from 'vitest';
import { MockChannelProvider } from '$lib/server/channels/mock';

vi.mock('$lib/server/channels/zernio', async (importOriginal) => {
	const actual = await importOriginal<typeof import('$lib/server/channels/zernio')>();
	return {
		...actual,
		getChannelProvider: () => new MockChannelProvider()
	};
});

import {
	ORG_PUBLIC_ID_REGEX,
	buildCanonicalOrgSlug,
	extractOrgPublicId,
	generateOrgPublicId,
	slugifyOrgName
} from '$lib/server/crm/org-slug';
import {
	createWorkspace,
	getOrganizationBySlug,
	updateWorkspaceInfo
} from '$lib/server/crm/memory';

describe('Canonical organization slugs and immutable public_id', () => {
	it('generates 6-char unambiguous public IDs and clean slugs', () => {
		const ids = new Set<string>();
		for (let i = 0; i < 40; i++) {
			const id = generateOrgPublicId();
			expect(id).toMatch(ORG_PUBLIC_ID_REGEX);
			ids.add(id);
		}
		expect(ids.size).toBeGreaterThan(35);

		expect(slugifyOrgName('Tacos Fer — Sucursal Centro!')).toBe('tacos-fer-sucursal-centro');
		expect(slugifyOrgName('Café Éxito')).toBe('cafe-exito');
		expect(buildCanonicalOrgSlug('Tacos Fer', '7k9x2m')).toBe('tacos-fer-7k9x2m');

		// Reserved root path names never collide with SvelteKit top-level routes
		expect(buildCanonicalOrgSlug('Login', '7k9x2m')).toBe('login-7k9x2m');
		expect(buildCanonicalOrgSlug('API', '8p3q4r')).toBe('api-8p3q4r');
		expect(buildCanonicalOrgSlug('Onboarding', '9m2n5t')).toBe('onboarding-9m2n5t');
	});

	it('extracts public_id from canonical slugs and direct IDs', () => {
		expect(extractOrgPublicId('tacos-fer-7k9x2m')).toBe('7k9x2m');
		expect(extractOrgPublicId('7k9x2m')).toBe('7k9x2m');
		expect(extractOrgPublicId('sin-sufijo-abc')).toBeNull();
		expect(extractOrgPublicId('tacos-fer-0o1l99')).toBeNull();
	});

	it('gives two same-named orgs distinct slugs without -2, updates slug on rename, and resolves old URLs via public_id', async () => {
		const orgA = await createWorkspace({
			userId: 'usr_arturo',
			name: 'Tacos Fer',
			platform: 'whatsapp',
			industry: 'Alimentos',
			language: 'es',
			autoReplyEnabled: false,
			initialKnowledge: ''
		});
		const orgB = await createWorkspace({
			userId: 'usr_arturo',
			name: 'Tacos Fer',
			platform: 'whatsapp',
			industry: 'Alimentos',
			language: 'es',
			autoReplyEnabled: false,
			initialKnowledge: ''
		});

		expect(orgA.public_id).toMatch(ORG_PUBLIC_ID_REGEX);
		expect(orgB.public_id).toMatch(ORG_PUBLIC_ID_REGEX);
		expect(orgA.public_id).not.toBe(orgB.public_id);
		expect(orgA.slug).toBe(`tacos-fer-${orgA.public_id}`);
		expect(orgB.slug).toBe(`tacos-fer-${orgB.public_id}`);
		expect(orgB.slug).not.toMatch(/^tacos-fer-\d+$/);

		const oldSlugA = orgA.slug;
		const renamed = updateWorkspaceInfo({
			organizationId: orgA.id,
			name: 'Taquería Fernando Centro',
			industry: 'Alimentos',
			currency: 'MXN',
			language: 'es'
		});

		expect(renamed.public_id).toBe(orgA.public_id);
		expect(renamed.slug).toBe(`taqueria-fernando-centro-${orgA.public_id}`);

		// Resolves both the new canonical slug, the old slug, and bare public_id
		expect(getOrganizationBySlug(renamed.slug)?.id).toBe(orgA.id);
		expect(getOrganizationBySlug(oldSlugA)?.id).toBe(orgA.id);
		expect(getOrganizationBySlug(orgA.public_id)?.id).toBe(orgA.id);
	});

	it('persists desiredChannelSlots when creating a workspace with multi-select onboarding', async () => {
		const orgMulti = await createWorkspace({
			userId: 'usr_arturo',
			name: 'Clínica Multi',
			platform: 'instagram',
			desiredChannelSlots: 3,
			industry: 'Salud',
			language: 'es',
			autoReplyEnabled: true,
			initialKnowledge: ''
		});

		expect(orgMulti.channel_slots).toBe(3);
	});
});
