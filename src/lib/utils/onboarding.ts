export type OnboardingStepId = 'channel' | 'knowledge' | 'content' | 'conversation';

export interface OnboardingStep {
	id: OnboardingStepId;
	title: string;
	description: string;
	completed: boolean;
	ctaLabel: string;
	ctaHref: string | null;
	disabledReason?: string;
}

export interface OnboardingChecklistState {
	steps: OnboardingStep[];
	completedCount: number;
	totalCount: number;
	percent: number;
	isComplete: boolean;
}

export interface ComputeOnboardingChecklistInput {
	orgSlug: string;
	activeChannelsCount: number;
	knowledgeDocsCount: number;
	postsCount: number;
	conversationsCount: number;
	canManage: boolean;
	canAct: boolean;
}

/**
 * Calcula el estado de la guía inicial de un workspace a partir de sus recursos reales.
 */
export function computeOnboardingChecklist(
	input: ComputeOnboardingChecklistInput
): OnboardingChecklistState {
	const {
		orgSlug,
		activeChannelsCount,
		knowledgeDocsCount,
		postsCount,
		conversationsCount,
		canManage,
		canAct
	} = input;

	const hasChannel = activeChannelsCount > 0;
	const hasKnowledge = knowledgeDocsCount > 0;
	const hasPosts = postsCount > 0;
	const hasConversations = conversationsCount > 0;

	const steps: OnboardingStep[] = [
		{
			id: 'channel',
			title: 'Conecta tu primer canal',
			description: 'Vincula WhatsApp, Instagram, Facebook o Google Business para recibir mensajes y reseñas.',
			completed: hasChannel,
			...(canManage
				? {
						ctaLabel: 'Conectar canal',
						ctaHref: `/${orgSlug}/settings?panel=canales`
					}
				: {
						ctaLabel: 'Requiere admin',
						ctaHref: null,
						disabledReason: 'Pide a un administrador conectar un canal'
					})
		},
		{
			id: 'knowledge',
			title: 'Entrena tu asistente IA',
			description: 'Agrega precios, horarios o preguntas frecuentes para responder al instante.',
			completed: hasKnowledge,
			ctaLabel: canAct ? 'Agregar conocimiento' : 'Ver asistente',
			ctaHref: `/${orgSlug}/ai`
		},
		{
			id: 'content',
			title: 'Crea tu primera publicación',
			description: 'Programa o publica un borrador en tu calendario editorial.',
			completed: hasPosts,
			ctaLabel: canAct ? 'Crear publicación' : 'Ver calendario',
			ctaHref: canAct ? `/${orgSlug}/content?compose=1` : `/${orgSlug}/content`
		},
		{
			id: 'conversation',
			title: 'Recibe tu primera conversación',
			description: 'Envía un mensaje de prueba a tu canal conectado para probar el Inbox.',
			completed: hasConversations,
			...(hasChannel
				? {
						ctaLabel: 'Actualizar Inbox',
						ctaHref: null
					}
				: canManage
					? {
							ctaLabel: 'Conectar canal',
							ctaHref: `/${orgSlug}/settings?panel=canales`
						}
					: {
							ctaLabel: 'Esperando canal',
							ctaHref: null,
							disabledReason: 'Pide a un administrador conectar un canal'
						})
		}
	];

	const completedCount = steps.filter((s) => s.completed).length;
	const totalCount = steps.length;
	const percent = Math.round((completedCount / totalCount) * 100);

	return {
		steps,
		completedCount,
		totalCount,
		percent,
		isComplete: completedCount === totalCount
	};
}
