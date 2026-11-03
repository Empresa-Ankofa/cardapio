<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { ArrowUpRight, Copy, Download, Edit3, ExternalLink, Plus, Printer, QrCode, Trash2, Utensils, X } from '@lucide/vue'
import QRCode from 'qrcode'
import { toPng } from 'html-to-image'
import { api, ApiFailure, send, uploadFile } from '../services/api'
import { feedback } from '../services/feedback'
import { withMediaLoading, type UploadProgress } from '../services/media-loading'
import ConfirmDialog from '../components/ConfirmDialog.vue'
import { session } from '../services/session'
import type { Menu, Subscription } from '../types'

console.warn('🟠🟠🟠 MenusView.vue CARREGADO! Funções de impressão disponíveis 🟠🟠🟠');
console.log('📌 Verificando dependências:', { toPng: typeof toPng, QRCode: typeof QRCode, feedback: typeof feedback });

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
const qrPreview = ref<HTMLElement | null>(null)
const qrPrintImage = ref('')
const exportingPreview = ref(false)
const qrData = ref('')
const qrSvgData = ref('')
const publishingMenuId = ref<number | null>(null)
const form = ref({ name: '', slug: '', description: '', logo_url: '', cover_url: '', video_url: '', phone: '', address: '' })
const logoFile = ref<File | null>(null)
const coverFile = ref<File | null>(null)
const videoFile = ref<File | null>(null)
const limitReached = computed(() => subscription.value?.max_menus != null && menus.value.length >= Number(subscription.value.max_menus))
const menuStatus = computed(() => route.query.status === 'published' || route.query.status === 'draft' ? route.query.status : 'all')
const visibleMenus = computed(() => menus.value.filter(menu => menuStatus.value === 'all' || (menuStatus.value === 'published' ? menu.is_published : !menu.is_published)))
const publicUrl = computed(() => qrMenu.value ? `${import.meta.env.VITE_PUBLIC_APP_URL ?? window.location.origin}/m/${qrMenu.value.slug}` : '')
function slugify(value: string) { return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') }
function newMenu() { editingId.value = null; logoFile.value = null; coverFile.value = null; videoFile.value = null; form.value = { name: '', slug: '', description: '', logo_url: '', cover_url: '', video_url: '', phone: '', address: '' }; showForm.value = true; error.value = '' }
function editMenu(menu: Menu) { editingId.value = menu.id; logoFile.value = null; coverFile.value = null; videoFile.value = null; form.value = { name: menu.name, slug: menu.slug, description: menu.description ?? '', logo_url: menu.logo_url ?? '', cover_url: menu.cover_url ?? '', video_url: menu.video_url ?? '', phone: menu.phone ?? '', address: menu.address ?? '' }; showForm.value = true; error.value = '' }
async function load() { loading.value = true; try { [menus.value, subscription.value] = await Promise.all([api<Menu[]>('/menus'), api<Subscription>('/subscription')]) } catch (e) { error.value = (e as Error).message } finally { loading.value = false } }
function setMenuStatus(status: 'all' | 'published' | 'draft') {
  const query = { ...route.query }
  if (status === 'all') delete query.status
  else query.status = status
  void router.replace({ query })
}
async function save() {
  if (saving.value) return
  if (logoFile.value || coverFile.value || videoFile.value) {
    await withMediaLoading('A carregar imagens e vídeos…', saveMenu)
  } else await saveMenu()
}
async function saveMenu(report?: UploadProgress) {
  saving.value = true; error.value = ''
  try {
    const totalBytes = (logoFile.value?.size ?? 0) + (coverFile.value?.size ?? 0) + (videoFile.value?.size ?? 0)
    let completedBytes = 0
    const progressFor = (file: File): UploadProgress => percentage => report?.((completedBytes + file.size * percentage / 100) / totalBytes * 100)
    const menuData = { ...form.value, slug: slugify(form.value.slug || form.value.name), logo_url: form.value.logo_url || null, cover_url: form.value.cover_url || null, video_url: form.value.video_url || null }
    let createdId: number | null = null
    if (editingId.value) await send(`/menus/${editingId.value}`, 'PATCH', menuData)
    else {
      createdId = (await send<{ id: number }>('/menus', 'POST', menuData)).id
      editingId.value = createdId
    }
    const menuId = editingId.value!
    if (logoFile.value) {
      form.value.logo_url = (await uploadFile<{ url: string }>(`/uploads/menus/${menuId}`, logoFile.value, progressFor(logoFile.value))).url
      completedBytes += logoFile.value.size
      logoFile.value = null
    }
    if (coverFile.value) {
      form.value.cover_url = (await uploadFile<{ url: string }>(`/uploads/menus/${menuId}`, coverFile.value, progressFor(coverFile.value))).url
      completedBytes += coverFile.value.size
      coverFile.value = null
    }
    if (videoFile.value) {
      form.value.video_url = (await uploadFile<{ url: string }>(`/uploads/menus/${menuId}/video`, videoFile.value, progressFor(videoFile.value))).url
      completedBytes += videoFile.value.size
      videoFile.value = null
    }
    if (createdId || menuData.logo_url !== form.value.logo_url || menuData.cover_url !== form.value.cover_url || menuData.video_url !== (form.value.video_url || null)) {
      await send(`/menus/${menuId}`, 'PATCH', { logo_url: form.value.logo_url || null, cover_url: form.value.cover_url || null, video_url: form.value.video_url || null })
    }
    showForm.value = false
    if (createdId) {
      void feedback.success('Menu criado', 'Podes adicionar produtos através do botão Produtos no menu.')
    } else void feedback.success('Menu atualizado')
    await load()
  } catch (e) { error.value = e instanceof ApiFailure ? e.message : 'Não foi possível guardar o menu.' }
  finally { saving.value = false }
}
async function selectImage(event: Event, kind: 'logo' | 'cover') {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  error.value = ''
  try {
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) {
      throw new Error('Seleciona uma imagem PNG, JPEG ou WebP com até 5 MB.')
    }
    await withMediaLoading('A preparar a imagem…', () => new Promise<void>((resolve, reject) => {
      const image = new Image()
      const url = URL.createObjectURL(file)
      const finish = (failure?: string) => {
        window.clearTimeout(timeout)
        image.onload = null
        image.onerror = null
        image.src = ''
        URL.revokeObjectURL(url)
        if (failure) reject(new Error(failure))
        else resolve()
      }
      const timeout = window.setTimeout(() => finish('A imagem demorou demasiado a abrir. Tenta outra imagem.'), 15_000)
      image.onload = () => finish()
      image.onerror = () => finish('Não foi possível abrir a imagem. Seleciona um ficheiro válido.')
      image.src = url
    }))
    if (kind === 'logo') logoFile.value = file
    else coverFile.value = file
  } catch (e) { error.value = (e as Error).message }
  finally { input.value = '' }
}
async function selectVideo(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  videoFile.value = null
  error.value = ''
  if (!['video/mp4', 'video/webm'].includes(file.type) || file.size > 12 * 1024 * 1024) {
    error.value = 'Seleciona um vídeo MP4 ou WebM com até 12 MB.'
    input.value = ''
    return
  }
  try {
    await withMediaLoading('A preparar o vídeo…', async () => {
      const duration = await new Promise<number>((resolve, reject) => {
        const url = URL.createObjectURL(file)
        const preview = document.createElement('video')
        const finish = (failure?: string) => {
          const duration = preview.duration
          window.clearTimeout(timeout)
          preview.onloadedmetadata = null
          preview.onerror = null
          preview.removeAttribute('src')
          preview.load()
          URL.revokeObjectURL(url)
          if (failure) reject(new Error(failure))
          else resolve(duration)
        }
        const timeout = window.setTimeout(() => finish('O vídeo demorou demasiado a abrir. Tenta outro ficheiro.'), 15_000)
        preview.preload = 'metadata'
        preview.onloadedmetadata = () => finish()
        preview.onerror = () => finish('Não foi possível abrir o vídeo. Seleciona um ficheiro válido.')
        preview.src = url
      })
      if (!Number.isFinite(duration) || duration <= 0 || duration > 15) {
        throw new Error('O vídeo deve ter até 15 segundos e estar num formato válido.')
      }
      videoFile.value = file
    })
  } catch (e) { error.value = (e as Error).message }
  finally { input.value = '' }
}
async function togglePublish(menu: Menu) {
  if (publishingMenuId.value !== null) return
  publishingMenuId.value = menu.id
  try {
    const published = !menu.is_published
    await send(`/menus/${menu.id}/publish`, 'PATCH', { is_published: published })
    await load()
    const undone = await feedback.undo(published ? 'Menu publicado' : 'Menu despublicado', 'Podes desfazer esta alteração nos próximos segundos.')
    if (!undone) return
    await send(`/menus/${menu.id}/publish`, 'PATCH', { is_published: menu.is_published })
    await load()
    void feedback.success('Alteração desfeita')
  } catch (e) { error.value = (e as Error).message }
  finally { publishingMenuId.value = null }
}
async function removeMenu(menu: Menu) { if (!await confirmDialog.value?.open('Eliminar este menu?', `“${menu.name}” e todos os seus produtos serão eliminados.`, 'Eliminar menu')) return; try { await send(`/menus/${menu.id}`, 'DELETE'); void feedback.success('Menu eliminado'); await load() } catch (e) { error.value = (e as Error).message } }
async function openQr(menu: Menu) {
  console.log('🔧 [OpenQR] Abrindo QR code para menu:', menu);
  qrMenu.value = menu
  const url = `${import.meta.env.VITE_PUBLIC_APP_URL ?? window.location.origin}/m/${menu.slug}`
  console.log('🌐 URL do menu:', url);
  
  try {
    const options = { errorCorrectionLevel: 'H' as const, margin: 3, color: { dark: '#173d2b', light: '#ffffff' } }
    console.log('⏳ [OpenQR] Gerando QR codes (SVG e PNG)...');
    const [svg, png] = await Promise.all([
      QRCode.toString(url, { ...options, type: 'svg', width: 720 }),
      QRCode.toDataURL(url, { ...options, width: 1200 }),
    ])
    qrSvgData.value = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
    qrData.value = png
    console.log('✅ [OpenQR] QR codes gerados com sucesso');
    console.log('📊 Tamanho SVG data URL:', qrSvgData.value.length);
    console.log('📊 Tamanho PNG data URL:', qrData.value.length);
  } catch (error) {
    console.error('❌ [OpenQR] ERRO ao gerar QR codes:', error);
    error.value = (error as Error).message;
  }
}
async function captureQrPreview() {
  const id = Math.random().toString(36).slice(2, 9);
  console.warn(`🟠 [CaptureQR-${id}] START - Iniciando captura de pré-visualização`);
  
  if (!qrPreview.value) {
    console.error(`🔴 [CaptureQR-${id}] ERRO CRÍTICO: qrPreview.value é NULL!`, { 
      qrPreviewValue: qrPreview.value,
      elementType: typeof qrPreview.value 
    });
    throw new Error('A pré-visualização do cartão não está disponível.')
  }
  
  try {
    console.log(`🟢 [CaptureQR-${id}] Elemento encontrado:`, qrPreview.value);
    console.log(`🟢 [CaptureQR-${id}] Classe do elemento:`, qrPreview.value.className);
    console.log(`🟢 [CaptureQR-${id}] HTML do elemento:`, qrPreview.value.innerHTML?.slice(0, 200));
    
    console.log(`⏳ [CaptureQR-${id}] Step 1: Aguardando document.fonts.ready...`);
    await document.fonts.ready
    console.log(`✅ [CaptureQR-${id}] Step 1 OK: Fonts carregadas`);
    
    console.log(`⏳ [CaptureQR-${id}] Step 2: Encontrando imagens...`);
    const images = Array.from(qrPreview.value.querySelectorAll('img'));
    console.log(`✅ [CaptureQR-${id}] Step 2 OK: ${images.length} imagens encontradas`);
    
    if (images.length > 0) {
      console.log(`⏳ [CaptureQR-${id}] Step 3: Decodificando ${images.length} imagens...`);
      for (let i = 0; i < images.length; i++) {
        const img = images[i];
        console.log(`  ⏳ Imagem ${i + 1}/${images.length}: ${img.src?.slice(0, 100)}`);
        try {
          await img.decode();
          console.log(`  ✅ Imagem ${i + 1} OK`);
        } catch (err) {
          console.warn(`  ⚠️ Imagem ${i + 1} falhou (não crítico):`, (err as Error).message);
        }
      }
      console.log(`✅ [CaptureQR-${id}] Step 3 OK: Imagens processadas`);
    } else {
      console.log(`✅ [CaptureQR-${id}] Step 3 SKIPPED: Sem imagens`);
    }
    
    console.log(`⏳ [CaptureQR-${id}] Step 4: Convertendo para PNG com html-to-image...`);
    console.log(`   Elemento dimensions: width=${qrPreview.value.offsetWidth}, height=${qrPreview.value.offsetHeight}`);
    console.log(`   Elemento visibility: display=${window.getComputedStyle(qrPreview.value).display}, visibility=${window.getComputedStyle(qrPreview.value).visibility}`);
    
    const png = await toPng(qrPreview.value, { pixelRatio: 2, backgroundColor: '#fffefa' })
    console.log(`✅ [CaptureQR-${id}] Step 4 OK: PNG gerado - ${png.length} bytes`);
    console.log(`✅ [CaptureQR-${id}] COMPLETE - Retornando PNG`);
    
    return png;
  } catch (error) {
    console.error(`🔴 [CaptureQR-${id}] ERRO CRÍTICO:`, error);
    console.error(`   Nome: ${(error as Error).name}`);
    console.error(`   Mensagem: ${(error as Error).message}`);
    console.error(`   Stack: ${(error as Error).stack}`);
    console.table({ qrPreviewExists: !!qrPreview.value, errorType: (error as Error).constructor.name });
    throw error;
  }
}
function downloadQrCodePng() {
  const link = document.createElement('a')
  link.href = qrData.value
  link.download = `${qrMenu.value?.slug ?? 'menu'}-qrcode.png`
  link.click()
}
async function downloadPreviewPng() {
  if (!qrPreview.value) return
  exportingPreview.value = true
  try {
    const png = await captureQrPreview()
    const link = document.createElement('a')
    link.href = png
    link.download = `${qrMenu.value?.slug ?? 'menu'}-cartao-qr.png`
    link.click()
  } catch (error) {
    void feedback.error('Não foi possível descarregar', (error as Error).message)
  } finally { exportingPreview.value = false }
}
function downloadQrSvg() {
  const svg = decodeURIComponent(qrSvgData.value.split(',')[1] ?? '')
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `${qrMenu.value?.slug ?? 'menu'}-qrcode.svg`
  link.click()
  URL.revokeObjectURL(url)
}
async function copyUrl() { try { await navigator.clipboard.writeText(publicUrl.value); void feedback.success('Link copiado', 'Já podes partilhá-lo.'); } catch { void feedback.error('Não foi possível copiar', 'Seleciona e copia o endereço manualmente.'); } }
async function printQr() {
  const id = Math.random().toString(36).slice(2, 9);
  console.warn(`🟠 [PrintQR-${id}] START ====================================`);
  console.warn(`🟠 [PrintQR-${id}] Função printQr() foi CHAMADA`);
  console.table({ qrMenu: !!qrMenu.value, qrPreviewElement: !!qrPreview.value });
  
  exportingPreview.value = true
  try {
    console.log(`🟢 [PrintQR-${id}] Estado inicial OK`);
    console.log(`🟢 [PrintQR-${id}] Chamando captureQrPreview()...`);
    
    qrPrintImage.value = await captureQrPreview()
    console.log(`✅ [PrintQR-${id}] Pré-visualização capturada! Tamanho: ${qrPrintImage.value.length} bytes`);
    
    console.log(`⏳ [PrintQR-${id}] Aguardando nextTick()...`);
    await nextTick()
    console.log(`✅ [PrintQR-${id}] nextTick() completado - DOM atualizado`);
    
    const clearPrintImage = () => { 
      console.log(`🧹 [PrintQR-${id}] Evento afterprint disparado - limpando imagem`);
      qrPrintImage.value = '' 
    }
    window.addEventListener('afterprint', clearPrintImage, { once: true })
    console.log(`✅ [PrintQR-${id}] Event listener 'afterprint' registado`);
    
    console.log(`🖨️ [PrintQR-${id}] CHAMANDO WINDOW.PRINT()`);
    window.print()
    console.log(`✅ [PrintQR-${id}] window.print() foi executado!`);
    
  } catch (error) {
    console.error(`🔴🔴🔴 [PrintQR-${id}] ERRO CAPTURADO 🔴🔴🔴`);
    console.error(`🔴 [PrintQR-${id}] Tipo: ${typeof error}`);
    console.error(`🔴 [PrintQR-${id}] Constructor: ${(error as Error).constructor.name}`);
    console.error(`🔴 [PrintQR-${id}] Message: ${(error as Error).message}`);
    console.error(`🔴 [PrintQR-${id}] Name: ${(error as Error).name}`);
    console.error(`🔴 [PrintQR-${id}] Stack:`, (error as Error).stack);
    console.error(`🔴 [PrintQR-${id}] Full Error Object:`, error);
    
    console.table({ 
      qrMenuExists: !!qrMenu.value, 
      qrPreviewExists: !!qrPreview.value, 
      exportingPreviewBefore: true,
      errorObject: String(error)
    });
    
    void feedback.error('Não foi possível preparar a impressão', (error as Error).message)
  } finally { 
    exportingPreview.value = false
    console.warn(`🟠 [PrintQR-${id}] FINALIZADO ====================================`);
  }
}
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
watch(() => form.value.name, value => { form.value.slug = slugify(value) }, { flush: 'sync' })
</script>
<template>
  <section class="page-content">
    <ConfirmDialog ref="confirmDialog" />
    <div class="page-title-row"><div><span class="kicker">A SUA COZINHA DIGITAL</span><h1>Os meus menus</h1><p class="muted">Cada menu tem o seu próprio endereço e QR Code.</p></div><button class="button primary" @click="newMenu" :disabled="limitReached"><Plus :size="17" /> Criar menu</button></div>
    <div v-if="limitReached" class="limit-banner"><span class="limit-icon"><Utensils :size="18" /></span><div><b>Atingiste o limite de menus do teu plano.</b><p>Solicita um upgrade para continuar.</p></div><RouterLink to="/app/plans" class="button small dark">Solicitar plano pago <ArrowUpRight :size="15" /></RouterLink></div>
    <div v-if="menus.length" class="menu-filter-tabs" role="group" aria-label="Filtrar menus"><button :class="{ selected: menuStatus === 'all' }" :aria-pressed="menuStatus === 'all'" @click="setMenuStatus('all')">Todos <span>{{ menus.length }}</span></button><button :class="{ selected: menuStatus === 'published' }" :aria-pressed="menuStatus === 'published'" @click="setMenuStatus('published')">Publicados <span>{{ menus.filter(menu => menu.is_published).length }}</span></button><button :class="{ selected: menuStatus === 'draft' }" :aria-pressed="menuStatus === 'draft'" @click="setMenuStatus('draft')">Rascunhos <span>{{ menus.filter(menu => !menu.is_published).length }}</span></button></div>
    <p v-if="error" class="form-error" role="alert">{{ error }}</p>
    <div v-if="showForm" class="editor-panel"><div class="panel-heading"><div><span class="kicker">{{ editingId ? 'ATUALIZAR' : 'NOVO CARDÁPIO' }}</span><h2>{{ editingId ? 'Editar menu' : 'Dá nome à tua mesa.' }}</h2></div><button class="icon-button" aria-label="Fechar" @click="showForm = false"><X :size="18" /></button></div>
      <form class="menu-form" @submit.prevent="save">
        <label>Nome do menu<input v-model.trim="form.name" required maxlength="160" placeholder="Menu Principal" /></label>
        <label>Endereço público<div class="slug-input"><span>/m/</span><input :value="form.slug" readonly placeholder="menu-principal" aria-describedby="menu-slug-hint" /></div><small id="menu-slug-hint" aria-live="polite">Gerado automaticamente a partir do nome: /m/{{ form.slug }}{{ editingId ? ' · Alterar o nome muda o link público e o QR Code.' : '' }}</small></label>
        <label class="wide">Descrição<textarea v-model.trim="form.description" rows="2" maxlength="1500" placeholder="Conta um pouco sobre a tua cozinha…" /></label>
        <label>Logótipo do cardápio<input type="file" accept="image/png,image/jpeg,image/webp" :disabled="saving" @change="selectImage($event, 'logo')" /><small>{{ logoFile?.name || (form.logo_url ? 'Imagem atual mantida se não escolheres outra.' : 'PNG, JPEG ou WebP · até 5 MB') }}</small></label>
        <label>Imagem de capa<input type="file" accept="image/png,image/jpeg,image/webp" :disabled="saving" @change="selectImage($event, 'cover')" /><small>{{ coverFile?.name || (form.cover_url ? 'Imagem atual mantida se não escolheres outra.' : 'PNG, JPEG ou WebP · até 5 MB') }}</small></label>
        <label>Vídeo de apresentação<input type="file" accept="video/mp4,video/webm" :disabled="saving" @change="selectVideo" /><small>{{ videoFile?.name || (form.video_url ? 'Vídeo atual mantido se não escolheres outro.' : 'Opcional · MP4 ou WebM · até 15 segundos e 12 MB') }}</small></label>
        <label>Telefone<input v-model.trim="form.phone" maxlength="40" placeholder="+244 …" /></label>
        <label>Morada<input v-model.trim="form.address" maxlength="300" placeholder="Rua, cidade" /></label>
        <div class="form-actions wide"><button class="button primary" :disabled="saving">{{ saving ? 'A guardar menu e imagens…' : editingId ? 'Guardar alterações' : 'Criar menu' }}</button><button type="button" class="button quiet" @click="showForm = false">Cancelar</button></div>
      </form>
    </div>
    <div v-if="loading" class="loading-state">A carregar menus…</div><div v-else-if="!menus.length" class="empty-state"><span class="empty-mark"><Utensils :size="22" /></span><h3>O primeiro menu está à tua espera.</h3><p>Começa com o menu principal e adiciona produtos quando estiveres pronto.</p><button class="button primary" @click="newMenu"><Plus :size="16" /> Criar primeiro menu</button></div>
    <div v-else-if="!visibleMenus.length" class="empty-state compact-empty"><span class="empty-mark"><Utensils :size="22" /></span><h3>Não há menus {{ menuStatus === 'published' ? 'publicados' : 'em rascunho' }}.</h3><p>Experimenta outro filtro para ver os teus menus.</p><button class="button outline" @click="setMenuStatus('all')">Ver todos os menus</button></div>
    <div v-else class="menu-grid"><article v-for="menu in visibleMenus" :key="menu.id" class="menu-card"><div class="menu-cover" :style="menu.cover_url ? { backgroundImage: `linear-gradient(0deg, rgba(20,39,27,.35), transparent), url('${menu.cover_url}')` } : undefined"><span class="status-pill" :class="menu.is_published ? 'published' : 'draft'">{{ menu.is_published ? 'Publicado' : 'Rascunho' }}</span><button class="icon-button cover-edit" title="Editar menu" @click="editMenu(menu)"><Edit3 :size="16" /></button></div><div class="menu-card-body"><div class="menu-card-title"><div><h2>{{ menu.name }}</h2><p>{{ menu.product_count ?? 0 }} produtos · <span>/m/{{ menu.slug }}</span></p></div></div><div class="menu-actions"><RouterLink class="button small outline" :to="`/app/menus/${menu.id}/items`"><Utensils :size="15" /> Produtos</RouterLink><button class="button small outline" @click="openQr(menu)"><QrCode :size="15" /> QR Code</button><button class="icon-button danger-hover" title="Eliminar menu" @click="removeMenu(menu)"><Trash2 :size="16" /></button></div><div class="publish-row"><button class="text-link" @click="togglePublish(menu)">{{ menu.is_published ? 'Despublicar' : 'Publicar menu' }}</button><a v-if="menu.is_published" :href="`/m/${menu.slug}`" target="_blank" rel="noreferrer" class="text-link">Abrir menu <ExternalLink :size="14" /></a><span v-else class="muted tiny">Só tu podes ver</span></div></div></article></div>
    <Teleport to="body"><div v-if="qrMenu" class="modal-backdrop"><section class="qr-dialog" role="dialog" aria-modal="true" aria-label="Cartão de mesa com QR Code">
      <div ref="qrPreview" class="printable-qr-card">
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
      <div class="qr-actions qr-screen-only"><button class="button outline" aria-label="Copiar link" title="Copiar link" @click="copyUrl"><Copy :size="16" /><span class="qr-action-label">Copiar link</span></button><button class="button outline" aria-label="Descarregar QR Code SVG" title="Descarregar QR Code SVG" :disabled="!qrMenu.is_published || exportingPreview" @click="downloadQrSvg"><Download :size="16" /><span class="qr-action-label">QR Code SVG</span></button><button class="button outline" aria-label="Descarregar QR Code PNG" title="Descarregar QR Code PNG" :disabled="!qrMenu.is_published || exportingPreview" @click="downloadQrCodePng"><Download :size="16" /><span class="qr-action-label">QR Code PNG</span></button><button class="button primary" aria-label="Descarregar pré-visualização PNG" title="Descarregar pré-visualização PNG" :disabled="!qrMenu.is_published || exportingPreview" @click="downloadPreviewPng"><Download :size="16" /><span class="qr-action-label">{{ exportingPreview ? 'A gerar imagem…' : 'Pré-visualização PNG' }}</span></button><button class="button quiet print-button" aria-label="Imprimir pré-visualização" title="Imprimir pré-visualização" :disabled="!qrMenu.is_published || exportingPreview" @click="printQr"><Printer :size="16" /><span class="qr-action-label">{{ exportingPreview ? 'A preparar…' : 'Imprimir' }}</span></button><button type="button" class="button quiet" aria-label="Fechar" title="Fechar" @click="qrMenu = null"><X :size="16" /><span class="qr-action-label">Fechar</span></button></div>
    </section><img v-if="qrPrintImage" class="qr-print-image" :src="qrPrintImage" :alt="`Cartão QR Code ${qrMenu.name}`" /></div></Teleport>
  </section>
</template>
