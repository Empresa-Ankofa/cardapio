<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { ArrowUpRight, Copy, Download, Edit3, ExternalLink, Plus, QrCode, Trash2, Utensils, X } from '@lucide/vue'
import QRCode from 'qrcode'
import { api, ApiFailure, send, uploadFile } from '../services/api'
import { feedback } from '../services/feedback'
import ConfirmDialog from '../components/ConfirmDialog.vue'
import { session } from '../services/session'
import type { Menu, Subscription } from '../types'

const route = useRoute()
const router = useRouter()
const confirmDialog = ref<InstanceType<typeof ConfirmDialog> | null>(null)
const menus = ref<Menu[]>([])
const subscription = ref<Subscription | null>(null)
const loading = ref(false)
const saving = ref(false)
const error = ref('')
const showForm = ref(false)
const editingId = ref<number | null>(null)
const qrMenu = ref<Menu | null>(null)
const qrData = ref('')
const qrSvgData = ref('')
const slugEdited = ref(false)
const form = ref({ name: '', slug: '', description: '', logo_url: '', cover_url: '', phone: '', address: '' })
const logoFile = ref<File | null>(null)
const coverFile = ref<File | null>(null)
const limitReached = computed(() => subscription.value?.max_menus != null && menus.value.length >= Number(subscription.value.max_menus))
const publicUrl = computed(() => qrMenu.value ? `${import.meta.env.VITE_PUBLIC_APP_URL ?? window.location.origin}/m/${qrMenu.value.slug}` : '')
function slugify(value: string) { return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') }
function newMenu() { editingId.value = null; slugEdited.value = false; logoFile.value = null; coverFile.value = null; form.value = { name: '', slug: '', description: '', logo_url: '', cover_url: '', phone: '', address: '' }; showForm.value = true; error.value = '' }
function editMenu(menu: Menu) { editingId.value = menu.id; slugEdited.value = true; logoFile.value = null; coverFile.value = null; form.value = { name: menu.name, slug: menu.slug, description: menu.description ?? '', logo_url: menu.logo_url ?? '', cover_url: menu.cover_url ?? '', phone: menu.phone ?? '', address: menu.address ?? '' }; showForm.value = true; error.value = '' }
async function load() { loading.value = true; try { [menus.value, subscription.value] = await Promise.all([api<Menu[]>('/menus'), api<Subscription>('/subscription')]) } catch (e) { error.value = (e as Error).message } finally { loading.value = false } }
async function save() {
  saving.value = true; error.value = ''
  try {
    const menuData = { ...form.value, slug: slugify(form.value.slug || form.value.name), logo_url: form.value.logo_url || null, cover_url: form.value.cover_url || null }
    let createdId: number | null = null
    if (editingId.value) await send(`/menus/${editingId.value}`, 'PATCH', menuData)
    else {
      createdId = (await send<{ id: number }>('/menus', 'POST', menuData)).id
      editingId.value = createdId
    }
    const menuId = editingId.value!
    if (logoFile.value) {
      form.value.logo_url = (await uploadFile<{ url: string }>(`/uploads/menus/${menuId}`, logoFile.value)).url
      logoFile.value = null
    }
    if (coverFile.value) {
      form.value.cover_url = (await uploadFile<{ url: string }>(`/uploads/menus/${menuId}`, coverFile.value)).url
      coverFile.value = null
    }
    if (createdId || menuData.logo_url !== form.value.logo_url || menuData.cover_url !== form.value.cover_url) {
      await send(`/menus/${menuId}`, 'PATCH', { logo_url: form.value.logo_url || null, cover_url: form.value.cover_url || null })
    }
    showForm.value = false
    if (createdId) {
      void feedback.success('Menu criado', 'Vamos adicionar os primeiros produtos.')
      await router.push(`/app/menus/${createdId}/items`)
      return
    }
    void feedback.success('Menu atualizado')
    await load()
  } catch (e) { error.value = e instanceof ApiFailure ? e.message : 'Não foi possível guardar o menu.' }
  finally { saving.value = false }
}
function selectImage(event: Event, kind: 'logo' | 'cover') {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  if (kind === 'logo') logoFile.value = file
  else coverFile.value = file
  input.value = ''
}
async function togglePublish(menu: Menu) { try { await send(`/menus/${menu.id}/publish`, 'PATCH', { is_published: !menu.is_published }); void feedback.success(menu.is_published ? 'Menu despublicado' : 'Menu publicado', menu.is_published ? 'Só tu podes ver as alterações.' : 'Já podes gerar o QR Code e partilhá-lo.'); await load() } catch (e) { error.value = (e as Error).message } }
async function removeMenu(menu: Menu) { if (!await confirmDialog.value?.open('Eliminar este menu?', `“${menu.name}” e todos os seus produtos serão eliminados.`, 'Eliminar menu')) return; try { await send(`/menus/${menu.id}`, 'DELETE'); void feedback.success('Menu eliminado'); await load() } catch (e) { error.value = (e as Error).message } }
async function openQr(menu: Menu) {
  qrMenu.value = menu
  const url = `${import.meta.env.VITE_PUBLIC_APP_URL ?? window.location.origin}/m/${menu.slug}`
  const options = { errorCorrectionLevel: 'H' as const, margin: 3, color: { dark: '#173d2b', light: '#ffffff' } }
  const [svg, png] = await Promise.all([
    QRCode.toString(url, { ...options, type: 'svg', width: 720 }),
    QRCode.toDataURL(url, { ...options, width: 1200 }),
  ])
  qrSvgData.value = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
  qrData.value = png
}
function downloadQr() { const link = document.createElement('a'); link.href = qrData.value; link.download = `${qrMenu.value?.slug ?? 'menu'}-qr.png`; link.click() }
function downloadQrSvg() {
  const svg = decodeURIComponent(qrSvgData.value.split(',')[1] ?? '')
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `${qrMenu.value?.slug ?? 'menu'}-qr.svg`
  link.click()
  URL.revokeObjectURL(url)
}
async function copyUrl() { try { await navigator.clipboard.writeText(publicUrl.value); void feedback.success('Link copiado', 'Já podes partilhá-lo.'); } catch { void feedback.error('Não foi possível copiar', 'Seleciona e copia o endereço manualmente.'); } }
function printQr() { window.print() }
onMounted(async () => {
  await load()
  if (route.query.new === '1') newMenu()
  else if (typeof route.query.qr === 'string') {
    const menu = menus.value.find(item => item.id === Number(route.query.qr))
    if (menu) await openQr(menu)
  }
  if (route.query.new || route.query.qr) {
    const query = { ...route.query }
    delete query.new
    delete query.qr
    await router.replace({ query })
  }
})
watch(() => form.value.name, value => { if (!editingId.value && !slugEdited.value) form.value.slug = slugify(value) })
</script>
<template>
  <section class="page-content">
    <ConfirmDialog ref="confirmDialog" />
    <div class="page-title-row"><div><span class="kicker">A SUA COZINHA DIGITAL</span><h1>Os meus menus</h1><p class="muted">Cada menu tem o seu próprio endereço e QR Code.</p></div><button class="button primary" @click="newMenu" :disabled="limitReached"><Plus :size="17" /> Criar menu</button></div>
    <div v-if="limitReached" class="limit-banner"><span class="limit-icon"><Utensils :size="18" /></span><div><b>Atingiste o limite de menus do teu plano.</b><p>Solicita um upgrade para continuar.</p></div><RouterLink to="/app/plans" class="button small dark">Solicitar plano pago <ArrowUpRight :size="15" /></RouterLink></div>
    <p v-if="error" class="form-error" role="alert">{{ error }}</p>
    <div v-if="showForm" class="editor-panel"><div class="panel-heading"><div><span class="kicker">{{ editingId ? 'ATUALIZAR' : 'NOVO CARDÁPIO' }}</span><h2>{{ editingId ? 'Editar menu' : 'Dá nome à tua mesa.' }}</h2></div><button class="icon-button" aria-label="Fechar" @click="showForm = false"><X :size="18" /></button></div>
      <form class="menu-form" @submit.prevent="save">
        <label>Nome do menu<input v-model.trim="form.name" required maxlength="160" placeholder="Menu Principal" /></label>
        <label>Endereço público<div class="slug-input"><span>/m/</span><input v-model.trim="form.slug" required pattern="[a-z0-9]+(-[a-z0-9]+)*" maxlength="160" placeholder="menu-principal" @input="slugEdited = true" /></div></label>
        <label class="wide">Descrição<textarea v-model.trim="form.description" rows="2" maxlength="1500" placeholder="Conta um pouco sobre a tua cozinha…" /></label>
        <label>Logótipo do cardápio<input type="file" accept="image/png,image/jpeg,image/webp" :disabled="saving" @change="selectImage($event, 'logo')" /><small>{{ logoFile?.name || (form.logo_url ? 'Imagem atual mantida se não escolheres outra.' : 'PNG, JPEG ou WebP · até 5 MB') }}</small></label>
        <label>Imagem de capa<input type="file" accept="image/png,image/jpeg,image/webp" :disabled="saving" @change="selectImage($event, 'cover')" /><small>{{ coverFile?.name || (form.cover_url ? 'Imagem atual mantida se não escolheres outra.' : 'PNG, JPEG ou WebP · até 5 MB') }}</small></label>
        <label>Telefone<input v-model.trim="form.phone" maxlength="40" placeholder="+244 …" /></label>
        <label>Morada<input v-model.trim="form.address" maxlength="300" placeholder="Rua, cidade" /></label>
        <div class="form-actions wide"><button class="button primary" :disabled="saving">{{ saving ? 'A guardar menu e imagens…' : editingId ? 'Guardar alterações' : 'Criar menu' }}</button><button type="button" class="button quiet" @click="showForm = false">Cancelar</button></div>
      </form>
    </div>
    <div v-if="loading" class="loading-state">A carregar menus…</div><div v-else-if="!menus.length" class="empty-state"><span class="empty-mark"><Utensils :size="22" /></span><h3>O primeiro menu está à tua espera.</h3><p>Começa com o menu principal e adiciona produtos quando estiveres pronto.</p><button class="button primary" @click="newMenu"><Plus :size="16" /> Criar primeiro menu</button></div>
    <div v-else class="menu-grid"><article v-for="menu in menus" :key="menu.id" class="menu-card"><div class="menu-cover" :style="menu.cover_url ? { backgroundImage: `linear-gradient(0deg, rgba(20,39,27,.35), transparent), url('${menu.cover_url}')` } : undefined"><span class="status-pill" :class="menu.is_published ? 'published' : 'draft'">{{ menu.is_published ? 'Publicado' : 'Rascunho' }}</span><button class="icon-button cover-edit" title="Editar menu" @click="editMenu(menu)"><Edit3 :size="16" /></button></div><div class="menu-card-body"><div class="menu-card-title"><div><h2>{{ menu.name }}</h2><p>{{ menu.product_count ?? 0 }} produtos · <span>/m/{{ menu.slug }}</span></p></div></div><div class="menu-actions"><RouterLink class="button small outline" :to="`/app/menus/${menu.id}/items`"><Utensils :size="15" /> Produtos</RouterLink><button class="button small outline" @click="openQr(menu)"><QrCode :size="15" /> QR Code</button><button class="icon-button danger-hover" title="Eliminar menu" @click="removeMenu(menu)"><Trash2 :size="16" /></button></div><div class="publish-row"><button class="text-link" @click="togglePublish(menu)">{{ menu.is_published ? 'Despublicar' : 'Publicar menu' }}</button><a v-if="menu.is_published" :href="`/m/${menu.slug}`" target="_blank" rel="noreferrer" class="text-link">Abrir menu <ExternalLink :size="14" /></a><span v-else class="muted tiny">Só tu podes ver</span></div></div></article></div>
    <Teleport to="body"><div v-if="qrMenu" class="modal-backdrop"><section class="qr-dialog" role="dialog" aria-modal="true" aria-label="Cartão de mesa com QR Code">
      <button class="button quiet close-modal qr-screen-only" aria-label="Fechar pré-visualização" title="Fechar pré-visualização" @click="qrMenu = null"><X :size="16" /> Fechar</button>
      <div class="printable-qr-card">
        <header class="print-brand"><img v-if="session.user?.company_logo_url" :src="session.user.company_logo_url" :alt="''" /><span v-else class="print-brand-mark">C</span><div><small>UMA EXPERIÊNCIA DE</small><strong>{{ session.user?.company_name || session.user?.name || 'Cardápio' }}</strong></div></header>
        <div class="print-rule"></div>
        <span class="print-card-kicker">CARDÁPIO DIGITAL</span>
        <h2>{{ qrMenu.name }}</h2>
        <p class="print-card-call">Aponte a câmara e descubra os nossos pratos.</p>
        <img class="print-qr-code" :src="qrSvgData" :alt="`QR Code para ${qrMenu.name}`" />
        <span class="print-card-hint">ABRA A CÂMARA DO SEU TELEMÓVEL</span>
        <a class="print-card-url" :href="publicUrl">{{ publicUrl }}</a>
        <footer v-if="qrMenu.phone || qrMenu.address" class="print-card-contact"><span v-if="qrMenu.phone">{{ qrMenu.phone }}</span><span v-if="qrMenu.phone && qrMenu.address"> · </span><span v-if="qrMenu.address">{{ qrMenu.address }}</span></footer>
        <div class="print-card-footer">PREPARADO COM CUIDADO · {{ session.user?.company_name || 'CARDÁPIO' }}</div>
      </div>
      <p v-if="!qrMenu.is_published" class="form-error qr-screen-only">Publica este menu antes de partilhar o código.</p>
      <div class="qr-actions qr-screen-only"><button class="button outline" @click="copyUrl"><Copy :size="16" /> Copiar link</button><button class="button outline" :disabled="!qrMenu.is_published" @click="downloadQrSvg"><Download :size="16" /> Descarregar SVG</button><button class="button primary" :disabled="!qrMenu.is_published" @click="downloadQr"><Download :size="16" /> Descarregar PNG</button><button class="button quiet print-button" :disabled="!qrMenu.is_published" @click="printQr">Imprimir</button></div>
    </section></div></Teleport>
  </section>
</template>
