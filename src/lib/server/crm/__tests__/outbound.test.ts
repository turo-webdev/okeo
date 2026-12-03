import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	getConversationAndChannel: vi.fn(),
	updateConversationState: vi.fn(),
	sendManualMessage: vi.fn(),
	sendMessage: vi.fn()
}));

vi.mock('$lib/server/crm/repository', () => mocks);
vi.mock('$lib/server/channels/zernio', () => ({
	getChannelProvider: () => ({ sendMessage: mocks.sendMessage })
}));
vi.mock('$env/dynamic/private', () => ({ env: {} }));

import { deliverManualMessage, deliverWhatsAppTemplateMessage } from '../outbound';

const params = {
	organizationId: '11111111-1111-4111-8111-111111111111',
	conversationId: '22222222-2222-4222-8222-222222222222',
	userId: '33333333-3333-4333-8333-333333333333',
	body: 'El equipo continúa contigo.'
};
const locals = { supabase: null, authMode: 'supabase' } as App.Locals;

beforeEach(() => {
	vi.resetAllMocks();
	mocks.getConversationAndChannel.mockResolvedValue({
		conv: { platform: 'whatsapp', external_thread_id: 'thread_1', last_inbound_at: new Date().toISOString() },
		channel: { status: 'active', external_account_id: 'account_1' }
	});
	mocks.updateConversationState.mockResolvedValue({ ai_paused: true });
	mocks.sendMessage.mockResolvedValue({ externalMessageId: 'outbound_1' });
	mocks.sendManualMessage.mockResolvedValue({ id: 42 });
});

describe('human takeover before outbound delivery', () => {
	it('waits for the database pause before contacting the provider', async () => {
		let confirmPause!: () => void;
		const pausePending = new Promise<void>((resolve) => { confirmPause = resolve; });
		mocks.updateConversationState.mockReturnValue(pausePending);

		const delivery = deliverManualMessage(params, locals);
		await vi.waitFor(() => expect(mocks.updateConversationState).toHaveBeenCalled());
		expect(mocks.sendMessage).not.toHaveBeenCalled();
		expect(mocks.sendManualMessage).not.toHaveBeenCalled();
		expect(mocks.updateConversationState).toHaveBeenCalledWith({
			organizationId: params.organizationId,
			conversationId: params.conversationId,
			aiPaused: true
		}, locals);

		confirmPause();
		await expect(delivery).resolves.toEqual({ id: 42 });
		expect(mocks.sendMessage).toHaveBeenCalledTimes(1);
	});

	it.each(['manual', 'template'])('does not send a %s reply if persisting the pause fails', async (kind) => {
		mocks.updateConversationState.mockRejectedValue(new Error('database unavailable'));
		const delivery = kind === 'manual'
			? deliverManualMessage(params, locals)
			: deliverWhatsAppTemplateMessage({ ...params, templateName: 'follow_up', language: 'es' }, locals);
		await expect(delivery).rejects.toMatchObject({ statusCode: 503, code: 'AI_PAUSE_FAILED' });
		expect(mocks.sendMessage).not.toHaveBeenCalled();
		expect(mocks.sendManualMessage).not.toHaveBeenCalled();
	});

	it('keeps human control if the provider rejects the send', async () => {
		mocks.sendMessage.mockRejectedValue(new Error('provider unavailable'));
		await expect(deliverManualMessage(params, locals)).rejects.toMatchObject({ code: 'CHANNEL_SEND_FAILED' });
		expect(mocks.updateConversationState).toHaveBeenCalledTimes(1);
		expect(mocks.updateConversationState.mock.calls[0][0].aiPaused).toBe(true);
		expect(mocks.sendManualMessage).not.toHaveBeenCalled();
	});

	it('pauses before sending a WhatsApp template even outside the freeform window', async () => {
		mocks.getConversationAndChannel.mockResolvedValue({
			conv: { platform: 'whatsapp', external_thread_id: 'thread_1', last_inbound_at: '2020-01-01T00:00:00Z' },
			channel: { status: 'active', external_account_id: 'account_1' }
		});
		mocks.sendMessage.mockImplementation(async () => {
			expect(mocks.updateConversationState).toHaveBeenCalledTimes(1);
			return { externalMessageId: 'template_1' };
		});
		await deliverWhatsAppTemplateMessage({ ...params, templateName: 'follow_up', language: 'es' }, locals);
		expect(mocks.sendManualMessage).toHaveBeenCalledWith(expect.objectContaining({ externalMessageId: 'template_1' }), locals);
	});

	it('rejects invalid conversation/channel state without taking over or sending', async () => {
		mocks.getConversationAndChannel.mockResolvedValue({ conv: null, channel: null });
		await expect(deliverManualMessage(params, locals)).rejects.toMatchObject({ statusCode: 404 });
		expect(mocks.updateConversationState).not.toHaveBeenCalled();
		expect(mocks.sendMessage).not.toHaveBeenCalled();
	});
});
