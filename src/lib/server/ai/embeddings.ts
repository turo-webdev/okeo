import { GoogleGenAI } from '@google/genai';
import { env } from '$env/dynamic/private';
import { GEMINI_EMBEDDING_MODEL } from './transport';

export async function generateTextEmbedding(
	text: string
): Promise<{ values: number[]; inputTokens: number } | null> {
	const apiKey = env.GEMINI_API_KEY?.trim();
	const cleanText = text.trim().slice(0, 8000);
	if (!apiKey || !cleanText) return null;

	try {
		const ai = new GoogleGenAI({ apiKey, httpOptions: { timeout: 12_000 } });
		const response = await ai.models.embedContent({
			model: GEMINI_EMBEDDING_MODEL,
			contents: cleanText,
			config: { outputDimensionality: 768 }
		});
		const values = response.embeddings?.[0]?.values;
		if (!Array.isArray(values) || values.length !== 768) {
			return null;
		}
		const inputTokens = Math.max(
			0,
			Number(response.usageMetadata?.totalTokenCount ?? Math.ceil(cleanText.length / 4)) || 0
		);
		return { values, inputTokens };
	} catch (err) {
		console.warn(
			'[ai/client] Fallo al generar embedding (continuando con FTS simple):',
			err instanceof Error ? err.message : err
		);
		return null;
	}
}

