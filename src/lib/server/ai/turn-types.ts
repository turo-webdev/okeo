import type {
	AiConversationPhase,
	AiSuggestedReply,
	AiUserSentiment,
	BotGoal,
	ContactLifecycle,
	ConversationOriginType,
	OfferType
} from '$lib/types/domain';

export interface AiTurnInput {
	organizationName: string;
	userMessage: string;
	tone: 'friendly' | 'professional' | 'direct';
	knowledgeTitles: string[];
	stageNames: string[];
}

export interface AiHistoryTurn {
	role: 'user' | 'assistant';
	text: string;
	senderType?: 'contact' | 'ai' | 'agent' | 'external_human';
	createdAt?: string;
}

export interface AiKnowledgeSnippet {
	title: string;
	content: string;
}

export interface AiStageOption {
	name: string;
	slug: string;
	hint: string;
}

export interface AiContactContext {
	lifecycle: ContactLifecycle;
	currentStageName: string | null;
	tags: string[];
	leadSummary: string | null;
	leadScore: number;
}

export interface AiActiveEvent {
	title: string;
	description: string;
	startsAt: string;
	endsAt: string;
	locationOrUrl?: string | null;
	ctaInstructions?: string | null;
}

export interface AiSimulationTurnInput {
	organizationName: string;
	businessContext: string;
	handoffRules: string;
	tone: 'friendly' | 'professional' | 'direct';
	userMessage: string;
	history?: AiHistoryTurn[];
	knowledgeDocs: AiKnowledgeSnippet[];
	stages: AiStageOption[];
	contactContext?: AiContactContext;
	activeEvents?: AiActiveEvent[];
	timezone?: string;
	botGoal?: BotGoal;
	offerType?: OfferType;
	primaryCtaUrl?: string;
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
	interactiveButtonsEnabled?: boolean;
}

export interface InboundMediaPart {
	mimeType: string;
	base64Data: string;
}

export interface InboundAutoReplyInput {
	organizationName: string;
	businessContext: string;
	handoffRules: string;
	tone: 'friendly' | 'professional' | 'direct';
	userMessage: string;
	history?: AiHistoryTurn[];
	knowledgeDocs: AiKnowledgeSnippet[];
	stages: AiStageOption[];
	mediaParts?: InboundMediaPart[];
	contactContext?: AiContactContext;
	activeEvents?: AiActiveEvent[];
	timezone?: string;
	botGoal?: BotGoal;
	offerType?: OfferType;
	primaryCtaUrl?: string;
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
	interactiveButtonsEnabled?: boolean;
}

export interface InboundAiTurnResult {
	reply_text: string;
	needs_human_handoff: boolean;
	handoff_reason: string | null;
	conversation_phase?: AiConversationPhase;
	user_sentiment?: AiUserSentiment;
	is_repair_turn?: boolean;
	suggested_replies?: AiSuggestedReply[];
	lead_qualification: {
		score: number;
		intent: string;
		recommended_stage_slug: string | null;
		summary: string;
		extracted_fields: {
			email: string | null;
			phone: string | null;
			estimated_value_cents: number | null;
		};
	};
}
