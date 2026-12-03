<script lang="ts">
import { enhance } from '$app/forms';
import type { AdsConnectionsData } from '$lib/types/ads-views';
let { data, canManage, reload }: { data: AdsConnectionsData; canManage: boolean; reload: () => Promise<void> } = $props();
import { page } from '$app/state';
import { Globe, Trash2, Copy, Check, RefreshCw } from 'lucide-svelte';
let trackingFeedback = $state<{ok:boolean;text:string}|null>(null);
let trackingBusy = $state(false); let newSiteDomain = $state(''); let newSiteCaptureForms = $state(true);
let customHostnameDraft = $state<Record<string,string>>({});
let modeTabBySite = $state<Record<string,'custom_domain'|'okeo_pixel'>>({});
let copiedKey = $state<string|null>(null); let appOrigin = $derived(page.url.origin);
	async function copyText(text: string, key: string) {
		try {
			await navigator.clipboard.writeText(text);
			copiedKey = key;
			setTimeout(() => {
				if (copiedKey === key) copiedKey = null;
			}, 1800);
		} catch {
			// clipboard unavailable
		}
	}

</script>
							<!-- Sitio Web / Pixel -->
							<div class="space-y-4 rounded-2xl border border-border bg-surface/40 p-5">
								<div class="flex items-center gap-2">
									<Globe class="size-4 text-ink-secondary" aria-hidden="true" />
									<div>
										<h4 class="text-sm font-semibold text-ink">Sitio Web y Píxel de Atribución</h4>
										<p class="text-xs text-ink-muted">
											Usa tu propio subdominio 1st-party (`t.tudominio.com`) o instala el script sin DNS al instante.
										</p>
									</div>
								</div>

								{#if data.trackingSites.length > 0}
									<div class="space-y-3">
										{#each data.trackingSites as site (site.id)}
											{@const activeMode =
												modeTabBySite[site.id] ??
												(site.custom_hostname ? 'custom_domain' : 'okeo_pixel')}
											{@const okeoSnippet =
												`<script src="${appOrigin}/t/p.js?k=${site.public_key}" async><` +
												`/script>`}
											{@const trackExample = `window.okeoTrack('Purchase', { value: 99, currency: '${data.org.currency}', email: 'cliente@ejemplo.com' });`}
											<div class="space-y-3 rounded-xl border border-border bg-card p-4 text-xs">
												<div class="flex flex-wrap items-center justify-between gap-2">
													<div class="min-w-0">
														<p class="font-semibold text-ink">{site.domain}</p>
														<p class="text-[11px] text-ink-muted">
															Clave: {site.public_key}
															{#if site.custom_hostname}
																· 1st-party: {site.custom_hostname}
															{/if}
														</p>
													</div>
													<div class="flex items-center gap-1.5">
														<span
															class="rounded-full px-2 py-0.5 text-[11px] font-medium {site.custom_hostname_status === 'active' || site.setup_status === 'ready'
																? 'bg-mint-soft text-sage-ink'
																: 'bg-surface text-ink-secondary'}"
														>
															{site.custom_hostname_status === 'active'
																? 'DNS activo'
																: site.custom_hostname
																	? `DNS: ${site.custom_hostname_status ?? 'pendiente'}`
																	: 'Listo (sin DNS)'}
														</span>
														{#if canManage}
															<form
																method="POST"
																action="?/deleteTrackingSite"
																use:enhance={() => {
																	trackingBusy = true;
																	return async ({ result }) => {
																		trackingBusy = false;
																		if (result.type === 'success') {
																			trackingFeedback = { ok: true, text: 'Sitio eliminado.' };
																			await reload();
																		}
																	};
																}}
															>
																<input type="hidden" name="organizationId" value={data.org.id} />
																<input type="hidden" name="siteRowId" value={site.id} />
																<button
																	type="submit"
																	disabled={trackingBusy}
																	aria-label="Eliminar sitio {site.domain}"
																	class="rounded-full p-1.5 text-ink-muted hover:bg-surface hover:text-ink disabled:opacity-50"
																>
																	<Trash2 class="size-3.5" />
																</button>
															</form>
														{/if}
													</div>
												</div>

												<!-- Switcher de modo -->
												<div class="inline-flex rounded-full border border-border bg-surface/60 p-0.5 text-[11px]">
													<button
														type="button"
														onclick={() => (modeTabBySite[site.id] = 'custom_domain')}
														class="rounded-full px-3 py-1 font-medium transition-colors {activeMode === 'custom_domain'
															? 'bg-card text-ink shadow-xs'
															: 'text-ink-secondary hover:text-ink'}"
													>
														Dominio propio (Recomendado)
													</button>
													<button
														type="button"
														onclick={() => (modeTabBySite[site.id] = 'okeo_pixel')}
														class="rounded-full px-3 py-1 font-medium transition-colors {activeMode === 'okeo_pixel'
															? 'bg-card text-ink shadow-xs'
															: 'text-ink-secondary hover:text-ink'}"
													>
														Instalación rápida sin DNS
													</button>
												</div>

												{#if activeMode === 'custom_domain'}
													<div class="space-y-2.5 rounded-lg border border-border/80 bg-surface/30 p-3">
														{#if canManage}
															<form
																method="POST"
																action="?/setTrackingCustomHostname"
																class="flex flex-wrap items-end gap-2"
																use:enhance={() => {
																	trackingBusy = true;
																	trackingFeedback = null;
																	return async ({ result }) => {
																		trackingBusy = false;
																		if (result.type === 'success') {
																			trackingFeedback = {
																				ok: true,
																				text: 'Subdominio 1st-party guardado. Agrega el CNAME y verifica.'
																			};
																			await reload();
																		} else if (result.type === 'failure') {
																			const d = result.data as { error?: string } | undefined;
																			trackingFeedback = {
																				ok: false,
																				text: d?.error ?? 'No se pudo configurar el subdominio.'
																			};
																		}
																	};
																}}
															>
																<input type="hidden" name="organizationId" value={data.org.id} />
																<input type="hidden" name="siteRowId" value={site.id} />
																<div class="min-w-[180px] flex-1">
																	<label
																		for="cname-{site.id}"
																		class="block text-[11px] font-medium text-ink-secondary"
																	>
																		Subdominio 1st-party
																	</label>
																	<input
																		id="cname-{site.id}"
																		type="text"
																		name="customHostname"
																		required
																		placeholder="t.{site.domain}"
																		value={customHostnameDraft[site.id] ?? site.custom_hostname ?? `t.${site.domain}`}
																		oninput={(e) => {
																			customHostnameDraft[site.id] = (e.currentTarget as HTMLInputElement).value;
																		}}
																		class="mt-1 h-8 w-full rounded-lg border border-border bg-card px-2.5 text-xs text-ink"
																	/>
																</div>
																<button
																	type="submit"
																	disabled={trackingBusy}
																	class="inline-flex h-8 items-center rounded-full bg-ink px-3.5 text-[11px] font-medium text-canvas hover:bg-ink/90 disabled:opacity-50"
																>
																	Guardar subdominio
																</button>
															</form>
														{/if}

														{#if site.custom_hostname && site.dns_cname_target}
															<div class="space-y-1.5 rounded-lg bg-card p-2.5 text-[11px]">
																<p class="font-medium text-ink">Registro DNS (CNAME)</p>
																<div class="grid grid-cols-[auto_1fr_auto] items-center gap-x-2 gap-y-1 text-ink-secondary">
																	<span class="text-ink-muted">Name:</span>
																	<code class="truncate font-mono text-ink">{site.dns_cname_name ?? 't'}</code>
																	<button
																		type="button"
																		onclick={() => copyText(site.dns_cname_name ?? 't', `name-${site.id}`)}
																		class="inline-flex items-center gap-1 text-ink-muted hover:text-ink"
																	>
																		{#if copiedKey === `name-${site.id}`}
																			<Check class="size-3" />
																		{:else}
																			<Copy class="size-3" />
																		{/if}
																	</button>
																	<span class="text-ink-muted">Target:</span>
																	<code class="truncate font-mono text-ink">{site.dns_cname_target}</code>
																	<button
																		type="button"
																		onclick={() => copyText(site.dns_cname_target ?? '', `target-${site.id}`)}
																		class="inline-flex items-center gap-1 text-ink-muted hover:text-ink"
																	>
																		{#if copiedKey === `target-${site.id}`}
																			<Check class="size-3" />
																		{:else}
																			<Copy class="size-3" />
																		{/if}
																	</button>
																</div>

																{#if canManage}
																	<form
																		method="POST"
																		action="?/refreshTrackingSite"
																		class="pt-1"
																		use:enhance={() => {
																			trackingBusy = true;
																			return async ({ result }) => {
																				trackingBusy = false;
																				if (result.type === 'success') {
																					trackingFeedback = { ok: true, text: 'Estado DNS actualizado.' };
																					await reload();
																				}
																			};
																		}}
																	>
																		<input type="hidden" name="organizationId" value={data.org.id} />
																		<input type="hidden" name="siteRowId" value={site.id} />
																		<button
																			type="submit"
																			disabled={trackingBusy}
																			class="inline-flex h-7 items-center gap-1.5 rounded-full border border-border bg-surface px-3 text-[11px] font-medium text-ink hover:bg-surface/80 disabled:opacity-50"
																		>
																			<RefreshCw class="size-3" />
																			<span>Verificar DNS</span>
																		</button>
																	</form>
																{/if}
															</div>
														{/if}

														{#if site.install_snippet}
															<div class="space-y-1">
																<div class="flex items-center justify-between">
																	<span class="text-[11px] font-medium text-ink-secondary">
																		Snippet 1st-party (`&lt;head&gt;`)
																	</span>
																	<button
																		type="button"
																		onclick={() => copyText(site.install_snippet ?? '', `snip1p-${site.id}`)}
																		class="inline-flex items-center gap-1 text-[11px] text-ink-secondary hover:text-ink"
																	>
																		{#if copiedKey === `snip1p-${site.id}`}
																			<Check class="size-3" />
																			<span>Copiado</span>
																		{:else}
																			<Copy class="size-3" />
																			<span>Copiar</span>
																		{/if}
																	</button>
																</div>
																<pre class="overflow-x-auto rounded-lg bg-card p-2 text-[11px] text-ink">{site.install_snippet}</pre>
															</div>
														{/if}
													</div>
												{:else}
													<div class="space-y-2 rounded-lg border border-border/80 bg-surface/30 p-3">
														<div class="flex items-center justify-between">
															<span class="text-[11px] font-medium text-ink-secondary">
																1. Pega este script en tu `&lt;head&gt;` (sin DNS)
															</span>
															<button
																type="button"
																onclick={() => copyText(okeoSnippet, `oksnip-${site.id}`)}
																class="inline-flex items-center gap-1 text-[11px] text-ink-secondary hover:text-ink"
															>
																{#if copiedKey === `oksnip-${site.id}`}
																	<Check class="size-3" />
																	<span>Copiado</span>
																{:else}
																	<Copy class="size-3" />
																	<span>Copiar</span>
																{/if}
															</button>
														</div>
														<pre class="overflow-x-auto rounded-lg bg-card p-2 text-[11px] text-ink">{okeoSnippet}</pre>

														<div class="flex items-center justify-between pt-1">
															<span class="text-[11px] font-medium text-ink-secondary">
																2. Dispara `Purchase` en tu página de gracias (opcional si usas Stripe o Webhook)
															</span>
															<button
																type="button"
																onclick={() => copyText(trackExample, `oktrk-${site.id}`)}
																class="inline-flex items-center gap-1 text-[11px] text-ink-secondary hover:text-ink"
															>
																{#if copiedKey === `oktrk-${site.id}`}
																	<Check class="size-3" />
																	<span>Copiado</span>
																{:else}
																	<Copy class="size-3" />
																	<span>Copiar</span>
																{/if}
															</button>
														</div>
														<pre class="overflow-x-auto rounded-lg bg-card p-2 text-[11px] text-ink">{trackExample}</pre>
													</div>
												{/if}
											</div>
										{/each}
									</div>
								{/if}

								{#if canManage}
									<form
										method="POST"
										action="?/createTrackingSite"
										class="space-y-2.5 border-t border-border/70 pt-3"
										use:enhance={() => {
											trackingBusy = true;
											trackingFeedback = null;
											return async ({ result }) => {
												trackingBusy = false;
												if (result.type === 'success') {
													newSiteDomain = '';
													const d = result.data as { warning?: string } | undefined;
													trackingFeedback = {
														ok: true,
														text: d?.warning
															? `Sitio registrado (modo píxel Okeo). Aviso: ${d.warning}`
															: 'Sitio web registrado. Copia tu código de tracking.'
													};
													await reload();
												} else if (result.type === 'failure') {
													const d = result.data as { error?: string } | undefined;
													trackingFeedback = {
														ok: false,
														text: d?.error ?? 'No se pudo registrar el sitio.'
													};
												}
											};
										}}
									>
										<input type="hidden" name="organizationId" value={data.org.id} />
										<div class="flex flex-wrap items-end gap-2">
											<div class="min-w-[180px] flex-1">
												<label for="tracking-domain" class="block text-[11px] font-medium text-ink-secondary">
													Dominio de tu sitio web
												</label>
												<input
													id="tracking-domain"
													type="text"
													name="domain"
													required
													placeholder="https://tudominio.com"
													bind:value={newSiteDomain}
													class="mt-1 h-9 w-full rounded-lg border border-border bg-card px-2.5 text-xs text-ink"
												/>
											</div>
											<button
												type="submit"
												disabled={trackingBusy}
												class="inline-flex h-9 items-center rounded-full bg-ink px-4 text-xs font-medium text-canvas hover:bg-ink/90 disabled:opacity-50"
											>
												Registrar sitio
											</button>
										</div>
										<label class="inline-flex items-center gap-2 text-[11px] text-ink-secondary">
											<input
												type="checkbox"
												name="captureForms"
												bind:checked={newSiteCaptureForms}
												class="rounded border-border"
											/>
											<span>Capturar formularios web automáticamente como `Lead`</span>
										</label>
									</form>
								{/if}
							</div>

