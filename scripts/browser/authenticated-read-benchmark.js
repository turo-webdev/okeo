/* Paste into the Web Inspector console of an authenticated app.okeo.ai tab.
 * Read-only: uses the existing browser session, exports only timing/count metadata.
 * Does not export cookies, tokens, record IDs or response bodies.
 * Cancel with: window.okeoReadBenchmark.cancelled = true
 */
(async () => {
	if (location.origin !== 'https://app.okeo.ai') throw new Error('Abre app.okeo.ai.');
	if (window.okeoReadBenchmark?.running) throw new Error('Ya hay una medición activa.');
	const slug = location.pathname.split('/')[1];
	if (!slug || ['login', 'signup', 'onboarding'].includes(slug)) {
		throw new Error('Abre primero un workspace autenticado.');
	}
	const state = { running: true, cancelled: false, results: [] };
	window.okeoReadBenchmark = state;
	performance.setResourceTimingBufferSize(2000);
	const samples = 30;
	const root = `/api/workspace/${encodeURIComponent(slug)}`;
	const view = (name, extra = {}) => `${root}/view?${new URLSearchParams({ name, ...extra })}`;
	const quantile = (values, percentile) => {
		if (!values.length) return null;
		const sorted = [...values].sort((a, b) => a - b);
		return Math.round(sorted[Math.ceil(percentile * sorted.length) - 1] * 10) / 10;
	};
	const read = async (path, format = 'json') => {
		const started = performance.now();
		const controller = new AbortController();
		const timer = setTimeout(() => controller.abort(), 15000);
		try {
			const response = await fetch(path, {
				method: 'GET', credentials: 'same-origin', cache: 'no-store', redirect: 'error',
				headers: { Accept: format === 'json' ? 'application/json' : 'text/html' },
				signal: controller.signal
			});
			const headersMs = performance.now() - started;
			const bytes = await response.arrayBuffer();
			const durationMs = performance.now() - started;
			const text = new TextDecoder().decode(bytes);
			const payload = format === 'json' && response.ok ? JSON.parse(text) : null;
			const valid = format === 'json' ? payload?.ok === true && payload?.data != null
				: /<html[\s>]/i.test(text) && !/\/login(?:\?|$)/.test(response.url);
			return { ok: response.ok && valid, status: response.status, headersMs, durationMs,
				decodedBodyBytes: bytes.byteLength, payload };
		} catch {
			return { ok: false, status: 0, headersMs: null, durationMs: performance.now() - started,
				decodedBodyBytes: 0, payload: null };
		} finally { clearTimeout(timer); }
	};
	try {
		const discovery = await read(view('inbox-list', { view: 'messages', filter: 'all' }));
		if (!discovery.ok) throw new Error('No se pudo comprobar la sesión autenticada.');
		const firstConversation = discovery.payload.data.conversations?.[0]?.id;
		const cases = [
			['Inbox · mensajes', view('inbox-list', { view: 'messages', filter: 'all' })],
			['Inbox · comentarios abiertos', view('inbox-list', { view: 'comments', status: 'open' })],
			['Inbox · reseñas', view('inbox-list', { view: 'reviews', status: 'all' })],
			...(firstConversation ? [['Inbox · hilo seleccionado', view('inbox-thread', { id: firstConversation })]] : []),
			['Contactos', view('contacts')],
			['Pipeline', view('pipeline')],
			['IA · ROI', view('ai-roi')],
			['Ads · configuración', view('ads-connections')],
			['Ads · respuesta SSR', `/${slug}/ads`, 'html'],
			['Content · calendario SSR', `/${slug}/content?tab=calendar`, 'html'],
			['Content · medios SSR', `/${slug}/content?tab=media`, 'html']
		];
		state.metadata = {
			startedAt: new Date().toISOString(), samplesPerCase: samples, concurrency: 1,
			metric: 'Browser fetch through response body; excludes DOM rendering and user interaction',
			cache: 'HTTP no-store; one initial sample reported separately; worker/DB cold state not guaranteed',
			percentile: 'Nearest rank; descriptive sample, not a population confidence interval',
			data: { conversations: discovery.payload.data.conversationsCount ?? null,
				comments: discovery.payload.data.openCommentsCount ?? null,
				reviews: discovery.payload.data.unansweredReviewsCount ?? null,
				posts: discovery.payload.data.postsCount ?? null }
		};
		for (const [name, path, format = 'json'] of cases) {
			if (state.cancelled) break;
			const first = await read(path, format);
			const rows = [];
			for (let sample = 0; sample < samples && !state.cancelled; sample++) {
				const result = await read(path, format);
				rows.push({ ok: result.ok, status: result.status, durationMs: result.durationMs,
					headersMs: result.headersMs, decodedBodyBytes: result.decodedBodyBytes });
				if ([401, 403].includes(result.status)) { state.cancelled = true; break; }
				await new Promise(resolve => setTimeout(resolve, 100));
			}
			const successful = rows.filter(row => row.ok);
			const summary = { name, samples: rows.length, successful: successful.length,
				failures: rows.length - successful.length,
				firstMs: Math.round(first.durationMs * 10) / 10, firstStatus: first.status,
				p50Ms: quantile(successful.map(row => row.durationMs), 0.5),
				p95Ms: quantile(successful.map(row => row.durationMs), 0.95),
				headersP50Ms: quantile(successful.map(row => row.headersMs), 0.5),
				headersP95Ms: quantile(successful.map(row => row.headersMs), 0.95),
				decodedBodyBytesP50: quantile(successful.map(row => row.decodedBodyBytes), 0.5),
				visibility: document.visibilityState, rows };
			state.results.push(summary);
			console.info('OKEO_QA_CASE ' + JSON.stringify({ ...summary, rows: undefined }));
		}
		state.metadata.finishedAt = new Date().toISOString();
		console.info('OKEO_QA_DONE ' + JSON.stringify({ metadata: state.metadata,
			cancelled: state.cancelled, results: state.results.map(({ rows, ...summary }) => summary) }));
	} catch {
		console.error('OKEO_QA_FAILED La medición no pudo completarse; no se exportaron datos de clientes.');
	} finally { state.running = false; }
})();
