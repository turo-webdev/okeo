import type { AiSimulationResult } from '$lib/types/domain';
import type { AiKnowledgeSnippet, AiSimulationTurnInput, AiStageOption } from './client';

import { MAX_ACTIVE_EVENTS_IN_PROMPT } from './turn-policy';

export function normalizeText(value: string): string {
	return value
		.toLowerCase()
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '');
}

export function validateStageName(candidate: string | undefined, stages: AiStageOption[]): string {
	const fallback = stages[1]?.name ?? stages[0]?.name ?? 'En conversación';
	if (!candidate || stages.length === 0) return fallback;
	const norm = normalizeText(candidate.trim());
	const exact = stages.find(
		(s) => normalizeText(s.name.trim()) === norm || normalizeText(s.slug.trim()) === norm
	);
	if (exact) return exact.name;

	const longestFirst = [...stages].sort((a, b) => b.name.length - a.name.length);
	const partial = longestFirst.find((s) => {
		const stageNorm = normalizeText(s.name.trim());
		return norm.includes(stageNorm) || stageNorm.includes(norm);
	});
	return partial ? partial.name : fallback;
}

function findStage(stages: AiStageOption[], pattern: RegExp): AiStageOption | undefined {
	return stages.find((s) => pattern.test(normalizeText(`${s.name} ${s.slug}`)));
}

function formatEventDateForFallback(iso: string, timezone = 'America/Mexico_City'): string {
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

function tokenizeQuery(text: string): string[] {
	return normalizeText(text)
		.split(/[^a-z0-9]+/)
		.filter((t) => t.length >= 3);
}

function pickBestKnowledgeDoc(
	query: string,
	docs: AiKnowledgeSnippet[],
	preferredPattern?: RegExp
): AiKnowledgeSnippet | null {
	if (docs.length === 0) return null;
	if (preferredPattern) {
		const targeted = docs.find((d) =>
			preferredPattern.test(normalizeText(`${d.title} ${d.content}`))
		);
		if (targeted) return targeted;
	}

	const tokens = tokenizeQuery(query);
	if (tokens.length === 0) return docs[0];

	let bestDoc = docs[0];
	let bestScore = -1;
	for (const doc of docs) {
		const haystack = normalizeText(`${doc.title} ${doc.content}`);
		let score = 0;
		for (const token of tokens) {
			if (haystack.includes(token)) score += 1;
		}
		if (score > bestScore) {
			bestScore = score;
			bestDoc = doc;
		}
	}
	return bestDoc;
}

export function buildKnowledgeAwareFallback(
	input: AiSimulationTurnInput,
	docs: AiKnowledgeSnippet[]
): AiSimulationResult {
	const normalized = normalizeText(input.userMessage);
	const kbCombined = normalizeText(
		[input.businessContext, ...docs.map((d) => `${d.title} ${d.content}`)].join(' ')
	);

	const midStage = validateStageName(input.stages[1]?.name, input.stages);
	const advancedStage = validateStageName(
		input.stages[2]?.name ?? input.stages[1]?.name,
		input.stages
	);
	const disqualifiedStage = findStage(input.stages, /descalificad|disqualified/)?.name;
	const qualifiedStage = findStage(
		input.stages,
		/^(?!.*descalificad).*(calificad|qualified|cita|visita)/
	)?.name;

	const hasNoIndividualClassesRule =
		kbCombined.includes('no ofrecemos clases individuales') ||
		kbCombined.includes('no hay clases individuales');
	const hasParejaFamiliaRule = kbCombined.includes('pareja') && kbCombined.includes('familia');
	const hasSemestralAnualRule = kbCombined.includes('semestral') || kbCombined.includes('anual');

	const opener =
		input.tone === 'friendly'
			? `¡Hola! Qué gusto saludarte desde ${input.organizationName}.`
			: input.tone === 'direct'
				? `${input.organizationName}:`
				: `Gracias por contactar a ${input.organizationName}.`;

	const asksHuman =
		normalized.includes('hablar con alguien') ||
		normalized.includes('asesor') ||
		normalized.includes('humano') ||
		normalized.includes('persona') ||
		normalized.includes('recepcion') ||
		normalized.includes('factura') ||
		normalized.includes('queja') ||
		normalized.includes('reembolso') ||
		(!hasSemestralAnualRule && (normalized.includes('descuento') || normalized.includes('rebaja')));

	if (asksHuman) {
		const doc = pickBestKnowledgeDoc(input.userMessage, docs);
		return {
			reply_text: `${opener} Para revisar este tema de forma personalizada voy a pasar tu conversación con un miembro de nuestro equipo y en breve te contactan.`,
			source_title: doc?.title ?? `Contexto de ${input.organizationName}`,
			recommended_stage_name: midStage,
			follow_up_action: 'Pausaría la IA y notificaría al equipo según tus reglas de escalación',
			intent_summary: 'Requiere atención humana · Escalación preventiva',
			needs_human_handoff: true
		};
	}

	const activeEvents = (input.activeEvents ?? []).slice(0, MAX_ACTIVE_EVENTS_IN_PROMPT);
	const asksEvent =
		activeEvents.length > 0 &&
		(normalized.includes('evento') ||
			normalized.includes('fecha') ||
			normalized.includes('cuando') ||
			normalized.includes('proximo') ||
			normalized.includes('taller') ||
			normalized.includes('lanzamiento'));

	if (asksEvent) {
		const ev = activeEvents[0];
		const when = formatEventDateForFallback(ev.startsAt, input.timezone);
		const extra = [ev.locationOrUrl, ev.ctaInstructions].filter(Boolean).join('. ');
		return {
			reply_text: `Tenemos activo "${ev.title}" el ${when}. ${ev.description}${extra ? ` ${extra}` : ''}`,
			source_title: `Evento: ${ev.title}`,
			recommended_stage_name: midStage,
			follow_up_action: 'Compartiría detalles del evento activo vigente',
			intent_summary: 'Consulta sobre evento vigente del negocio',
			needs_human_handoff: false
		};
	}

	if (input.contactContext?.lifecycle === 'existing_customer') {
		const doc = pickBestKnowledgeDoc(input.userMessage, docs);
		return {
			reply_text: `¡Hola de nuevo! Como ya formas parte de ${input.organizationName}, dime exactamente en qué podemos apoyarte con tu servicio o si prefieres que te atienda nuestro equipo de soporte.`,
			source_title: doc?.title ?? `Soporte a cliente · ${input.organizationName}`,
			recommended_stage_name: midStage,
			follow_up_action: 'Atendería en modo soporte a cliente actual sin repetir pitch inicial',
			intent_summary: 'Cliente actual · Atención post-venta / soporte',
			needs_human_handoff: false
		};
	}

	const asksBudgetObjection =
		normalized.includes('no me alcanza') ||
		normalized.includes('muy caro') ||
		normalized.includes('esta caro') ||
		normalized.includes('demasiado caro') ||
		normalized.includes('fuera de mi presupuesto') ||
		normalized.includes('no tengo presupuesto') ||
		normalized.includes('no puedo pagar');

	if (asksBudgetObjection) {
		const targetStage = disqualifiedStage ?? midStage;
		const doc = pickBestKnowledgeDoc(input.userMessage, docs, /membres|pareja|familia|descuento/);
		return {
			reply_text: `Entiendo perfectamente, gracias por la honestidad. En ${input.organizationName} dejamos la puerta abierta por si más adelante te interesa conocer nuestras opciones o venir a visitarnos sin compromiso.`,
			source_title: doc?.title ?? `Contexto de ${input.organizationName}`,
			recommended_stage_name: targetStage,
			follow_up_action: `Movería el lead a ${targetStage}`,
			intent_summary: 'Objeción de presupuesto · Lead descalificado',
			needs_human_handoff: false
		};
	}

	const asksScheduleVisit =
		normalized.includes('agendar') ||
		normalized.includes('agendamos') ||
		normalized.includes('cita') ||
		normalized.includes('visitar') ||
		normalized.includes('visita') ||
		normalized.includes('quiero ir') ||
		normalized.includes('paso el') ||
		normalized.includes('nos vemos') ||
		normalized.includes('confirmo');

	if (asksScheduleVisit) {
		const targetStage = qualifiedStage ?? advancedStage;
		const doc = pickBestKnowledgeDoc(input.userMessage, docs, /cita|visita|horario|descuento/);
		const incentiveNote = hasSemestralAnualRule
			? ' Además, si decides inscribirte tras visitarnos, contamos con descuentos especiales pagando de forma semestral o anual.'
			: '';
		return {
			reply_text: `${opener} ¡Excelente! Con mucho gusto agendamos tu visita para conocer ${input.organizationName}.${incentiveNote} ¿A nombre de quién registramos la cita y qué horario te queda mejor?`,
			source_title: doc?.title ?? `Objetivo de cita — ${input.organizationName}`,
			recommended_stage_name: targetStage,
			follow_up_action: `Movería el lead a ${targetStage} y confirmaría día y horario de la cita`,
			intent_summary: 'Cita agendada / interés confirmado · Lead calificado',
			needs_human_handoff: false
		};
	}

	const asksIndividualClasses =
		normalized.includes('clase individual') ||
		normalized.includes('clases individuales') ||
		normalized.includes('clase suelta') ||
		normalized.includes('clases sueltas');

	if (asksIndividualClasses && hasNoIndividualClassesRule) {
		const doc = pickBestKnowledgeDoc(input.userMessage, docs, /clases individuales|sueltas/);
		return {
			reply_text: `${opener} Te aclaro que no manejamos clases individuales o sueltas, ya que todas nuestras actividades están incluidas dentro de la membresía. ¿La membresía la estás buscando para pareja o para familia? Si quieres, podemos agendar una cita para que conozcas el club.`,
			source_title: doc?.title ?? '¿Tienen clases individuales?',
			recommended_stage_name: midStage,
			follow_up_action: 'Aclararía que no hay clases individuales e invitaría a cita',
			intent_summary: 'Consulta sobre clases · Identificando pareja o familia',
			needs_human_handoff: false
		};
	}

	const asksExplicitIndividualMembership =
		normalized.includes('membresia individual') ||
		normalized.includes('suscripcion individual') ||
		normalized.includes('plan individual') ||
		normalized.includes('solo para mi');

	if (asksExplicitIndividualMembership && hasParejaFamiliaRule) {
		const doc = pickBestKnowledgeDoc(input.userMessage, docs, /pareja|familia|individual/);
		return {
			reply_text: `${opener} Nuestras opciones principales están pensadas como membresía de pareja y membresía familiar, aunque con gusto en recepción o durante tu visita podemos revisar tu caso individual a detalle. ¿Qué día te gustaría agendar una cita para conocer el club?`,
			source_title: doc?.title ?? 'Membresías de Pareja y Familia',
			recommended_stage_name: midStage,
			follow_up_action: 'Respondería sobre consulta individual explícita e invitaría a cita',
			intent_summary: 'Consulta explícita por plan individual · Objetivo cita',
			needs_human_handoff: false
		};
	}

	const asksSchedule =
		normalized.includes('horario') ||
		normalized.includes('abren') ||
		normalized.includes('lunes') ||
		normalized.includes('fin de semana') ||
		normalized.includes('sabado') ||
		normalized.includes('domingo');
	const asksMemberships =
		normalized.includes('membres') ||
		normalized.includes('planes') ||
		normalized.includes('suscripci') ||
		normalized.includes('paquete');

	if ((asksSchedule || asksMemberships) && hasParejaFamiliaRule) {
		const scheduleDoc = docs.find((d) =>
			/horario|lunes|fin de semana/.test(normalizeText(`${d.title} ${d.content}`))
		);
		const membershipDoc = docs.find((d) =>
			/pareja|familia/.test(normalizeText(`${d.title} ${d.content}`))
		);

		const parts: string[] = [opener];
		if (asksSchedule && scheduleDoc?.content) {
			parts.push(scheduleDoc.content);
		}
		if (asksMemberships) {
			parts.push(
				'Contamos con membresía de pareja y membresía familiar, donde ya vienen incluidas todas nuestras actividades.'
			);
		}
		parts.push(
			'¿Estás buscando una opción para pareja o para familia? Con gusto agendamos una cita para que vengas a conocer las instalaciones.'
		);

		return {
			reply_text: parts.join('\n\n'),
			source_title:
				(asksSchedule ? scheduleDoc?.title : membershipDoc?.title) ??
				membershipDoc?.title ??
				docs[0]?.title ??
				`Contexto de ${input.organizationName}`,
			recommended_stage_name: midStage,
			follow_up_action: 'Preguntaría si busca pareja o familia e invitaría a agendar cita',
			intent_summary: 'Consulta de horarios/membresías · Calificación en curso',
			needs_human_handoff: false
		};
	}

	const asksPromo =
		normalized.includes('descuento') ||
		normalized.includes('promocion') ||
		normalized.includes('promo') ||
		normalized.includes('semestral') ||
		normalized.includes('anual');

	if (asksPromo && hasSemestralAnualRule) {
		const hasInterest =
			(input.history?.length ?? 0) >= 2 ||
			normalized.includes('interesa') ||
			normalized.includes('visita') ||
			normalized.includes('conocer');
		const doc = pickBestKnowledgeDoc(input.userMessage, docs, /semestral|anual|descuento/);

		if (hasInterest) {
			return {
				reply_text: `${opener} Como quieres venir a conocernos, te adelanto que sí manejamos descuentos especiales al elegir pago semestral o anual. ¿Qué día te gustaría agendar tu cita para explicarte a detalle el plan de pareja o familiar?`,
				source_title: doc?.title ?? 'Objetivo de cita y descuentos',
				recommended_stage_name: midStage,
				follow_up_action: 'Usaría el descuento semestral/anual como empuje para cerrar la cita',
				intent_summary: 'Interés detectado · Empuje táctico hacia cita',
				needs_human_handoff: false
			};
		}

		return {
			reply_text: `${opener} Antes de ver condiciones de pago, cuéntame si buscas la membresía para pareja o para familia y qué día te gustaría venir a conocer ${input.organizationName}; en tu visita revisamos la opción que mejor te convenga.`,
			source_title: doc?.title ?? 'Objetivo de cita y descuentos',
			recommended_stage_name: midStage,
			follow_up_action:
				'Retendría la promoción y enfocaría en detectar pareja/familia y agendar cita',
			intent_summary: 'Consulta inicial de promo · Reteniendo descuento hasta detectar interés',
			needs_human_handoff: false
		};
	}

	const bestDoc = pickBestKnowledgeDoc(input.userMessage, docs);
	const sourceTitle = bestDoc?.title ?? `Contexto de ${input.organizationName}`;
	const snippet = bestDoc?.content?.trim() || input.businessContext.trim();

	const body = snippet
		? `${opener}\n${snippet}\n\n¿Sobre qué servicio, horario o paso te gustaría que profundicemos?`
		: `${opener} Cuéntame un poco más sobre lo que buscas para compartirte la información correcta.`;

	return {
		reply_text: body,
		source_title: sourceTitle,
		recommended_stage_name: midStage,
		follow_up_action: 'Respondería con la base de conocimiento y haría pregunta de calificación',
		intent_summary: 'Consulta informativa · Calificación en curso',
		needs_human_handoff: false
	};
}
