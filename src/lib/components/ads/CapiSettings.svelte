<script lang="ts">
import { enhance } from '$app/forms';
import type { AdsConnectionsData } from '$lib/types/ads-views';
let { data, canManage, reload }: { data: AdsConnectionsData; canManage: boolean; reload: () => Promise<void> } = $props();
import type { AdsPlatform } from '$lib/types/domain';
import { Trash2, Send } from 'lucide-svelte';
let capiFeedback = $state<{ok:boolean;text:string}|null>(null);
let capiPlatform = $state<AdsPlatform>('metaads');
let capiChannelId = $state(''); let capiExternalAccountId = $state('');
let capiDestinationId = $state(''); let capiLabel = $state(''); let capiBusy = $state(false);
let adsChannels = $derived(data.channels.filter(c => c.status === 'active' && ADS_CHANNEL_PLATFORMS.has(c.platform)));
let sortedStages = $derived([...data.stages].sort((a,b) => a.position-b.position));
import { ADS_CHANNEL_PLATFORMS } from '$lib/utils/channel-capabilities';

</script>
					<div class="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-5">
						<div>
							<h2 class="text-xl font-semibold tracking-tight text-ink">
								Conversiones CAPI (Round-Trip)
							</h2>
							<p class="mt-1 text-sm text-ink-secondary">
								Envía automáticamente eventos de calificación y venta a Meta, Google o TikTok cuando una oportunidad cambia de etapa.
							</p>
						</div>
						<span class="rounded-full bg-surface px-3 py-1 text-xs font-medium text-ink-secondary">
							{data.capiDestinations.filter((d) => d.is_active).length} destinos activos
						</span>
					</div>

					{#if capiFeedback}
						<p
							role={capiFeedback.ok ? 'status' : 'alert'}
							class="rounded-xl px-4 py-2.5 text-xs {capiFeedback.ok
								? 'bg-mint-soft text-sage-ink'
								: 'bg-peach-soft/70 text-amber-ink'}"
						>
							{capiFeedback.text}
						</p>
					{/if}

					<div class="grid gap-6 lg:grid-cols-2">
						<!-- Destinos CAPI -->
						<div class="space-y-4 rounded-2xl border border-border bg-surface/40 p-5">
							<div>
								<h3 class="text-sm font-semibold text-ink">Destinos de conversión (Píxeles / Acciones)</h3>
								<p class="mt-0.5 text-xs text-ink-muted">
									Vincula el Pixel ID o Conversion Action ID de tu cuenta publicitaria conectada.
								</p>
							</div>

							{#if data.capiDestinations.length > 0}
								<ul class="divide-y divide-border rounded-xl border border-border bg-card">
									{#each data.capiDestinations as dest (dest.id)}
										<li class="flex items-center justify-between gap-3 px-4 py-3 text-xs">
											<div class="min-w-0">
												<p class="font-medium text-ink">
													{dest.label || dest.destination_id}
													<span class="ml-1.5 rounded-full bg-surface px-2 py-0.5 text-[10px] uppercase text-ink-secondary">
														{dest.platform}
													</span>
												</p>
												<p class="mt-0.5 truncate text-[11px] text-ink-muted">
													Cuenta: {dest.external_account_id} · Destino: {dest.destination_id}
												</p>
											</div>
											{#if canManage}
												<form
													method="POST"
													action="?/deleteCapiDestination"
													use:enhance={() => {
														capiBusy = true;
														return async ({ result }) => {
															capiBusy = false;
															if (result.type === 'success') {
																capiFeedback = { ok: true, text: 'Destino CAPI eliminado.' };
																await reload();
															}
														};
													}}
												>
													<input type="hidden" name="organizationId" value={data.org.id} />
													<input type="hidden" name="destinationRowId" value={dest.id} />
													<button
														type="submit"
														disabled={capiBusy}
														aria-label="Eliminar destino {dest.destination_id}"
														class="inline-flex size-8 items-center justify-center rounded-lg border border-border text-ink-muted hover:text-amber-ink"
													>
														<Trash2 class="size-3.5" aria-hidden="true" />
													</button>
												</form>
											{/if}
										</li>
									{/each}
								</ul>
							{:else}
								<p class="rounded-xl border border-dashed border-border bg-card px-4 py-3 text-xs text-ink-muted">
									Aún no hay destinos CAPI configurados. Agrega tu Pixel ID abajo.
								</p>
							{/if}

							{#if canManage}
								<form
									method="POST"
									action="?/upsertCapiDestination"
									use:enhance={() => {
										capiBusy = true;
										capiFeedback = null;
										return async ({ result }) => {
											capiBusy = false;
											if (result.type === 'success') {
												capiDestinationId = '';
												capiLabel = '';
												capiFeedback = { ok: true, text: 'Destino CAPI guardado.' };
												await reload();
											} else if (result.type === 'failure') {
												capiFeedback = {
													ok: false,
													text:
														(result.data as { error?: string } | undefined)?.error ??
														'No se pudo guardar el destino CAPI'
												};
											}
										};
									}}
									class="space-y-3 border-t border-border pt-4"
								>
									<input type="hidden" name="organizationId" value={data.org.id} />
									<div class="grid gap-3 sm:grid-cols-2">
										<div>
											<label for="capi-platform" class="block text-[11px] font-medium text-ink-secondary">
												Plataforma
											</label>
											<select
												id="capi-platform"
												name="platform"
												bind:value={capiPlatform}
												class="mt-1 h-9 w-full rounded-lg border border-border bg-card px-2.5 text-xs text-ink"
											>
												<option value="metaads">Meta Ads</option>
												<option value="googleads">Google Ads</option>
												<option value="tiktokads">TikTok Ads</option>
											</select>
										</div>
										<div>
											<label for="capi-channel" class="block text-[11px] font-medium text-ink-secondary">
												Canal vinculado (opcional)
											</label>
											<select
												id="capi-channel"
												name="channelId"
												bind:value={capiChannelId}
												onchange={() => {
													const match = adsChannels.find((ch) => ch.id === capiChannelId);
													if (match && !capiExternalAccountId) {
														capiExternalAccountId = match.external_account_id;
													}
												}}
												class="mt-1 h-9 w-full rounded-lg border border-border bg-card px-2.5 text-xs text-ink"
											>
												<option value="">Seleccionar canal</option>
												{#each adsChannels as ch (ch.id)}
													<option value={ch.id}>{ch.display_name} ({ch.platform})</option>
												{/each}
											</select>
										</div>
									</div>

									<div class="grid gap-3 sm:grid-cols-2">
										<div>
											<label for="capi-account" class="block text-[11px] font-medium text-ink-secondary">
												ID de cuenta conectada
											</label>
											<input
												id="capi-account"
												name="externalAccountId"
												type="text"
												required
												bind:value={capiExternalAccountId}
												placeholder="Ej. acc_meta_123"
												class="mt-1 h-9 w-full rounded-lg border border-border bg-card px-2.5 text-xs text-ink"
											/>
										</div>
										<div>
											<label for="capi-dest-id" class="block text-[11px] font-medium text-ink-secondary">
												Pixel / Conversion ID
											</label>
											<input
												id="capi-dest-id"
												name="destinationId"
												type="text"
												required
												bind:value={capiDestinationId}
												placeholder="Ej. 123456789012345"
												class="mt-1 h-9 w-full rounded-lg border border-border bg-card px-2.5 text-xs text-ink"
											/>
										</div>
									</div>

									<div class="flex flex-wrap items-end gap-3">
										<div class="min-w-[180px] flex-1">
											<label for="capi-label" class="block text-[11px] font-medium text-ink-secondary">
												Etiqueta (opcional)
											</label>
											<input
												id="capi-label"
												name="label"
												type="text"
												bind:value={capiLabel}
												placeholder="Ej. Pixel Principal MX"
												class="mt-1 h-9 w-full rounded-lg border border-border bg-card px-2.5 text-xs text-ink"
											/>
										</div>
										<button
											type="submit"
											disabled={capiBusy}
											class="inline-flex h-9 items-center gap-1.5 rounded-full bg-cta px-4 text-xs font-medium text-white hover:bg-cta-hover disabled:opacity-50"
										>
											<Send class="size-3.5" aria-hidden="true" />
											<span>Guardar destino</span>
										</button>
									</div>
								</form>
							{/if}
						</div>

						<!-- Mapeo de Etapas → Evento CAPI -->
						<div class="space-y-4 rounded-2xl border border-border bg-surface/40 p-5">
							<div>
								<h3 class="text-sm font-semibold text-ink">Mapeo de etapas del pipeline</h3>
								<p class="mt-0.5 text-xs text-ink-muted">
									Elige qué evento recibe tu plataforma publicitaria al mover un prospecto. «Disqualified» bloquea el envío positivo.
								</p>
							</div>

							<form
								method="POST"
								action="?/updateStageCapiMappings"
								use:enhance={() => {
									capiBusy = true;
									capiFeedback = null;
									return async ({ result }) => {
										capiBusy = false;
										if (result.type === 'success') {
											capiFeedback = { ok: true, text: 'Mapeo de etapas CAPI guardado.' };
											await reload();
										} else if (result.type === 'failure') {
											capiFeedback = {
												ok: false,
												text:
													(result.data as { error?: string } | undefined)?.error ??
													'No se pudo guardar el mapeo'
											};
										}
									};
								}}
								class="space-y-3"
							>
								<input type="hidden" name="organizationId" value={data.org.id} />
								<div class="divide-y divide-border rounded-xl border border-border bg-card px-4">
									{#each sortedStages as stage (stage.id)}
										<div class="flex items-center justify-between gap-3 py-2.5">
											<div class="min-w-0">
												<p class="truncate text-xs font-medium text-ink">{stage.name}</p>
												<p class="text-[11px] text-ink-muted">
													{stage.is_terminal ? 'Etapa terminal' : 'Etapa abierta'}
												</p>
											</div>
											<select
												name="capi_{stage.id}"
												disabled={!canManage}
												aria-label="Evento CAPI para {stage.name}"
												value={stage.capi_event_name ?? ''}
												class="h-8 rounded-lg border border-border bg-card px-2 text-xs text-ink disabled:opacity-60"
											>
												<option value="">Sin evento</option>
												<option value="Lead">Lead</option>
												<option value="QualifiedLead">QualifiedLead</option>
												<option value="Purchase">Purchase</option>
												<option value="Disqualified">Disqualified (no enviar)</option>
											</select>
										</div>
									{/each}
								</div>
								{#if canManage}
									<button
										type="submit"
										disabled={capiBusy}
										class="inline-flex h-9 items-center rounded-full border border-border bg-card px-4 text-xs font-medium text-ink hover:bg-surface disabled:opacity-50"
									>
										Guardar mapeo de etapas
									</button>
								{/if}
							</form>
						</div>
					</div>

