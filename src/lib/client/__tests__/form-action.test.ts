import { beforeEach, expect, it, vi } from 'vitest';
import { postFormAction } from '../form-action';
const deserialize = vi.hoisted(() => vi.fn());
vi.mock('$app/forms', () => ({ deserialize }));
beforeEach(() => deserialize.mockReset());

it('uses the framework deserializer and returns decoded action data', async () => {
	const raw = '{"type":"success","data":"encoded-framework-data"}';
	deserialize.mockReturnValue({ type: 'success', data: { message: { id: 42 } } });
	const read = vi.fn(async () => new Response(raw));
	const result = await postFormAction('/org/inbox?/send', new FormData(), read);
	expect(deserialize).toHaveBeenCalledWith(raw);
	expect(result).toMatchObject({ ok: true, data: { message: { id: 42 } } });
});

it('does not report successful writes for failed or malformed action responses', async () => {
	deserialize
		.mockReturnValueOnce({ type: 'failure', data: { error: 'Invalid' } })
		.mockImplementationOnce(() => {
			throw new Error('Malformed');
		});
	const read = vi.fn(async () => new Response('{}'));
	expect((await postFormAction('/action', new FormData(), read)).ok).toBe(false);
	expect((await postFormAction('/action', new FormData(), read)).ok).toBe(false);
});
