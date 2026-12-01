export interface LandingUrls {
	signupUrl: string;
	signinUrl: string;
	termsUrl: string;
	privacyUrl: string;
}

export interface NavLink {
	label: string;
	href: string;
}

export interface PeopleScene {
	id: string;
	webp: string;
	png: string;
	width: number;
	height: number;
	caption: string;
	alt: string;
	objectPositionDesktop: string;
	objectPositionMobile: string;
	aspectDesktop: string;
	aspectMobile: string;
}

export interface WorkflowPillar {
	id: string;
	title: string;
	description: string;
	characterWebp: string;
	characterPng: string;
	characterWidth: number;
	characterHeight: number;
}

export interface AiMode {
	id: string;
	title: string;
	description: string;
}

export interface StartStep {
	step: string;
	title: string;
	description: string;
}

export interface FaqItem {
	question: string;
	answer: string;
}

/**
 * Resolves the real signup, signin, and legal URLs for the marketing landing page.
 * Centralizes SIGNUP_URL so it stays consistent across all primary CTAs.
 */
export function resolveLandingUrls(appOriginPrefix: string): LandingUrls {
	const prefix = appOriginPrefix ?? '';
	return {
		signupUrl: `${prefix}/signup`,
		signinUrl: `${prefix}/login`,
		termsUrl: '/terminos',
		privacyUrl: '/privacidad'
	};
}

export const CTA_LABEL = 'Crear mi cuenta';
export const WAITLIST_CTA_LABEL = 'Unirme a la lista de espera';

export const WAITLIST_NETWORK_OPTIONS: ReadonlyArray<{
	id: 'whatsapp' | 'instagram' | 'facebook' | 'tiktok' | 'youtube' | 'linkedin' | 'googlebusiness' | 'other';
	label: string;
}> = [
	{ id: 'whatsapp', label: 'WhatsApp' },
	{ id: 'instagram', label: 'Instagram' },
	{ id: 'facebook', label: 'Facebook' },
	{ id: 'tiktok', label: 'TikTok' },
	{ id: 'youtube', label: 'YouTube' },
	{ id: 'linkedin', label: 'LinkedIn' },
	{ id: 'googlebusiness', label: 'Google Business' },
	{ id: 'other', label: 'Otra' }
];

export const NAV_LINKS: readonly NavLink[] = [
	{ label: 'Producto', href: '#producto' },
	{ label: 'Asistente IA', href: '#asistente' },
	{ label: 'Preguntas', href: '#preguntas' }
];

export const PRODUCT_FLOW_CHIPS: readonly {
	label: string;
	variant: 'violet' | 'paper' | 'lilac';
}[] = [
	{ label: 'Content', variant: 'violet' },
	{ label: 'Ads', variant: 'paper' },
	{ label: 'CRM', variant: 'paper' },
	{ label: '✦ Asistente IA', variant: 'lilac' }
];

export const PEOPLE_SCENES: readonly PeopleScene[] = [
	{
		id: 'maker',
		webp: '/landing/photos/scene-maker.webp',
		png: '/landing/photos/scene-maker.png',
		width: 1122,
		height: 1402,
		caption: 'Haces cosas con tus manos.',
		alt: 'Artesana trabajando cerámica en su taller junto a los personajes de Okeo',
		objectPositionDesktop: '50% 66%',
		objectPositionMobile: '50% 50%',
		aspectDesktop: '410 / 392',
		aspectMobile: '342 / 428'
	},
	{
		id: 'owner',
		webp: '/landing/photos/scene-owner.webp',
		png: '/landing/photos/scene-owner.png',
		width: 1672,
		height: 941,
		caption: 'Tu negocio lleva tu nombre.',
		alt: 'Dueño de tienda mostrando el cartel de abierto acompañado de un personaje de Okeo',
		objectPositionDesktop: '80% 50%',
		objectPositionMobile: '83% 50%',
		aspectDesktop: '410 / 392',
		aspectMobile: '342 / 384'
	},
	{
		id: 'creator',
		webp: '/landing/photos/scene-creator.webp',
		png: '/landing/photos/scene-creator.png',
		width: 1122,
		height: 1402,
		caption: 'Creas y conectas con tu gente.',
		alt: 'Creador grabando contenido con su teléfono y los personajes de Okeo',
		objectPositionDesktop: '50% 20%',
		objectPositionMobile: '50% 50%',
		aspectDesktop: '430 / 392',
		aspectMobile: '342 / 428'
	}
];

export const WORKFLOW_PILLARS: readonly WorkflowPillar[] = [
	{
		id: 'content',
		title: 'Content',
		description: 'Organiza publicaciones, borradores y medios en tu calendario.',
		characterWebp: '/landing/characters/nook.webp',
		characterPng: '/landing/characters/nook.png',
		characterWidth: 1128,
		characterHeight: 1100
	},
	{
		id: 'ads',
		title: 'Ads',
		description: 'Promociona tu contenido y sigue las conversaciones que genera cada anuncio.',
		characterWebp: '/landing/characters/reach.webp',
		characterPng: '/landing/characters/reach.png',
		characterWidth: 1128,
		characterHeight: 1100
	},
	{
		id: 'crm',
		title: 'CRM',
		description:
			'Atiende mensajes, comentarios y reviews. Gestiona contactos y oportunidades en tu pipeline.',
		characterWebp: '/landing/characters/pebble.webp',
		characterPng: '/landing/characters/pebble.png',
		characterWidth: 1128,
		characterHeight: 1100
	},
	{
		id: 'assistant',
		title: 'Asistente IA',
		description:
			'Usa el conocimiento de tu negocio para responder y ayudar a dar seguimiento.',
		characterWebp: '/landing/characters/kindred.webp',
		characterPng: '/landing/characters/kindred.png',
		characterWidth: 1128,
		characterHeight: 1100
	}
];

export const AI_MODES: readonly AiMode[] = [
	{
		id: 'copilot',
		title: 'Copiloto',
		description: 'La IA propone una respuesta. Tú revisas y envías.'
	},
	{
		id: 'auto',
		title: 'Automático',
		description: 'La IA responde con el conocimiento de tu negocio.'
	},
	{
		id: 'paused',
		title: 'Pausado',
		description: 'Tu equipo se hace cargo de la conversación.'
	}
];

export const START_STEPS: readonly StartStep[] = [
	{
		step: '1',
		title: 'Crea tu cuenta',
		description: 'Abre tu espacio de trabajo en Okeo.'
	},
	{
		step: '2',
		title: 'Conecta y configura',
		description: 'Añade tus canales y el conocimiento que usará tu asistente.'
	},
	{
		step: '3',
		title: 'Gestiona desde un lugar',
		description: 'Organiza contenido, anuncios y clientes, con ayuda de IA.'
	}
];

export const FAQ_ITEMS: readonly FaqItem[] = [
	{
		question: '¿Qué puedo hacer con Okeo?',
		answer:
			'Organizar contenido, crear anuncios y gestionar conversaciones, contactos y oportunidades. Las tres partes conservan el contexto del cliente.'
	},
	{
		question: '¿Cómo ayuda el asistente de IA?',
		answer:
			'Usa el sitio y los documentos de tu negocio para proponer respuestas o responder automáticamente. También puedes pausar la IA.'
	},
	{
		question: '¿Puedo revisar antes de enviar?',
		answer:
			'Sí. En Copiloto revisas y envías. En Automático, la IA responde. En Pausado, tu equipo toma la conversación.'
	},
	{
		question: '¿Necesito una campaña para usar el CRM?',
		answer:
			'No. Puedes gestionar mensajes, comentarios, reviews y contactos. Cuando llegan de un anuncio, conservas ese origen.'
	}
];
