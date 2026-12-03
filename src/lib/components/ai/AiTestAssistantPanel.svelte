<script lang="ts">
	import { markWorkspaceViewsStale } from '$lib/client/workspace-cache';
	import SidePanel from '$lib/components/ui/SidePanel.svelte';
	import type {
		AiSimulationResult,
		BotGoal,
		DemoLeadState,
		OfferType,
		PipelineStage
	} from '$lib/types/domain';
	import { Maximize2, Minimize2, RotateCcw, Sparkles } from 'lucide-svelte';

	interface Props {
		open: boolean;
		orgId: string;
		orgSlug: string;
		orgName: string;
		geminiConfigured: boolean;
		stages: PipelineStage[];
		initialDemoLead: DemoLeadState | null;
		botGoal?: BotGoal;
		offerType?: OfferType;
		onClose: () => void;
	}

	let {
		open,
		orgId,
		orgSlug,
		orgName,
		geminiConfigured,
		stages,
		initialDemoLead,
		botGoal = 'quote_and_sell',
		offerType = 'services',
		onClose
	}: Props = $props();

	interface SimMessage {
		role: 'user' | 'assistant';
		text: string;
		sim?: AiSimulationResult;
	}

	interface SimScenarioChip {
		label: string;
		prompt: string;
	}

	const PHASE_LABELS: Record<string, string> = {
		greeting: 'Saludo',
		discovery: 'Descubrimiento',
		recommendation: 'Recomendación',
		closing: 'Cierre',
		support: 'Soporte',
		handoff: 'Traspaso'
	};

	const SENTIMENT_LABELS: Record<string, string> = {
		positive: 'Positivo',
		neutral: 'Neutral',
		frustrated: 'Frustrado'
	};

	let scenarioChips = $derived.by((): SimScenarioChip[] => {
		const offerPrompt =
			offerType === 'products'
				? '¿Qué productos o paquetes manejan y en cuánto están?'
				: offerType === 'other'
					? '¿Cómo funciona su solución y cuáles son los planes?'
					: '¿Qué servicios ofrecen y cuáles son sus precios?';

		const goalPrompt =
			botGoal === 'book_appointments'
				? 'Me interesa agendar una cita esta semana, ¿qué horarios tienen?'
				: botGoal === 'support_and_handoff'
					? 'Tengo un problema con mi cuenta, ¿me ayudan a resolverlo?'
					: botGoal === 'grow_community'
						? '¿Dónde puedo seguir sus novedades o próximos eventos?'
						: 'Me interesa contratarlo, ¿cómo empezamos?';

		return [
			{ label: 'Saludo inicial', prompt: 'Hola' },
			{ label: 'Oferta / precios', prompt: offerPrompt },
			{ label: 'Avance objetivo', prompt: goalPrompt },
			{ label: 'Objeción', prompt: 'La verdad se me hace algo caro por ahora' },
			{ label: 'Duda ambigua', prompt: 'Mmm no sé si me sirve, dime tú qué hago' },
			{ label: 'Frustrado', prompt: 'Llevo rato esperando y nadie me resuelve' }
		];
	});

	let activeSimOrgId = '';
	let wasOpen = false;
	let simMessages = $state<SimMessage[]>([]);
	let simInput = $state('');
	let simLoading = $state(false);
	let simError = $state('');
	let simProvider = $state<'gemini' | 'mock' | null>(null);
	let expandedSim = $state(false);
	let syncDemoLead = $state(true);
	let demoLead = $state<DemoLeadState | null>(null);
	let demoSyncing = $state(false);

	$effect(() => {
		if (orgId && orgId !== activeSimOrgId) {
			activeSimOrgId = orgId;
			wasOpen = false;
			simMessages = [];
			simInput = '';
			simError = '';
			simProvider = null;
			demoLead = initialDemoLead;
		}
	});

	$effect(() => {
		if (open && !wasOpen) {
			wasOpen = true;
			if (syncDemoLead) {
				simMessages = [];
				simInput = '';
				simError = '';
				simProvider = null;
				void resetDemoLead();
			}
		} else if (!open && wasOpen) {
			wasOpen = false;
		}
	});

	async function resetDemoLead() {
		demoSyncing = true;
		try {
			const res = await fetch('/api/ai/simulate/reset', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ organizationId: orgId })
			});
			const payload = await res.json();
			if (res.ok && payload.demoLead) {
				demoLead = payload.demoLead;
				markWorkspaceViewsStale(orgSlug, ['pipeline', 'contacts', 'inbox']);
			}
		} catch {
			// Keep chat responsive if background reset encounters transient network issues
		} finally {
			demoSyncing = false;
		}
	}

	async function submitSimulation(rawPrompt: string) {
		if (simLoading) return;
		const prompt = rawPrompt.trim();
		if (!prompt) return;

		const history = simMessages.slice(-14).map((m) => ({
			role: m.role,
			text: m.text
		}));

		simInput = '';
		simError = '';
		simMessages = [...simMessages, { role: 'user', text: prompt }];
		simLoading = true;
		try {
			const res = await fetch('/api/ai/simulate', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					organizationId: orgId,
					message: prompt,
					syncDemoLead,
					history
				})
			});
			const payload = await res.json();
			if (res.ok && payload.result) {
				simProvider = payload.provider ?? null;
				if (payload.demoLead) {
					demoLead = payload.demoLead;
					markWorkspaceViewsStale(orgSlug, ['pipeline', 'contacts', 'inbox']);
				}
				simMessages = [
					...simMessages,
					{ role: 'assistant', text: payload.result.reply_text, sim: payload.result }
				];
			} else {
				simError = payload?.error ?? 'No se pudo obtener respuesta del asistente.';
			}
		} catch {
			simError = 'Error de red al probar el asistente.';
		} finally {
			simLoading = false;
		}
	}

	function runSimulation(e: SubmitEvent) {
		e.preventDefault();
		void submitSimulation(simInput);
	}

	function handleSimKeydown(e: KeyboardEvent) {
		if (e.key === 'Enter' && !e.shiftKey) {
			e.preventDefault();
			void submitSimulation(simInput);
		}
	}

	function resetSimulation() {
		simMessages = [];
		simInput = '';
		simError = '';
		simProvider = null;
		if (syncDemoLead) {
			void resetDemoLead();
		}
	}
</script>

<SidePanel
	{open}
	title="Prueba tu asistente"
	subtitle="Solo tú ves esta conversación."
	widthClass={expandedSim ? 'lg:w-[560px]' : 'lg:w-[410px]'}
	{onClose}
>
	<div class="flex h-full flex-col justify-between gap-4">
		<div class="space-y-4">
			<div class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface/60 px-3 py-2 text-[11px]">
				<span class="text-ink-secondary">
					{#if simProvider === 'gemini' || geminiConfigured}
						Asistente IA activo · {orgName}
					{:else}
						Simulador de prueba · {orgName}
					{/if}
				</span>
				<div class="flex items-center gap-1.5">
					{#if simMessages.length > 0}
						<button
							type="button"
							onclick={resetSimulation}
							class="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-ink-muted hover:bg-canvas hover:text-ink"
							title="Reiniciar chat"
						>
							<RotateCcw class="size-3" aria-hidden="true" />
							<span>Reiniciar</span>
						</button>
					{/if}
					<button
						type="button"
						onclick={() => (expandedSim = !expandedSim)}
						class="hidden items-center gap-1 rounded px-1.5 py-0.5 text-ink-muted hover:bg-canvas hover:text-ink lg:inline-flex"
						title={expandedSim ? 'Reducir ancho' : 'Ampliar chat'}
					>
						{#if expandedSim}
							<Minimize2 class="size-3" aria-hidden="true" />
						{:else}
							<Maximize2 class="size-3" aria-hidden="true" />
						{/if}
					</button>
				</div>
			</div>

			<div class="rounded-lg border border-border bg-canvas p-3 text-[11px]">
				<div class="flex items-center justify-between gap-2">
					<span class="font-medium text-ink">Prospecto Demo (IA)</span>
					<div class="flex items-center gap-3">
						<label class="inline-flex cursor-pointer items-center gap-1.5 text-ink-secondary">
							<input
								type="checkbox"
								bind:checked={syncDemoLead}
								class="size-3.5 accent-accent"
							/>
							<span>Sincronizar</span>
						</label>
						<a
							href="/{orgSlug}/crm/pipeline"
							target="_blank"
							rel="noopener noreferrer"
							class="font-medium text-accent-ink hover:underline"
						>
							Ver Pipeline ↗
						</a>
					</div>
				</div>
				<div class="mt-2 flex flex-wrap items-center gap-1.5">
					{#each stages as stage (stage.id)}
						{@const isCurrent = demoLead?.stageId === stage.id}
						<span
							class="rounded-md px-2 py-0.5 text-[10px] font-medium transition-colors {isCurrent
								? stage.slug === 'disqualified'
									? 'bg-amber-soft text-amber-ink ring-1 ring-amber-ink/30'
									: stage.slug === 'qualified'
										? 'bg-sage-soft text-sage-ink ring-1 ring-sage-ink/30'
										: 'bg-ink text-white'
								: 'border border-border bg-surface/60 text-ink-muted'}"
						>
							{stage.name}
						</span>
					{/each}
					{#if demoSyncing}
						<span class="text-[10px] text-ink-muted">Sincronizando…</span>
					{/if}
				</div>
			</div>

			{#if simMessages.length === 0}
				<div class="rounded-xl border border-dashed border-border p-4">
					<p class="text-xs font-medium text-ink">
						Conversa con el asistente de {orgName}
					</p>
					<p class="mt-1 text-xs leading-relaxed text-ink-secondary">
						Usa el historial multi-turno, las preferencias y la base de conocimiento cargada en este workspace sin modificar el Inbox ni el Pipeline reales.
					</p>
					<div class="mt-3 flex flex-wrap gap-1.5">
						{#each scenarioChips as chip (chip.label)}
							<button
								type="button"
								onclick={() => void submitSimulation(chip.prompt)}
								disabled={simLoading}
								title={chip.prompt}
								class="rounded-full border border-border bg-canvas px-3 py-1.5 text-left text-xs text-ink transition-colors hover:bg-surface disabled:opacity-50"
							>
								<span class="font-medium">{chip.label}:</span>
								<span class="text-ink-secondary">{chip.prompt}</span>
							</button>
						{/each}
					</div>
				</div>
			{:else}
				{#each simMessages as m, idx (idx)}
					{#if m.role === 'user'}
						<div class="max-w-[85%] rounded-2xl bg-surface px-4 py-3 text-sm whitespace-pre-line text-ink">
							{m.text}
						</div>
					{:else}
						<div class="space-y-2.5">
							<div class="ml-auto max-w-[90%] rounded-2xl border border-border bg-canvas px-4 py-3 text-sm whitespace-pre-line text-ink">
								{m.text}
							</div>
							<div class="flex items-center justify-end gap-1 text-[11px] text-ink-muted">
								<Sparkles class="size-3" aria-hidden="true" />
								<span>Asistente IA</span>
							</div>
							{#if m.sim?.suggestedReplies && m.sim.suggestedReplies.length > 0}
								<div class="flex flex-wrap justify-end gap-1.5">
									{#each m.sim.suggestedReplies as btn (btn.title)}
										<button
											type="button"
											disabled={simLoading}
											onclick={() => void submitSimulation(btn.title)}
											class="rounded-full border border-accent/35 bg-accent-soft/60 px-2.5 py-1 text-[11px] font-medium text-accent-ink transition-colors hover:bg-accent-soft disabled:opacity-50"
										>
											{btn.kind === 'cta_url' ? `↗ ${btn.title}` : btn.title}
										</button>
									{/each}
								</div>
							{/if}
							{#if m.sim}
								{#if m.sim.source_title}
									<p class="text-[11px] text-ink-muted">Fuente: {m.sim.source_title}</p>
								{/if}
								<div class="rounded-xl p-4 text-xs {m.sim.needs_human_handoff ? 'border border-amber-ink/20 bg-amber-soft/60' : 'bg-accent-soft'}">
									<div class="flex flex-wrap items-center justify-between gap-2">
										<p class="font-semibold text-ink">Lo que haría</p>
										<div class="flex flex-wrap items-center gap-1">
											{#if m.sim.conversation_phase}
												<span class="rounded bg-card/80 px-1.5 py-0.5 text-[10px] font-medium text-ink-secondary">
													{PHASE_LABELS[m.sim.conversation_phase] ?? m.sim.conversation_phase}
												</span>
											{/if}
											{#if m.sim.user_sentiment}
												<span class="rounded bg-card/80 px-1.5 py-0.5 text-[10px] font-medium {m.sim.user_sentiment === 'frustrated' ? 'text-amber-ink' : 'text-ink-secondary'}">
													{SENTIMENT_LABELS[m.sim.user_sentiment] ?? m.sim.user_sentiment}
												</span>
											{/if}
											{#if m.sim.is_repair_turn}
												<span class="rounded bg-amber-soft px-1.5 py-0.5 text-[10px] font-medium text-amber-ink">
													Reparación
												</span>
											{/if}
											{#if m.sim.needs_human_handoff}
												<span class="rounded px-1.5 py-0.5 text-[10px] font-medium text-amber-ink">
													Escala a humano
												</span>
											{/if}
										</div>
									</div>
									<p class="mt-2 text-ink">› Movería a {m.sim.recommended_stage_name}</p>
									<p class="mt-1 text-ink">› {m.sim.follow_up_action}</p>
									{#if m.sim.needs_human_handoff}
										<p class="mt-1 font-medium text-amber-ink">› Pausaría la IA en esta conversación</p>
									{/if}
									<p class="mt-2.5 text-[11px] text-ink-secondary">{m.sim.intent_summary}</p>
								</div>
							{/if}
						</div>
					{/if}
				{/each}
				<p class="text-[11px] text-ink-muted">
					{syncDemoLead
						? 'Prospecto Demo (IA) sincronizado en vivo con el Pipeline.'
						: 'Simulación aislada: no cambia datos del workspace.'}
				</p>
			{/if}

			{#if simError}
				<p role="alert" class="rounded-lg border border-coral/30 bg-coral/10 px-3 py-2 text-xs text-coral">
					{simError}
				</p>
			{/if}
		</div>

		<div class="border-t border-border pt-3">
			<form onsubmit={runSimulation} class="rounded-xl border border-border p-3">
				<label for="sim-msg" class="visually-hidden">Escribe un mensaje de prueba</label>
				<textarea
					id="sim-msg"
					rows="2"
					bind:value={simInput}
					onkeydown={handleSimKeydown}
					placeholder="Escribe un mensaje como cliente (Enter para enviar)..."
					class="w-full resize-none bg-transparent text-sm focus:outline-none"
				></textarea>
				<div class="mt-2 flex items-center justify-between gap-2">
					<span class="text-[11px] text-ink-muted">Shift + Enter para nueva línea</span>
					<button
						type="submit"
						disabled={simLoading || !simInput.trim()}
						class="h-9 rounded-lg bg-cta px-4 text-xs font-medium text-white hover:bg-cta-hover disabled:opacity-50"
					>
						{simLoading ? 'Pensando...' : 'Enviar'}
					</button>
				</div>
			</form>
		</div>
	</div>
</SidePanel>
