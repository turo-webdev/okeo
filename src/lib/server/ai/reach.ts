import { env } from '$env/dynamic/private';
import type { AdCampaignObjective, AdCampaignPlatform, AdCampaignStatus } from '$lib/types/domain';
import { Type } from '@google/genai';

import { GEMINI_THINKING_BUDGET, runWithGeminiFallback } from './transport';

import { MAX_KNOWLEDGE_DOCS } from './turn-policy';
import type { AiActiveEvent, AiKnowledgeSnippet } from './turn-types';

export interface AdCopyProposalInput {
	organizationName: string;
	businessContext: string;
	platform: AdCampaignPlatform;
	objective: AdCampaignObjective;
	offerOrAngle: string;
	currency: string;
	adsInstructions?: string;
	knowledgeDocs: AiKnowledgeSnippet[];
	activeEvents?: AiActiveEvent[];
	recentQuestions?: string[];
}

export interface AdCopyProposal {
	campaignName: string;
	headline: string;
	primaryText: string;
	callToAction: string;
	suggestedAudience: string;
	suggestedDailyBudget: number;
	rationale: string;
	tokensIn: number;
	tokensOut: number;
	model: string;
}

const DEFAULT_AD_CTA_BY_OBJECTIVE: Record<AdCampaignObjective, string> = {
	messages: 'Enviar mensaje',
	traffic: 'Más información',
	engagement: 'Ver publicación'
};

/**
 * Reach (Ads Copywriter & Strategist): diseña anuncios de respuesta directa y sugiere campaña/audiencia.
 */
export async function generateAdCopyWithReach(input: AdCopyProposalInput): Promise<AdCopyProposal> {
	const cappedDocs = input.knowledgeDocs.slice(0, MAX_KNOWLEDGE_DOCS);
	const cleanOffer =
		input.offerOrAngle.trim() || `Promoción destacada de ${input.organizationName}`;
	const defaultBudget = input.currency === 'USD' ? 20 : 250;
	const defaultCta = DEFAULT_AD_CTA_BY_OBJECTIVE[input.objective] ?? 'Enviar mensaje';
	const buildFallbackProposal = (model: string): AdCopyProposal => ({
		campaignName: `${input.platform.toUpperCase()} · ${cleanOffer.slice(0, 42)}`,
		headline: cleanOffer.slice(0, 38),
		primaryText: `¿Buscas ${cleanOffer.toLowerCase()}? En ${input.organizationName} te atendemos de forma directa y clara. Escríbenos hoy y recibe detalles y disponibilidad al instante.`,
		callToAction: defaultCta,
		suggestedAudience: 'Interesados locales · 24–54 años · Radio +15 km',
		suggestedDailyBudget: defaultBudget,
		rationale:
			'Enfoque directo problema → solución → acción para captar leads de alta intención sin relleno.',
		tokensIn: 0,
		tokensOut: 0,
		model
	});

	const apiKey = env.GEMINI_API_KEY?.trim();
	if (!apiKey) {
		return buildFallbackProposal('local-reach');
	}

	const kbText =
		cappedDocs.length > 0
			? cappedDocs.map((d) => `[${d.title}]: ${d.content.slice(0, 450)}`).join('\n')
			: 'Sin documentos adicionales.';
	const eventsText =
		(input.activeEvents?.length ?? 0) > 0
			? `Eventos o promos activas:\n${input
					.activeEvents!.slice(0, 3)
					.map((ev) => `- ${ev.title}: ${ev.description.slice(0, 180)}`)
					.join('\n')}`
			: '';
	const questionsText =
		(input.recentQuestions?.length ?? 0) > 0
			? `Dudas frecuentes recientes de clientes:\n- ${input.recentQuestions!.slice(0, 5).join('\n- ')}`
			: '';

	try {
		const { data, model, usage } = await runWithGeminiFallback(
			apiKey,
			async (ai, candidateModel) => {
				const response = await ai.models.generateContent({
					model: candidateModel,
					contents: [
						{
							role: 'user',
							parts: [
								{
									text: `Plataforma publicitaria: ${input.platform}\nObjetivo de campaña: ${input.objective}\nMoneda: ${input.currency}\nOferta o ángulo solicitado: ${cleanOffer}`
								}
							]
						}
					],
					config: {
						systemInstruction: [
							`Eres Reach, Copywriter de respuesta directa y estratega de Paid Ads para "${input.organizationName}".`,
							'Tu enfoque es 100% performance, conversión y ROAS (a diferencia del contenido orgánico).',
							input.businessContext ? `Contexto del negocio: ${input.businessContext}` : '',
							input.adsInstructions
								? `Directrices de Ads del negocio: ${input.adsInstructions}`
								: '',
							eventsText,
							questionsText,
							`Conocimiento autorizado:\n${kbText}`,
							'Reglas estrictas:',
							'1) campaignName: nombre interno claro y breve (<= 60 chars).',
							'2) headline: titular de alto impacto para el anuncio (<= 40 caracteres, sin emojis excesivos).',
							'3) primaryText: copy persuasivo en español con estructura Dolor/Deseo → Beneficio concreto → CTA claro, SIN relleno ni spam de hashtags (máximo 450 caracteres). No inventes precios o descuentos que no estén en la oferta o en el conocimiento.',
							'4) callToAction: texto breve de botón (ej. Enviar mensaje, Agendar ahora, Más información).',
							'5) suggestedAudience: descripción práctica de segmentación (ciudad/radio, rango de edad, intereses clave, <= 110 chars).',
							`6) suggestedDailyBudget: número entero realista en ${input.currency} (mínimo ${input.currency === 'USD' ? 10 : 100}).`,
							'7) rationale: 1 frase explicando por qué este ángulo convierte mejor para el objetivo.'
						]
							.filter(Boolean)
							.join('\n'),
						...(candidateModel.includes('-lite')
							? {}
							: { thinkingConfig: { thinkingBudget: GEMINI_THINKING_BUDGET } }),
						temperature: 0.55,
						responseMimeType: 'application/json',
						responseSchema: {
							type: Type.OBJECT,
							properties: {
								campaignName: { type: Type.STRING },
								headline: { type: Type.STRING },
								primaryText: { type: Type.STRING },
								callToAction: { type: Type.STRING },
								suggestedAudience: { type: Type.STRING },
								suggestedDailyBudget: { type: Type.NUMBER },
								rationale: { type: Type.STRING }
							},
							required: [
								'campaignName',
								'headline',
								'primaryText',
								'callToAction',
								'suggestedAudience',
								'suggestedDailyBudget',
								'rationale'
							]
						}
					}
				});

				const rawText = response.text?.trim();
				if (!rawText) throw new Error('Gemini devolvió respuesta vacía para Reach ads copy');
				const parsed = JSON.parse(rawText) as Partial<AdCopyProposal>;
				const rawBudget = Number(parsed.suggestedDailyBudget);
				const safeBudget =
					Number.isFinite(rawBudget) && rawBudget >= 20 ? Math.round(rawBudget) : defaultBudget;
				return {
					data: {
						campaignName:
							parsed.campaignName?.trim().slice(0, 120) ||
							`${input.platform.toUpperCase()} · ${cleanOffer.slice(0, 42)}`,
						headline: parsed.headline?.trim().slice(0, 120) || cleanOffer.slice(0, 40),
						primaryText: parsed.primaryText?.trim().slice(0, 1200) || '',
						callToAction: parsed.callToAction?.trim().slice(0, 40) || defaultCta,
						suggestedAudience:
							parsed.suggestedAudience?.trim().slice(0, 140) ||
							'Audiencia local interesada · 24–54 años',
						suggestedDailyBudget: safeBudget,
						rationale: parsed.rationale?.trim().slice(0, 300) || ''
					},
					usage: {
						inputTokens: Math.max(0, Number(response.usageMetadata?.promptTokenCount ?? 0) || 0),
						outputTokens: Math.max(
							0,
							Number(response.usageMetadata?.candidatesTokenCount ?? 0) || 0
						)
					}
				};
			}
		);

		return {
			...data,
			primaryText: data.primaryText || buildFallbackProposal(model).primaryText,
			tokensIn: usage.inputTokens,
			tokensOut: usage.outputTokens,
			model
		};
	} catch {
		return buildFallbackProposal('local-reach');
	}
}

export type AdCampaignVerdict = 'scale' | 'optimize' | 'pause' | 'early_learning';

export interface AdCampaignAnalysisInput {
	organizationName: string;
	campaignName: string;
	platform: AdCampaignPlatform;
	objective: AdCampaignObjective;
	status: AdCampaignStatus;
	currency: string;
	dailyBudgetCents: number;
	durationDays: number;
	metrics: {
		spend: number | null;
		impressions: number | null;
		clicks: number | null;
		ctrPct: number | null;
		cpc: number | null;
	};
	crm: {
		conversationsCount: number;
		dealsCount: number;
		wonDealsCount: number;
		wonRevenueCents: number;
	};
	postCaption?: string | null;
	adsInstructions?: string;
}

export interface AdCampaignAnalysis {
	verdict: AdCampaignVerdict;
	headline: string;
	summary: string;
	strengths: string[];
	actions: string[];
	nextTestAngle: {
		headline: string;
		primaryText: string;
	};
	tokensIn: number;
	tokensOut: number;
	model: string;
}

function buildDeterministicAdAnalysis(
	input: AdCampaignAnalysisInput,
	model = 'local-reach'
): AdCampaignAnalysis {
	const spend = input.metrics.spend ?? 0;
	const impressions = input.metrics.impressions ?? 0;
	const clicks = input.metrics.clicks ?? 0;
	const wonRevenue = input.crm.wonRevenueCents / 100;
	const roas = spend > 0 && wonRevenue > 0 ? wonRevenue / spend : null;

	const isEarly =
		spend <= 0 &&
		impressions <= 0 &&
		input.crm.conversationsCount === 0 &&
		input.crm.dealsCount === 0;

	let verdict: AdCampaignVerdict = 'optimize';
	if (isEarly) {
		verdict = 'early_learning';
	} else if (roas !== null && roas >= 2) {
		verdict = 'scale';
	} else if (
		spend > 0 &&
		clicks >= 30 &&
		input.crm.conversationsCount === 0 &&
		input.crm.dealsCount === 0
	) {
		verdict = 'pause';
	}

	const headlineByVerdict: Record<AdCampaignVerdict, string> = {
		early_learning: 'En fase inicial: aún faltan datos para decidir',
		scale: `Campaña rentable (${roas ? `${roas.toFixed(1)}x ROAS` : 'buen retorno'}): lista para escalar`,
		optimize: 'Hay tracción inicial, pero conviene afinar gancho y cierre',
		pause: 'Gasto sin retorno atribuido: pausar o cambiar creatividad'
	};

	const summaryByVerdict: Record<AdCampaignVerdict, string> = {
		early_learning:
			'Todavía no hay suficiente gasto o impresiones sincronizadas ni conversaciones atribuidas. Mantén la entrega al menos 48–72 horas antes de ajustar presupuesto.',
		scale: `La campaña generó ${input.crm.conversationsCount} conversaciones y ${input.crm.wonDealsCount} ventas cerradas por ${wonRevenue.toFixed(0)} ${input.currency}. Puedes incrementar el presupuesto diario de forma gradual (15–20%).`,
		optimize: `Se registran ${input.crm.conversationsCount} conversaciones y ${input.crm.dealsCount} oportunidades en Pipeline. Mejora el primer gancho visual o filtra mejor la intención desde el anuncio.`,
		pause: `Con ${clicks} clics y gasto registrado sin conversaciones ni oportunidades creadas, el creativo o la segmentación actual están atrayendo tráfico frío.`
	};

	return {
		verdict,
		headline: headlineByVerdict[verdict],
		summary: summaryByVerdict[verdict],
		strengths: [
			input.crm.conversationsCount > 0
				? `Generó ${input.crm.conversationsCount} hilos atribuidos directo en Inbox.`
				: `Presupuesto acotado (${Math.round(input.dailyBudgetCents / 100)} ${input.currency}/día) para probar sin riesgo.`,
			input.crm.wonDealsCount > 0
				? `${input.crm.wonDealsCount} ventas cerradas atribuidas en Pipeline.`
				: 'Atribución conectada hasta CRM y eventos de conversión.'
		],
		actions:
			verdict === 'early_learning'
				? [
						'Deja correr la campaña al menos 48 horas para salir de aprendizaje.',
						'Sincroniza métricas después de las primeras 500 impresiones.',
						'Prepara un segundo ángulo creativo para hacer prueba A/B.'
					]
				: verdict === 'scale'
					? [
							'Aumenta el presupuesto diario 20% sin editar el anuncio ganador.',
							'Verifica que tus eventos CAPI de compra/lead se estén enviando correctamente.',
							'Lanza una variación paralela conservando el mismo ángulo ganador.'
						]
					: [
							'Reemplaza las primeras 2 líneas del copy para destacar beneficio concreto y calificación.',
							'Revisa en Inbox por qué los leads de esta campaña no avanzan a oportunidad.',
							'Prueba un ángulo orientado a resolver la objeción principal de precio o tiempo.'
						],
		nextTestAngle: {
			headline: `${input.campaignName.slice(0, 26)} · Cupo hoy`,
			primaryText: `¿Buscas resultados claros sin perder tiempo? En ${input.organizationName} te asesoramos directo por mensaje para elegir la opción ideal para ti. Escríbenos ahora.`
		},
		tokensIn: 0,
		tokensOut: 0,
		model
	};
}

/**
 * Reach (ROAS & Performance Analyst): cruza métricas de pauta vs conversaciones y ventas reales en CRM.
 */
export async function analyzeAdCampaignWithReach(
	input: AdCampaignAnalysisInput
): Promise<AdCampaignAnalysis> {
	const fallback = buildDeterministicAdAnalysis(input);
	const apiKey = env.GEMINI_API_KEY?.trim();
	if (!apiKey) {
		return fallback;
	}

	const spend = input.metrics.spend;
	const impressions = input.metrics.impressions;
	const clicks = input.metrics.clicks;
	const isCompletelyEmpty =
		(spend === null || spend <= 0) &&
		(impressions === null || impressions <= 0) &&
		input.crm.conversationsCount === 0 &&
		input.crm.dealsCount === 0;

	const wonRevenue = input.crm.wonRevenueCents / 100;
	const roasStr =
		spend && spend > 0 && wonRevenue > 0 ? `${(wonRevenue / spend).toFixed(2)}x` : 'N/D';
	const cplStr =
		spend && spend > 0 && input.crm.conversationsCount > 0
			? `${(spend / input.crm.conversationsCount).toFixed(2)} ${input.currency}`
			: 'N/D';

	try {
		const { data, model, usage } = await runWithGeminiFallback(
			apiKey,
			async (ai, candidateModel) => {
				const response = await ai.models.generateContent({
					model: candidateModel,
					contents: [
						{
							role: 'user',
							parts: [
								{
									text: [
										`Campaña: ${input.campaignName} (${input.platform} · objetivo: ${input.objective} · estado: ${input.status})`,
										`Presupuesto diario: ${Math.round(input.dailyBudgetCents / 100)} ${input.currency} × ${input.durationDays} días`,
										`Métricas de pauta: gasto=${spend ?? 'N/D'}, impresiones=${impressions ?? 'N/D'}, clics=${clicks ?? 'N/D'}, CTR=${input.metrics.ctrPct ?? 'N/D'}%, CPC=${input.metrics.cpc ?? 'N/D'}`,
										`Atribución CRM real: conversaciones=${input.crm.conversationsCount}, deals=${input.crm.dealsCount}, deals ganados=${input.crm.wonDealsCount}, ingresos ganados=${wonRevenue.toFixed(2)} ${input.currency}`,
										`KPIs calculados: costo por conversación=${cplStr}, ROAS real=${roasStr}`,
										input.postCaption
											? `Copy actual del anuncio/post: ${input.postCaption.slice(0, 400)}`
											: ''
									]
										.filter(Boolean)
										.join('\n')
								}
							]
						}
					],
					config: {
						systemInstruction: [
							`Eres Reach, Analista de Paid Ads y ROAS de "${input.organizationName}".`,
							input.adsInstructions ? `Meta/criterio del cliente: ${input.adsInstructions}` : '',
							'Analiza los números reales de pauta cruzados contra el CRM (conversaciones, pipeline e ingresos ganados).',
							'Reglas de veredicto:',
							'- "early_learning": si no hay gasto ni impresiones ni conversaciones atribuidas todavía.',
							'- "scale": si hay ingresos ganados o pipeline sólido con costo por lead eficiente.',
							'- "optimize": si hay tracción parcial pero baja conversión, CTR flojo o falta seguimiento.',
							'- "pause": si hay gasto relevante sin conversaciones ni señales de calidad.',
							'Devuelve recomendaciones accionables y específicas en español, más 1 ángulo alternativo concreto para test A/B.'
						]
							.filter(Boolean)
							.join('\n'),
						...(candidateModel.includes('-lite')
							? {}
							: { thinkingConfig: { thinkingBudget: GEMINI_THINKING_BUDGET } }),
						temperature: 0.35,
						responseMimeType: 'application/json',
						responseSchema: {
							type: Type.OBJECT,
							properties: {
								verdict: {
									type: Type.STRING,
									enum: ['scale', 'optimize', 'pause', 'early_learning']
								},
								headline: { type: Type.STRING },
								summary: { type: Type.STRING },
								strengths: { type: Type.ARRAY, items: { type: Type.STRING } },
								actions: { type: Type.ARRAY, items: { type: Type.STRING } },
								nextTestAngle: {
									type: Type.OBJECT,
									properties: {
										headline: { type: Type.STRING },
										primaryText: { type: Type.STRING }
									},
									required: ['headline', 'primaryText']
								}
							},
							required: ['verdict', 'headline', 'summary', 'strengths', 'actions', 'nextTestAngle']
						}
					}
				});

				const rawText = response.text?.trim();
				if (!rawText) throw new Error('Gemini devolvió respuesta vacía para análisis de campaña');
				const parsed = JSON.parse(rawText) as Partial<AdCampaignAnalysis>;
				const allowedVerdicts: AdCampaignVerdict[] = [
					'scale',
					'optimize',
					'pause',
					'early_learning'
				];
				let safeVerdict: AdCampaignVerdict = allowedVerdicts.includes(
					parsed.verdict as AdCampaignVerdict
				)
					? (parsed.verdict as AdCampaignVerdict)
					: fallback.verdict;
				// Guardrail determinista: sin gasto, impresiones ni leads reales, siempre early_learning
				if (isCompletelyEmpty) {
					safeVerdict = 'early_learning';
				}
				return {
					data: {
						verdict: safeVerdict,
						headline: parsed.headline?.trim().slice(0, 140) || fallback.headline,
						summary: parsed.summary?.trim().slice(0, 600) || fallback.summary,
						strengths: Array.isArray(parsed.strengths)
							? parsed.strengths
									.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
									.slice(0, 3)
							: fallback.strengths,
						actions: Array.isArray(parsed.actions)
							? parsed.actions
									.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
									.slice(0, 4)
							: fallback.actions,
						nextTestAngle: {
							headline:
								parsed.nextTestAngle?.headline?.trim().slice(0, 80) ||
								fallback.nextTestAngle.headline,
							primaryText:
								parsed.nextTestAngle?.primaryText?.trim().slice(0, 600) ||
								fallback.nextTestAngle.primaryText
						}
					},
					usage: {
						inputTokens: Math.max(0, Number(response.usageMetadata?.promptTokenCount ?? 0) || 0),
						outputTokens: Math.max(
							0,
							Number(response.usageMetadata?.candidatesTokenCount ?? 0) || 0
						)
					}
				};
			}
		);

		return {
			...data,
			strengths: data.strengths.length > 0 ? data.strengths : fallback.strengths,
			actions: data.actions.length > 0 ? data.actions : fallback.actions,
			tokensIn: usage.inputTokens,
			tokensOut: usage.outputTokens,
			model
		};
	} catch {
		return fallback;
	}
}
