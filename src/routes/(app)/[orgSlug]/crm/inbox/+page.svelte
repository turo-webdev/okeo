<script lang="ts">
	import { workspaceViewDependency } from '$lib/client/workspace-dependency';
	import { untrack } from 'svelte';
	import { goto, invalidate } from '$app/navigation';
	import { clearInboxListCache, revalidateInboxPage } from '$lib/client/inbox-data';
	import { createInboxDrafts } from '$lib/client/inbox-drafts';
	import { createInboxThreadState } from '$lib/client/inbox-thread-state.svelte';
	import { postFormAction } from '$lib/client/form-action';
	import { markWorkspaceViewsStale, patchWorkspaceConversation } from '$lib/client/workspace-cache';
	import InboxCommentsView from '$lib/components/crm/InboxCommentsView.svelte';
	import InboxComposer from '$lib/components/crm/InboxComposer.svelte';
	import InboxContactPanel from '$lib/components/crm/InboxContactPanel.svelte';
	import InboxConversationList from '$lib/components/crm/InboxConversationList.svelte';
	import InboxCorrectAiModal from '$lib/components/crm/InboxCorrectAiModal.svelte';
	import InboxCreateDealModal from '$lib/components/crm/InboxCreateDealModal.svelte';
	import InboxMessageList from '$lib/components/crm/InboxMessageList.svelte';
	import InboxRequestAccessModal from '$lib/components/crm/InboxRequestAccessModal.svelte';
	import InboxReviewsView from '$lib/components/crm/InboxReviewsView.svelte';
	import InboxThreadHeader from '$lib/components/crm/InboxThreadHeader.svelte';
	import type {
		InboxConvOrigin,
		InboxConvPatch,
		InboxHistoryMeta,
		InboxStreamTab,
		InboxViewFilter
	} from '$lib/components/crm/inbox-types';
	import EmptyState from '$lib/components/shared/EmptyState.svelte';
	import OnboardingChecklist from '$lib/components/shared/OnboardingChecklist.svelte';
	import { subscribeOrgRealtime } from '$lib/supabase/realtime';
	import {
		hasMinRole,
		type ContactNote,
		type Message,
		type MessageAttachment,
		type Platform
	} from '$lib/types/domain';
	import { computeOnboardingChecklist } from '$lib/utils/onboarding';

	let { data, form } = $props();

	let activeStream = $state<InboxStreamTab>('messages');
	let viewFilter = $state<InboxViewFilter>('pending');
	let channelFilter = $state<'all' | Platform>('all');
	let adFilterId = $state<string | null>(null);
	let searchQuery = $state('');

	let selectedConvId = $state<string | null>(null);
	let mobileThreadOpen = $state(false);
	let clientPanelOpen = $state(false);

	let optimisticConvPatches = $state<Record<string, InboxConvPatch>>({});
	let optimisticMessages = $state<Message[]>([]);
	let optimisticNotes = $state<ContactNote[]>([]);
	let inboxActionError = $state('');
	let extraMessagesByConv = $state.raw<Record<string, Message[]>>({});
	let historyMetaByConv = $state<Record<string, InboxHistoryMeta>>({});
	let activeInboxIdentity = '';
	let lastRouteSelection: string | null = null;
	const convSeqById: Record<string, number> = {};

	let composerTab = $state<'reply' | 'note'>('reply');
	let replyText = $state('');
	let noteText = $state('');
	const composerDrafts = createInboxDrafts();
	let noteSavedFeedback = $state(false);
	let retryingMessageId = $state<number | null>(null);

	let pendingAttachment = $state<MessageAttachment | null>(null);
	let pendingAttachmentPreview = $state<string | null>(null);
	let localAttachmentUrls = $state<Record<string, string>>({});

	const threadState = createInboxThreadState({
		onLoaded(payload) {
			const id = payload.conversation.id;
			historyMetaByConv = {
				...historyMetaByConv,
				[id]: {
					hasMore: payload.hasMoreMessages,
					nextBeforeId: payload.nextBeforeId,
					loaded: true,
					loading: false
				}
			};
		},
		onMessages(id, messages) {
			const merged = new Map(
				(extraMessagesByConv[id] ?? []).map((message) => [message.id, message])
			);
			for (const message of messages) merged.set(message.id, message);
			extraMessagesByConv = { ...extraMessagesByConv, [id]: [...merged.values()] };
		},
		onMessageError(message) {
			inboxActionError = message;
		}
	});
	let threadPayload = $derived(threadState.payload);
	let threadLoading = $derived(threadState.loading);
	let threadError = $derived(threadState.error);
	let threadRetry = $state(0);
	const refreshThread = threadState.load;
	$effect(() => () => { threadState.clear(); composerDrafts.clear(); });
	let inboxOrgId = $derived(data.denied ? '' : data.org.id);
	let inboxOrgSlug = $derived(data.denied ? '' : data.org.slug);
	let inboxRevision = $derived(data.denied ? '' : data.loadNonce);
	let thread = $derived(threadPayload?.conversation.id === selectedConvId ? threadPayload : null);
	let threadView = $derived({
		messages: thread?.messages ?? data.messages ?? [],
		notes: thread?.notes ?? data.notes ?? [],
		identities: thread?.identities ?? data.identities ?? [],
		deals: thread?.deals ?? data.deals ?? [],
		stages: thread?.stages ?? data.stages ?? [],
		timelineEvents: thread?.timelineEvents ?? data.timelineEvents ?? []
	});

	let openedRevision = '';
	let openedRetry = 0;
	$effect(() => {
		const slug = inboxOrgSlug;
		const id = selectedConvId;
		if (!slug) { untrack(() => threadState.clear()); return; }
		if (activeStream !== 'messages' || !id) return;
		const revision = inboxRevision;
		const retry = threadRetry;
		const force = Boolean(openedRevision && revision !== openedRevision) || retry !== openedRetry;
		openedRevision = revision;
		openedRetry = retry;
		const controller = new AbortController();
		// Only explicit identity/revision inputs retrigger this effect, never payload writes.
		untrack(() => void threadState.select(slug, id, controller.signal, force));
		return () => controller.abort();
	});

	$effect(() => {
		const id = selectedConvId;
		if (!id) return;
		untrack(() => {
			const draft = composerDrafts.select(id, { reply: replyText, note: noteText });
			if (!draft) return;
			replyText = draft.reply;
			noteText = draft.note;
			pendingAttachment = null;
			pendingAttachmentPreview = null;
			inboxActionError = '';
		});
	});

	async function revalidateWorkspaceViewNow(
		userId: string,
		slug: string,
		view: string,
		nonce: string
	) {
		markWorkspaceViewsStale(slug);
		await revalidateInboxPage(userId, slug, view, nonce);
		if (!data.denied && activeStream === 'messages' && selectedConvId)
			await refreshThread(slug, selectedConvId);
	}

	async function refreshMessages() {
		if (data.denied || !thread) return;
		const id = thread.conversation.id;
		const known = [...thread.messages, ...(extraMessagesByConv[id] ?? [])].sort(
			(a, b) => a.id - b.id
		);
		const afterId = Math.max(0, (known.slice(-40)[0]?.id ?? 1) - 1);
		return threadState.refreshMessages(data.org.slug, id, afterId);
	}

	let requestAccessOpen = $state(false);
	let createDealOpen = $state(false);
	let correctAiModal = $state<{
		open: boolean;
		conversationId: string;
		messageId: number;
		customerQuestion: string;
		originalReply: string;
	}>({
		open: false,
		conversationId: '',
		messageId: 0,
		customerQuestion: '',
		originalReply: ''
	});
	let aiFeedbackSavedBanner = $state(false);
	let checklistDismissed = $state(false);
	let refreshingInbox = $state(false);
	let realtimeConnected = $state(false);

	async function refreshInboxNow() {
		if (data.denied || refreshingInbox) return;
		refreshingInbox = true;
		try {
			await revalidateWorkspaceViewNow(data.user.id, data.org.slug, 'inbox', data.loadNonce);
		} finally {
			refreshingInbox = false;
		}
	}

	function dismissOnboardingChecklist() {
		checklistDismissed = true;
		if (typeof window !== 'undefined' && !data.denied) {
			try {
				window.localStorage.setItem(`okeo:onboarding-dismissed:${data.org.id}`, '1');
			} catch {
				// Ignorar si storage no está disponible
			}
		}
	}

	function restoreOnboardingChecklist() {
		checklistDismissed = false;
		if (typeof window !== 'undefined' && !data.denied) {
			try {
				window.localStorage.removeItem(`okeo:onboarding-dismissed:${data.org.id}`);
			} catch {
				// Ignorar si storage no está disponible
			}
		}
	}

	$effect(() => {
		const next = data;
		if (next.denied) return;
		untrack(() => {
			activeStream = next.viewMode;
			adFilterId = next.adFilterId ?? null;
			const identity = `${next.user.id}:${next.org.id}:${next.effectiveRole}`;
			const identityChanged = identity !== activeInboxIdentity;
			if (identityChanged) {
				activeInboxIdentity = identity;
				composerDrafts.clear();
				replyText = '';
				noteText = '';
				threadState.clear();
				optimisticConvPatches = {};
				optimisticMessages = [];
				optimisticNotes = [];
				inboxActionError = '';
				extraMessagesByConv = {};
				historyMetaByConv = {};
				pendingAttachment = null;
				pendingAttachmentPreview = null;
				localAttachmentUrls = {};
				if (typeof window !== 'undefined') {
					try {
						checklistDismissed =
							window.localStorage.getItem(`okeo:onboarding-dismissed:${next.org.id}`) === '1';
					} catch {
						checklistDismissed = false;
					}
				}
			}
			const routeSelection = next.hasExplicitChatParam ? next.activeConversationId : null;
			if (
				identityChanged || routeSelection !== lastRouteSelection || !selectedConvId ||
				(!routeSelection && !next.conversations.some((c) => c.id === selectedConvId))
			) selectedConvId = next.activeConversationId;
			lastRouteSelection = routeSelection;
			if (next.hasExplicitChatParam) {
				mobileThreadOpen = true;
			}
		});
	});

	let canAct = $derived(!data.denied && hasMinRole(data.effectiveRole, 'agent'));
	let canManage = $derived(!data.denied && hasMinRole(data.effectiveRole, 'admin'));

	let openCommentsCount = $derived(data.denied ? 0 : data.openCommentsCount);
	let unansweredReviewsCount = $derived(data.denied ? 0 : data.unansweredReviewsCount);

	$effect(() => {
		if (!inboxOrgId) return;
		return subscribeOrgRealtime({
			organizationId: inboxOrgId,
			tables: [
				'conversations',
				'messages',
				'connected_channels',
				'public_comments',
				'reviews',
				'contacts',
				'contact_notes',
				'deals'
			],
			onStatusChange: (connected) => {
				realtimeConnected = connected;
			},
			onChange: (change) => {
				if (data.denied) return;
				threadState.invalidate(change.rows);
				markWorkspaceViewsStale(data.org.slug, ['contacts', 'pipeline', 'ai']);
				if (change.tables.includes('connected_channels')) void invalidate('okeo:workspace-layout');
				const catchup = change.tables.length === 0;
				const contextChanged =
					catchup ||
					change.rows.some(
						(row) =>
							['contacts', 'contact_notes', 'deals'].includes(row.table) &&
							(row.contactId === activeContact?.id || row.id === activeContact?.id)
					);
				if (activeStream === 'messages' && selectedConvId) {
					if (contextChanged) void refreshThread(data.org.slug, selectedConvId);
					else if (
						change.rows.some(
							(row) =>
								row.table === 'messages' &&
								(!row.conversationId || row.conversationId === selectedConvId)
						)
					)
						void refreshMessages();
				}
				clearInboxListCache();
				void invalidate(workspaceViewDependency(data.org.slug, 'inbox'));
			}
		});
	});

	$effect(() => {
		if (!inboxOrgSlug || typeof window === 'undefined') return;
		const slug = inboxOrgSlug;
		const timer = window.setInterval(() => {
			if (
				document.visibilityState !== 'visible' ||
				!navigator.onLine ||
				realtimeConnected ||
				data.denied
			)
				return;
			void revalidateInboxPage(data.user.id, slug);
			if (activeStream === 'messages' && selectedConvId) {
				if (Date.now() - threadState.lastRefresh > 60_000) void refreshThread(slug, selectedConvId);
				else void refreshMessages();
			}
		}, 15_000);
		return () => window.clearInterval(timer);
	});

	let lastListQuery = '';
	$effect(() => {
		if (data.denied || data.listQuery === lastListQuery) return;
		lastListQuery = data.listQuery;
		searchQuery = data.initialSearch;
		viewFilter = data.initialFilter as InboxViewFilter;
		channelFilter = data.initialPlatform as 'all' | Platform;
	});

	function navigateCommunity(status: string, search: string, offset = 0) {
		if (data.denied) return;
		const query = new URLSearchParams(data.listQuery);
		query.set('view', activeStream);
		query.set('status', status);
		query.set('q', search.trim().slice(0, 120));
		query.set('offset', String(offset));
		query.delete('chat');
		void goto(`/${data.org.slug}/crm/inbox?${query}`, {
			replaceState: true,
			noScroll: true,
			keepFocus: true
		});
	}
	function navigateList(offset = 0) {
		if (data.denied) return;
		if (activeStream !== 'messages') {
			navigateCommunity(data.initialCommunityStatus, data.initialSearch, offset);
			return;
		}
		const query = new URLSearchParams(data.listQuery);
		query.set('view', activeStream);
		query.set('offset', String(offset));
		query.delete('chat');
		query.set('q', searchQuery.trim().slice(0, 120));
		query.set('filter', viewFilter);
		query.set('platform', channelFilter);
		void goto(`/${data.org.slug}/crm/inbox?${query}`, {
			replaceState: true,
			noScroll: true,
			keepFocus: true
		});
	}

	$effect(() => {
		if (data.denied || activeStream !== 'messages') return;
		if (
			searchQuery.trim() === data.initialSearch.trim() &&
			viewFilter === data.initialFilter &&
			channelFilter === data.initialPlatform
		)
			return;
		const timer = setTimeout(() => navigateList(), 300);
		return () => clearTimeout(timer);
	});

	let contactsById = $derived(
		new Map(
			data.denied
				? []
				: [...data.contacts, ...(thread ? [thread.contact] : [])].map((c) => [c.id, c])
		)
	);
	let stagesById = $derived(new Map(data.denied ? [] : threadView.stages.map((s) => [s.id, s])));
	let membersById = $derived(new Map(data.denied ? [] : data.members.map((m) => [m.user_id, m])));
	let postsById = $derived(
		new Map(data.denied ? [] : [...data.posts, ...(thread?.posts ?? [])].map((p) => [p.id, p]))
	);
	let campaignsById = $derived(
		new Map(
			data.denied ? [] : [...data.campaigns, ...(thread?.campaigns ?? [])].map((c) => [c.id, c])
		)
	);

	$effect(() => {
		if (data.denied) return;
		const persistedMsgs = threadView.messages;
		const persistedNotes = threadView.notes;
		untrack(() => {
			if (optimisticMessages.length > 0) {
				const remaining = optimisticMessages.filter((om) => {
					const omTs = Date.parse(om.created_at);
					return !persistedMsgs.some(
						(pm) =>
							pm.conversation_id === om.conversation_id &&
							pm.direction === om.direction &&
							pm.body === om.body &&
							Date.parse(pm.created_at) >= omTs - 5000
					);
				});
				if (remaining.length !== optimisticMessages.length) {
					optimisticMessages = remaining;
				}
			}
			if (optimisticNotes.length > 0) {
				const remainingNotes = optimisticNotes.filter((on) => {
					const onTs = Date.parse(on.created_at);
					return !persistedNotes.some(
						(pn) =>
							pn.contact_id === on.contact_id &&
							pn.body === on.body &&
							Date.parse(pn.created_at) >= onTs - 5000
					);
				});
				if (remainingNotes.length !== optimisticNotes.length) {
					optimisticNotes = remainingNotes;
				}
			}
		});
	});

	let effectiveConversations = $derived.by(() => {
		if (data.denied) return [];
		return data.conversations.map((conv) =>
			optimisticConvPatches[conv.id] ? { ...conv, ...optimisticConvPatches[conv.id] } : conv
		);
	});

	let onboardingChecklist = $derived.by(() => {
		if (data.denied) {
			return computeOnboardingChecklist({
				orgSlug: '',
				activeChannelsCount: 0,
				knowledgeDocsCount: 0,
				postsCount: 0,
				conversationsCount: 0,
				canManage: false,
				canAct: false
			});
		}
		return computeOnboardingChecklist({
			orgSlug: data.org.slug,
			activeChannelsCount: data.channels.filter((c) => c.status === 'active').length,
			knowledgeDocsCount: data.knowledgeDocsCount ?? 0,
			postsCount: data.postsCount,
			conversationsCount: data.conversationsCount,
			canManage,
			canAct
		});
	});

	let filteredConversations = $derived.by(() => {
		if (data.denied) return [];
		const q = searchQuery.trim().toLowerCase();
		return effectiveConversations.filter((conv) => {
			if (viewFilter === 'pending' && conv.status === 'closed') return false;
			if (viewFilter === 'needs_reply' && !conv.needs_reply) return false;
			if (viewFilter === 'mine' && conv.assigned_to !== data.user.id) return false;
			if (channelFilter !== 'all' && conv.platform !== channelFilter) return false;
			if (adFilterId && conv.source_ad_id !== adFilterId) return false;

			if (q) {
				const contact = contactsById.get(conv.contact_id);
				const hay =
					`${contact?.name ?? ''} ${contact?.company ?? ''} ${contact?.email ?? ''} ${contact?.phone ?? ''} ${conv.last_message_preview}`.toLowerCase();
				if (!hay.includes(q)) return false;
			}
			return true;
		});
	});

	let activeConv = $derived.by(() => {
		if (data.denied) return null;
		return (
			effectiveConversations.find((c) => c.id === selectedConvId) ??
			thread?.conversation ??
			filteredConversations[0] ??
			effectiveConversations[0] ??
			null
		);
	});

	let activeContact = $derived.by(() => {
		if (data.denied || !activeConv) return null;
		return contactsById.get(activeConv.contact_id) ?? null;
	});

	let activeConvOrigin = $derived.by<InboxConvOrigin>(() => {
		if (data.denied || !activeConv) {
			return { post: null, campaign: null, hasOrigin: false, badgeLabel: '' };
		}
		const post = activeConv.source_post_id
			? (postsById.get(activeConv.source_post_id) ?? null)
			: null;
		const campaign = activeConv.source_ad_id
			? (campaignsById.get(activeConv.source_ad_id) ?? null)
			: null;
		const originType = activeConv.origin_type ?? 'direct';
		const hasOrigin =
			originType !== 'direct' || Boolean(post || campaign || activeConv.source_comment_id);
		const badgeLabel =
			originType === 'ad'
				? 'Desde anuncio'
				: originType === 'comment'
					? 'Desde comentario'
					: originType === 'post'
						? 'Desde publicación'
						: '';
		return { post, campaign, hasOrigin, badgeLabel };
	});

	let activeMessages = $derived.by(() => {
		if (data.denied || !activeConv) return [];
		const convId = activeConv.id;
		const byId = new Map<number, Message>();
		for (const m of threadView.messages) {
			if (m.conversation_id === convId) byId.set(m.id, m);
		}
		for (const m of extraMessagesByConv[convId] ?? []) {
			byId.set(m.id, m);
		}
		const persisted = Array.from(byId.values());
		const combined = [...persisted];
		for (const om of optimisticMessages) {
			if (om.conversation_id !== convId) continue;
			const omTs = Date.parse(om.created_at);
			const matched = persisted.some(
				(pm) =>
					pm.direction === om.direction &&
					pm.body === om.body &&
					Date.parse(pm.created_at) >= omTs - 5000
			);
			if (!matched) combined.push(om);
		}
		return combined.sort(
			(a, b) => Date.parse(a.created_at) - Date.parse(b.created_at) || a.id - b.id
		);
	});

	let activeHistoryMeta = $derived(activeConv ? (historyMetaByConv[activeConv.id] ?? null) : null);

	let olderBeforeId = $derived.by(() => {
		if (activeHistoryMeta?.hasMore && activeHistoryMeta.nextBeforeId) {
			return activeHistoryMeta.nextBeforeId;
		}
		if (!activeHistoryMeta?.loaded && !data.denied && threadView.messages.length >= 100) {
			const firstPersisted = activeMessages.find((m) => m.id > 0);
			return firstPersisted?.id ?? null;
		}
		return null;
	});

	let activeNotes = $derived.by(() => {
		if (data.denied || !activeContact) return [];
		const contactId = activeContact.id;
		const persisted = threadView.notes.filter((n) => n.contact_id === contactId);
		const pending = optimisticNotes.filter((on) => {
			if (on.contact_id !== contactId) return false;
			const onTs = Date.parse(on.created_at);
			return !persisted.some(
				(pn) => pn.body === on.body && Date.parse(pn.created_at) >= onTs - 5000
			);
		});
		return [...pending, ...persisted];
	});

	let activeIdentities = $derived.by(() => {
		if (data.denied || !activeContact) return [];
		return threadView.identities.filter((i) => i.contact_id === activeContact.id);
	});

	let activeDeal = $derived.by(() => {
		if (data.denied || !activeContact) return null;
		return (
			threadView.deals.find((d) => {
				const stage = stagesById.get(d.stage_id);
				return d.contact_id === activeContact.id && !stage?.is_terminal;
			}) ??
			threadView.deals.find((d) => d.contact_id === activeContact.id) ??
			null
		);
	});

	let activeTimeline = $derived.by(() => {
		if (data.denied || !activeContact) return [];
		return threadView.timelineEvents.filter((e) => e.contact_id === activeContact.id);
	});

	let assignedMember = $derived.by(() => {
		if (data.denied || !activeConv?.assigned_to) return null;
		return membersById.get(activeConv.assigned_to) ?? null;
	});

	function switchStream(next: InboxStreamTab) {
		if (data.denied) return;
		activeStream = next;
		const params = new URLSearchParams();
		params.set('view', next);
		if (adFilterId) params.set('ad', adFilterId);
		if (next === 'messages' && selectedConvId) {
			params.set('chat', selectedConvId);
		}
		goto(`/${data.org.slug}/crm/inbox?${params.toString()}`, {
			replaceState: true,
			noScroll: true,
			keepFocus: true
		});
	}

	function clearAdFilter() {
		if (data.denied) return;
		adFilterId = null;
		const params = new URLSearchParams();
		params.set('view', activeStream);
		if (selectedConvId) params.set('chat', selectedConvId);
		goto(`/${data.org.slug}/crm/inbox?${params.toString()}`, {
			replaceState: true,
			noScroll: true,
			keepFocus: true
		});
	}

	function openDmConversation(convId: string) {
		if (data.denied) return;
		selectedConvId = convId;
		activeStream = 'messages';
		mobileThreadOpen = true;
		goto(`/${data.org.slug}/crm/inbox?view=messages&chat=${convId}`, {
			replaceState: true,
			noScroll: true,
			keepFocus: true
		});
	}

	function selectConversation(id: string) {
		selectedConvId = id;
		mobileThreadOpen = true;
		retryingMessageId = null;
		pendingAttachment = null;
		pendingAttachmentPreview = null;
		const query = new URLSearchParams(data.denied ? '' : data.listQuery);
		query.set('view', 'messages');
		query.set('chat', id);
		goto(`/${data.org?.slug}/crm/inbox?${query}`, {
			replaceState: true,
			noScroll: true,
			keepFocus: true
		});
	}

	function editFailedMessage(msg: Message) {
		composerTab = 'reply';
		replyText = msg.body;
		retryingMessageId = msg.id;
		if (msg.attachments[0]) {
			pendingAttachment = msg.attachments[0];
			pendingAttachmentPreview = localAttachmentUrls[msg.attachments[0].storage_path] ?? null;
		}
	}

	async function loadConversationMessages(convId: string, beforeId?: number) {
		if (data.denied) return;
		const existing = historyMetaByConv[convId];
		if (existing?.loading) return;
		historyMetaByConv = {
			...historyMetaByConv,
			[convId]: {
				hasMore: existing?.hasMore ?? false,
				nextBeforeId: existing?.nextBeforeId ?? null,
				loading: true,
				loaded: existing?.loaded ?? false
			}
		};
		try {
			const params = new URLSearchParams({ conversationId: convId, limit: '40' });
			if (beforeId !== undefined) params.set('beforeId', String(beforeId));
			const res = await fetch(
				`/api/workspace/${encodeURIComponent(data.org.slug)}/messages?${params.toString()}`,
				{ credentials: 'same-origin' }
			);
			const payload = (await res.json()) as {
				ok?: boolean;
				messages?: Message[];
				hasMore?: boolean;
				nextBeforeId?: number | null;
			};
			if (!res.ok || !payload?.ok || !Array.isArray(payload.messages)) {
				throw new Error('Failed to load messages');
			}
			const currentExtra = extraMessagesByConv[convId] ?? [];
			const byId = new Map<number, Message>();
			for (const m of payload.messages) byId.set(m.id, m);
			for (const m of currentExtra) byId.set(m.id, m);
			extraMessagesByConv = {
				...extraMessagesByConv,
				[convId]: Array.from(byId.values())
			};
			historyMetaByConv = {
				...historyMetaByConv,
				[convId]: {
					hasMore: Boolean(payload.hasMore),
					nextBeforeId: payload.nextBeforeId ?? null,
					loading: false,
					loaded: true
				}
			};
		} catch {
			historyMetaByConv = {
				...historyMetaByConv,
				[convId]: {
					hasMore: existing?.hasMore ?? false,
					nextBeforeId: existing?.nextBeforeId ?? null,
					loading: false,
					loaded: existing?.loaded ?? false
				}
			};
		}
	}

	async function updateConversationOptimistic(convId: string, patch: InboxConvPatch) {
		if (data.denied || !canAct) return;
		const orgId = data.org.id;
		const orgSlug = data.org.slug;
		const userId = data.user.id;
		const nonce = data.loadNonce;
		const prevPatch = optimisticConvPatches[convId];
		const seq = (convSeqById[convId] ?? 0) + 1;
		convSeqById[convId] = seq;

		inboxActionError = '';
		optimisticConvPatches = {
			...optimisticConvPatches,
			[convId]: { ...(prevPatch ?? {}), ...patch }
		};
		patchWorkspaceConversation(orgSlug, convId, patch);

		const fd = new FormData();
		fd.set('organizationId', orgId);
		fd.set('conversationId', convId);
		if (patch.assigned_to !== undefined) {
			fd.set('assignedTo', patch.assigned_to ?? '');
		}
		if (patch.status !== undefined) {
			fd.set('status', patch.status);
		}
		if (patch.ai_paused !== undefined) {
			fd.set('aiPaused', String(patch.ai_paused));
		}

		try {
			const result = await postFormAction(`/${orgSlug}/crm/inbox?/updateConversation`, fd);
			if (convSeqById[convId] !== seq) return;
			if (!result.ok) {
				throw new Error('Action failed');
			}
			if (!realtimeConnected) {
				revalidateWorkspaceViewNow(userId, orgSlug, 'inbox', nonce);
			}
			markWorkspaceViewsStale(orgSlug, ['pipeline']);
		} catch {
			if (convSeqById[convId] !== seq) return;
			const next = { ...optimisticConvPatches };
			if (prevPatch) {
				next[convId] = prevPatch;
			} else {
				delete next[convId];
			}
			optimisticConvPatches = next;
			inboxActionError = 'No se pudo actualizar la conversación. Se revirtió el cambio.';
			revalidateWorkspaceViewNow(userId, orgSlug, 'inbox', nonce);
		}
	}

	async function submitReplyOptimistic(e: SubmitEvent) {
		e.preventDefault();
		if (data.denied || !canAct || !activeConv) return;
		const body = replyText.trim();
		const attachment = pendingAttachment;
		const previewUrlSnapshot = pendingAttachmentPreview;
		if (!body && !attachment) return;

		const orgId = data.org.id;
		const orgSlug = data.org.slug;
		const userId = data.user.id;
		const nonce = data.loadNonce;
		const convId = activeConv.id;
		const channelId = activeConv.channel_id;
		const retryId = retryingMessageId;
		const tempId = -(Date.now() * 1000 + Math.floor(Math.random() * 1000));
		const now = new Date();
		const timeStr = now.toLocaleTimeString('es-MX', {
			hour: '2-digit',
			minute: '2-digit',
			hour12: false
		});

		const attLabel =
			attachment?.kind === 'image' ? 'Imagen' : attachment?.kind === 'audio' ? 'Audio' : 'Archivo';
		const previewText = body
			? `Tú: ${body}`
			: attachment
				? `Tú: [${attLabel}] ${attachment.file_name}`
				: 'Tú: [Mensaje]';

		const tempMsg: Message = {
			id: tempId,
			organization_id: orgId,
			conversation_id: convId,
			channel_id: channelId,
			external_message_id: null,
			direction: 'outbound',
			sender_type: 'agent',
			sender_user_id: userId,
			sender_label: `Tú · ${data.user.full_name}`,
			body,
			attachments: attachment ? [attachment] : [],
			status: 'sent',
			error_code: null,
			error_detail: null,
			day_group: 'Hoy',
			display_time: timeStr,
			created_at: now.toISOString()
		};

		const convPatch: InboxConvPatch = {
			ai_paused: true,
			needs_reply: false,
			unread_count: 0,
			last_message_preview: previewText
		};

		replyText = '';
		pendingAttachment = null;
		pendingAttachmentPreview = null;
		retryingMessageId = null;
		inboxActionError = '';
		optimisticMessages = [...optimisticMessages, tempMsg];
		optimisticConvPatches = {
			...optimisticConvPatches,
			[convId]: { ...(optimisticConvPatches[convId] ?? {}), ...convPatch }
		};
		patchWorkspaceConversation(orgSlug, convId, convPatch);

		try {
			const res = await fetch('/api/messages/send', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					organizationId: orgId,
					conversationId: convId,
					body,
					...(retryId ? { retryMessageId: retryId } : {}),
					...(attachment ? { attachment } : {})
				})
			});
			const payload = (await res.json().catch(() => ({}))) as {
				ok?: boolean;
				error?: string;
			};
			if (!res.ok || !payload.ok) {
				throw new Error(payload.error ?? 'No se pudo enviar el mensaje.');
			}
			if (!realtimeConnected) {
				revalidateWorkspaceViewNow(userId, orgSlug, 'inbox', nonce);
			}
		} catch (err) {
			optimisticMessages = optimisticMessages.filter((m) => m.id !== tempId);
			if (selectedConvId === convId) {
				if (!replyText.trim() && body) replyText = body;
				if (!pendingAttachment && attachment) {
					pendingAttachment = attachment;
					pendingAttachmentPreview = previewUrlSnapshot;
				}
				inboxActionError = err instanceof Error ? err.message : 'No se pudo enviar el mensaje.';
			} else if (body) composerDrafts.restoreReply(convId, body);
			threadState.invalidate([{ table: 'messages', conversationId: convId }]);
			revalidateWorkspaceViewNow(userId, orgSlug, 'inbox', nonce);
		}
	}

	async function submitNoteOptimistic(e: SubmitEvent) {
		e.preventDefault();
		if (data.denied || !canAct || !activeConv || !activeContact) return;
		const body = noteText.trim();
		if (!body) return;

		const orgId = data.org.id;
		const orgSlug = data.org.slug;
		const userId = data.user.id;
		const nonce = data.loadNonce;
		const convId = activeConv.id;
		const contactId = activeContact.id;
		const tempId = -(Date.now() * 1000 + Math.floor(Math.random() * 1000));
		const now = new Date();
		const timeStr = now.toLocaleTimeString('es-MX', {
			hour: '2-digit',
			minute: '2-digit',
			hour12: false
		});

		const tempNote: ContactNote = {
			id: tempId,
			organization_id: orgId,
			contact_id: contactId,
			conversation_id: convId,
			author_user_id: userId,
			author_name: data.user.full_name,
			body,
			created_at: now.toISOString(),
			display_time: `Hoy, ${timeStr}`
		};

		noteText = '';
		noteSavedFeedback = true;
		inboxActionError = '';
		optimisticNotes = [tempNote, ...optimisticNotes];

		const fd = new FormData();
		fd.set('organizationId', orgId);
		fd.set('contactId', contactId);
		fd.set('conversationId', convId);
		fd.set('body', body);

		try {
			const result = await postFormAction(`/${orgSlug}/crm/inbox?/saveNote`, fd);
			if (!result.ok) {
				throw new Error('No se pudo guardar la nota.');
			}
			if (!realtimeConnected) {
				revalidateWorkspaceViewNow(userId, orgSlug, 'inbox', nonce);
			}
			markWorkspaceViewsStale(orgSlug, ['pipeline', 'contacts']);
		} catch {
			optimisticNotes = optimisticNotes.filter((n) => n.id !== tempId);
			noteSavedFeedback = false;
			if (!noteText.trim()) noteText = body;
			inboxActionError = 'No se pudo guardar la nota.';
		}
	}

	function handleTemplateSent(msg: Message) {
		if (data.denied || !activeConv) return;
		optimisticMessages = [...optimisticMessages, msg];
		const convPatch: InboxConvPatch = {
			ai_paused: true,
			needs_reply: false,
			unread_count: 0,
			last_message_preview: `Tú: ${msg.body}`
		};
		optimisticConvPatches = {
			...optimisticConvPatches,
			[activeConv.id]: { ...(optimisticConvPatches[activeConv.id] ?? {}), ...convPatch }
		};
		patchWorkspaceConversation(data.org.slug, activeConv.id, convPatch);
		if (!realtimeConnected) {
			void revalidateWorkspaceViewNow(data.user.id, data.org.slug, 'inbox', data.loadNonce);
		}
	}
</script>

<svelte:head>
	<title>Inbox · {data.denied ? 'okeo' : data.org.name}</title>
</svelte:head>

{#snippet streamSwitcher()}
	<div
		role="tablist"
		aria-label="Tipo de bandeja"
		class="grid grid-cols-3 gap-1 rounded-full bg-surface p-1 text-xs"
	>
		<button
			type="button"
			role="tab"
			aria-selected={activeStream === 'messages'}
			onclick={() => switchStream('messages')}
			class="rounded-full px-2 py-1.5 text-center transition-colors {activeStream === 'messages'
				? 'bg-card font-semibold text-ink shadow-xs'
				: 'text-ink-secondary hover:text-ink'}"
		>
			Mensajes
		</button>
		<button
			type="button"
			role="tab"
			aria-selected={activeStream === 'comments'}
			onclick={() => switchStream('comments')}
			class="inline-flex items-center justify-center gap-1 rounded-full px-2 py-1.5 text-center transition-colors {activeStream ===
			'comments'
				? 'bg-card font-semibold text-ink shadow-xs'
				: 'text-ink-secondary hover:text-ink'}"
		>
			<span>Comentarios</span>
			{#if openCommentsCount > 0}
				<span class="rounded-full bg-accent-soft px-1.5 text-[10px] font-semibold text-accent-ink">
					{openCommentsCount}
				</span>
			{/if}
		</button>
		<button
			type="button"
			role="tab"
			aria-selected={activeStream === 'reviews'}
			onclick={() => switchStream('reviews')}
			class="inline-flex items-center justify-center gap-1 rounded-full px-2 py-1.5 text-center transition-colors {activeStream ===
			'reviews'
				? 'bg-card font-semibold text-ink shadow-xs'
				: 'text-ink-secondary hover:text-ink'}"
		>
			<span>Reviews</span>
			{#if unansweredReviewsCount > 0}
				<span class="rounded-full bg-peach-soft px-1.5 text-[10px] font-semibold text-amber-ink">
					{unansweredReviewsCount}
				</span>
			{/if}
		</button>
	</div>
{/snippet}

{#if !data.denied}
	<div
		class="mx-auto flex min-h-0 w-full min-w-0 max-w-[1440px] flex-1 overflow-hidden px-3 pt-1 pb-3 sm:px-6 sm:pt-2 sm:pb-4"
	>
		{#if activeStream === 'comments'}
			<InboxCommentsView
				initialStatus={data.initialCommunityStatus}
				initialSearch={data.initialSearch}
				onFilterChange={navigateCommunity}
				offset={data.offset}
				hasMore={data.hasMore}
				onPageChange={navigateList}
				orgId={data.org.id}
				orgSlug={data.org.slug}
				userId={data.user.id}
				loadNonce={data.loadNonce}
				{canAct}
				comments={data.comments}
				posts={data.posts}
				headerSwitcher={streamSwitcher}
				onOpenDmConversation={openDmConversation}
			/>
		{:else if activeStream === 'reviews'}
			<InboxReviewsView
				initialStatus={data.initialCommunityStatus}
				initialSearch={data.initialSearch}
				onFilterChange={navigateCommunity}
				offset={data.offset}
				hasMore={data.hasMore}
				onPageChange={navigateList}
				orgId={data.org.id}
				orgSlug={data.org.slug}
				userId={data.user.id}
				loadNonce={data.loadNonce}
				{canAct}
				reviews={data.reviews}
				headerSwitcher={streamSwitcher}
			/>
		{:else}
			<div class="flex min-h-0 min-w-0 flex-1 gap-4 lg:gap-6">
				<InboxConversationList
					offset={data.offset}
					hasMore={data.hasMore}
					onPageChange={navigateList}
					orgSlug={data.org.slug}
					{canManage}
					{mobileThreadOpen}
					hasActiveChannels={data.channels.filter((c) => c.status === 'active').length > 0}
					totalConversationsCount={effectiveConversations.length}
					{filteredConversations}
					activeConvId={activeConv?.id ?? null}
					{contactsById}
					{campaignsById}
					{adFilterId}
					{refreshingInbox}
					bind:viewFilter
					bind:channelFilter
					bind:searchQuery
					headerSwitcher={streamSwitcher}
					onSelectConversation={selectConversation}
						onPrefetchConversation={(id) => {
							if (!data.denied) void threadState.prefetch(data.org.slug, id);
						}}
					onClearAdFilter={clearAdFilter}
					onRefreshInbox={() => void refreshInboxNow()}
				/>

				<section
					aria-label="Hilo de conversación"
					class="flex min-w-0 flex-1 flex-col overflow-hidden rounded-[24px] border border-border bg-card {mobileThreadOpen
						? 'flex'
						: 'hidden lg:flex'}"
				>
					{#if activeConv && activeContact}
						<InboxThreadHeader
							{activeConv}
							{activeContact}
							{assignedMember}
							members={data.members}
							{canAct}
							{clientPanelOpen}
							onBackMobile={() => (mobileThreadOpen = false)}
							onToggleClientPanel={() => (clientPanelOpen = !clientPanelOpen)}
							onUpdateConversation={(convId, patch) =>
								void updateConversationOptimistic(convId, patch)}
						/>

						{#if aiFeedbackSavedBanner}
							<div
								role="status"
								class="mx-4 mt-2 rounded-xl border border-sage-ink/25 bg-sage-soft/45 px-3.5 py-2 text-xs text-sage-ink sm:mx-7"
							>
								✓ Corrección guardada en la Base de Conocimiento de la IA.
							</div>
						{/if}

						{#if threadError && !thread}
							<div role="alert" class="flex-1 p-6 text-sm text-ink-secondary">
								{threadError}
								<button type="button" class="underline" onclick={() => (threadRetry += 1)}>Reintentar</button>
							</div>
						{:else if threadLoading && !thread}
							<div role="status" aria-label="Cargando mensajes" class="flex-1 space-y-4 px-7 py-5">
								<span class="sr-only">Cargando mensajes…</span>
								<div aria-hidden="true" class="h-12 w-2/3 rounded-2xl bg-surface"></div>
								<div aria-hidden="true" class="ml-auto h-12 w-1/2 rounded-2xl bg-accent-soft/50"></div>
							</div>
						{:else}
							<InboxMessageList
								orgId={data.org.id}
								orgSlug={data.org.slug}
								{activeConv}
								origin={activeConvOrigin}
								historyMeta={activeHistoryMeta}
								{olderBeforeId}
								messages={activeMessages}
								notes={activeNotes}
								{localAttachmentUrls}
								{canAct}
								canCorrectAi={canManage}
								onLoadOlder={(convId, beforeId) => void loadConversationMessages(convId, beforeId)}
								onEditFailedMessage={editFailedMessage}
								onCorrectAiReply={(payload) => {
									aiFeedbackSavedBanner = false;
									correctAiModal = {
										open: true,
										conversationId: activeConv.id,
										messageId: payload.messageId,
										customerQuestion: payload.customerQuestion,
										originalReply: payload.originalReply
									};
								}}
							/>
						{/if}

						<InboxComposer
							orgId={data.org.id}
							activeConvId={activeConv.id}
							activeChannelId={activeConv.channel_id}
							activePlatform={activeConv.platform}
							within24h={activeConv.within24h}
							{canAct}
							{canManage}
							{inboxActionError}
							{noteSavedFeedback}
							formSavedNote={form?.action === 'saveNote'}
							bind:composerTab
							bind:replyText
							bind:noteText
							bind:pendingAttachment
							bind:pendingAttachmentPreview
							onRequestAccess={() => (requestAccessOpen = true)}
							onSubmitReply={submitReplyOptimistic}
							onSubmitNote={submitNoteOptimistic}
							onUploadedAttachment={(attachment, previewUrl) => {
								if (previewUrl) {
									localAttachmentUrls = {
										...localAttachmentUrls,
										[attachment.storage_path]: previewUrl
									};
								}
							}}
							onActionError={(msg) => (inboxActionError = msg)}
							onTemplateSent={handleTemplateSent}
						/>
					{:else if effectiveConversations.length === 0 && !onboardingChecklist.isComplete && !checklistDismissed}
						<div class="flex flex-1 items-center justify-center overflow-y-auto p-4 sm:p-6">
							<OnboardingChecklist
								orgName={data.org.name}
								checklist={onboardingChecklist}
								onRefreshInbox={() => void refreshInboxNow()}
								onDismiss={dismissOnboardingChecklist}
							/>
						</div>
					{:else}
						<div class="flex flex-1 items-center justify-center p-6">
							<EmptyState
								title="Selecciona una conversación"
								description="Elige un mensaje de la izquierda para ver el historial y responder."
								actionLabel={effectiveConversations.length === 0 && !onboardingChecklist.isComplete
									? `Ver guía de inicio (${onboardingChecklist.completedCount}/${onboardingChecklist.totalCount})`
									: undefined}
								onAction={restoreOnboardingChecklist}
							/>
						</div>
					{/if}
				</section>

				{#if activeContact && threadPayload?.conversation.id === activeConv?.id && !threadLoading}
					<InboxContactPanel
						bind:open={clientPanelOpen}
						orgId={data.org.id}
						orgSlug={data.org.slug}
						{canAct}
						{activeContact}
						{activeDeal}
						{activeIdentities}
						{activeNotes}
						{activeTimeline}
						members={data.members}
						{membersById}
						stages={threadView.stages}
						hasMoreContext={threadPayload?.hasMoreContext}
						loadingMoreContext={threadState.contextLoading}
						onLoadMoreContext={() => {
							if (activeConv) void threadState.loadMoreContext(data.org.slug, activeConv.id);
						}}
						onOpenCreateDeal={() => (createDealOpen = true)}
					/>
				{/if}
			</div>
		{/if}
	</div>

	{#if activeConv && activeContact}
		<InboxCreateDealModal
			bind:open={createDealOpen}
			orgId={data.org.id}
			orgSlug={data.org.slug}
			orgCurrency={data.org.currency}
			userId={data.user.id}
			loadNonce={data.loadNonce}
			{activeConv}
			{activeContact}
			stages={threadView.stages}
			originBadgeLabel={activeConvOrigin.badgeLabel}
			hasOrigin={activeConvOrigin.hasOrigin}
		/>
	{/if}

	<InboxRequestAccessModal
		bind:open={requestAccessOpen}
		orgId={data.org.id}
		orgName={data.org.name}
	/>

	<InboxCorrectAiModal
		bind:open={correctAiModal.open}
		orgId={data.org.id}
		conversationId={correctAiModal.conversationId}
		messageId={correctAiModal.messageId}
		initialQuestion={correctAiModal.customerQuestion}
		originalReply={correctAiModal.originalReply}
		onClose={() => (correctAiModal = { ...correctAiModal, open: false })}
		onSaved={() => {
			aiFeedbackSavedBanner = true;
			if (!data.denied) {
				markWorkspaceViewsStale(data.org.slug, ['ai', 'inbox']);
			}
		}}
	/>
{/if}
