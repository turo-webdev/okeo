import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { logEvent } from '$lib/server/observability';
import { getSupabaseAdminClient } from '$lib/server/supabase-admin';
import { waitlistEntrySchema } from '$lib/validation/schemas';

export const POST: RequestHandler = async ({ request, locals }) => {
	let rawBody: unknown;
	try {
		rawBody = await request.json();
	} catch {
		return json({ error: 'Solicitud inválida.' }, { status: 400 });
	}

	const parsed = waitlistEntrySchema.safeParse(rawBody);
	if (!parsed.success) {
		return json(
			{ error: parsed.error.issues[0]?.message ?? 'Revisa tus datos antes de enviar.' },
			{ status: 400 }
		);
	}

	if (parsed.data.website.trim().length > 0) {
		return json({ ok: true, alreadyRegistered: false }, { status: 201 });
	}

	const admin = getSupabaseAdminClient();
	if (!admin) {
		return json(
			{ error: 'La lista de espera no está disponible temporalmente. Intenta más tarde.' },
			{ status: 503 }
		);
	}

	const normalizedEmail = parsed.data.email.toLowerCase();
	const nowIso = new Date().toISOString();

	const { error: insertErr } = await admin.from('waitlist_entries').insert({
		full_name: parsed.data.fullName,
		business_name: parsed.data.businessName,
		whatsapp: parsed.data.whatsapp,
		email: normalizedEmail,
		favorite_network: parsed.data.favoriteNetwork,
		source: parsed.data.source || 'landing'
	});

	if (!insertErr) {
		logEvent('info', 'waitlist.created', {
			requestId: locals.requestId,
			favoriteNetwork: parsed.data.favoriteNetwork,
			source: parsed.data.source || 'landing'
		});
		return json({ ok: true, alreadyRegistered: false }, { status: 201 });
	}

	if (insertErr.code === '23505') {
		const { error: updateErr } = await admin
			.from('waitlist_entries')
			.update({
				full_name: parsed.data.fullName,
				business_name: parsed.data.businessName,
				whatsapp: parsed.data.whatsapp,
				favorite_network: parsed.data.favoriteNetwork,
				updated_at: nowIso
			})
			.ilike('email', normalizedEmail);

		if (updateErr) {
			logEvent('error', 'waitlist.update_failed', {
				requestId: locals.requestId,
				error: updateErr
			});
			return json(
				{ error: 'No pudimos actualizar tu registro. Intenta de nuevo.' },
				{ status: 500 }
			);
		}

		logEvent('info', 'waitlist.updated', {
			requestId: locals.requestId,
			favoriteNetwork: parsed.data.favoriteNetwork
		});
		return json({ ok: true, alreadyRegistered: true }, { status: 200 });
	}

	logEvent('error', 'waitlist.insert_failed', {
		requestId: locals.requestId,
		error: insertErr
	});
	return json(
		{ error: 'No pudimos guardar tu registro en este momento. Intenta de nuevo.' },
		{ status: 500 }
	);
};
