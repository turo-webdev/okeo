import {
	AI_CREDIT_PACK_PRICE_MXN,
	AI_CREDIT_PACK_PRICE_USD,
	AI_CREDIT_PACK_REPLIES,
	CHANNEL_PRICE_MXN,
	CHANNEL_PRICE_USD,
	INCLUDED_AI_REPLIES_PER_CHANNEL,
	KB_DOCUMENTS_PER_CHANNEL,
	MXN_EXCHANGE_RATE,
	TRIAL_DAYS,
	TRIAL_INCLUDED_AI_REPLIES,
	TRIAL_KB_DOCUMENT_LIMIT,
	UNLIMITED_USERS,
	calculateMonthlyTotal,
	getAiCreditPackPrice,
	getChannelUnitPrice,
	normalizeCurrency
} from '$lib/constants/plans';
import type { Organization, OrgUsagePeriod } from '$lib/types/domain';

export {
	AI_CREDIT_PACK_PRICE_MXN,
	AI_CREDIT_PACK_PRICE_USD,
	AI_CREDIT_PACK_REPLIES,
	CHANNEL_PRICE_MXN,
	CHANNEL_PRICE_USD,
	INCLUDED_AI_REPLIES_PER_CHANNEL,
	KB_DOCUMENTS_PER_CHANNEL,
	MXN_EXCHANGE_RATE,
	TRIAL_DAYS,
	TRIAL_INCLUDED_AI_REPLIES,
	TRIAL_KB_DOCUMENT_LIMIT,
	UNLIMITED_USERS,
	getAiCreditPackPrice
};

export function isOrganizationTrialExpired(org: Pick<Organization, 'billing_mode' | 'trial_ends_at'>): boolean {
	if (org.billing_mode !== 'trial' || !org.trial_ends_at) return false;
	const ts = Date.parse(org.trial_ends_at);
	return Number.isFinite(ts) && ts < Date.now();
}

export function isOrganizationSubscriptionBlocked(
	org: Pick<Organization, 'subscription_status' | 'billing_mode' | 'trial_ends_at'>
): boolean {
	if (
		org.subscription_status === 'past_due' ||
		org.subscription_status === 'canceled' ||
		org.subscription_status === 'expired'
	) {
		return true;
	}
	return isOrganizationTrialExpired(org);
}

export function canOrganizationConnectRealChannels(
	org: Pick<Organization, 'billing_mode' | 'subscription_status' | 'trial_ends_at'>
): boolean {
	if (isOrganizationSubscriptionBlocked(org)) return false;
	return org.billing_mode === 'per_channel' && org.subscription_status === 'active';
}

export function isOrganizationOnboardingComplete(
	org: Pick<
		Organization,
		'onboarding_completed_at' | 'billing_mode' | 'stripe_subscription_id' | 'subscription_status'
	>
): boolean {
	if (org.onboarding_completed_at) return true;
	return (
		org.billing_mode === 'per_channel' &&
		Boolean(org.stripe_subscription_id) &&
		org.subscription_status === 'active'
	);
}

export function calculateIncludedAiReplies(org: Organization): number {
	if (org.billing_mode === 'trial') {
		return TRIAL_INCLUDED_AI_REPLIES;
	}
	return org.channel_slots * org.included_ai_replies_per_channel;
}

export function calculateMonthlyTotalUsd(channelSlots: number): number {
	return Math.max(1, channelSlots) * CHANNEL_PRICE_USD;
}

export function getUsageSummary(org: Organization, period: OrgUsagePeriod, activeChannelsCount: number) {
	const baseIncluded = period.included_ai_replies || calculateIncludedAiReplies(org);
	const bonus = Math.max(0, period.bonus_ai_replies ?? 0);
	const included = baseIncluded + bonus;
	const used = period.used_ai_replies;
	const remaining = Math.max(0, included - used);
	const percent = included > 0 ? Math.min(100, Math.round((used / included) * 100)) : 0;
	const currency = normalizeCurrency(org.currency);
	const channelPrice = getChannelUnitPrice(currency);
	const monthlyTotal =
		org.billing_mode === 'trial' ? 0 : calculateMonthlyTotal(org.channel_slots, currency);

	return {
		currency,
		channelPrice,
		monthlyTotal,
		channelPriceUsd: CHANNEL_PRICE_USD,
		monthlyTotalUsd: org.billing_mode === 'trial' ? 0 : calculateMonthlyTotalUsd(org.channel_slots),
		activeChannelsCount,
		channelSlots: org.channel_slots,
		includedAiReplies: included,
		baseIncludedAiReplies: baseIncluded,
		bonusAiReplies: bonus,
		usedAiReplies: used,
		remainingAiReplies: remaining,
		usagePercent: percent,
		unlimitedUsers: UNLIMITED_USERS
	};
}
