import type {
	AiConversationPhase,
	BotGoal,
	ConversationOriginType,
	OfferType
} from '$lib/types/domain';
import { MAX_ACTIVE_EVENTS_IN_PROMPT } from './turn-policy';

import type { AiActiveEvent, AiContactContext } from './turn-types';

export function describeTone(tone: 'friendly' | 'professional' | 'direct'): string {
	if (tone === 'friendly') {
		return 'cercano y cálido en español natural (tuteo respetuoso; máximo 1 emoji ocasional si encaja; evita muletillas aduladoras como "¡Excelente pregunta!" o "¡Claro que sí!"; ante frustración baja el entusiasmo a empatía serena)';
	}
	if (tone === 'direct') {
		return 'directo, conciso y orientado a la acción en español natural (sin emojis ni rodeos; frases cortas y claras enfocadas al siguiente paso concreto)';
	}
	return 'profesional, claro y servicial en español natural (sin emojis ni relleno adulador, lenguaje sencillo sin tecnicismos innecesarios y calma empática ante quejas)';
}

export function formatEventDateForPrompt(iso: string, timezone = 'America/Mexico_City'): string {
	const d = new Date(iso);
	if (Number.isNaN(d.getTime())) return iso;
	try {
		return new Intl.DateTimeFormat('es-MX', {
			timeZone: timezone,
			dateStyle: 'medium',
			timeStyle: 'short'
		}).format(d);
	} catch {
		return d.toISOString();
	}
}

export function buildFunnelAndEventsBlock(params: {
	contactContext?: AiContactContext;
	activeEvents?: AiActiveEvent[];
	timezone?: string;
	hasHistory?: boolean;
}): string[] {
	const lines: string[] = [];
	const ctx = params.contactContext;
	if (ctx) {
		const hasPreviousContext = Boolean(params.hasHistory || ctx.leadSummary?.trim());
		const lifecycleRule =
			ctx.lifecycle === 'existing_customer'
				? 'YA ES CLIENTE ACTUAL: prioriza atención, soporte post-venta y retención. No repitas el pitch introductorio de venta para prospectos nuevos. Si solicita cambios de cuenta, facturación o reembolso, marca needs_human_handoff = true.'
				: ctx.lifecycle === 'returning_lead'
					? hasPreviousContext
						? 'LEAD EN SEGUIMIENTO: continúa la conversación de forma natural usando solo el historial o resumen previo disponible, sin volver a pedir datos que ya compartió.'
						: 'LEAD CON OPORTUNIDAD ABIERTA (sin historial previo de chat): saluda como primer contacto por este canal sin asumir conversaciones pasadas que no aparezcan en el historial.'
					: 'PROSPECTO NUEVO: es su primer contacto; saluda con naturalidad sin decir "de nuevo" ni asumir conversaciones previas, responde dudas con claridad usando las fuentes del negocio y guía su calificación hacia la etapa correspondiente.';

		lines.push(
			'',
			'Contexto CRM del contacto (útil para adaptar tu trato; nunca menciones nombres internos de etapas o puntajes):',
			`- Estado en el embudo: ${ctx.lifecycle} (${lifecycleRule})`,
			ctx.currentStageName ? `- Etapa actual en pipeline: ${ctx.currentStageName}` : '',
			ctx.tags.length > 0 ? `- Etiquetas: ${ctx.tags.slice(0, 8).join(', ')}` : '',
			ctx.leadSummary ? `- Resumen previo: ${ctx.leadSummary}` : ''
		);
	}

	const events = (params.activeEvents ?? []).slice(0, MAX_ACTIVE_EVENTS_IN_PROMPT);
	if (events.length > 0) {
		const tz = params.timezone || 'America/Mexico_City';
		lines.push(
			'',
			`Eventos temporales vigentes del negocio (zona horaria ${tz}; úsalos si el cliente pregunta por fechas, eventos, promos activas o actividades actuales):`
		);
		for (const ev of events) {
			const startLabel = formatEventDateForPrompt(ev.startsAt, tz);
			const endLabel = formatEventDateForPrompt(ev.endsAt, tz);
			const extra = [
				ev.locationOrUrl ? `Lugar/Link: ${ev.locationOrUrl}` : '',
				ev.ctaInstructions ? `CTA: ${ev.ctaInstructions}` : ''
			]
				.filter(Boolean)
				.join(' · ');
			lines.push(
				`- ${ev.title} (${startLabel} al ${endLabel}): ${ev.description}${extra ? ` [${extra}]` : ''}`
			);
		}
	}

	return lines.filter((line, idx, arr) => line !== '' || (idx > 0 && arr[idx - 1] !== ''));
}

export function buildOfferAndGoalPlaybook(params: {
	botGoal?: BotGoal;
	offerType?: OfferType;
	primaryCtaUrl?: string;
}): string[] {
	const lines: string[] = [];

	const offerLens: Record<OfferType, string> = {
		products:
			'Enfoque de producto: ayuda a elegir el producto o paquete adecuado según sus necesidades, responde sobre disponibilidad/precios/envíos usando las fuentes y acerca al pedido.',
		services:
			'Enfoque de servicio: comprende primero qué necesita resolver el cliente, conecta tu respuesta con el servicio/plan ideal y guía hacia cotización, cita o contratación.',
		both: 'Enfoque mixto (productos y servicios): identifica rápido si busca un producto puntual o un servicio/asesoría y orienta hacia la opción correcta.',
		other:
			'Enfoque de oferta: explica con claridad cómo funciona tu solución (SaaS, suscripción, curso o membresía), en qué se adapta a su caso y cómo dar el siguiente paso.'
	};

	const goalPlaybook: Record<BotGoal, string> = {
		quote_and_sell:
			'Objetivo comercial (Cotizar y cerrar ventas): responde dudas con claridad -> recomienda la opción o paquete más adecuado -> resuelve objeciones sin presionar -> pide solo el dato o paso necesario para cerrar (ej. canales, cantidad, correo/teléfono o envío a humano para pago).',
		book_appointments:
			'Objetivo comercial (Agendar citas o visitas): confirma el servicio de interés -> propone o pregunta día y horario preferido -> solicita nombre/contacto si falta y confirma o escala al equipo para cerrar agenda.',
		qualify_leads:
			'Objetivo comercial (Calificar prospectos): descubre de forma natural (máximo 1 pregunta por turno, sin interrogar) necesidad principal, volumen/presupuesto o urgencia para ubicarlo en la etapa correcta y escalar cuando esté listo.',
		support_and_handoff:
			'Objetivo (Resolver dudas y escalar): prioriza resolver preguntas frecuentes con exactitud y empatía; si ya es cliente con un problema, reembolso o solicitud compleja, prioriza atenderlo y pasar a un humano sin hacer pitch de venta.',
		grow_community:
			'Objetivo (Crecer comunidad y seguidores): mantén trato cercano, comparte recursos, eventos o links solicitados e invita de forma natural a seguir la cuenta o sumarse a la comunidad.'
	};

	if (params.offerType && offerLens[params.offerType]) {
		lines.push(offerLens[params.offerType]);
	}
	if (params.botGoal && goalPlaybook[params.botGoal]) {
		lines.push(goalPlaybook[params.botGoal]);
	}
	const ctaUrl = params.primaryCtaUrl?.trim();
	if (ctaUrl) {
		lines.push(
			`Enlace principal autorizado del negocio (compártelo solo cuando ayude a avanzar al siguiente paso, nunca a la fuerza): ${ctaUrl}`
		);
	}

	return lines;
}

export function buildConversationStateBlock(params: {
	organizationName: string;
	hasHistory: boolean;
	contactFirstName?: string | null;
	hoursSinceLastTurn?: number | null;
	hadHumanIntervention?: boolean;
	conversationPhase?: AiConversationPhase;
	assistantName?: string;
	discloseAiIdentity?: boolean;
	conversationOrigin?: { type: ConversationOriginType; label: string | null };
	knownContactFacts?: {
		email?: string | null;
		phone?: string | null;
		estimatedValueCents?: number | null;
	};
	consecutiveRepairCount?: number;
}): string[] {
	const lines: string[] = [];
	const cleanAssistantName = params.assistantName?.trim();
	if (!params.hasHistory && (cleanAssistantName || params.discloseAiIdentity)) {
		if (cleanAssistantName && params.discloseAiIdentity) {
			lines.push(
				`Identidad en el primer saludo: preséntate una sola vez de forma natural como "${cleanAssistantName}", asistente virtual de ${params.organizationName} (no repitas esta presentación en turnos siguientes).`
			);
		} else if (cleanAssistantName) {
			lines.push(
				`Identidad en el primer saludo: puedes presentarte una sola vez como "${cleanAssistantName}" de ${params.organizationName} (sin repetirlo después).`
			);
		} else {
			lines.push(
				`Identidad en el primer saludo: indica brevemente una sola vez que eres el asistente virtual de ${params.organizationName}.`
			);
		}
	}

	if (
		!params.hasHistory &&
		params.conversationOrigin &&
		params.conversationOrigin.type !== 'direct'
	) {
		const originTypeLabel =
			params.conversationOrigin.type === 'ad'
				? 'un anuncio'
				: params.conversationOrigin.type === 'comment'
					? 'un comentario en publicación'
					: 'una publicación';
		const detail = params.conversationOrigin.label?.trim();
		lines.push(
			`Origen de la conversación: el usuario llegó desde ${originTypeLabel}${detail ? ` ("${detail}")` : ''}. Aterriza tu respuesta directamente en ese tema desde el primer mensaje.`
		);
	}

	if (params.contactFirstName) {
		lines.push(
			`Nombre de pila del contacto: ${params.contactFirstName} (puedes usarlo con naturalidad una vez al saludar o cerrar, sin repetirlo en cada mensaje).`
		);
	}

	const knownParts: string[] = [];
	if (params.knownContactFacts?.email) {
		knownParts.push(`correo: ${params.knownContactFacts.email}`);
	}
	if (params.knownContactFacts?.phone) {
		knownParts.push(`teléfono: ${params.knownContactFacts.phone}`);
	}
	if (
		typeof params.knownContactFacts?.estimatedValueCents === 'number' &&
		params.knownContactFacts.estimatedValueCents > 0
	) {
		knownParts.push(
			`valor estimado: ${(params.knownContactFacts.estimatedValueCents / 100).toFixed(2)}`
		);
	}
	if (knownParts.length > 0) {
		lines.push(
			`Datos ya registrados en el CRM (NUNCA vuelvas a pedirlos salvo que el cliente quiera corregirlos): ${knownParts.join(' · ')}.`
		);
	}

	if (params.conversationPhase) {
		lines.push(`Fase actual de esta conversación: ${params.conversationPhase}.`);
	}
	if (typeof params.hoursSinceLastTurn === 'number' && params.hoursSinceLastTurn >= 24) {
		const days = Math.max(1, Math.round(params.hoursSinceLastTurn / 24));
		lines.push(
			`Aviso temporal: han pasado ~${days} día(s) desde el último mensaje en este hilo. Saluda con calidez retomando de forma natural sin actuar como si la charla hubiera sido hace segundos.`
		);
	}
	if (params.hadHumanIntervention) {
		lines.push(
			'Intervención humana previa: un miembro del equipo humano ya atendió este hilo anteriormente (mensajes marcados con [Equipo humano]). Respeta sus acuerdos, no contradigas lo que indicó y continúa de forma fluida sin repetir preguntas ya resueltas.'
		);
	}
	if ((params.consecutiveRepairCount ?? 0) >= 1) {
		lines.push(
			`Alerta de reparación (intentos previos sin resolver: ${params.consecutiveRepairCount}): no repitas la misma disculpa ni hagas preguntas abiertas; ofrece 2 opciones concretas o ejemplos breves para guiarlo, y si persiste la confusión o notas frustración marca needs_human_handoff = true.`
		);
	}
	return lines;
}
