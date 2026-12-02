import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, url }) => {
	const qs = new URLSearchParams(url.searchParams);
	qs.set('panel', 'equipo');
	throw redirect(302, `/${params.orgSlug}/settings?${qs.toString()}`);
};
