import type { ExternalAdAccount } from '$lib/server/channels/provider';
import { error } from '@sveltejs/kit';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LiveMetaChannelRef } from '../sync';

const mocks = vi.hoisted(() => ({
	listAdAccounts: vi.fn(),
	isZernioConfigured: vi.fn(),
	getOrganizationBySlug: vi.fn(),
	requireOrgMembership: vi.fn(),
	listWorkspaceChannels: vi.fn(),
	getAdsOverviewData: vi.fn()
}));

vi.mock('$lib/server/channels/zernio', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/server/channels/zernio')>()),
	getChannelProvider: () => ({ listAdAccounts: mocks.listAdAccounts }),
	isZernioConfigured: mocks.isZernioConfigured
}));
vi.mock('$lib/server/crm/repository', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/server/crm/repository')>()),
	getOrganizationBySlug: mocks.getOrganizationBySlug,
	requireOrgMembership: mocks.requireOrgMembership,
	listWorkspaceChannels: mocks.listWorkspaceChannels
}));

vi.mock('$lib/server/crm/ads-context', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/server/crm/ads-context')>()),
	getAdsOverviewData: mocks.getAdsOverviewData
}));

import { actions, load } from '../../../../routes/(app)/[orgSlug]/ads/+page.server';
import { loadAdAccounts } from '../accounts';

const org = { id: '11111111-1111-4111-8111-111111111111', slug: 'test-workspace' };
const liveChannel: LiveMetaChannelRef = {
	status: 'active',
	platform: 'instagram',
	external_account_id: 'live_instagram'
};
const account: ExternalAdAccount = {
	adAccountId: 'act_1',
	name: 'Test account',
	currency: 'MXN',
	externalAccountId: liveChannel.external_account_id,
	platform: 'instagram'
};
const adsData = Object.fromEntries(
	[
		'campaigns',
		'posts',
		'conversations',
		'contacts',
		'deals',
		'stages',
		'capiDestinations',
		'conversionEvents',
		'trackingSites',
		'salesSources'
	].map((key) => [key, []])
);

function locals(user: { id: string } | null = { id: 'user_1' }) {
	return { authMode: 'supabase', safeGetSession: async () => ({ user }) } as App.Locals;
}

async function discover(organizationId: string | null = org.id, actionLocals = locals()) {
	const body = new FormData();
	if (organizationId !== null) body.set('organizationId', organizationId);
	return actions.loadAdAccounts({
		request: new Request(`https://app.okeo.ai/${org.slug}/ads?/loadAdAccounts`, {
			method: 'POST',
			body
		}),
		params: { orgSlug: org.slug },
		locals: actionLocals
	} as Parameters<typeof actions.loadAdAccounts>[0]);
}

beforeEach(() => {
	vi.resetAllMocks();
	mocks.isZernioConfigured.mockReturnValue(true);
	mocks.getOrganizationBySlug.mockResolvedValue(org);
	mocks.requireOrgMembership.mockResolvedValue({ org, effectiveRole: 'agent' });
	mocks.listWorkspaceChannels.mockResolvedValue([liveChannel]);
	mocks.getAdsOverviewData.mockResolvedValue(adsData);
	mocks.listAdAccounts.mockResolvedValue([account]);
});

describe('Ads page loads', () => {
	it.each(['campaigns', 'results'])('%s does not discover advertising accounts', async (tab) => {
		const result = await load({
			parent: async () => ({ org, effectiveRole: 'agent', channels: [liveChannel] }),
			url: new URL(`https://app.okeo.ai/${org.slug}/ads?tab=${tab}`),
			locals: locals(),
			depends: vi.fn()
		} as unknown as Parameters<typeof load>[0]);
		expect(result).toMatchObject({ activeTab: tab, campaigns: [] });
		expect(mocks.getAdsOverviewData).toHaveBeenCalledExactlyOnceWith(org.id, expect.anything());
		expect(mocks.listAdAccounts).not.toHaveBeenCalled();
		expect(mocks.listWorkspaceChannels).not.toHaveBeenCalled();
	});

	it('normalizes an unknown tab to Campaigns for the scoped data load', async () => {
		const result = await load({
			parent: async () => ({ org, effectiveRole: 'agent', channels: [liveChannel] }),
			url: new URL(`https://app.okeo.ai/${org.slug}/ads?tab=unknown`),
			locals: locals(),
			depends: vi.fn()
		} as unknown as Parameters<typeof load>[0]);
		expect(result).toMatchObject({ activeTab: 'campaigns' });
		expect(mocks.getAdsOverviewData).toHaveBeenCalledExactlyOnceWith(org.id, expect.anything());
	});

	it('does not read Ads data when the layout denies workspace access', async () => {
		const result = await load({
			parent: async () => ({ accessDenied: true }),
			url: new URL(`https://app.okeo.ai/${org.slug}/ads`),
			locals: locals(),
			depends: vi.fn()
		} as unknown as Parameters<typeof load>[0]);
		expect(result).toEqual({ denied: true });
		expect(mocks.getAdsOverviewData).not.toHaveBeenCalled();
		expect(mocks.listAdAccounts).not.toHaveBeenCalled();
	});
});

describe('on-demand account discovery action', () => {
	it('checks agent access and loads only the resolved workspace channels', async () => {
		expect(await discover()).toEqual({ adAccounts: [account], adAccountsError: null });
		expect(mocks.getOrganizationBySlug).toHaveBeenCalledWith(org.slug, expect.anything());
		expect(mocks.requireOrgMembership).toHaveBeenCalledWith(
			org.id,
			'user_1',
			'agent',
			undefined,
			expect.anything()
		);
		expect(mocks.listWorkspaceChannels).toHaveBeenCalledWith(org.id, expect.anything());
		expect(mocks.listAdAccounts).toHaveBeenCalledExactlyOnceWith({
			externalAccountId: 'live_instagram',
			platform: 'instagram'
		});
	});

	it.each([null, 'another-workspace'])('rejects an invalid organization ID: %s', async (id) => {
		expect(await discover(id)).toMatchObject({ status: 400 });
		expect(mocks.listWorkspaceChannels).not.toHaveBeenCalled();
		expect(mocks.listAdAccounts).not.toHaveBeenCalled();
	});

	it('rejects anonymous sessions before loading accounts', async () => {
		await expect(discover(org.id, locals(null))).rejects.toMatchObject({ status: 401 });
		expect(mocks.listAdAccounts).not.toHaveBeenCalled();
	});

	it('does not load accounts when membership denies access', async () => {
		mocks.requireOrgMembership.mockImplementation(() => {
			throw error(403, 'Acceso denegado');
		});
		await expect(discover()).rejects.toMatchObject({ status: 403 });
		expect(mocks.listWorkspaceChannels).not.toHaveBeenCalled();
		expect(mocks.listAdAccounts).not.toHaveBeenCalled();
	});

	it('does not call the provider outside live mode', async () => {
		mocks.isZernioConfigured.mockReturnValue(false);
		expect(await discover()).toEqual({ adAccounts: [], adAccountsError: null });
		expect(mocks.listWorkspaceChannels).not.toHaveBeenCalled();
		expect(mocks.listAdAccounts).not.toHaveBeenCalled();
	});
});

describe('account discovery results', () => {
	it('ignores disconnected, unsupported and demo channels', async () => {
		const channels: LiveMetaChannelRef[] = [
			{ ...liveChannel, status: 'disconnected' },
			{ ...liveChannel, platform: 'whatsapp' },
			{ ...liveChannel, external_account_id: 'acc_ws_ig' }
		];
		expect(await loadAdAccounts(channels)).toEqual({ adAccounts: [], adAccountsError: null });
		expect(mocks.listAdAccounts).not.toHaveBeenCalled();
	});

	it('queries each live channel once and deduplicates shared accounts', async () => {
		const channels: LiveMetaChannelRef[] = [
			liveChannel,
			{ ...liveChannel, platform: 'facebook', external_account_id: 'live_facebook' }
		];
		expect(await loadAdAccounts(channels)).toEqual({
			adAccounts: [account],
			adAccountsError: null
		});
		expect(mocks.listAdAccounts).toHaveBeenCalledTimes(2);
		expect(mocks.listAdAccounts).toHaveBeenNthCalledWith(2, {
			externalAccountId: 'live_facebook',
			platform: 'facebook'
		});
	});

	it('preserves usable accounts when another channel fails', async () => {
		mocks.listAdAccounts.mockRejectedValueOnce(new Error('Provider failed'));
		expect(
			await loadAdAccounts([liveChannel, { ...liveChannel, external_account_id: 'other_live' }])
		).toEqual({ adAccounts: [account], adAccountsError: null });
	});

	it('returns a retryable message without leaking provider details', async () => {
		mocks.listAdAccounts.mockRejectedValue(new Error('Provider internal details'));
		const result = await discover();
		expect(result).toEqual({
			adAccounts: [],
			adAccountsError: 'No se pudieron cargar las cuentas publicitarias. Intenta de nuevo.'
		});
	});
});
