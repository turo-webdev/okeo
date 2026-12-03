import { env } from '$env/dynamic/private';
import type { ContentPlatform, CopywriterStyle } from '$lib/types/domain';
import { Type } from '@google/genai';

import { GEMINI_THINKING_BUDGET, runWithGeminiFallback, type AiUsageTokens } from './transport';

import type { AiActiveEvent, AiKnowledgeSnippet } from './turn-types';

export interface CopywriterPostTurnInput {
	organizationName: string;
	businessContext: string;
	platform: ContentPlatform;
	topic: string;
	goal?: 'sell' | 'educate' | 'community' | 'launch';
	style: CopywriterStyle;
	extraInstructions?: string;
	knowledgeDocs: AiKnowledgeSnippet[];
	activeEvents?: AiActiveEvent[];
	audienceQuestions?: string[];
}

export interface CopywriterPostTurnResult {
	title: string;
	caption: string;
	hook: string;
	cta: string;
	hashtags: string[];
}

/**
 * Nook (Copywriter IA en Content): redacta título, gancho y caption usando el mismo conocimiento del workspace.
 */
export async function generateCopywriterPostTurn(
	input: CopywriterPostTurnInput
): Promise<{ result: CopywriterPostTurnResult; model: string; usage: AiUsageTokens }> {
	const cappedDocs = input.knowledgeDocs.slice(0, 4);
	const apiKey = env.GEMINI_API_KEY?.trim();
	if (!apiKey) {
		const cleanTopic = input.topic.trim() || `Novedades de ${input.organizationName}`;
		const hook = `¿Sabías esto sobre ${cleanTopic}?`;
		const cta =
			input.goal === 'sell'
				? 'Comenta INFO o mándanos DM y te pasamos todos los detalles.'
				: 'Cuéntanos en comentarios qué opinas o guarda este post.';
		return {
			result: {
				title: cleanTopic.slice(0, 72),
				hook,
				cta,
				hashtags: [
					'#okeo',
					`#${input.organizationName.toLowerCase().replace(/[^a-z0-9]/g, '') || 'negocio'}`
				],
				caption: `${hook}\n\nEn ${input.organizationName} te ayudamos con ${cleanTopic.toLowerCase()} de forma clara y directa.\n\n${cta}`
			},
			model: 'local-nook',
			usage: { inputTokens: 0, outputTokens: 0 }
		};
	}

	const styleLabels: Record<CopywriterStyle, string> = {
		conversational: 'cercano, humano y fácil de leer con párrafos breves',
		educational: 'didáctico y útil, enseñando valor práctico antes de vender',
		bold: 'directo, con gancho fuerte al inicio y enfoque claro a conversión',
		minimal: 'muy limpio, frases cortas y sin relleno'
	};

	const kbText =
		cappedDocs.length > 0
			? cappedDocs.map((d) => `[${d.title}]: ${d.content.slice(0, 450)}`).join('\n')
			: 'Sin documentos adicionales.';
	const questionsText =
		(input.audienceQuestions?.length ?? 0) > 0
			? `Dudas recientes reales de tu audiencia en comentarios:\n- ${input.audienceQuestions!.slice(0, 6).join('\n- ')}`
			: '';

	const { data, model, usage } = await runWithGeminiFallback(apiKey, async (ai, candidateModel) => {
		const response = await ai.models.generateContent({
			model: candidateModel,
			contents: [
				{
					role: 'user',
					parts: [
						{
							text: `Plataforma: ${input.platform}\nObjetivo: ${input.goal ?? 'educate'}\nTema o idea: ${input.topic}`
						}
					]
				}
			],
			config: {
				systemInstruction: [
					`Eres Nook, Copywriter estratégico de "${input.organizationName}".`,
					`Estilo obligatorio: ${styleLabels[input.style]}.`,
					input.businessContext ? `Contexto del negocio: ${input.businessContext}` : '',
					input.extraInstructions ? `Instrucciones extra de marca: ${input.extraInstructions}` : '',
					questionsText,
					`Conocimiento autorizado del negocio:\n${kbText}`,
					'Reglas: genera un título interno corto (<=70 chars), un hook potente de 1 línea, el caption completo listo para publicar en la red social (con CTA natural, ej. comentar palabra clave para activar DM si aplica), y de 2 a 5 hashtags relevantes en español. No inventes precios ni promociones que no existan en las fuentes.'
				]
					.filter(Boolean)
					.join('\n'),
				...(candidateModel.includes('-lite')
					? {}
					: { thinkingConfig: { thinkingBudget: GEMINI_THINKING_BUDGET } }),
				temperature: 0.6,
				responseMimeType: 'application/json',
				responseSchema: {
					type: Type.OBJECT,
					properties: {
						title: { type: Type.STRING },
						hook: { type: Type.STRING },
						cta: { type: Type.STRING },
						caption: { type: Type.STRING },
						hashtags: { type: Type.ARRAY, items: { type: Type.STRING } }
					},
					required: ['title', 'hook', 'cta', 'caption', 'hashtags']
				}
			}
		});
		const rawText = response.text?.trim();
		if (!rawText) throw new Error('Gemini devolvió respuesta vacía para copywriter');
		const parsed = JSON.parse(rawText) as Partial<CopywriterPostTurnResult>;
		return {
			data: {
				title: parsed.title?.trim().slice(0, 90) || input.topic.slice(0, 72),
				hook: parsed.hook?.trim() || '',
				cta: parsed.cta?.trim() || '',
				caption: parsed.caption?.trim() || '',
				hashtags: Array.isArray(parsed.hashtags)
					? parsed.hashtags.filter((h): h is string => typeof h === 'string').slice(0, 6)
					: []
			},
			usage: {
				inputTokens: Math.max(0, Number(response.usageMetadata?.promptTokenCount ?? 0) || 0),
				outputTokens: Math.max(0, Number(response.usageMetadata?.candidatesTokenCount ?? 0) || 0)
			}
		};
	});

	return { result: data, model, usage };
}
