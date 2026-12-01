export const ORG_PUBLIC_ID_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
export const ORG_PUBLIC_ID_REGEX = /^[a-z2-9]{6}$/;

export function generateOrgPublicId(): string {
	const bytes = new Uint8Array(6);
	crypto.getRandomValues(bytes);
	let out = '';
	for (let i = 0; i < 6; i++) {
		out += ORG_PUBLIC_ID_ALPHABET[bytes[i] % ORG_PUBLIC_ID_ALPHABET.length];
	}
	return out;
}

export function slugifyOrgName(name: string): string {
	const cleaned = name
		.toLowerCase()
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/(^-|-$)/g, '')
		.slice(0, 32)
		.replace(/-+$/g, '');
	return cleaned || 'espacio';
}

export function buildCanonicalOrgSlug(name: string, publicId: string): string {
	return `${slugifyOrgName(name)}-${publicId.toLowerCase()}`;
}

export function extractOrgPublicId(slugOrId: string): string | null {
	const trimmed = slugOrId.trim().toLowerCase();
	if (!trimmed) return null;
	if (ORG_PUBLIC_ID_REGEX.test(trimmed)) return trimmed;
	const match = trimmed.match(/-([a-z2-9]{6})$/);
	return match ? match[1] : null;
}
