export const TRIAL_DAYS = 14;
export const TRIAL_INCLUDED_AI_REPLIES = 100;
export const TRIAL_KB_DOCUMENT_LIMIT = 5;

export const CHANNEL_PRICE_USD = 9;
export const CHANNEL_PLAN_LABEL = `$${CHANNEL_PRICE_USD} USD/canal/mes`;
export const CHANNEL_ACTIVATION_REQUIRED = `Activa tu plan (${CHANNEL_PLAN_LABEL}) en Configuración → Plan para conectar canales reales.`;
export const MXN_EXCHANGE_RATE = 21;
export const CHANNEL_PRICE_MXN = CHANNEL_PRICE_USD * MXN_EXCHANGE_RATE;
export const INCLUDED_AI_REPLIES_PER_CHANNEL = 1000;
export const AI_CREDIT_PACK_REPLIES = 1000;
export const AI_CREDIT_PACK_PRICE_USD = 6;
export const AI_CREDIT_PACK_PRICE_MXN = AI_CREDIT_PACK_PRICE_USD * MXN_EXCHANGE_RATE;
export const KB_DOCUMENTS_PER_CHANNEL = 15;
export const UNLIMITED_USERS = true;

export type BillingCurrency = 'MXN' | 'USD';

export function normalizeCurrency(currency?: string | null): BillingCurrency {
	return currency?.trim().toUpperCase() === 'USD' ? 'USD' : 'MXN';
}

export function getChannelUnitPrice(currency?: string | null): number {
	return normalizeCurrency(currency) === 'USD' ? CHANNEL_PRICE_USD : CHANNEL_PRICE_MXN;
}

export function getAiCreditPackPrice(currency?: string | null): number {
	return normalizeCurrency(currency) === 'USD'
		? AI_CREDIT_PACK_PRICE_USD
		: AI_CREDIT_PACK_PRICE_MXN;
}

export function calculateMonthlyTotal(channelSlots: number, currency?: string | null): number {
	return Math.max(1, channelSlots) * getChannelUnitPrice(currency);
}

export function formatCurrencyAmount(amount: number, currency?: string | null): string {
	const cur = normalizeCurrency(currency);
	const formatted = new Intl.NumberFormat('es-MX', { maximumFractionDigits: 0 }).format(amount);
	return `$${formatted} ${cur}`;
}
