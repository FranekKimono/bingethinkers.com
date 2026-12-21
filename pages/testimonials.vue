<template>
  <div class="testimonials-page">
    <header
      class="testimonials-page__header content-page"
      data-edit-section="intro"
    >
      <h1 class="section-title">{{ settings?.title }}</h1>
      <p>{{ settings?.intro }}</p>
    </header>

    <section class="section testimonials-splash" data-edit-section="splash">
      <div class="container">
        <div
          class="testimonials-splash__image splash-wide skeleton-image"
          :class="{ 'is-loaded': djSplashLoaded }"
        >
          <NuxtImg
            :ref="setDjSplashRef"
            :src="safeImage(settings.splashImage)"
            :alt="settings.splashAlt"
            width="2657"
            height="735"
            sizes="sm:100vw xl:1400px"
            format="webp"
            loading="lazy"
            @load="djSplashLoaded = true"
          />
        </div>
      </div>
    </section>

    <section class="section testimonials-logos" data-edit-section="clients">
      <div class="container">
        <h2 class="clients-title">{{ settings?.clientsTitle }}</h2>
        <div class="logo-grid">
          <div
            v-for="client in clientLogos"
            :key="client.src"
            class="logo-card skeleton-image"
            :class="{ 'is-loaded': logoLoaded[client.src] }"
            :aria-label="`${client.name} logo`"
          >
            <NuxtImg
              :ref="(el) => setLogoRef(el, client.src)"
              :src="safeImage(client.src)"
              :alt="`${client.name} logo`"
              width="160"
              height="160"
              sizes="(max-width: 640px) 33vw, 140px"
              loading="lazy"
              @load="logoLoaded[client.src] = true"
            />
          </div>
        </div>
      </div>
    </section>

    <section class="section testimonials-quotes" data-edit-section="quotes">
      <div class="container">
        <h2 class="section-title">{{ settings?.quotesTitle }}</h2>
        <div class="testimonial-feed">
          <template v-for="item in feed" :key="item.key">
            <blockquote
              v-if="item.type === 'testimonial'"
              class="testimonial-card"
            >
              <p class="testimonial-card__quote">"{{ item.data.quote }}"</p>
              <footer class="testimonial-card__author">
                <span class="testimonial-card__name">{{ item.data.name }}</span>
                <span class="testimonial-card__role">{{ item.data.role }}</span>
              </footer>
            </blockquote>

            <div v-else-if="item.type === 'gallery-row'" class="gallery-row">
              <a
                v-for="img in item.data"
                :key="img"
                :href="safeImage(settings.gallery[img - 1].src)"
                target="_blank"
                rel="noopener noreferrer"
                class="gallery-photo skeleton-image"
                :class="{ 'is-loaded': loaded[img] }"
                :aria-label="`Gallery photo ${img}`"
              >
                <NuxtImg
                  :ref="(el) => setImageRef(el, img)"
                  :src="safeImage(settings.gallery[img - 1].src)"
                  :alt="settings.gallery[img - 1].alt"
                  width="480"
                  height="480"
                  sizes="(max-width: 640px) 45vw, 360px"
                  loading="lazy"
                  @load="loaded[img] = true"
                />
              </a>
            </div>
          </template>
        </div>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
interface Testimonial {
  id: number;
  quote: string;
  name: string;
  role: string;
}

import { safeImage } from "~/utils/page-content";
const settings = usePageContent("testimonials", { image: "splashImage" });
const clientLogos = computed(() => settings.value.clients);

const testimonials = computed<Testimonial[]>(() =>
  (settings.value?.testimonials || []).map(
    (testimonial: Omit<Testimonial, "id">, index: number) => ({
      ...testimonial,
      id: index + 1,
    }),
  ),
);

const galleryImages = computed(() =>
  Array.from({ length: settings.value?.gallery?.length || 0 }, (_, i) => i + 1),
);

type FeedItem =
  | { type: "testimonial"; key: string; data: Testimonial }
  | { type: "gallery-row"; key: string; data: number[] };

function pushGalleryRow(
  items: FeedItem[],
  startIdx: number,
  images: number[],
): number {
  const pair: number[] = [];
  let idx = startIdx;
  if (idx < images.length) pair.push(images[idx++]);
  if (idx < images.length) pair.push(images[idx++]);
  if (pair.length) {
    items.push({
      type: "gallery-row",
      key: `gr-${pair.join("-")}`,
      data: pair,
    });
  }
  return idx;
}

const feed = computed<FeedItem[]>(() => {
  const items: FeedItem[] = [];
  const images = galleryImages.value;
  let galleryIdx = 0;

  for (let i = 0; i < testimonials.value.length; i += 2) {
    items.push({
      type: "testimonial",
      key: `t-${testimonials.value[i].id}`,
      data: testimonials.value[i],
    });
    if (i + 1 < testimonials.value.length) {
      items.push({
        type: "testimonial",
        key: `t-${testimonials.value[i + 1].id}`,
        data: testimonials.value[i + 1],
      });
    }
    galleryIdx = pushGalleryRow(items, galleryIdx, images);
  }

  while (galleryIdx < images.length) {
    galleryIdx = pushGalleryRow(items, galleryIdx, images);
  }

  return items;
});

const loaded = reactive<Record<number, boolean>>({});
const logoLoaded = reactive<Record<string, boolean>>({});
const djSplashLoaded = ref(false);

function markImageLoadedIfCached(
  el: Element | ComponentPublicInstance | null,
  onLoaded: () => void,
) {
  nextTick(() => {
    const img =
      el instanceof HTMLImageElement
        ? el
        : ((el as ComponentPublicInstance | null)?.$el as
            HTMLImageElement | undefined);
    if (img?.complete && img.naturalWidth) onLoaded();
  });
}

function setImageRef(el: Element | ComponentPublicInstance | null, i: number) {
  markImageLoadedIfCached(el, () => {
    loaded[i] = true;
  });
}

function setLogoRef(el: Element | ComponentPublicInstance | null, src: string) {
  markImageLoadedIfCached(el, () => {
    logoLoaded[src] = true;
  });
}

function setDjSplashRef(el: Element | ComponentPublicInstance | null) {
  markImageLoadedIfCached(el, () => {
    djSplashLoaded.value = true;
  });
}
</script>

<style scoped>
.testimonials-page__header {
  padding-bottom: 0;
  text-align: center;
  max-width: 640px;
}

.testimonials-page__header h1.section-title {
  font-size: var(--text-display);
  line-height: 1.1;
  margin-bottom: 1.5rem;
}

.section-title {
  margin-bottom: 2rem;
}

.testimonials-splash {
  padding-top: 2rem;
  padding-bottom: 0;
}

.testimonials-splash__image {
  aspect-ratio: 2657 / 735;
  border: 1px solid var(--color-border);
  border-radius: var(--radius);
}

.testimonials-splash__image :deep(img) {
  width: 100%;
  height: 100%;
  object-fit: cover;
  border-radius: var(--radius);
}

.clients-title {
  text-align: center;
  font-size: var(--text-subsection);
  font-weight: 700;
  line-height: 1.2;
  margin-bottom: 2rem;
}

.testimonials-quotes {
  background: linear-gradient(
    180deg,
    var(--color-bg-deep) 0%,
    var(--color-surface-raised) 35%,
    var(--color-border) 50%,
    var(--color-surface-raised) 65%,
    var(--color-bg-deep) 100%
  );
  border-top: 1px solid var(--color-border);
  border-bottom: 1px solid var(--color-border);
}

.logo-grid {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  gap: 0.25rem;
  max-width: 980px;
  margin: 0 auto;
}

.logo-card {
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm, 4px);
  padding: 0.35rem;
  display: flex;
  align-items: center;
  justify-content: center;
  aspect-ratio: 1 / 1;
}

.logo-card :deep(img) {
  width: 100%;
  height: 100%;
  object-fit: contain;
}

.logo-card.is-loaded :deep(img) {
  opacity: 0.85;
}

.testimonial-feed {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 1.5rem;
}

.testimonial-card {
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius);
  padding: 1.75rem;
  margin: 0;
}

.testimonial-card__quote {
  color: var(--color-text);
  font-size: var(--text-lead);
  line-height: 1.6;
  margin-bottom: 1.25rem;
  font-style: italic;
}

.testimonial-card__author {
  display: flex;
  flex-direction: column;
  gap: 0.15rem;
}

.testimonial-card__name {
  font-weight: 600;
  font-size: var(--text-base);
}

.testimonial-card__role {
  color: var(--color-muted);
  font-size: var(--text-sm);
}

.gallery-row {
  grid-column: 1 / -1;
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 1.5rem;
  width: 100%;
}

.gallery-photo {
  width: 100%;
  aspect-ratio: 1;
  border-radius: var(--radius);
}

.gallery-photo img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

@media (max-width: 640px) {
  .logo-grid {
    grid-template-columns: repeat(3, 1fr);
    gap: 0.15rem;
    max-width: none;
  }

  .logo-card {
    padding: 0.2rem;
  }

  .testimonial-feed {
    grid-template-columns: 1fr;
  }

  .gallery-row {
    gap: 1rem;
  }
}
</style>
