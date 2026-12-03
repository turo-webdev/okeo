import type { ContentPost } from '$lib/types/domain';
import { resolvePostDisplayIso } from '$lib/utils/content-schedule';
import { requireMem, resolveDbForOrg, type RepoContext } from './context';
import { readAllPages } from './pg/pagination';
import { mapContentPost, mapMediaAsset } from './pg/shared';
import { getContentPostById } from './repository';

interface ContentViewQuery {
	tab: 'calendar' | 'drafts' | 'media';
	start: string;
	end: string;
	postId?: string | null;
}

export async function getContentViewData(
	organizationId: string,
	query: ContentViewQuery,
	ctx?: RepoContext
) {
	const db = resolveDbForOrg(organizationId, ctx);
	let posts: ContentPost[] = [];
	let legacyPostMedia: Pick<ContentPost, 'id' | 'title' | 'media_urls'>[] = [];
	let draftCount = 0;
	let mediaAssets;
	if (db) {
		const [rows, media, count, legacy] = await Promise.all([
			query.tab === 'media'
				? []
				: readAllPages((from, to) => {
						let request = db
							.from('content_posts')
							.select('*')
							.eq('organization_id', organizationId);
						request =
							query.tab === 'drafts'
								? request.eq('status', 'draft')
								: request
										.neq('status', 'draft')
										.or(
											['scheduled_at', 'published_at', 'created_at']
												.map((field) => `and(${field}.gte.${query.start},${field}.lt.${query.end})`)
												.join(',')
										);
						return request.order('id').range(from, to);
					}),
			query.tab === 'media'
				? readAllPages((from, to) =>
						db
							.from('media_assets')
							.select('*')
							.eq('organization_id', organizationId)
							.order('id')
							.range(from, to)
					).then((rows) => rows.map(mapMediaAsset))
				: [],
			query.tab === 'calendar'
				? db
						.from('content_posts')
						.select('id', { count: 'exact', head: true })
						.eq('organization_id', organizationId)
						.eq('status', 'draft')
				: { count: null, error: null },
			query.tab === 'media'
				? readAllPages((from, to) =>
						db
							.from('content_posts')
							.select('id, title, media_urls')
							.eq('organization_id', organizationId)
							.neq('media_urls', '[]')
							.order('id')
							.range(from, to)
					)
				: []
		]);
		if (count.error) throw new Error('No se pudieron cargar los borradores.');
		posts = rows.map(mapContentPost);
		mediaAssets = media;
		draftCount = query.tab === 'drafts' ? posts.length : (count.count ?? 0);
		legacyPostMedia = legacy.map((row) => ({
			id: row.id,
			title: row.title,
			media_urls: Array.isArray(row.media_urls)
				? row.media_urls.filter((url): url is string => typeof url === 'string')
				: []
		}));
	} else {
		const snapshot = requireMem().getWorkspaceSnapshot(organizationId);
		const all = snapshot?.contentPosts ?? [];
		posts =
			query.tab === 'media'
				? []
				: all.filter((post) =>
						query.tab === 'drafts' ? post.status === 'draft' : post.status !== 'draft'
					);
		mediaAssets = query.tab === 'media' ? requireMem().listMediaAssets(organizationId) : [];
		legacyPostMedia =
			query.tab === 'media'
				? all.map(({ id, title, media_urls }) => ({ id, title, media_urls }))
				: [];
		draftCount = all.filter((post) => post.status === 'draft').length;
	}
	if (query.tab === 'calendar')
		posts = posts.filter((post) => {
			const date = resolvePostDisplayIso(post);
			return (
				date &&
				Date.parse(date) >= Date.parse(query.start) &&
				Date.parse(date) < Date.parse(query.end)
			);
		});
	if (query.postId && !posts.some((post) => post.id === query.postId)) {
		const selected = await getContentPostById(organizationId, query.postId, ctx);
		if (selected) posts.push(selected);
	}
	return { posts, mediaAssets, legacyPostMedia, draftCount };
}
