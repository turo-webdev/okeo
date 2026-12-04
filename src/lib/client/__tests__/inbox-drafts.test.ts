import { expect, it } from 'vitest';
import { createInboxDrafts } from '../inbox-drafts';

it('keeps text drafts separate when switching conversations and discards them on identity clear', () => {
	const drafts = createInboxDrafts();
	expect(drafts.select('rebe', { reply: '', note: '' })).toEqual({ reply: '', note: '' });
	expect(drafts.select('other', { reply: 'Reply for Rebe', note: 'Rebe note' })).toEqual({ reply: '', note: '' });
	expect(drafts.select('rebe', { reply: 'Other reply', note: '' })).toEqual({ reply: 'Reply for Rebe', note: 'Rebe note' });
	expect(drafts.select('rebe', { reply: 'Still typing', note: '' })).toBeNull();
	drafts.clear();
	expect(drafts.select('rebe', { reply: '', note: '' })).toEqual({ reply: '', note: '' });
});

it('restores a failed send to its original conversation without overwriting another draft', () => {
	const drafts = createInboxDrafts();
	drafts.select('rebe', { reply: '', note: '' });
	drafts.select('other', { reply: '', note: '' });
	drafts.restoreReply('rebe', 'Failed reply for Rebe');
	expect(drafts.select('rebe', { reply: 'Draft for Other', note: '' })?.reply).toBe('Failed reply for Rebe');
	expect(drafts.select('other', { reply: '', note: '' })?.reply).toBe('Draft for Other');
});
