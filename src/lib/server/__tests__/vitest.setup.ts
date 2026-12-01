import { beforeAll, vi } from 'vitest';

beforeAll(async () => {
	const [mem, repo] = await Promise.all([
		import('$lib/server/crm/memory'),
		vi.importActual<typeof import('$lib/server/crm/repository')>('$lib/server/crm/repository')
	]);
	repo.registerTestMemoryBackend(mem);
});
