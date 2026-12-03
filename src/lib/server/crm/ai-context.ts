import { requireMem, resolveDbForOrg, type RepoContext } from './context';
import { pgGetContentPostById } from './pg/content-ads';
import {
	mapAiSettings,
	mapKnowledgeDoc,
	mapPublicComment,
	mapReview,
	mapWorkspaceEvent
} from './pg/shared';

/** Minimal context for generation: no page loaders, members, deals or ROI ledger. */
export async function getAiGenerationContext(
	organizationId: string,
	ctx?: RepoContext,
	options: { events?: boolean; audience?: boolean } = {}
) {
	const db = resolveDbForOrg(organizationId, ctx);
	if (!db) {
		const snapshot = requireMem().getWorkspaceSnapshot(organizationId);
		return {
			aiSettings: snapshot?.aiSettings ?? null,
			knowledgeDocuments: (snapshot?.knowledgeDocuments ?? []).filter(
				(document) => document.status === 'ready'
			),
			events: options.events
				? requireMem().listWorkspaceEvents(organizationId, true).slice(0, 3)
				: [],
			comments: options.audience
				? (snapshot?.publicComments ?? [])
						.filter((comment) => comment.body.trim().length >= 6)
						.slice(0, 6)
						.map(({ body }) => ({ body }))
				: []
		};
	}
	const [settings, documents, events, comments] = await Promise.all([
		db.from('ai_settings').select('*').eq('organization_id', organizationId).maybeSingle(),
		db
			.from('knowledge_documents')
			.select('*')
			.eq('organization_id', organizationId)
			.eq('status', 'ready')
			.order('created_at', { ascending: false }),
		options.events
			? db
					.from('workspace_events')
					.select('*')
					.eq('organization_id', organizationId)
					.eq('is_active', true)
					.gte('ends_at', new Date().toISOString())
					.order('starts_at')
					.limit(3)
			: Promise.resolve({ data: [] }),
		options.audience
			? db
					.from('public_comments')
					.select('body')
					.eq('organization_id', organizationId)
					.like('body', '______%')
					.order('created_at', { ascending: false })
					.limit(100)
			: Promise.resolve({ data: [] })
	]);
	if (settings.error || documents.error)
		throw new Error('No se pudo cargar el contexto de IA. Intenta nuevamente.');
	return {
		aiSettings: settings.data ? mapAiSettings(settings.data) : null,
		knowledgeDocuments: (documents.data ?? []).map(mapKnowledgeDoc),
		events: (events.data ?? []).map(mapWorkspaceEvent),
		comments: (comments.data ?? []).filter((comment) => comment.body.trim().length >= 6).slice(0, 6)
	};
}

export async function getCommentGenerationTarget(
	organizationId: string,
	commentId: string,
	ctx?: RepoContext
) {
	const db = resolveDbForOrg(organizationId, ctx);
	if (!db) {
		const snapshot = requireMem().getWorkspaceSnapshot(organizationId);
		const comment = snapshot?.publicComments.find((item) => item.id === commentId) ?? null;
		return {
			comment,
			post: snapshot?.contentPosts.find((post) => post.id === comment?.post_id) ?? null
		};
	}
	const { data, error } = await db
		.from('public_comments')
		.select('*')
		.eq('organization_id', organizationId)
		.eq('id', commentId)
		.maybeSingle();
	if (error) throw new Error('No se pudo cargar el comentario.');
	const comment = data ? mapPublicComment(data) : null;
	return {
		comment,
		post: comment?.post_id ? await pgGetContentPostById(db, organizationId, comment.post_id) : null
	};
}

export async function getReviewGenerationTarget(
	organizationId: string,
	reviewId: string,
	ctx?: RepoContext
) {
	const db = resolveDbForOrg(organizationId, ctx);
	if (!db)
		return (
			requireMem()
				.getWorkspaceSnapshot(organizationId)
				?.reviews.find((item) => item.id === reviewId) ?? null
		);
	const { data, error } = await db
		.from('reviews')
		.select('*')
		.eq('organization_id', organizationId)
		.eq('id', reviewId)
		.maybeSingle();
	if (error) throw new Error('No se pudo cargar la reseña.');
	return data ? mapReview(data) : null;
}
