<template>
  <header class="navbar">
    <NuxtLink to="/" class="logo">
      <img src="/bt-logo-about.png" alt="Binge Thinkers" width="192" height="192" />
    </NuxtLink>

    <div
      v-if="featuredEvent"
      class="nav-tonight"
      @mouseenter="stopFeaturedEventRotation"
      @mouseleave="startFeaturedEventRotation"
      @focusin="stopFeaturedEventRotation"
      @focusout="handleFeaturedEventFocusOut"
    >
      <a href="#calendar" class="nav-tonight__calendar" @click.prevent="goToCalendar">
        <span class="nav-tonight__label">{{ featuredEventLabel }}</span>
        <span class="nav-tonight__show">{{ featuredEvent.event.title }}</span>
        <template v-if="featuredEventDateLabel">
          <span class="nav-tonight__sep" aria-hidden="true">·</span>
          <span class="nav-tonight__date">{{ featuredEventDateLabel }}</span>
        </template>
        <template v-if="featuredEventTimeLabel">
          <span class="nav-tonight__sep" aria-hidden="true">·</span>
          <span class="nav-tonight__time">{{ featuredEventTimeLabel }}</span>
        </template>
      </a>
      <template v-if="featuredEvent.event.venue">
        <span class="nav-tonight__sep" aria-hidden="true">·</span>
        <VenueLink
          :name="featuredEvent.event.venue"
          :location="featuredEvent.event.location"
          link-class="nav-tonight__venue"
        />
      </template>
    </div>

    <div class="nav-right">
      <nav class="nav-links" aria-label="Main navigation">
        <NuxtLink to="/">Home</NuxtLink>
        <a
          v-if="route.path === '/'"
          href="#calendar"
          @click.prevent="scrollToCalendar"
        >Calendar</a>
        <NuxtLink v-else to="/#calendar">Calendar</NuxtLink>
        <NuxtLink to="/testimonials">Testimonials</NuxtLink>
        <NuxtLink to="/our-story">Our Story</NuxtLink>
        <NuxtLink to="/faq" v-if="showFaq">FAQ</NuxtLink>
        <NuxtLink to="/contact" class="nav-book">Book</NuxtLink>
      </nav>
      <button
        type="button"
        class="nav-menu-toggle"
        :aria-expanded="menuOpen"
        aria-controls="mobile-nav-menu"
        :aria-label="menuOpen ? 'Close navigation menu' : 'Open navigation menu'"
        @click="menuOpen = !menuOpen"
      >
        <span aria-hidden="true">{{ menuOpen ? '✕' : '☰' }}</span>
      </button>
    </div>

    <nav
      v-if="menuOpen"
      id="mobile-nav-menu"
      class="nav-mobile-drawer"
      aria-label="Mobile navigation"
    >
      <NuxtLink to="/" @click="menuOpen = false">Home</NuxtLink>
      <a
        v-if="route.path === '/'"
        href="#calendar"
        @click.prevent="menuOpen = false; scrollToCalendar()"
      >Calendar</a>
      <NuxtLink v-else to="/#calendar" @click="menuOpen = false">Calendar</NuxtLink>
      <NuxtLink to="/testimonials" @click="menuOpen = false">Testimonials</NuxtLink>
      <NuxtLink to="/our-story" @click="menuOpen = false">Our Story</NuxtLink>
      <NuxtLink to="/faq" v-if="showFaq" @click="menuOpen = false">FAQ</NuxtLink>
      <NuxtLink to="/contact" class="nav-book" @click="menuOpen = false">Book</NuxtLink>
    </nav>
  </header>
</template>

<script setup lang="ts">
import { formatDateKey, getUpcomingEvents } from '~/utils/events'

const route = useRoute()
const router = useRouter()

const { showFaq } = defineProps<{
  showFaq?: boolean
}>()

const FEATURED_EVENT_LIMIT = 8
const FEATURED_EVENT_INTERVAL_MS = 6000

const { date: now, refresh: refreshNow } = useWinnipegDate()
const menuOpen = ref(false)
const upcomingEvents = ref<ReturnType<typeof getUpcomingEvents>>([])

watch(() => route.fullPath, () => {
  menuOpen.value = false
})

function handleEscape(event: KeyboardEvent) {
  if (event.key === 'Escape' && menuOpen.value) {
    menuOpen.value = false
  }
}
const featuredEventIndex = ref(0)
let featuredEventTimer: number | undefined

const featuredEvent = computed(() => upcomingEvents.value[featuredEventIndex.value] ?? null)

const featuredEventIsToday = computed(() => (
  featuredEvent.value ? formatDateKey(featuredEvent.value.date) === formatDateKey(now.value) : false
))

const firstEventDateKey = computed(() => (
  upcomingEvents.value[0] ? formatDateKey(upcomingEvents.value[0].date) : ''
))

const featuredEventIsNextDate = computed(() => (
  featuredEvent.value ? formatDateKey(featuredEvent.value.date) === firstEventDateKey.value : false
))

const featuredEventLabel = computed(() => {
  if (featuredEventIsToday.value) return 'Tonight:'
  if (featuredEventIsNextDate.value) return 'Next:'
  return 'Upcoming:'
})

const featuredEventDateLabel = computed(() => {
  if (!featuredEvent.value || featuredEventIsToday.value) return ''

  return featuredEvent.value.date.toLocaleDateString('en-CA', {
    month: 'short',
    day: 'numeric',
  })
})

const featuredEventTimeLabel = computed(() => (
  featuredEvent.value?.event.time.replace(':00 ', ' ') ?? ''
))

onMounted(() => {
  refreshNow()
  upcomingEvents.value = getUpcomingEvents(now.value, FEATURED_EVENT_LIMIT)
  startFeaturedEventRotation()
  window.addEventListener('keydown', handleEscape)
})

onBeforeUnmount(() => {
  stopFeaturedEventRotation()
  window.removeEventListener('keydown', handleEscape)
})

function scrollToCalendar() {
  document.getElementById('calendar')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  history.replaceState(null, '', '#calendar')
}

function goToCalendar() {
  if (route.path === '/') {
    scrollToCalendar()
    return
  }
  router.push('/#calendar')
}

function startFeaturedEventRotation() {
  if (featuredEventTimer) return
  if (upcomingEvents.value.length <= 1) return
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return

  featuredEventTimer = window.setInterval(() => {
    featuredEventIndex.value = (featuredEventIndex.value + 1) % upcomingEvents.value.length
  }, FEATURED_EVENT_INTERVAL_MS)
}

function stopFeaturedEventRotation() {
  if (!featuredEventTimer) return

  window.clearInterval(featuredEventTimer)
  featuredEventTimer = undefined
}

function handleFeaturedEventFocusOut(event: FocusEvent) {
  const currentTarget = event.currentTarget as HTMLElement | null
  const nextTarget = event.relatedTarget as Node | null
  if (currentTarget?.contains(nextTarget)) return

  startFeaturedEventRotation()
}
</script>

<style scoped>
.logo-text {
  font-size: 1.25rem;
  font-weight: 700;
  color: var(--color-accent);
}
</style>
