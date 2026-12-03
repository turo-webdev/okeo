import { logEvent } from '$lib/server/observability';
import type { AiDebounceJob, AiProcessorDeps } from './processor';

const TIMED_PHASES = new Set<keyof AiProcessorDeps>([
	'acquireLease', 'releaseLease', 'loadContext', 'mirrorAttachment', 'downloadPrivateMedia',
	'saveInboundAttachments', 'searchKnowledge', 'generateReply', 'saveQualification',
	'consumeQuota', 'verifyReadyForSend', 'sendMessage', 'persistOutboundAiMessage'
]);

/** Observe existing async boundaries without changing their order or logging message content. */
export function timeProcessorDeps(deps: AiProcessorDeps, job: AiDebounceJob): AiProcessorDeps {
	return new Proxy(deps, {
		get(target, property, receiver) {
			const method = Reflect.get(target, property, receiver);
			if (!TIMED_PHASES.has(property as keyof AiProcessorDeps) || typeof method !== 'function') return method;
			return async (...args: unknown[]) => {
				const startedAt = performance.now();
				let outcome = 'ok';
				try { return await Reflect.apply(method, target, args); }
				catch (error) { outcome = 'error'; throw error; }
				finally {
					logEvent('info', 'ai.processor.phase', {
						organizationId: job.organizationId, conversationId: job.conversationId,
						messageId: job.messageId, phase: String(property), outcome,
						durationMs: Math.round((performance.now() - startedAt) * 100) / 100
					});
				}
			};
		}
	});
}
