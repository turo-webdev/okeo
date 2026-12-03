import { processCommentAiJob, processReviewAiJob } from '$lib/server/ai/community';
import { AI_DEBOUNCE_MS } from '$lib/server/ai/job-policy';
import { processAiDebounceJob, type AiDebounceJob } from '$lib/server/ai/processor';
import { logEvent } from '$lib/server/observability';

export type { AiDebounceJob } from '$lib/server/ai/processor';

export interface CapiConversionJob {
	type: 'send_capi_event';
	organizationId: string;
	conversionEventId: number;
}

export interface CommentAiJob {
	type: 'comment_ai_reply';
	organizationId: string;
	commentId: string;
}

export interface ReviewAiJob {
	type: 'review_ai_reply';
	organizationId: string;
	reviewId: string;
}

const pendingLocalTimers = new Map<string, ReturnType<typeof setTimeout>>();

/**
 * Cola de debounce asíncrona (4s).
 * En Cloudflare Workers envía al binding `AI_JOBS` con `delaySeconds: 4`;
 * en desarrollo local (`vite dev`) ejecuta un debounce real de 4s por conversación.
 */
export async function enqueueAiDebounceJob(
	job: AiDebounceJob,
	options?: { platform?: App.Platform }
): Promise<{
	enqueued: true;
	delaySeconds: number;
	mode: 'cloudflare_queue' | 'local_debounce' | 'local_test';
}> {
	job = { ...job, queuedAt: new Date().toISOString() };
	const queue = options?.platform?.env?.AI_JOBS;
	if (queue) {
		await queue.send(job, { delaySeconds: AI_DEBOUNCE_MS / 1000 });
		return { enqueued: true, delaySeconds: 4, mode: 'cloudflare_queue' };
	}

	if (process.env.VITEST) {
		return { enqueued: true, delaySeconds: 4, mode: 'local_test' };
	}

	const prevTimer = pendingLocalTimers.get(job.conversationId);
	if (prevTimer) {
		clearTimeout(prevTimer);
	}

	const timer = setTimeout(() => {
		pendingLocalTimers.delete(job.conversationId);
		void processAiDebounceJob(job).catch((err) => {
			logEvent('error', 'queue.local.ai_job_failed', {
				organizationId: job.organizationId,
				conversationId: job.conversationId,
				error: err
			});
		});
	}, AI_DEBOUNCE_MS);

	pendingLocalTimers.set(job.conversationId, timer);
	return { enqueued: true, delaySeconds: 4, mode: 'local_debounce' };
}

export async function enqueueCapiConversionJob(
	job: CapiConversionJob,
	options?: { platform?: App.Platform }
): Promise<{
	enqueued: true;
	mode: 'cloudflare_queue' | 'local_inline' | 'local_test';
}> {
	const queue = options?.platform?.env?.AI_JOBS;
	if (queue) {
		await queue.send(job, { delaySeconds: 0 });
		return { enqueued: true, mode: 'cloudflare_queue' };
	}

	if (process.env.VITEST) {
		return { enqueued: true, mode: 'local_test' };
	}

	const { processCapiConversionJob } = await import('$lib/server/ads/capi');
	void processCapiConversionJob(job).catch((err) => {
		logEvent('error', 'queue.local.capi_job_failed', {
			organizationId: job.organizationId,
			conversionEventId: job.conversionEventId,
			error: err
		});
	});
	return { enqueued: true, mode: 'local_inline' };
}

/**
 * Encola análisis/respuesta de Pebble en comentarios públicos con pacing aleatorio (6–18s)
 * para evitar rafagas detectables por filtros anti-spam de Meta.
 */
export async function enqueueCommentAiJob(
	job: CommentAiJob,
	options?: { platform?: App.Platform }
): Promise<{
	enqueued: true;
	delaySeconds: number;
	mode: 'cloudflare_queue' | 'local_inline' | 'local_test';
}> {
	const delaySeconds = 6 + Math.floor(Math.random() * 13);
	const queue = options?.platform?.env?.AI_JOBS;
	if (queue) {
		await queue.send(job, { delaySeconds });
		return { enqueued: true, delaySeconds, mode: 'cloudflare_queue' };
	}
	if (process.env.VITEST) {
		return { enqueued: true, delaySeconds, mode: 'local_test' };
	}

	setTimeout(() => {
		void processCommentAiJob(job).catch((err) => {
			logEvent('error', 'queue.local.comment_ai_failed', {
				organizationId: job.organizationId,
				commentId: job.commentId,
				error: err
			});
		});
	}, delaySeconds * 1000);
	return { enqueued: true, delaySeconds, mode: 'local_inline' };
}

export async function enqueueReviewAiJob(
	job: ReviewAiJob,
	options?: { platform?: App.Platform }
): Promise<{
	enqueued: true;
	delaySeconds: number;
	mode: 'cloudflare_queue' | 'local_inline' | 'local_test';
}> {
	const delaySeconds = 10;
	const queue = options?.platform?.env?.AI_JOBS;
	if (queue) {
		await queue.send(job, { delaySeconds });
		return { enqueued: true, delaySeconds, mode: 'cloudflare_queue' };
	}
	if (process.env.VITEST) {
		return { enqueued: true, delaySeconds, mode: 'local_test' };
	}

	setTimeout(() => {
		void processReviewAiJob(job).catch((err) => {
			logEvent('error', 'queue.local.review_ai_failed', {
				organizationId: job.organizationId,
				reviewId: job.reviewId,
				error: err
			});
		});
	}, delaySeconds * 1000);
	return { enqueued: true, delaySeconds, mode: 'local_inline' };
}
