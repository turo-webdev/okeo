<script lang="ts">
import { enhance } from '$app/forms';
import type { AdsConnectionsData } from '$lib/types/ads-views';
let { data, canManage, reload }: { data: AdsConnectionsData; canManage: boolean; reload: () => Promise<void> } = $props();
import { page } from '$app/state';
import { CreditCard, Webhook, Trash2, Copy, Check } from 'lucide-svelte';
let trackingFeedback = $state<{ok:boolean;text:string}|null>(null);
let trackingBusy = $state(false); let stripeBusy = $state(false);
let generatedWebhookToken = $state<string|null>(null); let copiedKey = $state<string|null>(null);
let appOrigin = $derived(page.url.origin);
let stripeSalesSource = $derived(data.salesSources.find(s => s.source_type === 'stripe' && s.is_active) ?? null);
let webhookSalesSource = $derived(data.salesSources.find(s => s.source_type === 'webhook' && s.is_active) ?? null);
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
	async function connectStripeSales() {
		if (stripeBusy) return;
		stripeBusy = true;
		trackingFeedback = null;
		try {
			const res = await fetch('/api/ads/sales-sources/stripe', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ organizationId: data.org.id })
			});
			const payload = (await res.json().catch(() => ({}))) as {
				ok?: boolean;
				authUrl?: string;
				error?: string;
			};
			if (!res.ok || !payload.authUrl) {
				trackingFeedback = {
					ok: false,
					text: payload.error ?? 'No se pudo iniciar la conexión con Stripe.'
				};
				return;
			}
			window.location.href = payload.authUrl;
		} catch {
			trackingFeedback = {
				ok: false,
				text: 'Error de red al conectar Stripe.'
			};
		} finally {
			stripeBusy = false;
		}
	}

</script>
							<!-- Fuentes de Venta (Stripe + Webhook + CRM) -->
							<div class="space-y-4 rounded-2xl border border-border bg-surface/40 p-5">
								<div>
									<h4 class="text-sm font-semibold text-ink">¿Cómo cobran tus ventas? (Disparadores de Purchase)</h4>
									<p class="mt-0.5 text-xs text-ink-muted">
										Conecta tu procesador de pagos o tienda para reportar compras automáticamente sin consumir cupos de canales.
									</p>
								</div>

								<!-- 1. Stripe Connect (SaaS / Digital) -->
								<div class="space-y-2 rounded-xl border border-border bg-card p-4 text-xs">
									<div class="flex items-center justify-between gap-2">
										<div class="flex items-center gap-2">
											<CreditCard class="size-4 text-ink-secondary" aria-hidden="true" />
											<div>
												<p class="font-semibold text-ink">Stripe (SaaS y productos digitales)</p>
												<p class="text-[11px] text-ink-muted">
													Conexión solo lectura: cada pago confirmado dispara `Purchase` y los reembolsos se ajustan solos.
												</p>
											</div>
										</div>
										{#if stripeSalesSource}
											<div class="flex items-center gap-1.5">
												<span class="rounded-full bg-mint-soft px-2.5 py-0.5 text-[11px] font-medium text-sage-ink">
													Conectado · {stripeSalesSource.label}
												</span>
												{#if canManage}
													<form
														method="POST"
														action="?/deleteSalesSource"
														use:enhance={() => {
															trackingBusy = true;
															return async ({ result }) => {
																trackingBusy = false;
																if (result.type === 'success') {
																	await reload();
																}
															};
														}}
													>
														<input type="hidden" name="organizationId" value={data.org.id} />
														<input type="hidden" name="sourceRowId" value={stripeSalesSource.id} />
														<button
															type="submit"
															disabled={trackingBusy}
															aria-label="Desconectar Stripe"
															class="rounded-full p-1 text-ink-muted hover:bg-surface hover:text-ink"
														>
															<Trash2 class="size-3.5" />
														</button>
													</form>
												{/if}
											</div>
										{:else if canManage}
											<button
												type="button"
												onclick={connectStripeSales}
												disabled={stripeBusy}
												class="inline-flex h-8 shrink-0 items-center rounded-full bg-ink px-3.5 text-[11px] font-medium text-canvas hover:bg-ink/90 disabled:opacity-50"
											>
												{stripeBusy ? 'Conectando...' : 'Conectar Stripe'}
											</button>
										{/if}
									</div>
								</div>

								<!-- 2. Webhook de Ventas (Shopify / POS / Zapier / Make) -->
								<div class="space-y-2.5 rounded-xl border border-border bg-card p-4 text-xs">
									<div class="flex items-start justify-between gap-2">
										<div class="flex items-center gap-2">
											<Webhook class="size-4 text-ink-secondary" aria-hidden="true" />
											<div>
												<p class="font-semibold text-ink">Shopify, POS, Zapier o Webhook propio</p>
												<p class="text-[11px] text-ink-muted">
													Envía órdenes pagadas (`email`/`phone` + monto) para cerrar el deal en Okeo como Ganado y disparar `Purchase`.
												</p>
											</div>
										</div>
										{#if canManage}
											<form
												method="POST"
												action="?/generateConversionWebhook"
												use:enhance={() => {
													trackingBusy = true;
													trackingFeedback = null;
													return async ({ result }) => {
														trackingBusy = false;
														if (result.type === 'success') {
															const d = result.data as { webhookToken?: string } | undefined;
															if (d?.webhookToken) generatedWebhookToken = d.webhookToken;
															trackingFeedback = {
																ok: true,
																text: 'URL de webhook generada. Cópiala ahora (solo se muestra una vez).'
															};
															await reload();
														}
													};
												}}
											>
												<input type="hidden" name="organizationId" value={data.org.id} />
												<input type="hidden" name="label" value="Webhook de Ventas" />
												<button
													type="submit"
													disabled={trackingBusy}
													class="inline-flex h-8 shrink-0 items-center rounded-full border border-border bg-surface px-3 text-[11px] font-medium text-ink hover:bg-surface/80 disabled:opacity-50"
												>
													{webhookSalesSource ? 'Rotar URL' : 'Generar URL'}
												</button>
											</form>
										{/if}
									</div>

									{#if generatedWebhookToken}
										{@const fullWebhookUrl = `${appOrigin}/api/webhooks/conversions/${generatedWebhookToken}`}
										<div class="space-y-1.5 rounded-lg border border-border bg-surface/50 p-2.5">
											<div class="flex items-center justify-between">
												<span class="text-[11px] font-medium text-sage-ink">Endpoint POST (guárdalo ahora)</span>
												<button
													type="button"
													onclick={() => copyText(fullWebhookUrl, 'wh-url')}
													class="inline-flex items-center gap-1 text-[11px] text-ink-secondary hover:text-ink"
												>
													{#if copiedKey === 'wh-url'}
														<Check class="size-3" />
														<span>Copiado</span>
													{:else}
														<Copy class="size-3" />
														<span>Copiar URL</span>
													{/if}
												</button>
											</div>
											<code class="block break-all font-mono text-[11px] text-ink">{fullWebhookUrl}</code>
										</div>
									{:else if webhookSalesSource}
										<p class="text-[11px] text-ink-muted">
											Webhook activo (`.../conversions/{webhookSalesSource.webhook_token_prefix ?? 'ok_wh_'}***`). Haz clic en <strong>Rotar URL</strong> si necesitas generar un nuevo secreto.
										</p>
									{/if}

									<pre class="overflow-x-auto rounded-lg bg-surface/50 p-2 text-[11px] text-ink-secondary">{`POST /api/webhooks/conversions/<token>
{ "eventName": "Purchase", "orderId": "ord_101", "value": 499, "currency": "${data.org.currency}", "email": "cliente@dominio.com", "phone": "+5255..." }`}</pre>
								</div>

								<!-- 3. CRM / Negocio Físico / WhatsApp -->
								<div class="rounded-xl border border-border bg-card p-4 text-xs">
									<p class="font-semibold text-ink">Negocios físicos, citas y ventas por DM / WhatsApp</p>
									<p class="mt-0.5 text-[11px] text-ink-muted">
										Activo automáticamente: cuando mueves un deal a <strong>Ganado</strong> en el Pipeline, Okeo envía `Purchase` con teléfono/email y el `ctwa_clid` de Click-to-WhatsApp (`business_messaging`).
									</p>
								</div>
							</div>
