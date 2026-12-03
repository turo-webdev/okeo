import type { Database } from '$lib/types/database.types';
import {
	type Contact,
	type Deal,
	type OrganizationMember
} from '$lib/types/domain';
import {
	buildProfileNameMap,
	buildTimelineEvents,
	isUuid,
	mapAdCampaign,
	mapContact,
	mapContentPost,
	mapConversation,
	mapDeal,
	mapIdentity,
	mapNoteRow,
	mapStage,
	parseNextStepAt,
	type DbClient,
	type Tables
} from './shared';

export async function pgGetPipelinePageData(
	supabase: DbClient,
	organizationId: string,
	membersPromise: Promise<OrganizationMember[]>
) {
	const [members, stagesRes, dealsRes, contactsRes, notesRes, convsRes, postsRes, campaignsRes] =
		await Promise.all([
			membersPromise,
			supabase
				.from('pipeline_stages')
				.select('*')
				.eq('organization_id', organizationId)
				.order('position', { ascending: true }),
			supabase
				.from('deals')
				.select('*')
				.eq('organization_id', organizationId)
				.order('position', { ascending: true }),
			supabase
				.from('contacts')
				.select('*')
				.eq('organization_id', organizationId)
				.order('created_at', { ascending: false }),
			supabase
				.from('contact_notes')
				.select('*')
				.eq('organization_id', organizationId)
				.order('created_at', { ascending: false }),
			supabase
				.from('conversations')
				.select('*')
				.eq('organization_id', organizationId)
				.order('last_message_at', { ascending: false })
				.limit(50),
			supabase
				.from('content_posts')
				.select('*')
				.eq('organization_id', organizationId)
				.order('created_at', { ascending: false })
				.limit(50),
			supabase
				.from('ad_campaigns')
				.select('*')
				.eq('organization_id', organizationId)
				.order('created_at', { ascending: false })
				.limit(50)
		]);

	const profileNames = buildProfileNameMap(members);
	const stages = (stagesRes.data ?? []).map(mapStage);
	const deals = (dealsRes.data ?? []).map(mapDeal);
	const contacts = (contactsRes.data ?? []).map(mapContact);
	const notes = (notesRes.data ?? []).map((n) => mapNoteRow(n, profileNames));
	const conversations = (convsRes.data ?? []).map(mapConversation);
	const posts = (postsRes.data ?? []).map(mapContentPost);
	const campaigns = (campaignsRes.data ?? []).map(mapAdCampaign);
	const timelineEvents = buildTimelineEvents(organizationId, conversations, deals);

	return { members, stages, deals, contacts, notes, timelineEvents, posts, campaigns, conversations };
}

export async function pgGetContactsPageData(
	supabase: DbClient,
	organizationId: string,
	membersPromise: Promise<OrganizationMember[]>
) {
	const [members, contactsRes, identitiesRes] = await Promise.all([
		membersPromise,
		supabase
			.from('contacts')
			.select('*')
			.eq('organization_id', organizationId)
			.order('created_at', { ascending: false }),
		supabase.from('contact_identities').select('*').eq('organization_id', organizationId)
	]);

	return {
		members,
		contacts: (contactsRes.data ?? []).map(mapContact),
		identities: (identitiesRes.data ?? []).map(mapIdentity)
	};
}

export async function pgGetContactDetailPageData(
	supabase: DbClient,
	organizationId: string,
	contactId: string,
	membersPromise: Promise<OrganizationMember[]>,
    page?: { offset: number; limit: number }
) {
	if (!isUuid(organizationId) || !isUuid(contactId)) return null;
    const offset = page?.offset ?? 0; const limit = page?.limit ?? 1000;

	const [members, contactRes, identitiesRes, dealsRes, stagesRes, notesRes, convsRes] =
		await Promise.all([
			membersPromise,
			supabase
				.from('contacts')
				.select('*')
				.eq('organization_id', organizationId)
				.eq('id', contactId)
				.maybeSingle(),
			supabase
				.from('contact_identities')
				.select('*')
				.eq('organization_id', organizationId)
				.eq('contact_id', contactId),
			supabase
				.from('deals')
				.select('*')
				.eq('organization_id', organizationId)
				.eq('contact_id', contactId)
				.order('position', { ascending: true }).order('id').range(offset, offset + limit),
			supabase
				.from('pipeline_stages')
				.select('*')
				.eq('organization_id', organizationId)
				.order('position', { ascending: true }),
			supabase
				.from('contact_notes')
				.select('*')
				.eq('organization_id', organizationId)
				.eq('contact_id', contactId)
				.order('created_at', { ascending: false }).order('id', { ascending: false }).range(offset, offset + limit),
			supabase
				.from('conversations')
				.select('*')
				.eq('organization_id', organizationId)
				.eq('contact_id', contactId)
				.order('last_message_at', { ascending: false })
				.limit(20)
		]);

	if (contactRes.error || !contactRes.data) return null;

	for (const response of [identitiesRes, dealsRes, stagesRes, notesRes, convsRes]) {
        if (response.error) throw new Error('No se pudo cargar el contexto del contacto.');
    }
	const profileNames = buildProfileNameMap(members);
	const contact = mapContact(contactRes.data);
	const identities = (identitiesRes.data ?? []).map(mapIdentity);
	const deals = (dealsRes.data ?? []).slice(0, limit).map(mapDeal);
	const stages = (stagesRes.data ?? []).map(mapStage);
	if (page) {
		const openStages = stages.filter(stage => !stage.is_terminal).map(stage => stage.id);
		if (openStages.length) {
			const active = await supabase.from('deals').select('*').eq('organization_id', organizationId).eq('contact_id', contactId)
				.in('stage_id', openStages).order('position').order('id').limit(1).maybeSingle();
			if (active.error) throw new Error('No se pudo cargar la oportunidad activa.');
			if (active.data && !deals.some(deal => deal.id === active.data!.id)) deals.push(mapDeal(active.data));
		}
	}
	const notes = (notesRes.data ?? []).slice(0, limit).map((n) => mapNoteRow(n, profileNames));
	const conversations = (convsRes.data ?? []).map(mapConversation);
	const timelineEvents = buildTimelineEvents(organizationId, conversations, deals);

	return {
        hasMoreContext: (dealsRes.data?.length ?? 0) > limit || (notesRes.data?.length ?? 0) > limit,
        nextContextOffset: offset + limit,
		contact,
		identities,
		deals,
		stages,
		notes,
		conversation: conversations[0] ?? null,
		timelineEvents,
		members
	};
}

export async function pgGetContactById(
	supabase: DbClient,
	organizationId: string,
	contactId: string
): Promise<Contact | null> {
	if (!isUuid(organizationId) || !isUuid(contactId)) return null;
	const { data } = await supabase
		.from('contacts')
		.select('*')
		.eq('organization_id', organizationId)
		.eq('id', contactId)
		.maybeSingle();
	return data ? mapContact(data) : null;
}

export async function pgCreateDeal(
	supabase: DbClient,
	params: {
		organizationId: string;
		title: string;
		contactId: string;
		stageId: string;
		dealType: string;
		valueAmount: number;
		ownerUserId: string | null;
		conversationId?: string | null;
		sourcePostId?: string | null;
		sourceAdId?: string | null;
		sourceCommentId?: string | null;
	}
): Promise<Deal> {
	const [{ data: stage }, { data: contact }, { data: org }] = await Promise.all([
		supabase
			.from('pipeline_stages')
			.select('id, pipeline_id')
			.eq('id', params.stageId)
			.eq('organization_id', params.organizationId)
			.maybeSingle(),
		supabase
			.from('contacts')
			.select('id, owner_user_id')
			.eq('id', params.contactId)
			.eq('organization_id', params.organizationId)
			.maybeSingle(),
		supabase
			.from('organizations')
			.select('currency')
			.eq('id', params.organizationId)
			.maybeSingle()
	]);
	if (!stage || !contact) throw new Error('Etapa o contacto inválido');

	const { data: topDeal } = await supabase
		.from('deals')
		.select('position')
		.eq('organization_id', params.organizationId)
		.eq('stage_id', stage.id)
		.order('position', { ascending: false })
		.limit(1)
		.maybeSingle();

	const convQuery = supabase
		.from('conversations')
		.select('id, source_post_id, source_ad_id, source_comment_id')
		.eq('organization_id', params.organizationId);
	const { data: conv } = params.conversationId
		? await convQuery.eq('id', params.conversationId).maybeSingle()
		: await convQuery.eq('contact_id', contact.id).limit(1).maybeSingle();

	const { data: inserted, error } = await supabase
		.from('deals')
		.insert({
			organization_id: params.organizationId,
			pipeline_id: stage.pipeline_id,
			stage_id: stage.id,
			contact_id: contact.id,
			conversation_id: conv?.id ?? null,
			owner_user_id: params.ownerUserId ?? contact.owner_user_id,
			title: params.title,
			deal_type: params.dealType,
			value_cents: Math.round(params.valueAmount * 100),
			currency: org?.currency ?? 'MXN',
			position: (topDeal?.position ?? 0) + 1000,
			last_moved_by: 'human',
			next_step_title: 'Definir siguiente paso',
			next_step_at: new Date().toISOString(),
			source_post_id: params.sourcePostId ?? conv?.source_post_id ?? null,
			source_ad_id: params.sourceAdId ?? conv?.source_ad_id ?? null,
			source_comment_id: params.sourceCommentId ?? conv?.source_comment_id ?? null
		})
		.select('*')
		.single();
	if (error || !inserted) throw new Error(error?.message ?? 'No se pudo crear la oportunidad');
	return mapDeal(inserted);
}

export async function pgUpdateDeal(
	supabase: DbClient,
	params: {
		organizationId: string;
		dealId: string;
		stageId?: string;
		contactId?: string;
		dealType?: string;
		ownerUserId?: string | null;
		nextStepTitle?: string;
		nextStepLabel?: string;
	}
): Promise<Deal> {
	const patch: Tables['deals']['Update'] = {};
	if (params.stageId) {
		patch.stage_id = params.stageId;
		patch.last_moved_by = 'human';
	}
	if (params.contactId) patch.contact_id = params.contactId;
	if (params.dealType) patch.deal_type = params.dealType;
	if (params.ownerUserId !== undefined) patch.owner_user_id = params.ownerUserId;
	if (params.nextStepTitle !== undefined) patch.next_step_title = params.nextStepTitle;
	if (params.nextStepLabel !== undefined) patch.next_step_at = parseNextStepAt(params.nextStepLabel);

	const { data, error } = await supabase
		.from('deals')
		.update(patch)
		.eq('id', params.dealId)
		.eq('organization_id', params.organizationId)
		.select('*')
		.single();
	if (error || !data) throw new Error(error?.message ?? 'Oportunidad no encontrada');
	return mapDeal(data);
}

export async function pgCreateContact(
	supabase: DbClient,
	params: {
		organizationId: string;
		name: string;
		company: string;
		email: string;
		phone: string;
		ownerUserId: string | null;
		nextStepTitle: string;
		nextStepAtLabel: string;
	}
): Promise<Contact> {
	const { data, error } = await supabase
		.from('contacts')
		.insert({
			organization_id: params.organizationId,
			name: params.name,
			company: params.company || null,
			email: params.email || null,
			phone: params.phone || null,
			owner_user_id: params.ownerUserId,
			lead_score: 50,
			ai_intent_label: 'Nuevo contacto',
			next_step_title: params.nextStepTitle || 'Primer contacto',
			next_step_at: parseNextStepAt(params.nextStepAtLabel || 'Mañana')
		})
		.select('*')
		.single();
	if (error || !data) throw new Error(error?.message ?? 'No se pudo crear el contacto');
	return mapContact(data);
}

export async function pgUpdateContact(
	supabase: DbClient,
	params: {
		organizationId: string;
		contactId: string;
		name: string;
		company: string;
		roleTitle: string;
		email: string;
		phone: string;
		ownerUserId: string | null;
		nextStepTitle: string;
		nextStepAtLabel: string;
	}
): Promise<Contact> {
	const { data, error } = await supabase
		.from('contacts')
		.update({
			name: params.name,
			company: params.company || null,
			role_title: params.roleTitle || null,
			email: params.email || null,
			phone: params.phone || null,
			owner_user_id: params.ownerUserId,
			next_step_title: params.nextStepTitle || null,
			next_step_at: parseNextStepAt(params.nextStepAtLabel)
		})
		.eq('id', params.contactId)
		.eq('organization_id', params.organizationId)
		.select('*')
		.single();
	if (error || !data) throw new Error(error?.message ?? 'Contacto no encontrado');
	return mapContact(data);
}
