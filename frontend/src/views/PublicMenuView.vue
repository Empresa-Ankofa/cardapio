<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { MapPin, Phone, Utensils } from '@lucide/vue'
import { useRoute } from 'vue-router'
import { api } from '../services/api'
import type { MenuCategory, MenuItem } from '../types'
interface PublicMenu { name: string; company_name: string; slug: string; description?: string; logo_url?: string; cover_url?: string; video_url?: string; phone?: string; address?: string; currency?: string; categories: MenuCategory[]; items: (MenuItem & { category_name?: string })[] }
const route = useRoute()
const menu = ref<PublicMenu | null>(null)
const loading = ref(true)
const error = ref('')
const selected = ref<number | null>(null)
const visibleItems = computed(() => menu.value?.items.filter(item => selected.value === null || menu.value?.categories.find(category => category.id === selected.value)?.name === item.category_name) ?? [])
function money(value: string | number) { return new Intl.NumberFormat('pt-AO', { style: 'currency', currency: menu.value?.currency ?? 'AOA', maximumFractionDigits: 2 }).format(Number(value)) }
onMounted(async () => {
  try { menu.value = await api<PublicMenu>(`/public/menus/${encodeURIComponent(String(route.params.slug))}`) }
  catch (e) { error.value = (e as Error).message }
  finally { loading.value = false }
})
</script>
<template>
  <main v-if="loading" class="public-loading">A preparar a mesa…</main>
  <main v-else-if="error || !menu" class="public-error"><div class="public-brand"><Utensils :size="19" /> Cardápio</div><span class="kicker">NÃO ENCONTRADO</span><h1>Este menu não está disponível.</h1><p>Confirma o endereço ou pede um novo QR Code ao restaurante.</p></main>
  <main v-else class="public-menu-page">
    <header class="public-cover" :style="menu.cover_url ? { backgroundImage: `linear-gradient(0deg, rgba(13,33,22,.78), rgba(13,33,22,.08)), url('${menu.cover_url}')` } : undefined"><div class="public-topline"><a href="#menu-list" class="public-brand"><Utensils :size="17" /> {{ menu.company_name }}</a><span class="open-badge"><i></i> Cardápio digital</span></div><div class="public-intro"><img v-if="menu.logo_url" class="restaurant-logo" :src="menu.logo_url" :alt="`Logótipo ${menu.company_name}`" /><span v-else class="restaurant-logo logo-fallback"><Utensils :size="24" /></span><span class="kicker">DA NOSSA COZINHA</span><h1>{{ menu.company_name }}</h1><p class="public-menu-name">{{ menu.name }}</p><p v-if="menu.description">{{ menu.description }}</p><div class="public-contact"><span v-if="menu.address"><MapPin :size="15" /> {{ menu.address }}</span><a v-if="menu.phone" :href="`tel:${menu.phone}`"><Phone :size="15" /> {{ menu.phone }}</a></div></div></header>
    <section v-if="menu.video_url" class="public-video-section"><video class="public-menu-video" :src="menu.video_url" :poster="menu.cover_url" controls playsinline preload="none" aria-label="Vídeo de apresentação do restaurante">O teu navegador não suporta a reprodução deste vídeo.</video></section>
    <nav v-if="menu.categories.length" class="category-nav"><button :class="{ selected: selected === null }" @click="selected = null">Tudo</button><button v-for="category in menu.categories" :key="category.id" :class="{ selected: selected === category.id }" @click="selected = category.id">{{ category.name }}</button></nav>
    <section id="menu-list" class="public-content"><div v-if="!visibleItems.length" class="public-empty"><h2>A preparar novos sabores.</h2><p>Volta em breve para descobrir o cardápio.</p></div><template v-else><div v-for="category in menu.categories.filter(item => selected === null || item.id === selected)" :key="category.id" class="public-category"><span class="kicker">DA NOSSA COZINHA</span><h2>{{ category.name }}</h2><p v-if="category.description" class="category-description">{{ category.description }}</p><div class="public-items"><article v-for="item in visibleItems.filter(product => product.category_name === category.name)" :key="item.id" class="public-item" :class="{ unavailable: !item.is_available }"><img v-if="item.image_url" :src="item.image_url" :alt="item.name" loading="lazy" /><span v-else class="public-item-placeholder"><Utensils :size="18" /></span><div class="public-item-info"><div class="public-item-title"><h3>{{ item.name }}</h3><strong>{{ money(item.price) }}</strong></div><p v-if="item.description">{{ item.description }}</p><small v-if="!item.is_available" class="unavailable-label">Indisponível neste momento</small></div></article></div></div><div v-if="(selected === null) && visibleItems.some(item => !item.category_name)" class="public-category"><span class="kicker">DA NOSSA COZINHA</span><h2>Outros favoritos</h2><div class="public-items"><article v-for="item in visibleItems.filter(product => !product.category_name)" :key="item.id" class="public-item"><img v-if="item.image_url" :src="item.image_url" :alt="item.name" loading="lazy" /><span v-else class="public-item-placeholder"><Utensils :size="18" /></span><div class="public-item-info"><div class="public-item-title"><h3>{{ item.name }}</h3><strong>{{ money(item.price) }}</strong></div><p v-if="item.description">{{ item.description }}</p><small v-if="!item.is_available" class="unavailable-label">Indisponível neste momento</small></div></article></div></div></template></section>
    <footer class="public-footer"><span>{{ menu.company_name }} · {{ menu.name }}</span><span class="public-footer-tagline">FEITO PARA PARTILHAR</span><span>© 2026 <a href="https://ankofa.com" target="_blank" rel="noopener noreferrer">Ankofa</a></span></footer>
  </main>
</template>
