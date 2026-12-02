import { describe, expect, it } from 'vitest';
import {
	deriveContactLifecycle,
	isStageWonOutcome,
	isWithinMeta24hWindow
} from '$lib/server/ai/processor';
import {
	deriveContactLifecycle as deriveLifecycleDirect,
	isStageWonOutcome as isStageWonDirect,
	isWithinMeta24hWindow as isWithin24hDirect
} from '$lib/server/ai/qualification';
import { isMockExternalAccountId } from '$lib/server/channels/config';
import { isUuid } from '$lib/server/ids';
import { formatBytesCompact } from '$lib/utils/format';

describe('Sprint 3 refactor: consolidated helpers & extracted qualification module', () => {
	it('validates canonical UUIDs via centralized isUuid helper', () => {
		expect(isUuid('550e8400-e29b-41d4-a716-446655440000')).toBe(true);
		expect(isUuid('  550e8400-e29b-41d4-a716-446655440000  ')).toBe(true);
		expect(isUuid('org_demo')).toBe(false);
		expect(isUuid(null)).toBe(false);
		expect(isUuid(undefined)).toBe(false);
	});

	it('identifies mock and empty external account IDs uniformly', () => {
		expect(isMockExternalAccountId(null)).toBe(true);
		expect(isMockExternalAccountId('')).toBe(true);
		expect(isMockExternalAccountId('acc_mock_1')).toBe(true);
		expect(isMockExternalAccountId('acc_ws_2')).toBe(true);
		expect(isMockExternalAccountId('acc_ct_3')).toBe(true);
		expect(isMockExternalAccountId('acc_live_98765')).toBe(false);
	});

	it('formats compact byte sizes consistently', () => {
		expect(formatBytesCompact(0)).toBe('0 KB');
		expect(formatBytesCompact(512)).toBe('512 B');
		expect(formatBytesCompact(2048)).toBe('2 KB');
		expect(formatBytesCompact(1_572_864)).toBe('1.5 MB');
	});

	it('re-exports qualification helpers identically from processor.ts and qualification.ts', () => {
		expect(isStageWonOutcome).toBe(isStageWonDirect);
		expect(deriveContactLifecycle).toBe(deriveLifecycleDirect);
		expect(isWithinMeta24hWindow).toBe(isWithin24hDirect);

		expect(isStageWonDirect({ is_terminal: true, terminal_outcome: 'won' })).toBe(true);
		expect(
			deriveLifecycleDirect({
				hasWonDeal: false,
				hasOpenDeal: true,
				contactTags: [],
				leadScore: 0
			})
		).toBe('returning_lead');
	});
});
