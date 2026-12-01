<script lang="ts">
	import '$lib/styles/landing-v3.css';
	import {
		AI_MODES,
		CTA_LABEL,
		FAQ_ITEMS,
		NAV_LINKS,
		PEOPLE_SCENES,
		PRODUCT_FLOW_CHIPS,
		START_STEPS,
		WORKFLOW_PILLARS,
		resolveLandingUrls
	} from '$lib/constants/landing';

	let { data } = $props();
	const urls = $derived(resolveLandingUrls(data.appOriginPrefix));

	let peopleTrackEl = $state<HTMLUListElement | null>(null);
	let activePeopleSlide = $state(0);
	let peopleStatusText = $state('');
	let pendingPeopleTarget: number | null = null;
	let lastSettledPeopleSlide = 0;

	function getSlideTargetLeft(track: HTMLUListElement, slide: HTMLElement): number {
		const paddingLeft = Number.parseFloat(getComputedStyle(track).paddingLeft) || 0;
		const maxScroll = Math.max(0, track.scrollWidth - track.clientWidth);
		return Math.min(maxScroll, Math.max(0, slide.offsetLeft - paddingLeft));
	}

	function nearestPeopleSlideIndex(track: HTMLUListElement): number {
		const slides = Array.from(track.children).filter(
			(el): el is HTMLElement => el instanceof HTMLElement
		);
		if (slides.length === 0) return 0;

		let bestIndex = 0;
		let bestDist = Number.POSITIVE_INFINITY;
		for (let i = 0; i < slides.length; i++) {
			const dist = Math.abs(getSlideTargetLeft(track, slides[i]) - track.scrollLeft);
			if (dist < bestDist) {
				bestDist = dist;
				bestIndex = i;
			}
		}
		return bestIndex;
	}

	function scrollPeopleTo(index: number) {
		const track = peopleTrackEl;
		if (!track) return;
		const slide = track.children.item(index);
		if (!(slide instanceof HTMLElement)) return;

		pendingPeopleTarget = index;
		activePeopleSlide = index;
		const reducedMotion =
			typeof window !== 'undefined' &&
			window.matchMedia('(prefers-reduced-motion: reduce)').matches;
		track.scrollTo({
			left: getSlideTargetLeft(track, slide),
			behavior: reducedMotion ? 'auto' : 'smooth'
		});
	}

	$effect(() => {
		const track = peopleTrackEl;
		if (!track || typeof window === 'undefined') return;

		const supportsScrollEnd = 'onscrollend' in window;
		let rafId: number | null = null;
		let settleTimer: number | null = null;

		const handleSettle = () => {
			const settled =
				pendingPeopleTarget !== null ? pendingPeopleTarget : nearestPeopleSlideIndex(track);
			pendingPeopleTarget = null;
			if (activePeopleSlide !== settled) {
				activePeopleSlide = settled;
			}
			if (settled !== lastSettledPeopleSlide) {
				lastSettledPeopleSlide = settled;
				peopleStatusText = `Escena ${settled + 1} de ${PEOPLE_SCENES.length}`;
			}
		};

		const handleScroll = () => {
			if (!supportsScrollEnd) {
				if (settleTimer !== null) window.clearTimeout(settleTimer);
				settleTimer = window.setTimeout(handleSettle, 140);
			}
			if (pendingPeopleTarget !== null || rafId !== null) return;
			rafId = window.requestAnimationFrame(() => {
				rafId = null;
				const nearest = nearestPeopleSlideIndex(track);
				if (activePeopleSlide !== nearest) {
					activePeopleSlide = nearest;
				}
			});
		};

		track.addEventListener('scroll', handleScroll, { passive: true });
		if (supportsScrollEnd) {
			track.addEventListener('scrollend', handleSettle);
		}

		return () => {
			track.removeEventListener('scroll', handleScroll);
			if (supportsScrollEnd) {
				track.removeEventListener('scrollend', handleSettle);
			}
			if (rafId !== null) window.cancelAnimationFrame(rafId);
			if (settleTimer !== null) window.clearTimeout(settleTimer);
		};
	});
</script>

<svelte:head>
	<title>Okeo — Publica. Atrae clientes. Da seguimiento.</title>
	<meta
		name="description"
		content="Okeo conecta contenido, anuncios y clientes en un solo lugar, con un asistente de IA que conoce tu negocio."
	/>
	<meta property="og:type" content="website" />
	<meta property="og:site_name" content="Okeo" />
	<meta property="og:title" content="Okeo — Publica. Atrae clientes. Da seguimiento." />
	<meta
		property="og:description"
		content="Okeo conecta contenido, anuncios y clientes en un solo lugar, con un asistente de IA que conoce tu negocio."
	/>
	<meta property="og:image" content="https://okeo.ai/android-chrome-512x512.png" />
	<meta name="twitter:card" content="summary" />
</svelte:head>

<div class="okeo-landing">
	<!-- 1. Navigation -->
	<header class="okeo-header">
		<div class="okeo-container okeo-header-inner">
			<a href="/" class="okeo-logo-link">
				<img
					src="/landing/logos/okeo-wordmark-violet.svg"
					alt="Okeo"
					width="130"
					height="42"
					class="okeo-logo-wordmark"
				/>
			</a>

			<nav aria-label="Navegación principal" class="okeo-nav">
				{#each NAV_LINKS as item (item.href)}
					<a href={item.href} class="okeo-nav-link">{item.label}</a>
				{/each}
			</nav>

			<a href={urls.signupUrl} class="okeo-cta okeo-cta--header">{CTA_LABEL}</a>
		</div>
	</header>

	<main>
		<!-- 2. Hero -->
		<section class="okeo-hero">
			<div class="okeo-container okeo-hero-grid">
				<div class="okeo-hero-copy">
					<p class="okeo-eyebrow">MARKETING + CRM CON IA</p>

					<h1 class="okeo-hero-title">
						<span class="okeo-hero-title-line">
							Publica.<br />Atrae clientes.
						</span>
						<span class="okeo-hero-accent">Da seguimiento.</span>
					</h1>

					<p class="okeo-hero-body">
						Okeo conecta contenido, anuncios y clientes. Su asistente de IA te ayuda a responder y dar
						seguimiento para convertir el interés en ventas.
					</p>

					<div class="okeo-hero-actions">
						<a href={urls.signupUrl} class="okeo-cta okeo-cta--hero okeo-cta--full-mobile">
							{CTA_LABEL}
						</a>
						<a href="#flujo" class="okeo-hero-anchor">Así funciona ↓</a>
						<img
							src="/landing/illustrations/coral-burst.svg"
							alt=""
							aria-hidden="true"
							width="58"
							height="58"
							class="okeo-hero-burst"
						/>
					</div>

					<p class="okeo-hero-audience">Para creadores, emprendedores y equipos pequeños.</p>
				</div>

				<div class="okeo-hero-media">
					<div class="okeo-hero-backdrop">
						<div class="okeo-hero-float-card" aria-hidden="true">
							<div class="okeo-float-top">
								<span class="okeo-float-avatar">V</span>
								<div>
									<p class="okeo-float-name">Valeria Ruiz</p>
									<p class="okeo-float-msg">¿Me comparten información?</p>
								</div>
							</div>
							<p class="okeo-float-origin">Desde tu anuncio → CRM</p>
						</div>

						<picture>
							<source srcset="/landing/photos/scene-creator.webp" type="image/webp" />
							<img
								src="/landing/photos/scene-creator.png"
								alt="Creador grabando contenido con los personajes de Okeo"
								width="1122"
								height="1402"
								fetchpriority="high"
								class="okeo-hero-photo"
							/>
						</picture>

						<span class="okeo-hero-ai-badge">✦ Con ayuda de IA</span>
					</div>

					<span class="okeo-hero-mobile-chip">Content → Ads → CRM + IA</span>
				</div>
			</div>
		</section>

		<!-- 3. Brand promise -->
		<section class="okeo-band-violet okeo-promise">
			<div class="okeo-container">
				<h2 class="okeo-promise-title">Tu marketing y tus clientes. Conectados.</h2>
				<p class="okeo-promise-subtitle">
					Content → Ads → CRM, con un asistente de IA que conoce tu negocio.
				</p>
			</div>
		</section>

		<!-- 4. Problem -->
		<section class="okeo-problem">
			<div class="okeo-container">
				<p class="okeo-eyebrow">NO TE FALTA DEDICACIÓN. TE FALTA CONEXIÓN.</p>
				<h2 class="okeo-problem-title">
					Tu negocio no debería depender<br />de lo que alcances a recordar.
				</h2>
				<p class="okeo-problem-body">
					Publicas en un lugar, revisas anuncios en otro y buscas mensajes entre varias apps. Así cuesta
					saber quién necesita una respuesta y qué oportunidad sigue pendiente.
				</p>
			</div>
		</section>

		<!-- 5. Product -->
		<section id="producto" class="okeo-section okeo-product">
			<div class="okeo-container">
				<p class="okeo-eyebrow okeo-eyebrow--lg">DE TU CONTENIDO AL SIGUIENTE CLIENTE</p>
				<h2 class="okeo-section-title">
					Publica, promociona y responde.<br />El contexto sigue contigo.
				</h2>
				<p class="okeo-product-subtitle">
					Organiza tu marketing y las relaciones con tus clientes en un solo lugar.
				</p>

				<ul class="okeo-product-chips" aria-label="Flujo conectado">
					{#each PRODUCT_FLOW_CHIPS as chip, i (chip.label)}
						{#if i > 0 && i < 3}
							<li aria-hidden="true" class="okeo-chip-arrow">→</li>
						{/if}
						<li>
							<span class="okeo-chip okeo-chip--{chip.variant}">{chip.label}</span>
						</li>
					{/each}
				</ul>
			</div>

			<div class="okeo-product-stage">
				<img
					src="/landing/illustrations/product-crm-desktop@2x.png"
					alt="Vista ilustrativa del espacio de trabajo en Okeo mostrando Inbox, Pipeline, Contactos, Content, Ads y una conversación de Valeria Ruiz llegada desde un anuncio"
					width="2578"
					height="1280"
					loading="lazy"
					class="okeo-product-img-desktop"
				/>
				<img
					src="/landing/illustrations/product-crm-mobile@2x.png"
					alt="Vista móvil ilustrativa de la conversación de Valeria Ruiz en Okeo conectada desde un anuncio"
					width="684"
					height="948"
					loading="lazy"
					class="okeo-product-img-mobile"
				/>
			</div>

			<div class="okeo-container">
				<p class="okeo-product-caption">
					Ejemplo: Valeria llega desde un anuncio. La conversación y su oportunidad mantienen ese origen.
				</p>
			</div>
		</section>

		<!-- 6. People -->
		<section class="okeo-people">
			<div class="okeo-container">
				<p class="okeo-eyebrow okeo-eyebrow--lg">HECHO PARA TU MANERA DE TRABAJAR</p>
				<h2 id="people-section-title" class="okeo-people-title">
					Más espacio para<br />lo que haces mejor.
				</h2>

				<div
					class="okeo-people-carousel"
					role="region"
					aria-roledescription="carousel"
					aria-labelledby="people-section-title"
				>
					<ul bind:this={peopleTrackEl} class="okeo-people-grid">
						{#each PEOPLE_SCENES as scene, idx (scene.id)}
							<li
								role="group"
								aria-roledescription="slide"
								aria-label="{idx + 1} de {PEOPLE_SCENES.length}"
							>
								<figure class="okeo-people-figure">
									<picture>
										<source srcset={scene.webp} type="image/webp" />
										<img
											src={scene.png}
											alt={scene.alt}
											width={scene.width}
											height={scene.height}
											loading="lazy"
											class="okeo-people-photo"
											style="--pos-desktop: {scene.objectPositionDesktop}; --pos-mobile: {scene.objectPositionMobile}; --aspect-desktop: {scene.aspectDesktop}; --aspect-mobile: {scene.aspectMobile};"
										/>
									</picture>
									<figcaption class="okeo-people-caption">{scene.caption}</figcaption>
								</figure>
							</li>
						{/each}
					</ul>

					<p class="okeo-sr-only" role="status" aria-live="polite">{peopleStatusText}</p>

					<nav class="okeo-people-markers" aria-label="Elegir escena">
						{#each PEOPLE_SCENES as scene, idx (scene.id)}
							<button
								type="button"
								class="okeo-people-marker"
								aria-label="Ir a la escena {idx + 1}: {scene.caption}"
								aria-current={activePeopleSlide === idx ? 'true' : undefined}
								onclick={() => scrollPeopleTo(idx)}
							>
								<span class="okeo-people-marker-dot" aria-hidden="true"></span>
							</button>
						{/each}
					</nav>
				</div>
			</div>
		</section>

		<!-- 7. Connected workflow -->
		<section id="flujo" class="okeo-section okeo-band-violet okeo-workflow">
			<div class="okeo-container">
				<p class="okeo-eyebrow okeo-eyebrow--lg okeo-eyebrow--light">
					CADA PARTE AYUDA A LA SIGUIENTE
				</p>
				<h2 class="okeo-workflow-title">
					Content → Ads → CRM.<br />Todo sigue conectado.
				</h2>
				<p class="okeo-workflow-subtitle">
					Una publicación despierta interés. Un anuncio lo amplía. Una conversación se convierte en
					oportunidad.
				</p>

				<ul class="okeo-workflow-grid">
					{#each WORKFLOW_PILLARS as pillar (pillar.id)}
						<li class="okeo-workflow-item">
							<div class="okeo-workflow-item-text">
								<h3 class="okeo-workflow-item-title">{pillar.title}</h3>
								<p class="okeo-workflow-item-desc">{pillar.description}</p>
							</div>
							<picture>
								<source srcset={pillar.characterWebp} type="image/webp" />
								<img
									src={pillar.characterPng}
									alt=""
									aria-hidden="true"
									width={pillar.characterWidth}
									height={pillar.characterHeight}
									loading="lazy"
									class="okeo-workflow-char"
								/>
							</picture>
						</li>
					{/each}
				</ul>

				<div class="okeo-workflow-footer">
					<a href={urls.signupUrl} class="okeo-cta okeo-cta--band okeo-cta--full-mobile">
						{CTA_LABEL}
					</a>
					<p class="okeo-workflow-note">
						Cada oportunidad conserva el post, el anuncio y la conversación de origen.
					</p>
				</div>
			</div>
		</section>

		<!-- 8. Assistant -->
		<section id="asistente" class="okeo-section okeo-assistant">
			<div class="okeo-container">
				<div class="okeo-assistant-top">
					<div class="okeo-assistant-copy">
						<p class="okeo-eyebrow okeo-eyebrow--lg">TU ASISTENTE DE IA, CON CONTEXTO.</p>
						<h2 class="okeo-assistant-title">
							Tu asistente.<br />Tu forma de trabajar.
						</h2>
						<p class="okeo-assistant-body">
							Dale tu sitio y documentos del negocio. La IA usa esa información para responder preguntas
							y ayudarte a dar seguimiento.
						</p>
					</div>

					<div class="okeo-assistant-stage">
						<picture>
							<source srcset="/landing/characters/kindred-hello@2x.webp" type="image/webp" />
							<img
								src="/landing/characters/kindred-hello@2x.png"
								alt=""
								aria-hidden="true"
								width="550"
								height="558"
								loading="lazy"
								class="okeo-assistant-char"
							/>
						</picture>

						<div class="okeo-assistant-strip-mobile">
							<p class="okeo-assistant-strip-label">✦ Respuestas con contexto</p>
						</div>

						<div class="okeo-assistant-draft-desktop">
							<span class="okeo-draft-pill">✦ Respuesta con contexto</span>
							<p class="okeo-draft-quote">
								¡Hola, Valeria! Nuestro servicio incluye estrategia e identidad. ¿Qué negocio quieres
								renovar?
							</p>
							<p class="okeo-draft-caption">Ejemplo de respuesta</p>
						</div>
					</div>

					<p class="okeo-assistant-delegate">Tú eliges cuánto delegar.</p>
				</div>

				<ul class="okeo-modes-grid">
					{#each AI_MODES as mode (mode.id)}
						<li class="okeo-mode-item">
							<h3 class="okeo-mode-title">{mode.title}</h3>
							<p class="okeo-mode-desc">{mode.description}</p>
						</li>
					{/each}
				</ul>

				<div class="okeo-assistant-footer">
					<a href={urls.signupUrl} class="okeo-cta okeo-cta--band okeo-cta--full-mobile">
						{CTA_LABEL}
					</a>
					<p class="okeo-assistant-note">Tu voz y tu control, en cada conversación.</p>
				</div>
			</div>
		</section>

		<!-- 9. Start -->
		<section class="okeo-start">
			<div class="okeo-container">
				<p class="okeo-eyebrow">TU PRÓXIMO PASO ES SIMPLE</p>
				<h2 class="okeo-start-title">Empieza a conectar tu negocio.</h2>

				<ol class="okeo-start-list">
					{#each START_STEPS as item (item.step)}
						<li class="okeo-start-item">
							<span class="okeo-step-badge" aria-hidden="true">{item.step}</span>
							<div>
								<h3 class="okeo-step-title">{item.title}</h3>
								<p class="okeo-step-desc">{item.description}</p>
							</div>
						</li>
					{/each}
				</ol>

				<div class="okeo-start-cta-wrap">
					<a href={urls.signupUrl} class="okeo-cta okeo-cta--band okeo-cta--full-mobile">
						{CTA_LABEL}
					</a>
				</div>
			</div>
		</section>

		<!-- 10. Questions -->
		<section id="preguntas" class="okeo-section okeo-questions">
			<div class="okeo-container okeo-questions-grid">
				<div>
					<p class="okeo-eyebrow">ANTES DE CREAR TU CUENTA</p>
					<h2 class="okeo-questions-title">
						Sigamos<br />con lo claro.
					</h2>
					<picture>
						<source srcset="/landing/characters/pebble.webp" type="image/webp" />
						<img
							src="/landing/characters/pebble.png"
							alt=""
							aria-hidden="true"
							width="1128"
							height="1100"
							loading="lazy"
							class="okeo-questions-char"
						/>
					</picture>
				</div>

				<dl class="okeo-faq-list">
					{#each FAQ_ITEMS as faq (faq.question)}
						<div class="okeo-faq-item">
							<dt class="okeo-faq-question">{faq.question}</dt>
							<dd class="okeo-faq-answer">{faq.answer}</dd>
						</div>
					{/each}
				</dl>
			</div>
		</section>

		<!-- 11. Final CTA -->
		<section class="okeo-band-violet okeo-final-cta">
			<div class="okeo-container okeo-final-grid">
				<div>
					<h2 class="okeo-final-title">
						Tu marketing. Tus clientes.<br />Con ayuda de IA.
					</h2>
					<div class="okeo-final-actions">
						<a href={urls.signupUrl} class="okeo-cta okeo-cta--final okeo-cta--full-mobile">
							{CTA_LABEL}
						</a>
					</div>
					<p class="okeo-final-sub">Crea tu cuenta y empieza a organizar tu negocio en Okeo.</p>
				</div>

				<div class="okeo-final-art" aria-hidden="true">
					<picture>
						<source srcset="/landing/characters/kindred-celebrate@2x.webp" type="image/webp" />
						<img
							src="/landing/characters/kindred-celebrate@2x.png"
							alt=""
							width="470"
							height="476"
							loading="lazy"
							class="okeo-final-char"
						/>
					</picture>
					<img
						src="/landing/illustrations/coral-burst.svg"
						alt=""
						width="58"
						height="58"
						loading="lazy"
						class="okeo-final-burst"
					/>
				</div>
			</div>
		</section>
	</main>

	<!-- 12. Footer -->
	<footer class="okeo-footer">
		<div class="okeo-container okeo-footer-grid">
			<div>
				<a href="/" class="okeo-logo-link">
					<img
						src="/landing/logos/okeo-wordmark-violet.svg"
						alt="Okeo"
						width="147"
						height="48"
						loading="lazy"
						class="okeo-footer-logo"
					/>
				</a>
				<p class="okeo-footer-tagline">Crear. Conectar. Seguir.</p>
			</div>

			<div class="okeo-footer-right">
				<p class="okeo-footer-descriptor">Marketing + CRM, con ayuda de IA.</p>
				<p class="okeo-footer-sub">Okeo · Hecho para lo que viene.</p>
				<nav aria-label="Enlaces legales y acceso" class="okeo-footer-links">
					<a href={urls.signinUrl} class="okeo-footer-link">Iniciar sesión</a>
					<a href={urls.termsUrl} class="okeo-footer-link">Términos</a>
					<a href={urls.privacyUrl} class="okeo-footer-link">Privacidad</a>
				</nav>
			</div>
		</div>
	</footer>
</div>
