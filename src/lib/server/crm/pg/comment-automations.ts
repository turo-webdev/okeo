import type {
	CommentAutomation,
	CommentAutomationButton,
	CommentAutomationMatchMode,
	CommentAutomationTriggerType
} from '$lib/types/domain';
import { requireAdminDb, type DbClient, type Tables } from './shared';

function normalizeKeywordText(value: string): string {
	return value
		.normalize('NFD')
		.replace(/\p{Diacritic}/gu, '')
		.toLowerCase()
		.trim();
}

function escapeRegExp(value: string): string {
	return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Evalúa si un comentario coincide con alguna keyword configurada según `matchMode`.
 * Un arreglo de `keywords` vacío coincide con cualquier comentario no vacío.
 */
export function matchCommentAutomationKeyword(
	commentText: string,
	keywords: string[],
	matchMode: CommentAutomationMatchMode = 'contains'
): boolean {
	const normComment = normalizeKeywordText(commentText);
	if (!normComment) return false;

	const cleanKeywords = keywords.map(normalizeKeywordText).filter(Boolean);
	if (cleanKeywords.length === 0) {
		return true;
	}

	for (const kw of cleanKeywords) {
		if (matchMode === 'exact') {
			if (normComment === kw) return true;
			continue;
		}
		if (matchMode === 'word') {
			const regex = new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRegExp(kw)}([^\\p{L}\\p{N}]|$)`, 'u');
			if (regex.test(normComment)) return true;
			continue;
		}
		if (normComment.includes(kw)) return true;
	}
	return false;
}

function mapCommentAutomation(row: Tables['comment_automations']['Row']): CommentAutomation {
	const rawButtons = Array.isArray(row.dm_buttons) ? row.dm_buttons : [];
	const dmButtons: CommentAutomationButton[] = rawButtons
		.filter(
			(b): b is { title: string; url: string } =>
				typeof b === 'object' &&
				b !== null &&
				typeof (b as { title?: unknown }).title === 'string' &&
				typeof (b as { url?: unknown }).url === 'string'
		)
		.map((b) => ({ title: b.title, url: b.url }));

	return {
		id: row.id,
		organization_id: row.organization_id,
		channel_id: row.channel_id,
		name: row.name,
		platform: row.platform === 'facebook' ? 'facebook' : 'instagram',
		external_automation_id: row.external_automation_id,
		trigger_type: (row.trigger_type as CommentAutomationTriggerType) ?? 'comment',
		platform_post_id: row.platform_post_id,
		keywords: Array.isArray(row.keywords) ? row.keywords : [],
		match_mode: (row.match_mode as CommentAutomationMatchMode) ?? 'contains',
		public_reply: row.public_reply,
		dm_message: row.dm_message,
		dm_buttons: dmButtons,
		is_active: row.is_active,
		trigger_count: row.trigger_count,
		last_triggered_at: row.last_triggered_at,
		created_at: row.created_at,
		updated_at: row.updated_at
	};
}

export async function pgListCommentAutomations(
	supabase: DbClient,
	organizationId: string
): Promise<CommentAutomation[]> {
	const { data, error } = await supabase
		.from('comment_automations')
		.select('*')
		.eq('organization_id', organizationId)
		.order('created_at', { ascending: false });
	if (error) throw new Error(error.message);
	return (data ?? []).map(mapCommentAutomation);
}

export async function pgCreateCommentAutomation(
	supabase: DbClient,
	params: {
		organizationId: string;
		channelId: string;
		platform: 'instagram' | 'facebook';
		name: string;
		externalAutomationId?: string | null;
		triggerType: CommentAutomationTriggerType;
		platformPostId?: string | null;
		keywords: string[];
		matchMode: CommentAutomationMatchMode;
		publicReply: string;
		dmMessage: string;
		dmButtons?: CommentAutomationButton[];
		isActive?: boolean;
	}
): Promise<CommentAutomation> {
	const { data, error } = await supabase
		.from('comment_automations')
		.insert({
			organization_id: params.organizationId,
			channel_id: params.channelId,
			platform: params.platform,
			name: params.name.trim(),
			external_automation_id: params.externalAutomationId ?? null,
			trigger_type: params.triggerType,
			platform_post_id: params.platformPostId?.trim() || null,
			keywords: params.keywords,
			match_mode: params.matchMode,
			public_reply: params.publicReply.trim(),
			dm_message: params.dmMessage.trim(),
			dm_buttons: (params.dmButtons ?? []) as unknown as Tables['comment_automations']['Insert']['dm_buttons'],
			is_active: params.isActive ?? true
		})
		.select('*')
		.single();
	if (error || !data) {
		throw new Error(error?.message ?? 'No se pudo guardar la automatización');
	}
	return mapCommentAutomation(data);
}

export async function pgUpdateCommentAutomation(
	supabase: DbClient,
	params: {
		organizationId: string;
		automationId: string;
		isActive: boolean;
	}
): Promise<CommentAutomation> {
	const { data, error } = await supabase
		.from('comment_automations')
		.update({ is_active: params.isActive })
		.eq('id', params.automationId)
		.eq('organization_id', params.organizationId)
		.select('*')
		.single();
	if (error || !data) {
		throw new Error(error?.message ?? 'Automatización no encontrada');
	}
	return mapCommentAutomation(data);
}

export async function pgDeleteCommentAutomation(
	supabase: DbClient,
	organizationId: string,
	automationId: string
): Promise<CommentAutomation | null> {
	const { data: existing } = await supabase
		.from('comment_automations')
		.select('*')
		.eq('id', automationId)
		.eq('organization_id', organizationId)
		.maybeSingle();
	const { error } = await supabase
		.from('comment_automations')
		.delete()
		.eq('id', automationId)
		.eq('organization_id', organizationId);
	if (error) throw new Error(error.message);
	return existing ? mapCommentAutomation(existing) : null;
}

export async function pgFindMatchingCommentAutomation(params: {
	organizationId: string;
	externalAccountId: string;
	externalPostId?: string;
	commentBody: string;
}): Promise<CommentAutomation | null> {
	const admin = requireAdminDb();
	const { data: channel } = await admin
		.from('connected_channels')
		.select('id, status')
		.eq('organization_id', params.organizationId)
		.eq('external_account_id', params.externalAccountId)
		.maybeSingle();
	if (!channel || channel.status !== 'active') return null;

	const { data: rules } = await admin
		.from('comment_automations')
		.select('*')
		.eq('organization_id', params.organizationId)
		.eq('channel_id', channel.id)
		.eq('is_active', true)
		.is('external_automation_id', null)
		.order('created_at', { ascending: false });

	for (const row of rules ?? []) {
		if (row.platform_post_id && params.externalPostId && row.platform_post_id !== params.externalPostId) {
			continue;
		}
		if (row.platform_post_id && !params.externalPostId) {
			continue;
		}
		const mapped = mapCommentAutomation(row);
		if (matchCommentAutomationKeyword(params.commentBody, mapped.keywords, mapped.match_mode)) {
			return mapped;
		}
	}
	return null;
}

export async function pgIncrementCommentAutomationTrigger(
	organizationId: string,
	automationId: string
): Promise<void> {
	const admin = requireAdminDb();
	const { data } = await admin
		.from('comment_automations')
		.select('trigger_count')
		.eq('id', automationId)
		.eq('organization_id', organizationId)
		.maybeSingle();
	if (!data) return;
	await admin
		.from('comment_automations')
		.update({
			trigger_count: (data.trigger_count ?? 0) + 1,
			last_triggered_at: new Date().toISOString()
		})
		.eq('id', automationId)
		.eq('organization_id', organizationId);
}
