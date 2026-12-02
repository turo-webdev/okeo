import type { WorkspaceEvent } from '$lib/types/domain';

export function getEventStatusBadge(ev: WorkspaceEvent): { label: string; cls: string } {
	if (!ev.is_active) {
		return { label: 'Pausado', cls: 'bg-surface text-ink-muted' };
	}
	const nowMs = Date.now();
	const startMs = Date.parse(ev.starts_at);
	const endMs = Date.parse(ev.ends_at);
	if (Number.isFinite(endMs) && endMs < nowMs) {
		return { label: 'Vencido', cls: 'bg-surface text-ink-muted' };
	}
	if (Number.isFinite(startMs) && startMs > nowMs) {
		return { label: 'Próximo', cls: 'bg-accent-soft text-accent-ink' };
	}
	return { label: 'Activo', cls: 'bg-mint-soft text-sage-ink' };
}

export function formatEventWindow(ev: WorkspaceEvent, tz: string): string {
	try {
		const fmt = new Intl.DateTimeFormat('es-MX', {
			timeZone: tz || 'America/Mexico_City',
			dateStyle: 'medium',
			timeStyle: 'short'
		});
		return `${fmt.format(new Date(ev.starts_at))} → ${fmt.format(new Date(ev.ends_at))}`;
	} catch {
		return `${ev.starts_at} → ${ev.ends_at}`;
	}
}
