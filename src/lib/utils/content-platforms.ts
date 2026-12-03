import { ORGANIC_PUBLISH_PLATFORMS } from './channel-capabilities';
import { CONTENT_PLATFORM_OPTIONS } from '$lib/constants/channels';
import type { ConnectedChannel, ContentPlatform, ContentPost } from '$lib/types/domain';

export interface ComposerPlatformOption {
	id: ContentPlatform;
	label: string;
	legacyDisconnected?: boolean;
}

const PUBLISHABLE_CONTENT_OPTIONS = CONTENT_PLATFORM_OPTIONS.filter(
	(opt) => opt.id !== 'whatsapp'
);
const PUBLISHABLE_SET = ORGANIC_PUBLISH_PLATFORMS;

export function getComposerPlatformOptions(params: {
	connectedChannels: ConnectedChannel[];
	zernioLive: boolean;
	editingPlatform?: ContentPlatform | null;
	demoChannels?: ConnectedChannel[];
}): ComposerPlatformOption[] {
	const sourceChannels = params.zernioLive
		? params.connectedChannels
		: params.connectedChannels.length > 0
			? params.connectedChannels
			: (params.demoChannels ?? []);

	const activePlatforms = new Set<ContentPlatform>();
	for (const ch of sourceChannels) {
		if (ch.status !== 'active') continue;
		const plat = ch.platform as ContentPlatform;
		if (PUBLISHABLE_SET.has(plat)) {
			activePlatforms.add(plat);
		}
	}

	let options: ComposerPlatformOption[];
	if (activePlatforms.size > 0) {
		options = PUBLISHABLE_CONTENT_OPTIONS.filter((opt) => activePlatforms.has(opt.id)).map(
			(opt) => ({ id: opt.id, label: opt.label })
		);
	} else if (!params.zernioLive && sourceChannels.length === 0) {
		options = PUBLISHABLE_CONTENT_OPTIONS.map((opt) => ({ id: opt.id, label: opt.label }));
	} else {
		options = [];
	}

	if (params.editingPlatform && !options.some((o) => o.id === params.editingPlatform)) {
		const meta = CONTENT_PLATFORM_OPTIONS.find((o) => o.id === params.editingPlatform);
		options = [
			...options,
			{
				id: params.editingPlatform,
				label: meta?.label ?? params.editingPlatform,
				legacyDisconnected: true
			}
		];
	}

	return options;
}

export function getCalendarFilterPlatformOptions(params: {
	connectedChannels: ConnectedChannel[];
	posts: ContentPost[];
}): Array<{ id: ContentPlatform; label: string }> {
	const visiblePlatforms = new Set<ContentPlatform>();

	for (const ch of params.connectedChannels) {
		if (ch.status !== 'active') continue;
		const plat = ch.platform as ContentPlatform;
		if (PUBLISHABLE_SET.has(plat)) {
			visiblePlatforms.add(plat);
		}
	}

	for (const post of params.posts) {
		if (post.status !== 'draft') {
			visiblePlatforms.add(post.platform);
		}
	}

	return CONTENT_PLATFORM_OPTIONS.filter((opt) => visiblePlatforms.has(opt.id));
}
