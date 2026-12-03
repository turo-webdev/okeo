<script lang="ts">
import type { AdsConnectionsData } from '$lib/types/ads-views';
let { data }: { data: AdsConnectionsData } = $props();
	function formatSyncTimestamp(iso: string): string {
		const date = new Date(iso);
		if (Number.isNaN(date.getTime())) return iso;
		return new Intl.DateTimeFormat('es-MX', {
			dateStyle: 'short',
			timeStyle: 'short'
		}).format(date);
	}

	function formatCurrencyCents(cents: number, currency: string): string {
		return new Intl.NumberFormat('es-MX', {
			style: 'currency',
			currency: currency || 'MXN',
			maximumFractionDigits: 0
		}).format(cents / 100);
	}

</script>
					<!-- Registro reciente de conversiones -->
					<div class="space-y-3">
						<h3 class="text-sm font-semibold text-ink">Registro reciente de conversiones</h3>
						{#if data.conversionEvents.length > 0}
							<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
							<div tabindex="0" role="region" aria-label="Eventos de conversión CAPI" class="table-wrapper">
								<table>
									<thead>
										<tr class="border-b border-border text-left text-xs font-normal text-ink-muted">
											<th scope="col" class="py-2.5 pr-4 font-normal">Evento</th>
											<th scope="col" class="py-2.5 pr-4 font-normal">Origen</th>
											<th scope="col" class="py-2.5 pr-4 font-normal">Valor</th>
											<th scope="col" class="py-2.5 pr-4 font-normal">Estado</th>
											<th scope="col" class="py-2.5 pr-4 font-normal">Señales / Detalle</th>
											<th scope="col" class="py-2.5 font-normal">Fecha</th>
										</tr>
									</thead>
									<tbody class="divide-y divide-border text-xs">
										{#each data.conversionEvents as ev (ev.id)}
											<tr>
												<th scope="row" class="py-2.5 pr-4 font-medium text-ink">
													{ev.event_name}
												</th>
												<td data-label="Origen" class="py-2.5 pr-4">
													<span class="rounded-full bg-surface px-2 py-0.5 text-[10px] font-medium text-ink-secondary">
														{ev.action_source}
													</span>
												</td>
												<td data-label="Valor" class="py-2.5 pr-4 text-ink-secondary">
													{ev.value_cents > 0 ? formatCurrencyCents(ev.value_cents, ev.currency) : '—'}
												</td>
												<td data-label="Estado" class="py-2.5 pr-4">
													<span
														class="rounded-full px-2 py-0.5 text-[11px] font-medium {ev.status === 'sent'
															? 'bg-mint-soft text-sage-ink'
															: ev.status === 'failed'
																? 'bg-peach-soft/70 text-amber-ink'
																: 'bg-surface text-ink-secondary'}"
													>
														{ev.status === 'sent'
															? 'Enviado'
															: ev.status === 'queued'
																? 'En cola'
																: ev.status === 'skipped'
																	? 'Omitido'
																	: 'Error'}
													</span>
												</td>
												<td data-label="Detalle" class="max-w-xs py-2.5 pr-4 text-ink-muted">
													{#if ev.match_signals && ev.match_signals.length > 0}
														<div class="mb-1 flex flex-wrap gap-1">
															{#each ev.match_signals as sig}
																<span class="rounded bg-surface px-1.5 py-0.5 text-[10px] text-ink-secondary">
																	{sig}
																</span>
															{/each}
														</div>
													{/if}
													<span class="block truncate">{ev.error_detail ?? ev.event_id}</span>
												</td>
												<td data-label="Fecha" class="py-2.5 text-ink-muted">
													{formatSyncTimestamp(ev.sent_at ?? ev.created_at)}
												</td>
											</tr>
										{/each}
									</tbody>
								</table>
							</div>
						{:else}
							<p class="rounded-xl border border-dashed border-border px-4 py-4 text-xs text-ink-muted">
								Todavía no se han disparado eventos CAPI en este workspace. Mueve una oportunidad mapeada en el Pipeline para registrar el primero.
							</p>
						{/if}
					</div>
