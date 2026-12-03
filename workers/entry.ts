import svelteWorker from '../.svelte-kit/cloudflare/_worker.js';

interface WorkerEnv extends Record<string, unknown> {
	QUEUE_INTERNAL_SECRET?: string;
	OAUTH_STATE_SECRET?: string;
}

interface WorkerExecutionContext {
	waitUntil(promise: Promise<unknown>): void;
}

interface QueueMessage<T = unknown> {
	id: string;
	body: T;
	ack(): void;
	retry(): void;
}

interface QueueBatch<T = unknown> {
	queue: string;
	messages: QueueMessage<T>[];
}

interface ScheduledController {
	cron: string;
	scheduledTime: number;
}

function getInternalSecret(env: WorkerEnv): string {
	return (
		(typeof env.QUEUE_INTERNAL_SECRET === 'string' && env.QUEUE_INTERNAL_SECRET.trim()) ||
		(typeof env.OAUTH_STATE_SECRET === 'string' && env.OAUTH_STATE_SECRET.trim()) ||
		''
	);
}

function logWorker(
	level: 'info' | 'warn' | 'error',
	event: string,
	fields: Record<string, unknown>
): void {
	const line = JSON.stringify({
		ts: new Date().toISOString(),
		level,
		event,
		...fields
	});
	if (level === 'error') console.error(line);
	else if (level === 'warn') console.warn(line);
	else console.info(line);
}

async function invokeInternalPost(
	path: string,
	cron: string,
	env: WorkerEnv,
	ctx: WorkerExecutionContext,
	secret: string
): Promise<void> {
	const startedAt = Date.now();
	try {
		const internalRequest = new Request(`https://okeo.internal${path}`, {
			method: 'POST',
			headers: {
				...(secret ? { 'x-okeo-queue-secret': secret } : {})
			}
		});
		const res = await svelteWorker.fetch(internalRequest, env, ctx);
		if (!res.ok) {
			const bodyText = await res.text().catch(() => '');
			logWorker('error', 'worker.cron.http_error', {
				cron: cron || 'manual',
				path,
				status: res.status,
				durationMs: Date.now() - startedAt,
				detail: bodyText.slice(0, 300)
			});
		}
	} catch (err) {
		logWorker('error', 'worker.cron.exception', {
			cron: cron || 'manual',
			path,
			durationMs: Date.now() - startedAt,
			error: err instanceof Error ? err.message : String(err)
		});
	}
}

export default {
	async fetch(request: Request, env: WorkerEnv, ctx: WorkerExecutionContext): Promise<Response> {
		return svelteWorker.fetch(request, env, ctx);
	},

	async queue(batch: QueueBatch, env: WorkerEnv, ctx: WorkerExecutionContext): Promise<void> {
		const secret = getInternalSecret(env);

		for (const message of batch.messages) {
			try {
				const body = message.body as { type?: string } | null;
				const targetUrl =
					body?.type === 'send_capi_event'
						? 'https://okeo.internal/api/internal/ads/process-capi'
						: body?.type === 'comment_ai_reply'
							? 'https://okeo.internal/api/internal/ai/process-comment'
							: body?.type === 'review_ai_reply'
								? 'https://okeo.internal/api/internal/ai/process-review'
								: 'https://okeo.internal/api/internal/ai/process-job';

				const internalRequest = new Request(targetUrl, {
					method: 'POST',
					headers: {
						'content-type': 'application/json',
						...(secret ? { 'x-okeo-queue-secret': secret } : {})
					},
					body: JSON.stringify(message.body)
				});

				const res = await svelteWorker.fetch(internalRequest, env, ctx);
				if (res.ok || (res.status >= 400 && res.status < 500)) {
					if (!res.ok) {
						logWorker('warn', 'worker.queue.rejected', {
							messageId: message.id,
							status: res.status
						});
					}
					message.ack();
				} else {
					logWorker('error', 'worker.queue.retry', {
						messageId: message.id,
						status: res.status
					});
					message.retry();
				}
			} catch (err) {
				logWorker('error', 'worker.queue.exception', {
					messageId: message.id,
					error: err instanceof Error ? err.message : String(err)
				});
				message.retry();
			}
		}
	},

	async scheduled(
		controller: ScheduledController,
		env: WorkerEnv,
		ctx: WorkerExecutionContext
	): Promise<void> {
		const secret = getInternalSecret(env);
		ctx.waitUntil(
			(async () => {
				if (controller.cron === '0 6 * * *') {
					await invokeInternalPost(
						'/api/internal/billing/lifecycle-sweep',
						controller.cron,
						env,
						ctx,
						secret
					);
					return;
				}
				if (controller.cron === '0 */6 * * *') {
					await invokeInternalPost(
						'/api/internal/ads/sync-metrics',
						controller.cron,
						env,
						ctx,
						secret
					);
					return;
				}
				if (controller.cron === '0 * * * *') {
					await invokeInternalPost(
						'/api/internal/ai/followups',
						controller.cron,
						env,
						ctx,
						secret
					);
					return;
				}
				await invokeInternalPost(
					'/api/internal/billing/lifecycle-sweep',
					controller.cron,
					env,
					ctx,
					secret
				);
				await invokeInternalPost(
					'/api/internal/ads/sync-metrics',
					controller.cron,
					env,
					ctx,
					secret
				);
			})()
		);
	}
};
