import type { AiMode, AiSettings, BotGoal, OfferType, OnboardingProfile, Platform } from '$lib/types/domain';

export const ONBOARDING_INDUSTRIES = [
	'Salud y clínicas',
	'Restaurantes y alimentos',
	'Belleza y bienestar',
	'Inmobiliaria',
	'E-commerce y retail',
	'Servicios profesionales',
	'Educación y cursos',
	'Software y SaaS',
	'Creadores y contenido',
	'Automotriz',
	'Otro'
] as const;

export const ONBOARDING_OFFER_TYPES: Array<{
	id: OfferType;
	label: string;
	desc: string;
}> = [
	{ id: 'services', label: 'Servicios', desc: 'Citas, consultorías, agencias o proyectos' },
	{ id: 'products', label: 'Productos', desc: 'Catálogo físico o digital, pedidos y envíos' },
	{ id: 'both', label: 'Ambos', desc: 'Combinas atención y servicios con productos' },
	{
		id: 'other',
		label: 'Otro',
		desc: 'SaaS, suscripciones, cursos, contenido u otro modelo'
	}
];

export const ONBOARDING_BOT_GOALS: Array<{
	id: BotGoal;
	label: string;
	desc: string;
	defaultHandoff: string;
}> = [
	{
		id: 'book_appointments',
		label: 'Agendar citas o visitas',
		desc: 'Confirma disponibilidad, horario preferido y datos clave.',
		defaultHandoff:
			'Pida hablar con un asesor humano, solicite descuentos especiales o requiera confirmar agenda.'
	},
	{
		id: 'quote_and_sell',
		label: 'Cotizar y cerrar ventas',
		desc: 'Comparte precios/paquetes, detecta necesidad y guía al cierre.',
		defaultHandoff:
			'Solicite factura especial, descuento por volumen, pedido personalizado o pida hablar con un humano.'
	},
	{
		id: 'support_and_handoff',
		label: 'Resolver dudas y escalar',
		desc: 'Atiende preguntas frecuentes y escala casos particulares a tu equipo.',
		defaultHandoff:
			'Tenga un problema con un pedido, pida reembolso, garantía o solicite atención humana.'
	},
	{
		id: 'qualify_leads',
		label: 'Calificar prospectos',
		desc: 'Filtra presupuesto, urgencia y necesidad antes de pasar a ventas.',
		defaultHandoff:
			'El prospecto esté calificado y listo para propuesta formal o pida hablar con un vendedor.'
	},
	{
		id: 'grow_community',
		label: 'Crecer comunidad y seguidores',
		desc: 'Comparte contenido, eventos o links y motiva a seguirte o sumarse.',
		defaultHandoff:
			'Solicite colaboración comercial, soporte técnico o pida hablar con una persona.'
	}
];

export const ONBOARDING_TONES: Array<{
	id: AiSettings['tone'];
	label: string;
	desc: string;
}> = [
	{ id: 'friendly', label: 'Amigable', desc: 'Cercano, cálido y conversacional' },
	{ id: 'professional', label: 'Profesional', desc: 'Claro, confiable y respetuoso' },
	{ id: 'direct', label: 'Directo', desc: 'Breve, práctico y al punto' }
];

export const ONBOARDING_HOURS_PRESETS = [
	'Lunes a viernes de 9:00 a 18:00',
	'Lunes a sábado de 9:00 a 19:00',
	'Todos los días de 9:00 a 21:00',
	'Atención 24/7'
] as const;

export interface OnboardingPayload {
	existingOrgId?: string;
	ownerName: string;
	ownerEmail: string;
	ownerWhatsapp: string;
	businessName: string;
	industry: string;
	offerType: OfferType;
	offerTypeCustom?: string;
	currency: 'MXN' | 'USD';
	language: 'es' | 'en';
	offerSummary: string;
	priceRange: string;
	businessHours: string;
	botGoal: BotGoal;
	tone: AiSettings['tone'];
	autoReplyEnabled: boolean;
	usedPlatforms: Platform[];
	selectedPlatforms: Platform[];
	firstPlatform: Platform;
}

export function buildOnboardingAiSeed(input: OnboardingPayload): {
	businessContext: string;
	handoffRules: string;
	kbTitle: string;
	kbContent: string;
	onboardingProfile: OnboardingProfile;
	aiMode: AiMode;
} {
	const baseOfferLabel =
		ONBOARDING_OFFER_TYPES.find((o) => o.id === input.offerType)?.label ?? 'Servicios';
	const customOffer = input.offerTypeCustom?.trim();
	const offerLabel =
		input.offerType === 'other' && customOffer ? `Otro (${customOffer})` : baseOfferLabel;
	const goalMeta =
		ONBOARDING_BOT_GOALS.find((g) => g.id === input.botGoal) ?? ONBOARDING_BOT_GOALS[0];
	const cleanPrice = input.priceRange.trim() || 'Cotización personalizada';
	const cleanHours = input.businessHours.trim() || 'Lunes a viernes de 9:00 a 18:00';

	const businessContext = [
		`Negocio: ${input.businessName} (${input.industry}).`,
		`Oferta (${offerLabel}): ${input.offerSummary.trim()}`,
		`Precios / rangos (${input.currency}): ${cleanPrice}.`,
		`Horario de atención: ${cleanHours}.`,
		`Objetivo del asistente: ${goalMeta.label} — ${goalMeta.desc}`
	].join('\n');

	const kbContent = [
		`Negocio: ${input.businessName}`,
		`Giro / industria: ${input.industry}`,
		`Tipo de oferta: ${offerLabel}`,
		`Moneda principal: ${input.currency}`,
		`Horarios de atención: ${cleanHours}`,
		`Oferta principal:\n${input.offerSummary.trim()}`,
		`Precios y rangos:\n${cleanPrice}`,
		`Objetivo principal de atención: ${goalMeta.label}`
	].join('\n\n');

	return {
		businessContext,
		handoffRules: goalMeta.defaultHandoff,
		kbTitle: 'Perfil inicial del negocio y precios',
		kbContent,
		aiMode: input.autoReplyEnabled ? 'auto' : 'copilot',
		onboardingProfile: {
			owner_name: input.ownerName,
			owner_email: input.ownerEmail,
			owner_whatsapp: input.ownerWhatsapp,
			offer_type: input.offerType,
			...(customOffer ? { offer_type_custom: customOffer } : {}),
			offer_summary: input.offerSummary.trim(),
			price_range: cleanPrice,
			business_hours: cleanHours,
			bot_goal: input.botGoal,
			tone: input.tone,
			auto_reply_enabled: input.autoReplyEnabled,
			used_platforms: input.usedPlatforms,
			selected_platforms: input.selectedPlatforms,
			first_platform: input.firstPlatform
		}
	};
}
