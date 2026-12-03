import type {
	AdCampaign,
	ContentPost,
	Organization,
	Profile,
	PublicComment,
	Review
} from '$lib/types/domain';

/** Test-only content/community fixtures share the caller's clock and tenant references. */
export function createContentCommunityFixtures(
	{
		arturo,
		maria,
		orgWunderside
	}: { arturo: Profile; maria: Profile; orgWunderside: Organization },
	hoursAgo: (hours: number) => string,
	daysFromNow: (days: number) => string
) {
	const contentPosts: ContentPost[] = [
		{
			id: 'post_ws_otono',
			organization_id: orgWunderside.id,
			title: 'Catálogo de temporada — Café de Origen',
			caption:
				'Presentamos la nueva identidad y empaque para Café La Esquina. Producción lista en 3 semanas.',
			channel_ids: ['ch_ws_ig', 'ch_ws_fb'],
			platform: 'instagram',
			media_urls: ['/product/sample-media/sample-media-01.webp'],
			status: 'published',
			scheduled_at: null,
			published_at: hoursAgo(36),
			timezone: 'America/Mexico_City',
			external_post_id: 'demo_post_otono',
			publish_error: null,
			is_demo: true,
			created_by: arturo.id,
			created_at: hoursAgo(40),
			updated_at: hoursAgo(36)
		},
		{
			id: 'post_ws_reel',
			organization_id: orgWunderside.id,
			title: 'Proceso de empaque y acabados',
			caption: 'Detrás de cámaras del troquelado y prueba de color para marcas locales.',
			channel_ids: ['ch_ws_ig'],
			platform: 'instagram',
			media_urls: ['/product/sample-media/sample-media-02.webp'],
			status: 'scheduled',
			scheduled_at: daysFromNow(1),
			published_at: null,
			timezone: 'America/Mexico_City',
			external_post_id: null,
			publish_error: null,
			is_demo: true,
			created_by: maria.id,
			created_at: hoursAgo(14),
			updated_at: hoursAgo(8)
		},
		{
			id: 'post_ws_draft',
			organization_id: orgWunderside.id,
			title: 'Guía rápida para renovar tu menú digital',
			caption: 'Tres ajustes simples para mejorar la conversión desde Instagram y WhatsApp.',
			channel_ids: ['ch_ws_fb'],
			platform: 'facebook',
			media_urls: ['/product/sample-media/sample-media-03.webp'],
			status: 'draft',
			scheduled_at: null,
			published_at: null,
			timezone: 'America/Mexico_City',
			external_post_id: null,
			publish_error: null,
			is_demo: true,
			created_by: arturo.id,
			created_at: hoursAgo(4),
			updated_at: hoursAgo(4)
		},
		{
			id: 'post_ws_crece',
			organization_id: orgWunderside.id,
			title: 'Crece a tu ritmo.',
			caption:
				'Todo empieza con una buena conversación. Conecta con tus clientes y haz espacio para lo que más importa.',
			channel_ids: ['ch_ws_ig', 'ch_ws_fb'],
			platform: 'instagram',
			media_urls: ['/product/sample-media/sample-media-04.webp'],
			status: 'scheduled',
			scheduled_at: daysFromNow(2),
			published_at: null,
			timezone: 'America/Mexico_City',
			external_post_id: null,
			publish_error: null,
			is_demo: true,
			created_by: arturo.id,
			created_at: hoursAgo(6),
			updated_at: hoursAgo(2)
		}
	];

	const adCampaigns: AdCampaign[] = [
		{
			id: 'ad_ws_otono',
			organization_id: orgWunderside.id,
			source_post_id: 'post_ws_otono',
			name: 'Promo Catálogo de Temporada',
			platform: 'instagram',
			objective: 'messages',
			currency: 'MXN',
			daily_budget_cents: 15_000,
			duration_days: 14,
			status: 'active',
			external_campaign_id: 'demo_ad_otono',
			external_ad_id: null,
			external_ad_account_id: null,
			external_account_id: null,
			metrics: {
				conversations_started: 18,
				cost_per_conversation_cents: 2100,
				spend_cents: 37800,
				audience: 'Ciudad de México · +10 km',
				note: 'Datos de ejemplo'
			},
			starts_at: hoursAgo(30),
			ends_at: daysFromNow(12),
			is_demo: true,
			created_by: arturo.id,
			created_at: hoursAgo(30),
			updated_at: hoursAgo(1)
		},
		{
			id: 'ad_ws_ideas',
			organization_id: orgWunderside.id,
			source_post_id: 'post_ws_reel',
			name: 'Ideas que conectan',
			platform: 'instagram',
			objective: 'messages',
			currency: 'MXN',
			daily_budget_cents: 12_000,
			duration_days: 7,
			status: 'draft',
			external_campaign_id: null,
			external_ad_id: null,
			external_ad_account_id: null,
			external_account_id: null,
			metrics: {
				audience: 'Ciudad de México · +10 km',
				note: 'Datos de ejemplo'
			},
			starts_at: null,
			ends_at: null,
			is_demo: true,
			created_by: maria.id,
			created_at: hoursAgo(5),
			updated_at: hoursAgo(5)
		}
	];

	const publicComments: PublicComment[] = [
		{
			id: 'cmt_ws_1',
			organization_id: orgWunderside.id,
			channel_id: 'ch_ws_ig',
			post_id: 'post_ws_otono',
			contact_id: 'cnt_valeria_ruiz',
			dm_conversation_id: 'conv_valeria_ruiz',
			external_comment_id: 'demo_cmt_1',
			external_post_id: null,
			platform: 'instagram',
			author_name: 'Valeria Ruiz',
			author_handle: '@valeriaruiz.mx',
			body: '¿En cuánto queda el paquete de identidad + empaque para cafetería?',
			public_reply: null,
			public_reply_status: 'none',
			public_replied_at: null,
			status: 'open',
			assigned_to: arturo.id,
			is_demo: true,
			created_at: hoursAgo(3),
			updated_at: hoursAgo(3)
		},
		{
			id: 'cmt_ws_2',
			organization_id: orgWunderside.id,
			channel_id: 'ch_ws_ig',
			post_id: 'post_ws_otono',
			contact_id: 'cnt_mateo_luna',
			dm_conversation_id: null,
			external_comment_id: 'demo_cmt_2',
			external_post_id: null,
			platform: 'instagram',
			author_name: 'Mateo Luna',
			author_handle: '@mateoluna.studio',
			body: '¿Hacen envíos de muestras de empaque a Guadalajara?',
			public_reply: null,
			public_reply_status: 'none',
			public_replied_at: null,
			status: 'open',
			assigned_to: maria.id,
			is_demo: true,
			created_at: hoursAgo(1.2),
			updated_at: hoursAgo(1.2)
		},
		{
			id: 'cmt_ws_3',
			organization_id: orgWunderside.id,
			channel_id: 'ch_ws_ig',
			post_id: 'post_ws_otono',
			contact_id: null,
			dm_conversation_id: null,
			external_comment_id: 'demo_cmt_3',
			external_post_id: null,
			platform: 'instagram',
			author_name: 'Sofía Méndez',
			author_handle: '@sofiamendez',
			body: 'Me encantó el acabado del empaque',
			public_reply: '¡Muchas gracias, Sofía! Si quieres ver más ejemplos te escribimos por DM.',
			public_reply_status: 'demo_local',
			public_replied_at: hoursAgo(10),
			status: 'resolved',
			assigned_to: arturo.id,
			is_demo: true,
			created_at: hoursAgo(11),
			updated_at: hoursAgo(10)
		}
	];

	const reviews: Review[] = [
		{
			id: 'rev_ws_1',
			organization_id: orgWunderside.id,
			channel_id: 'ch_ws_fb',
			external_review_id: 'demo_rev_1',
			provider_platform: 'google',
			author_name: 'Rosa Martínez',
			rating: 5,
			body: 'Excelente acompañamiento desde la primera reunión. Entregaron la identidad a tiempo y con mucha claridad.',
			public_reply: null,
			reply_status: 'unanswered',
			replied_at: null,
			replied_by: null,
			is_demo: true,
			created_at: hoursAgo(5),
			updated_at: hoursAgo(5)
		},
		{
			id: 'rev_ws_2',
			organization_id: orgWunderside.id,
			channel_id: 'ch_ws_fb',
			external_review_id: 'demo_rev_2',
			provider_platform: 'google',
			author_name: 'Carlos Ibarra',
			rating: 4,
			body: 'Muy buena propuesta visual; el ajuste final del manual de marca quedó increíble.',
			public_reply: null,
			reply_status: 'unanswered',
			replied_at: null,
			replied_by: null,
			is_demo: true,
			created_at: hoursAgo(18),
			updated_at: hoursAgo(18)
		},
		{
			id: 'rev_ws_3',
			organization_id: orgWunderside.id,
			channel_id: 'ch_ws_fb',
			external_review_id: 'demo_rev_3',
			provider_platform: 'facebook',
			author_name: 'Fernanda Cruz',
			rating: 5,
			body: 'Nos ayudaron a ordenar la comunicación de marca y las publicaciones de lanzamiento.',
			public_reply: '¡Gracias, Fernanda! Qué gusto acompañar el crecimiento de tu marca.',
			reply_status: 'demo_local',
			replied_at: hoursAgo(40),
			replied_by: arturo.id,
			is_demo: true,
			created_at: hoursAgo(48),
			updated_at: hoursAgo(40)
		}
	];

	return { contentPosts, adCampaigns, publicComments, reviews };
}
