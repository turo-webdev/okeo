import { z } from 'zod';

const roleEnum = z.enum(['owner', 'admin', 'agent', 'viewer']);
const inviteRoleEnum = z.enum(['admin', 'agent', 'viewer']);
const platformEnum = z.enum([
	'whatsapp',
	'instagram',
	'facebook',
	'googlebusiness',
	'tiktok',
	'youtube',
	'linkedin',
	'metaads',
	'googleads',
	'tiktokads'
]);
const contentPlatformEnum = z.enum([
	'instagram',
	'facebook',
	'whatsapp',
	'tiktok',
	'youtube',
	'linkedin',
	'googlebusiness'
]);
const adPlatformEnum = z.enum(['instagram', 'facebook', 'metaads', 'googleads', 'tiktokads']);
const toneEnum = z.enum(['friendly', 'professional', 'direct']);

export const createWorkspaceSchema = z.object({
	name: z.string().trim().min(2, 'Escribe el nombre de tu negocio').max(80),
	platform: platformEnum.optional().default('whatsapp'),
	platforms: z.array(platformEnum).min(1).max(10).optional(),
	desiredChannelSlots: z.coerce.number().int().min(1).max(50).optional(),
	industry: z.string().trim().max(60).optional().default('Servicios profesionales'),
	language: z.enum(['es', 'en']).default('es'),
	autoReplyEnabled: z.boolean().optional().default(false),
	initialKnowledge: z.string().trim().max(4000).optional().default('')
});

export const completeOnboardingSchema = z.object({
	existingOrgId: z.string().trim().optional(),
	ownerName: z.string().trim().min(2, 'Escribe tu nombre completo').max(80),
	ownerEmail: z.string().trim().email('Escribe un correo electrónico válido'),
	ownerWhatsapp: z
		.string()
		.trim()
		.min(7, 'Escribe un número de WhatsApp válido (con lada)')
		.max(25, 'Número de WhatsApp demasiado largo')
		.regex(/^[+\d\s()-]+$/, 'Usa solo números, espacios, guiones o +'),
	businessName: z.string().trim().min(2, 'Escribe el nombre de tu negocio').max(80),
	industry: z.string().trim().min(2, 'Selecciona o escribe el giro de tu negocio').max(60),
	offerType: z.enum(['services', 'products', 'both', 'other']),
	offerTypeCustom: z.string().trim().max(120).optional().default(''),
	currency: z.enum(['MXN', 'USD']).default('MXN'),
	language: z.enum(['es', 'en']).default('es'),
	offerSummary: z
		.string()
		.trim()
		.min(4, 'Cuéntale brevemente al asistente qué vendes o qué servicios ofreces')
		.max(1500),
	priceRange: z.string().trim().max(400).optional().default('Cotización personalizada'),
	businessHours: z.string().trim().max(200).optional().default('Lunes a viernes de 9:00 a 18:00'),
	botGoal: z.enum([
		'book_appointments',
		'quote_and_sell',
		'support_and_handoff',
		'qualify_leads',
		'grow_community'
	]),
	tone: toneEnum.default('professional'),
	autoReplyEnabled: z.boolean().default(true),
	usedPlatforms: z
		.array(platformEnum)
		.min(1, 'Selecciona al menos una red o plataforma que uses')
		.max(10),
	selectedPlatforms: z
		.array(platformEnum)
		.min(1, 'Selecciona al menos un canal para conectar')
		.max(10),
	firstPlatform: platformEnum
});

export const messageAttachmentSchema = z.object({
	storage_path: z.string().trim().min(1).max(400),
	mime_type: z.string().trim().min(1).max(120),
	file_name: z.string().trim().min(1).max(160),
	size_bytes: z.coerce.number().int().min(1).max(10 * 1024 * 1024),
	kind: z.enum(['image', 'audio', 'file'])
});

export const sendMessageSchema = z
	.object({
		organizationId: z.string().min(1),
		conversationId: z.string().min(1),
		body: z.string().trim().max(4000).optional().default(''),
		retryMessageId: z.coerce.number().int().positive().optional(),
		attachment: messageAttachmentSchema.optional()
	})
	.refine((d) => d.body.length > 0 || Boolean(d.attachment), {
		message: 'Escribe un mensaje o adjunta un archivo antes de enviar',
		path: ['body']
	});

export const saveNoteSchema = z.object({
	organizationId: z.string().min(1),
	contactId: z.string().min(1),
	conversationId: z.string().optional().nullable(),
	body: z.string().trim().min(1, 'Escribe una nota antes de guardar').max(2000)
});

export const updateConversationSchema = z.object({
	organizationId: z.string().min(1),
	conversationId: z.string().min(1),
	assignedTo: z.string().nullable().optional(),
	status: z.enum(['open', 'pending', 'closed']).optional(),
	aiPaused: z.boolean().optional()
});

export const createDealSchema = z.object({
	organizationId: z.string().min(1),
	title: z.string().trim().min(2, 'Indica el nombre de la oportunidad').max(120),
	contactId: z.string().min(1),
	stageId: z.string().min(1),
	dealType: z.string().trim().min(1).max(60).default('Servicio'),
	valueAmount: z.coerce.number().min(0).max(100_000_000),
	ownerUserId: z.string().nullable().optional(),
	conversationId: z.string().min(1).nullable().optional(),
	sourcePostId: z.string().min(1).nullable().optional(),
	sourceAdId: z.string().min(1).nullable().optional(),
	sourceCommentId: z.string().min(1).nullable().optional()
});

export const replyPublicCommentSchema = z.object({
	organizationId: z.string().min(1),
	commentId: z.string().min(1),
	replyText: z.string().trim().min(1, 'Escribe una respuesta pública').max(1500)
});

export const sendCommentDmSchema = z.object({
	organizationId: z.string().min(1),
	commentId: z.string().min(1),
	messageBody: z.string().trim().min(1, 'Escribe el mensaje directo').max(2000)
});

export const resolvePublicCommentSchema = z.object({
	organizationId: z.string().min(1),
	commentId: z.string().min(1),
	status: z.enum(['open', 'resolved']).default('resolved')
});

export const replyReviewSchema = z.object({
	organizationId: z.string().min(1),
	reviewId: z.string().min(1),
	replyText: z.string().trim().min(1, 'Escribe una respuesta para el review').max(2000)
});

export const updateDealStageSchema = z.object({
	organizationId: z.string().min(1),
	dealId: z.string().min(1),
	stageId: z.string().min(1)
});

export const updateClientMetaSchema = z.object({
	organizationId: z.string().min(1),
	contactId: z.string().min(1),
	ownerUserId: z.string().nullable().optional(),
	nextStepTitle: z.string().trim().max(120).optional(),
	nextStepAtLabel: z.string().trim().max(60).optional()
});

export const retryKnowledgeSchema = z.object({
	organizationId: z.string().min(1),
	documentId: z.string().min(1)
});

export const disconnectChannelSchema = z.object({
	organizationId: z.string().min(1),
	channelId: z.string().min(1)
});

export const revokeInvitationSchema = z.object({
	organizationId: z.string().min(1),
	invitationId: z.string().min(1)
});

export const resolveRoleRequestSchema = z.object({
	organizationId: z.string().min(1),
	requestId: z.string().min(1),
	approve: z.boolean()
});

export const updateDealSchema = z.object({
	organizationId: z.string().min(1),
	dealId: z.string().min(1),
	stageId: z.string().min(1).optional(),
	contactId: z.string().min(1).optional(),
	dealType: z.string().trim().min(1).max(60).optional(),
	ownerUserId: z.string().nullable().optional(),
	nextStepTitle: z.string().trim().max(120).optional(),
	nextStepLabel: z.string().trim().max(60).optional()
});

export const createContactSchema = z.object({
	organizationId: z.string().min(1),
	name: z.string().trim().min(2, 'Escribe el nombre del contacto').max(100),
	company: z.string().trim().max(100).optional().default(''),
	email: z.string().trim().email('Correo no válido').or(z.literal('')).optional().default(''),
	phone: z.string().trim().max(40).optional().default(''),
	ownerUserId: z.string().nullable().optional(),
	nextStepTitle: z.string().trim().max(120).optional().default('Primer contacto'),
	nextStepAtLabel: z.string().trim().max(60).optional().default('Mañana')
});

export const updateContactSchema = z.object({
	organizationId: z.string().min(1),
	contactId: z.string().min(1),
	name: z.string().trim().min(2).max(100),
	company: z.string().trim().max(100).optional().default(''),
	roleTitle: z.string().trim().max(80).optional().default(''),
	email: z.string().trim().email('Correo no válido').or(z.literal('')).optional().default(''),
	phone: z.string().trim().max(40).optional().default(''),
	ownerUserId: z.string().nullable().optional(),
	nextStepTitle: z.string().trim().max(120).optional().default(''),
	nextStepAtLabel: z.string().trim().max(60).optional().default('')
});

export const inviteMemberSchema = z.object({
	organizationId: z.string().min(1),
	email: z.string().trim().email('Ingresa un correo válido'),
	role: inviteRoleEnum
});

export const updateMemberRoleSchema = z.object({
	organizationId: z.string().min(1),
	userId: z.string().min(1),
	role: roleEnum
});

export const requestRoleChangeSchema = z.object({
	organizationId: z.string().min(1),
	requestedRole: inviteRoleEnum.default('agent')
});

export const updateAiModeSchema = z
	.object({
		organizationId: z.string().min(1),
		mode: z.enum(['copilot', 'auto', 'paused']).optional(),
		autoReplyEnabled: z.boolean().optional()
	})
	.refine((data) => data.mode !== undefined || data.autoReplyEnabled !== undefined, {
		message: 'Indica un modo válido para el asistente'
	});

export const updateAiPreferencesSchema = z.object({
	organizationId: z.string().min(1),
	tone: toneEnum,
	autoQualifyEnabled: z.boolean(),
	maxAiRepliesPerThread: z.coerce.number().int().min(1).max(20),
	handoffRules: z.string().trim().max(1000),
	businessContext: z.string().trim().max(4000).optional(),
	botGoal: z
		.enum([
			'book_appointments',
			'quote_and_sell',
			'support_and_handoff',
			'qualify_leads',
			'grow_community'
		])
		.optional(),
	offerType: z.enum(['services', 'products', 'both', 'other']).optional(),
	primaryCtaUrl: z.string().trim().max(500).optional(),
	handoffMessage: z.string().trim().max(500).optional(),
	autoResumeAfterHours: z
		.union([z.null(), z.coerce.number().int().min(1).max(168)])
		.optional(),
	autoResumeAfterHumanHours: z
		.union([z.null(), z.coerce.number().int().min(1).max(168)])
		.optional(),
	assistantName: z.string().trim().max(40).optional(),
	discloseAiIdentity: z.boolean().optional(),
	interactiveButtonsEnabled: z.boolean().optional(),
	followupEnabled: z.boolean().optional(),
	followupDelayHours: z.coerce.number().int().min(1).max(22).optional(),
	followupMessage: z.string().trim().max(500).optional()
});

export const createCommentAutomationSchema = z.object({
	organizationId: z.string().min(1),
	channelId: z.string().min(1),
	name: z.string().trim().min(2, 'Escribe un nombre corto').max(100),
	triggerType: z.enum(['comment', 'story_reply', 'story_mention', 'live_comment']).default('comment'),
	platformPostId: z.string().trim().max(120).optional().default(''),
	keywordsRaw: z.string().trim().max(400).optional().default(''),
	matchMode: z.enum(['contains', 'exact', 'word']).default('contains'),
	publicReply: z.string().trim().max(400).optional().default(''),
	dmMessage: z.string().trim().min(2, 'Escribe el mensaje privado').max(640),
	ctaTitle: z.string().trim().max(20).optional().default(''),
	ctaUrl: z.string().trim().max(500).optional().default('')
});

export const toggleCommentAutomationSchema = z.object({
	organizationId: z.string().min(1),
	automationId: z.string().min(1),
	isActive: z.boolean()
});

export const deleteCommentAutomationSchema = z.object({
	organizationId: z.string().min(1),
	automationId: z.string().min(1)
});

export const updateCommunityAiSchema = z.object({
	organizationId: z.string().min(1),
	commentAiMode: z.enum(['off', 'copilot', 'auto']),
	commentPersonality: z.enum(['friendly', 'playful', 'professional']),
	commentDmHandoffEnabled: z.boolean(),
	commentDmReplyVariationsRaw: z.string().trim().max(1500).optional().default(''),
	commentAutoReplyPositive: z.boolean(),
	commentAutoReplyPlayful: z.boolean(),
	commentNegativePolicy: z.enum(['empathy_to_dm', 'draft_only', 'ignore']),
	reviewAiMode: z.enum(['off', 'copilot', 'auto'])
});

export const updateCopywriterAiSchema = z.object({
	organizationId: z.string().min(1),
	copywriterStyle: z.enum(['conversational', 'educational', 'bold', 'minimal']),
	copywriterInstructions: z.string().trim().max(1500).optional().default('')
});

export const updateAdsStrategistSettingsSchema = z.object({
	organizationId: z.string().min(1),
	adsFocusGoal: z.enum(['messages', 'traffic', 'engagement']),
	adsInstructions: z.string().trim().max(1500).optional().default('')
});

export const updatePipelineRulesSchema = z.object({
	organizationId: z.string().min(1),
	rules: z.record(z.string(), z.string().trim().max(400))
});

export const addKnowledgeSchema = z.object({
	organizationId: z.string().min(1),
	sourceType: z.enum(['faq', 'text', 'file', 'url']),
	title: z.string().trim().max(140).optional().default(''),
	question: z.string().trim().max(300).optional().default(''),
	answer: z.string().trim().max(2000).optional().default(''),
	content: z.string().trim().max(6000).optional().default(''),
	url: z.string().trim().max(500).optional().default('')
});

export const updateKnowledgeSchema = z.object({
	organizationId: z.string().min(1),
	documentId: z.string().min(1),
	title: z.string().trim().min(1, 'Escribe un título para la fuente').max(140),
	content: z.string().trim().min(1, 'Escribe el contenido de la fuente').max(6000),
	url: z.string().trim().max(500).optional()
});

export const deleteKnowledgeSchema = z.object({
	organizationId: z.string().min(1),
	documentId: z.string().min(1)
});

export const createWorkspaceEventSchema = z
	.object({
		organizationId: z.string().min(1),
		title: z.string().trim().min(2, 'Escribe el nombre del evento').max(140),
		description: z.string().trim().min(4, 'Describe brevemente el evento').max(2000),
		locationOrUrl: z.string().trim().max(300).optional().default(''),
		ctaInstructions: z.string().trim().max(300).optional().default(''),
		startsAt: z.string().trim().refine((v) => !Number.isNaN(Date.parse(v)), 'Fecha de inicio inválida'),
		endsAt: z.string().trim().refine((v) => !Number.isNaN(Date.parse(v)), 'Fecha de fin inválida')
	})
	.refine((v) => Date.parse(v.endsAt) >= Date.parse(v.startsAt), {
		message: 'La fecha de cierre debe ser posterior o igual al inicio',
		path: ['endsAt']
	});

export const toggleWorkspaceEventSchema = z.object({
	organizationId: z.string().min(1),
	eventId: z.string().min(1),
	isActive: z.boolean()
});

export const deleteWorkspaceEventSchema = z.object({
	organizationId: z.string().min(1),
	eventId: z.string().min(1)
});

export const aiDraftSchema = z.object({
	organizationId: z.string().min(1),
	conversationId: z.string().min(1)
});

export const aiSimulateSchema = z.object({
	organizationId: z.string().min(1),
	message: z.string().trim().min(1, 'Escribe un mensaje de prueba').max(1000),
	syncDemoLead: z.boolean().optional().default(true),
	history: z
		.array(
			z.object({
				role: z.enum(['user', 'assistant']),
				text: z.string().trim().min(1).max(2000)
			})
		)
		.max(15)
		.optional()
		.default([])
});

export const aiSimulateResetSchema = z.object({
	organizationId: z.string().min(1)
});

export const channelActionSchema = z.object({
	organizationId: z.string().min(1),
	channelId: z.string().min(1).optional(),
	platform: platformEnum.optional()
});

export const updateWorkspaceSchema = z.object({
	organizationId: z.string().min(1),
	name: z.string().trim().min(2).max(80),
	industry: z.string().trim().min(2).max(80),
	currency: z.enum(['MXN', 'USD']),
	language: z.enum(['es', 'en']),
	timezone: z.string().trim().min(2).max(64).optional().default('America/Mexico_City')
});

export const updateProfileSchema = z.object({
	fullName: z
		.string()
		.trim()
		.min(2, 'Escribe tu nombre completo (mínimo 2 caracteres)')
		.max(120, 'El nombre no puede superar 120 caracteres')
});

export const updateChannelSlotsSchema = z.object({
	organizationId: z.string().min(1),
	channelSlots: z.coerce.number().int().min(1).max(100),
	channelIdsToPause: z.array(z.string().min(1)).max(50).optional()
});

export const buyAiCreditsSchema = z.object({
	organizationId: z.string().min(1),
	packs: z.coerce.number().int().min(1).max(20).optional().default(1)
});

const safeMediaUrlSchema = z
	.string()
	.trim()
	.max(800)
	.refine(
		(val) =>
			val.startsWith('/product/') ||
			val.startsWith('/api/media/content?') ||
			/^https:\/\/[^\s]+$/i.test(val),
		'URL de imagen no válida (usa un medio de Medios, medio local o https://)'
	);

export const createContentPostSchema = z
	.object({
		organizationId: z.string().min(1),
		title: z.string().trim().min(2, 'Escribe un título para la publicación').max(140),
		caption: z.string().trim().max(4000).optional().default(''),
		platform: contentPlatformEnum.default('instagram'),
		channelId: z.string().trim().min(1).optional(),
		channelIds: z.array(z.string().min(1)).optional().default([]),
		mediaUrls: z.array(safeMediaUrlSchema).max(4).optional().default([]),
		status: z.enum(['draft', 'scheduled', 'published']).default('draft'),
		scheduledAt: z.string().trim().nullable().optional(),
		timezone: z.string().trim().min(2).max(64).optional().default('America/Mexico_City')
	})
	.refine(
		(val) =>
			val.status !== 'scheduled' ||
			(typeof val.scheduledAt === 'string' &&
				val.scheduledAt.length > 0 &&
				!Number.isNaN(Date.parse(val.scheduledAt))),
		{
			message: 'Selecciona una fecha y hora válida para programar'
		}
	);

export const updateContentPostSchema = z
	.object({
		organizationId: z.string().min(1),
		postId: z.string().min(1),
		title: z.string().trim().min(2, 'Escribe un título para la publicación').max(140).optional(),
		caption: z.string().trim().max(4000).optional(),
		platform: contentPlatformEnum.optional(),
		channelId: z.string().trim().min(1).optional(),
		mediaUrls: z.array(safeMediaUrlSchema).max(4).optional(),
		status: z.enum(['draft', 'scheduled', 'published']).optional(),
		scheduledAt: z.string().trim().nullable().optional(),
		timezone: z.string().trim().min(2).max(64).optional()
	})
	.refine(
		(val) =>
			val.status !== 'scheduled' ||
			(typeof val.scheduledAt === 'string' &&
				val.scheduledAt.length > 0 &&
				!Number.isNaN(Date.parse(val.scheduledAt))),
		{
			message: 'Selecciona una fecha y hora válida para programar'
		}
	);

export const deleteContentPostSchema = z.object({
	organizationId: z.string().min(1),
	postId: z.string().min(1)
});

export const deleteMediaAssetSchema = z.object({
	organizationId: z.string().min(1),
	assetId: z.string().min(1)
});

export const createAdCampaignSchema = z.object({
	organizationId: z.string().min(1),
	draftCampaignId: z.string().trim().min(1).optional(),
	sourcePostId: z.string().min(1).nullable().optional(),
	name: z.string().trim().min(2, 'Escribe un nombre para la campaña').max(140),
	platform: adPlatformEnum.default('instagram'),
	objective: z.enum(['messages', 'traffic', 'engagement']).default('messages'),
	currency: z.enum(['MXN', 'USD']).default('MXN'),
	dailyBudgetAmount: z.coerce
		.number()
		.min(20, 'El presupuesto diario mínimo es 20')
		.max(1_000_000, 'Presupuesto diario fuera de rango'),
	durationDays: z.coerce
		.number()
		.int()
		.min(1, 'La duración mínima es 1 día')
		.max(365, 'La duración máxima es 365 días'),
	audienceLabel: z.string().trim().max(140).optional().default('Ciudad de México · +10 km'),
	adHeadline: z.string().trim().max(120).optional().default(''),
	adBody: z.string().trim().max(1200).optional().default(''),
	adAccountId: z.string().trim().max(120).optional().default(''),
	countryCode: z
		.string()
		.trim()
		.transform((v) => v.toUpperCase())
		.pipe(z.string().regex(/^[A-Z]{2}$/, 'Código de país inválido (usa 2 letras, ej. MX)'))
		.optional()
		.default('MX'),
	linkUrl: z
		.string()
		.trim()
		.max(500)
		.refine(
			(v) => !v || /^https:\/\/[^\s]+$/i.test(v),
			'La URL de destino debe iniciar con https://'
		)
		.optional()
		.default(''),
	status: z.enum(['draft', 'active']).default('draft')
});

export const updateAdCampaignStatusSchema = z.object({
	organizationId: z.string().min(1),
	campaignId: z.string().min(1),
	status: z.enum(['draft', 'active', 'paused', 'completed'])
});

export const deleteAdCampaignSchema = z.object({
	organizationId: z.string().min(1),
	campaignId: z.string().min(1)
});

export const capiEventNameEnum = z.enum(['Lead', 'QualifiedLead', 'Purchase', 'Disqualified']);

export const upsertCapiDestinationSchema = z.object({
	organizationId: z.string().min(1),
	channelId: z.string().trim().min(1).nullable().optional().default(null),
	platform: z.enum(['metaads', 'googleads', 'tiktokads']),
	externalAccountId: z.string().trim().min(1, 'Indica el ID de cuenta publicitaria').max(160),
	destinationId: z.string().trim().min(2, 'Indica el Pixel ID o Conversion Action ID').max(160),
	label: z.string().trim().max(120).optional().default(''),
	isActive: z.boolean().optional().default(true)
});

export const deleteCapiDestinationSchema = z.object({
	organizationId: z.string().min(1),
	destinationRowId: z.string().min(1)
});

export const updateStageCapiMappingSchema = z.object({
	organizationId: z.string().min(1),
	mappings: z.record(z.string(), z.union([capiEventNameEnum, z.literal('')]))
});

export const createTrackingSiteSchema = z.object({
	organizationId: z.string().min(1),
	domain: z.string().trim().min(3, 'Indica el dominio de tu sitio (ej. tudominio.com)').max(200),
	captureForms: z.boolean().optional().default(true)
});

export const updateTrackingSiteCustomDomainSchema = z.object({
	organizationId: z.string().min(1),
	siteRowId: z.string().min(1),
	customHostname: z.string().trim().min(4, 'Indica un subdominio válido (ej. t.tudominio.com)').max(200)
});

export const refreshTrackingSiteSchema = z.object({
	organizationId: z.string().min(1),
	siteRowId: z.string().min(1)
});

export const deleteTrackingSiteSchema = z.object({
	organizationId: z.string().min(1),
	siteRowId: z.string().min(1)
});

export const generateConversionWebhookSchema = z.object({
	organizationId: z.string().min(1),
	label: z.string().trim().max(120).optional().default('Webhook de Ventas')
});

export const deleteSalesSourceSchema = z.object({
	organizationId: z.string().min(1),
	sourceRowId: z.string().min(1)
});

export const WAITLIST_FAVORITE_NETWORKS = [
	'whatsapp',
	'instagram',
	'facebook',
	'tiktok',
	'youtube',
	'linkedin',
	'googlebusiness',
	'other'
] as const;

export const waitlistEntrySchema = z.object({
	fullName: z.string().trim().min(2, 'Escribe tu nombre completo').max(100),
	businessName: z.string().trim().min(2, 'Escribe el nombre de tu negocio').max(100),
	whatsapp: z
		.string()
		.trim()
		.min(7, 'Escribe un WhatsApp válido (con lada)')
		.max(25, 'Número demasiado largo')
		.regex(/^[+\d\s()-]+$/, 'Usa solo números, espacios, guiones o +'),
	email: z.string().trim().email('Escribe un correo electrónico válido').max(160),
	favoriteNetwork: z.enum(WAITLIST_FAVORITE_NETWORKS, {
		errorMap: () => ({ message: 'Selecciona tu red favorita' })
	}),
	source: z.string().trim().max(80).optional().default('landing'),
	website: z.string().max(200).optional().default('')
});
