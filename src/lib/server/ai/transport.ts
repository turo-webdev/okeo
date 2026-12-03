import { env } from '$env/dynamic/private';
import { GoogleGenAI } from '@google/genai';

export interface AiUsageTokens {
	inputTokens: number;
	outputTokens: number;
}

export const GEMINI_CHAT_MODEL = 'gemini-2.5-flash';
export const GEMINI_FALLBACK_CHAT_MODELS = ['gemini-2.5-flash-lite'] as const;
export const GEMINI_EMBEDDING_MODEL = 'gemini-embedding-001';
/** Obligatorio para proteger el margen de $9 USD/canal/mes (AGENTS.md §5). */
export const GEMINI_THINKING_BUDGET = 0;

export function getConfiguredGeminiModel(): string {
	return env.GEMINI_CHAT_MODEL?.trim() || GEMINI_CHAT_MODEL;
}

function buildCandidateModels(): string[] {
	const configuredModel = env.GEMINI_CHAT_MODEL?.trim();
	return configuredModel
		? Array.from(new Set([configuredModel, GEMINI_CHAT_MODEL]))
		: Array.from(new Set([GEMINI_CHAT_MODEL, ...GEMINI_FALLBACK_CHAT_MODELS]));
}

export async function runWithGeminiFallback<T>(
	apiKey: string,
	exec: (ai: GoogleGenAI, model: string) => Promise<{ data: T; usage: AiUsageTokens }>
): Promise<{ data: T; model: string; usage: AiUsageTokens }> {
	const ai = new GoogleGenAI({ apiKey, httpOptions: { timeout: 18_000 } });
	const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
	const candidateModels = buildCandidateModels();

	let lastError: unknown = null;
	let stopCandidates = false;

	for (let i = 0; i < candidateModels.length && !stopCandidates; i++) {
		const model = candidateModels[i];
		const retryDelays = i === 0 ? [200, 500, 1000] : [];

		for (let attempt = 0; attempt <= retryDelays.length; attempt++) {
			try {
				const out = await exec(ai, model);
				return { data: out.data, model, usage: out.usage };
			} catch (err) {
				lastError = err;
				const message = err instanceof Error ? err.message : 'Error desconocido';
				const status =
					typeof err === 'object' && err !== null && 'status' in err
						? Number((err as { status?: unknown }).status)
						: NaN;

				const isAuthOrQuota =
					status === 401 ||
					status === 402 ||
					status === 403 ||
					status === 429 ||
					message.includes('402') ||
					message.includes('429') ||
					message.includes('API_KEY_INVALID') ||
					message.includes('PERMISSION_DENIED') ||
					message.includes('RESOURCE_EXHAUSTED') ||
					message.includes('prepayment credits are depleted');

				if (isAuthOrQuota) {
					stopCandidates = true;
					break;
				}

				const isNotFound =
					status === 404 || message.includes('404') || message.includes('no longer available');
				if (isNotFound) {
					break;
				}

				const isTransientError =
					status === 503 ||
					status === 504 ||
					message.includes('503') ||
					message.includes('504') ||
					message.includes('UNAVAILABLE') ||
					message.includes('DEADLINE_EXCEEDED');
				if (isTransientError) {
					if (attempt < retryDelays.length) {
						await sleep(retryDelays[attempt]);
						continue;
					}
					break;
				}

				stopCandidates = true;
				break;
			}
		}
	}

	const message = lastError instanceof Error ? lastError.message : 'Error desconocido';
	const status =
		typeof lastError === 'object' && lastError !== null && 'status' in lastError
			? Number((lastError as { status?: unknown }).status)
			: NaN;

	if (
		status === 402 ||
		message.includes('402') ||
		message.includes('prepayment credits are depleted')
	) {
		throw new Error(
			'Tu proyecto de Google AI Studio no tiene créditos disponibles (HTTP 402). Agrega saldo o usa una API key con Free Tier en https://ai.studio/projects.'
		);
	}
	if (
		status === 401 ||
		status === 403 ||
		message.includes('API_KEY_INVALID') ||
		message.includes('PERMISSION_DENIED')
	) {
		throw new Error(
			'La API key de Gemini no es válida o no tiene permisos para generar respuestas.'
		);
	}
	if (status === 429 || message.includes('429') || message.includes('RESOURCE_EXHAUSTED')) {
		throw new Error(
			'Límite de solicitudes de Gemini alcanzado (HTTP 429). Intenta de nuevo en unos segundos.'
		);
	}
	if (
		status === 503 ||
		status === 504 ||
		message.includes('503') ||
		message.includes('504') ||
		message.includes('UNAVAILABLE') ||
		message.includes('DEADLINE_EXCEEDED')
	) {
		throw new Error(
			'El modelo de Gemini está temporalmente lento o saturado (HTTP 503/504). Intenta de nuevo en unos segundos.'
		);
	}
	throw new Error(`No se pudo consultar Gemini: ${message}`);
}

export function isGeminiConfigured(): boolean {
	return Boolean(env.GEMINI_API_KEY?.trim());
}
