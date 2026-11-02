<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Copy, MapPin, Minus, Phone, Plus, Utensils, X } from '@lucide/vue'
import { useRoute, useRouter } from 'vue-router'
import { api } from '../services/api'
import { feedback } from '../services/feedback'
import type { MenuCategory, MenuItem, PaymentMethod } from '../types'

interface PublicMenu {
  name: string
  company_name: string
  slug: string
  description?: string
  logo_url?: string
  cover_url?: string
  video_url?: string
  phone?: string
  address?: string
  currency?: string
  offers_delivery: boolean
  accepts_cash: boolean
  accepts_postpaid: boolean
  payment_methods: PaymentMethod[]
  published_menus: { name: string; slug: string }[]
  categories: MenuCategory[]
  items: (MenuItem & { category_name?: string })[]
}
const route = useRoute()
const router = useRouter()
const menu = ref<PublicMenu | null>(null)
const loading = ref(true)
const error = ref('')
const selected = ref<number | null>(null)
const cart = ref<Record<number, number>>({})
const checkoutOpen = ref(false)
const sending = ref(false)
const orderError = ref('')
const customerName = ref('')
const customerPhone = ref('')
const fulfillment = ref<'PICKUP' | 'DELIVERY' | 'DINE_IN'>('PICKUP')
const deliveryAddress = ref('')
const tableReference = ref('')
const proof = ref<File | null>(null)
const selectedPaymentMethodId = ref<number | null>(null)
const selectedPaymentType = ref<'TRANSFER' | 'CASH'>('TRANSFER')
let menuRequest = 0
const visibleItems = computed(() => menu.value?.items.filter(item => selected.value === null || menu.value?.categories.find(category => category.id === selected.value)?.name === item.category_name) ?? [])
const cartItems = computed(() => menu.value?.items.filter(item => (cart.value[item.id] ?? 0) > 0) ?? [])
const cartCount = computed(() => Object.values(cart.value).reduce((sum, quantity) => sum + quantity, 0))
const cartTotal = computed(() => cartItems.value.reduce((sum, item) => sum + Number(item.price) * cart.value[item.id], 0))
function money(value: string | number) {
  return new Intl.NumberFormat('pt-AO', { style: 'currency', currency: menu.value?.currency ?? 'AOA', maximumFractionDigits: 2 }).format(Number(value))
}
function add(item: MenuItem) { cart.value[item.id] = Math.min(20, (cart.value[item.id] ?? 0) + 1) }
function remove(item: MenuItem) {
  const quantity = (cart.value[item.id] ?? 0) - 1
  if (quantity < 1) delete cart.value[item.id]
  else cart.value[item.id] = quantity
}
function selectProof(event: Event) { proof.value = (event.target as HTMLInputElement).files?.[0] ?? null }
async function copyPaymentValue(method: PaymentMethod) {
  try { await navigator.clipboard.writeText(method.value); void feedback.success('Dados copiados') }
  catch { void feedback.error('Não foi possível copiar', 'Seleciona e copia os dados manualmente.') }
}
async function submitOrder() {
  const isDineIn = fulfillment.value === 'DINE_IN'
  const paymentType = isDineIn ? 'POSTPAID' : selectedPaymentType.value
  if (!menu.value || (paymentType === 'TRANSFER' && (!proof.value || !selectedPaymentMethodId.value)) || (isDineIn && !tableReference.value.trim())) {
    orderError.value = 'Escolhe um método de pagamento e, para transferência, anexa o comprovativo.'
    return
  }
  sending.value = true
  orderError.value = ''
  try {
    const body = new FormData()
    body.append('payment_type', paymentType)
    if (paymentType === 'TRANSFER') {
      body.append('proof', proof.value!)
      body.append('payment_method_id', String(selectedPaymentMethodId.value))
    }
    body.append('customer_name', customerName.value.trim())
    body.append('customer_phone', customerPhone.value.trim())
    body.append('fulfillment', fulfillment.value)
    if (fulfillment.value === 'DELIVERY') body.append('delivery_address', deliveryAddress.value.trim())
    if (isDineIn) body.append('table_reference', tableReference.value.trim())
    body.append('items', JSON.stringify(cartItems.value.map(item => ({ id: item.id, quantity: cart.value[item.id] }))))
    const result = await api<{ code: string; tracking_token: string }>(`/public/menus/${encodeURIComponent(menu.value.slug)}/orders`, { method: 'POST', body })
    await router.push(`/pedido/${result.tracking_token}`)
  } catch (cause) { orderError.value = (cause as Error).message || 'Não foi possível enviar o pedido.' }
  finally { sending.value = false }
}

function changeMenu(event: Event) {
  const slug = (event.target as HTMLSelectElement).value
  if (slug && slug !== menu.value?.slug) void router.push(`/m/${encodeURIComponent(slug)}`)
}

async function loadMenu(slug: string) {
  const request = ++menuRequest
  loading.value = true
  error.value = ''
  menu.value = null
  selected.value = null
  cart.value = {}
  checkoutOpen.value = false
  proof.value = null
  selectedPaymentMethodId.value = null
  tableReference.value = ''
  selectedPaymentType.value = 'TRANSFER'
  orderError.value = ''
  try {
    const loadedMenu = await api<PublicMenu>(`/public/menus/${encodeURIComponent(slug)}`)
    if (request !== menuRequest) return
    menu.value = loadedMenu
    selectedPaymentMethodId.value = loadedMenu.payment_methods[0]?.id ?? null
    selectedPaymentType.value = loadedMenu.payment_methods.length ? 'TRANSFER' : loadedMenu.accepts_cash ? 'CASH' : 'TRANSFER'
  } catch (cause) {
    if (request === menuRequest) error.value = (cause as Error).message
  } finally {
    if (request === menuRequest) loading.value = false
  }
}

watch(() => String(route.params.slug ?? ''), slug => { void loadMenu(slug) }, { immediate: true })
</script>
<template>
  <main v-if="loading" class="public-loading">A preparar a mesa…</main>
  <main v-else-if="error || !menu" class="public-error">
    <div class="public-brand"><Utensils :size="19" /> Cardápio</div><span class="kicker">NÃO ENCONTRADO</span><h1>Este menu não está disponível.</h1><p>Confirma o endereço ou pede um novo QR Code ao restaurante.</p>
  </main>
  <main v-else class="public-menu-page">
    <header class="public-cover" :style="menu.cover_url ? { backgroundImage: `linear-gradient(0deg, rgba(13,33,22,.78), rgba(13,33,22,.08)), url('${menu.cover_url}')` } : undefined">
      <div class="public-topline"><a href="#menu-list" class="public-brand"><Utensils :size="17" /> {{ menu.company_name }}</a><div class="public-menu-actions"><select v-if="menu.published_menus.length > 1" class="public-menu-switch" aria-label="Escolher menu do restaurante" :value="menu.slug" :disabled="sending" @change="changeMenu"><option v-for="publishedMenu in menu.published_menus" :key="publishedMenu.slug" :value="publishedMenu.slug">{{ publishedMenu.name }}</option></select><span class="open-badge"><i></i> Cardápio digital</span></div></div>
      <div class="public-intro">
        <img v-if="menu.logo_url" class="restaurant-logo" :src="menu.logo_url" :alt="`Logótipo ${menu.company_name}`" />
        <span v-else class="restaurant-logo logo-fallback"><Utensils :size="24" /></span>
        <span class="kicker">DA NOSSA COZINHA</span><h1>{{ menu.company_name }}</h1><p class="public-menu-name">{{ menu.name }}</p>
        <p v-if="menu.description">{{ menu.description }}</p>
        <div class="public-contact"><span v-if="menu.address"><MapPin :size="15" /> {{ menu.address }}</span><a v-if="menu.phone" :href="`tel:${menu.phone}`"><Phone :size="15" /> {{ menu.phone }}</a></div>
      </div>
    </header>
    <section v-if="menu.video_url" class="public-video-section"><video class="public-menu-video" :src="menu.video_url" :poster="menu.cover_url" controls playsinline preload="none" aria-label="Vídeo de apresentação do restaurante">O teu navegador não suporta a reprodução deste vídeo.</video></section>
    <nav v-if="menu.categories.length" class="category-nav"><button :class="{ selected: selected === null }" @click="selected = null">Tudo</button><button v-for="category in menu.categories" :key="category.id" :class="{ selected: selected === category.id }" @click="selected = category.id">{{ category.name }}</button></nav>
    <section id="menu-list" class="public-content">
      <div v-if="!visibleItems.length" class="public-empty"><h2>A preparar novos sabores.</h2><p>Volta em breve para descobrir o cardápio.</p></div>
      <template v-else>
        <section v-for="category in menu.categories.filter(item => selected === null || item.id === selected)" :key="category.id" class="public-category">
          <span class="kicker">DA NOSSA COZINHA</span><h2>{{ category.name }}</h2><p v-if="category.description" class="category-description">{{ category.description }}</p>
          <div class="public-items">
            <article v-for="item in visibleItems.filter(product => product.category_name === category.name)" :key="item.id" class="public-item" :class="{ unavailable: !item.is_available }">
              <img v-if="item.image_url" :src="item.image_url" :alt="item.name" loading="lazy" /><span v-else class="public-item-placeholder"><Utensils :size="18" /></span>
              <div class="public-item-info"><div class="public-item-title"><h3>{{ item.name }}</h3><strong>{{ money(item.price) }}</strong></div><p v-if="item.description">{{ item.description }}</p><small v-if="!item.is_available" class="unavailable-label">Indisponível neste momento</small>
                <div v-else class="public-item-actions"><div v-if="cart[item.id]" class="quantity-control"><button type="button" :aria-label="`Diminuir ${item.name}`" @click="remove(item)"><Minus :size="15" /></button><b>{{ cart[item.id] }}</b><button type="button" :aria-label="`Adicionar ${item.name}`" @click="add(item)"><Plus :size="15" /></button></div><button v-else class="button small outline" @click="add(item)"><Plus :size="15" /> Adicionar</button></div>
              </div>
            </article>
          </div>
        </section>
        <section v-if="selected === null && visibleItems.some(item => !item.category_name)" class="public-category">
          <span class="kicker">DA NOSSA COZINHA</span><h2>Outros favoritos</h2><div class="public-items">
            <article v-for="item in visibleItems.filter(product => !product.category_name)" :key="item.id" class="public-item" :class="{ unavailable: !item.is_available }">
              <img v-if="item.image_url" :src="item.image_url" :alt="item.name" loading="lazy" /><span v-else class="public-item-placeholder"><Utensils :size="18" /></span>
              <div class="public-item-info"><div class="public-item-title"><h3>{{ item.name }}</h3><strong>{{ money(item.price) }}</strong></div><p v-if="item.description">{{ item.description }}</p><small v-if="!item.is_available" class="unavailable-label">Indisponível neste momento</small>
                <div v-else class="public-item-actions"><div v-if="cart[item.id]" class="quantity-control"><button type="button" :aria-label="`Diminuir ${item.name}`" @click="remove(item)"><Minus :size="15" /></button><b>{{ cart[item.id] }}</b><button type="button" :aria-label="`Adicionar ${item.name}`" @click="add(item)"><Plus :size="15" /></button></div><button v-else class="button small outline" @click="add(item)"><Plus :size="15" /> Adicionar</button></div>
              </div>
            </article>
          </div>
        </section>
      </template>
    </section>
    <footer class="public-footer"><span>{{ menu.company_name }} · {{ menu.name }}</span><span class="public-footer-tagline">FEITO PARA PARTILHAR</span><span>© 2026 <a href="https://ankofa.com" target="_blank" rel="noopener noreferrer">Ankofa</a></span></footer>
    <button v-if="cartCount" class="public-cart-bar" @click="checkoutOpen = true"><span>{{ cartCount }} {{ cartCount === 1 ? 'produto' : 'produtos' }} · {{ money(cartTotal) }}</span><b>Rever pedido</b></button>
    <div v-if="checkoutOpen" class="modal-backdrop" @click.self="checkoutOpen = false">
      <section class="order-dialog" role="dialog" aria-modal="true" aria-labelledby="checkout-title">
        <button class="icon-button close-modal" type="button" aria-label="Fechar" @click="checkoutOpen = false"><X :size="18" /></button><span class="kicker">CONFIRMAR PEDIDO</span><h2 id="checkout-title">O teu pedido</h2>
        <div class="checkout-items"><div v-for="item in cartItems" :key="item.id"><span>{{ cart[item.id] }} × {{ item.name }}</span><b>{{ money(Number(item.price) * cart[item.id]) }}</b></div><strong><span>Total</span><span>{{ money(cartTotal) }}</span></strong></div>
        <form class="checkout-form" @submit.prevent="submitOrder">
          <fieldset v-if="fulfillment !== 'DINE_IN' && (menu.payment_methods.length || menu.accepts_cash)" class="payment-method-options"><legend>Escolhe como vais pagar</legend>
            <label v-if="menu.payment_methods.length" class="choice-row"><input v-model="selectedPaymentType" type="radio" name="payment_type" value="TRANSFER" /> Transferência</label>
            <label v-if="menu.accepts_cash" class="choice-row"><input v-model="selectedPaymentType" type="radio" name="payment_type" value="CASH" /> Dinheiro {{ fulfillment === 'DELIVERY' ? 'na entrega' : 'no levantamento' }}</label>
            <div v-if="selectedPaymentType === 'TRANSFER'" v-for="method in menu.payment_methods" :key="method.id" class="payment-method-option"><label><input v-model.number="selectedPaymentMethodId" type="radio" name="payment_method" :value="method.id" required /><span><b>{{ method.label }}</b><small v-if="method.account_holder">Titular: {{ method.account_holder }}</small><code>{{ method.value }}</code></span></label><button type="button" class="icon-button" :aria-label="`Copiar dados de ${method.label}`" title="Copiar dados" @click="copyPaymentValue(method)"><Copy :size="15" /></button></div>
            <p v-if="selectedPaymentType === 'CASH'" class="checkout-note">O pagamento será feito {{ fulfillment === 'DELIVERY' ? 'quando receberes a encomenda' : 'no levantamento' }}.</p>
          </fieldset>
          <p v-else-if="fulfillment !== 'DINE_IN'" class="form-error">Este restaurante ainda não configurou métodos de pagamento.</p>
          <label>O teu nome<input v-model.trim="customerName" required minlength="2" maxlength="120" autocomplete="name" /></label>
          <label>Telefone ou WhatsApp<input v-model.trim="customerPhone" required minlength="5" maxlength="40" autocomplete="tel" /></label>
          <fieldset><legend>Como queres receber?</legend><label class="choice-row"><input v-model="fulfillment" type="radio" value="PICKUP" /> Levantar no restaurante</label><label v-if="menu.offers_delivery" class="choice-row"><input v-model="fulfillment" type="radio" value="DELIVERY" /> Entrega</label><label v-if="menu.accepts_postpaid" class="choice-row"><input v-model="fulfillment" type="radio" value="DINE_IN" /> Consumir no restaurante e pagar depois</label></fieldset>
          <label v-if="fulfillment === 'DINE_IN'">Mesa<input v-model.trim="tableReference" required maxlength="30" placeholder="Ex.: 4" /></label>
          <label v-if="fulfillment === 'DELIVERY'">Morada de entrega<input v-model.trim="deliveryAddress" required maxlength="500" autocomplete="street-address" /></label>
          <label v-if="fulfillment !== 'DINE_IN' && selectedPaymentType === 'TRANSFER'">Comprovativo de transferência<input type="file" required accept="application/pdf,image/png,image/jpeg,image/webp" @change="selectProof" /><small>PDF, PNG, JPEG ou WebP · até 10 MB</small></label>
          <p v-if="orderError" class="form-error" role="alert">{{ orderError }}</p>
          <button class="button primary full" :disabled="sending || (fulfillment !== 'DINE_IN' && selectedPaymentType === 'TRANSFER' && (!menu.payment_methods.length || !selectedPaymentMethodId))">{{ sending ? 'A enviar pedido…' : 'Enviar pedido' }}</button>
          <p class="checkout-note">{{ fulfillment === 'DINE_IN' ? 'O restaurante recebe o pedido da mesa e regista o pagamento quando for recebido.' : selectedPaymentType === 'CASH' ? 'O restaurante vai confirmar a encomenda; o pagamento fica para a entrega ou levantamento.' : 'O restaurante vai confirmar o comprovativo antes de preparar o pedido.' }}</p>
        </form>
      </section>
    </div>
  </main>
</template>
