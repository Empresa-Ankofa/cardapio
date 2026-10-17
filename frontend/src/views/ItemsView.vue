<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import { ArrowLeft, ArrowRight, Check, Edit3, Plus, Trash2, Utensils, X } from '@lucide/vue'
import { api, send, uploadFile } from '../services/api'
import { feedback } from '../services/feedback'
import ConfirmDialog from '../components/ConfirmDialog.vue'
import type { Menu, MenuCategory, MenuItem } from '../types'
const route = useRoute()
const confirmDialog = ref<InstanceType<typeof ConfirmDialog> | null>(null)
const menuId = Number(route.params.id)
const menu = ref<Menu | null>(null)
const categories = ref<MenuCategory[]>([])
const items = ref<MenuItem[]>([])
const error = ref('')
const busy = ref(false)
const uploadingImage = ref(false)
const categoryName = ref('')
const editingCategory = ref<number | null>(null)
const editingItem = ref<number | null>(null)
const showItemForm = ref(false)
const itemForm = ref({ name: '', description: '', price: '', category_id: '', image_url: '', is_available: true, sort_order: 0 })
const grouped = computed(() => categories.value.map(category => ({ ...category, products: items.value.filter(item => item.category_id === category.id) })))
const uncategorized = computed(() => items.value.filter(item => !item.category_id))
async function load() {
  try { [menu.value, categories.value, items.value] = await Promise.all([api<Menu>(`/menus/${menuId}`), api<MenuCategory[]>(`/menus/${menuId}/categories`), api<MenuItem[]>(`/menus/${menuId}/items`)]) }
  catch (e) { error.value = (e as Error).message }
}
async function saveCategory() {
  if (!categoryName.value.trim()) return
  try {
    const editing = Boolean(editingCategory.value)
    if (editingCategory.value) await send(`/categories/${editingCategory.value}`, 'PATCH', { name: categoryName.value.trim() })
    else await send(`/menus/${menuId}/categories`, 'POST', { name: categoryName.value.trim(), sort_order: categories.value.length })
    categoryName.value = ''; editingCategory.value = null; await load()
    void feedback.success(editing ? 'Categoria atualizada' : 'Categoria adicionada')
  } catch (e) { error.value = (e as Error).message }
}
async function deleteCategory(category: MenuCategory) {
  if (!await confirmDialog.value?.open('Eliminar esta categoria?', `Os produtos de “${category.name}” ficam sem categoria.`, 'Eliminar categoria')) return
  try { await send(`/categories/${category.id}`, 'DELETE'); await load(); void feedback.success('Categoria eliminada') } catch (e) { error.value = (e as Error).message }
}
function startItem(item?: MenuItem) {
  editingItem.value = item?.id ?? null
  itemForm.value = item ? { name: item.name, description: item.description ?? '', price: String(item.price), category_id: item.category_id ? String(item.category_id) : '', image_url: item.image_url ?? '', is_available: item.is_available, sort_order: item.sort_order } : { name: '', description: '', price: '', category_id: '', image_url: '', is_available: true, sort_order: items.value.length }
  showItemForm.value = true
}
async function uploadItemImage(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  uploadingImage.value = true
  try {
    const result = await uploadFile<{ url: string }>(`/uploads/menus/${menuId}`, file)
    itemForm.value.image_url = result.url
    void feedback.success('Imagem carregada', 'Guarda o produto para a associar ao cardápio.')
  } catch (e) { error.value = (e as Error).message }
  finally { uploadingImage.value = false; input.value = '' }
}
async function saveItem() {
  busy.value = true; error.value = ''
  try {
    const editing = Boolean(editingItem.value)
    const data = { ...itemForm.value, price: Number(itemForm.value.price), category_id: itemForm.value.category_id ? Number(itemForm.value.category_id) : null, image_url: itemForm.value.image_url || null }
    if (editingItem.value) await send(`/items/${editingItem.value}`, 'PATCH', data)
    else await send(`/menus/${menuId}/items`, 'POST', data)
    showItemForm.value = false; await load(); void feedback.success(editing ? 'Produto atualizado' : 'Produto adicionado')
  } catch (e) { error.value = (e as Error).message } finally { busy.value = false }
}
async function toggleItem(item: MenuItem) { try { await send(`/items/${item.id}`, 'PATCH', { is_available: !item.is_available }); await load(); void feedback.success(item.is_available ? 'Produto indisponível' : 'Produto disponível') } catch (e) { error.value = (e as Error).message } }
async function deleteItem(item: MenuItem) { if (!await confirmDialog.value?.open('Eliminar este produto?', `“${item.name}” será removido do menu.`, 'Eliminar produto')) return; try { await send(`/items/${item.id}`, 'DELETE'); await load(); void feedback.success('Produto eliminado') } catch (e) { error.value = (e as Error).message } }
function money(value: string | number) { return new Intl.NumberFormat('pt-AO', { style: 'currency', currency: 'AOA', maximumFractionDigits: 2 }).format(Number(value)) }
onMounted(load)
</script>
<template>
  <section class="page-content">
    <ConfirmDialog ref="confirmDialog" />
    <div class="backline"><RouterLink to="/app/menus" class="text-link"><ArrowLeft :size="15" /> Voltar aos menus</RouterLink></div>
    <div class="page-title-row"><div><span class="kicker">GESTÃO DO CARDÁPIO</span><h1>{{ menu?.name ?? 'Produtos e categorias' }}</h1><p class="muted">Organiza as secções e os pratos que chegam à mesa.</p></div><button class="button primary" @click="startItem()"><Plus :size="17" /> Adicionar produto</button></div>
    <p v-if="error" class="form-error">{{ error }}</p>
    <div class="category-toolbar"><div class="category-add"><input v-model="categoryName" :placeholder="editingCategory ? 'Editar categoria…' : 'Nova categoria'" maxlength="120" @keyup.enter="saveCategory" /><button class="icon-button" :title="editingCategory ? 'Guardar categoria' : 'Adicionar categoria'" @click="saveCategory"><Check v-if="editingCategory" :size="17" /><Plus v-else :size="17" /></button><button v-if="editingCategory" class="icon-button" title="Cancelar" @click="editingCategory = null; categoryName = ''"><X :size="17" /></button></div><div class="category-tags"><span v-for="category in categories" :key="category.id" class="category-tag"><button @click="editingCategory = category.id; categoryName = category.name">{{ category.name }}</button><button title="Eliminar categoria" @click="deleteCategory(category)"><X :size="13" /></button></span></div></div>
    <div v-if="menu && !menu.is_published && items.length" class="next-step-banner"><div><b>O cardápio já tem produtos.</b><p>Publica-o quando estiver pronto para os teus clientes.</p></div><RouterLink to="/app/menus" class="button small outline">Rever e publicar <ArrowRight :size="15" /></RouterLink></div>
    <form v-if="showItemForm" class="editor-panel item-editor" @submit.prevent="saveItem">
      <div class="panel-heading"><div><span class="kicker">{{ editingItem ? 'ATUALIZAR PRATO' : 'NOVO PRATO' }}</span><h2>{{ editingItem ? 'Editar produto' : 'Adicionar ao menu' }}</h2></div><button type="button" class="icon-button" aria-label="Fechar" @click="showItemForm = false"><X :size="18" /></button></div>
      <div class="menu-form">
        <label>Nome<input v-model.trim="itemForm.name" required maxlength="160" /></label>
        <label>Preço (AOA)<input v-model="itemForm.price" type="number" min="0" step="0.01" required /></label>
        <label>Categoria<select v-model="itemForm.category_id"><option value="">Sem categoria</option><option v-for="category in categories" :key="category.id" :value="String(category.id)">{{ category.name }}</option></select></label>
        <label>Ordem<input v-model.number="itemForm.sort_order" type="number" /></label>
        <label class="wide">Descrição<textarea v-model.trim="itemForm.description" rows="2" maxlength="1000" /></label>
        <label class="wide">Carregar fotografia<input type="file" accept="image/png,image/jpeg,image/webp" :disabled="uploadingImage" @change="uploadItemImage" /><small>{{ itemForm.image_url ? 'Imagem atual mantida se não escolheres outra.' : 'PNG, JPEG ou WebP · até 5 MB' }}</small></label>
        <label class="check-label"><input v-model="itemForm.is_available" type="checkbox" /> Disponível para clientes</label>
        <div class="form-actions wide"><button class="button primary" :disabled="busy || uploadingImage">{{ busy ? 'A guardar…' : 'Guardar produto' }}</button><button type="button" class="button quiet" @click="showItemForm = false">Cancelar</button></div>
      </div>
    </form>
    <div v-if="!items.length" class="empty-state compact-empty"><span class="empty-mark"><Utensils :size="22" /></span><h3>A lista ainda está vazia.</h3><p>Adiciona o primeiro prato ou bebida a este menu.</p><button class="button primary" @click="startItem()"><Plus :size="16" /> Adicionar produto</button></div>
    <section v-for="group in grouped" :key="group.id" class="item-section"><div class="section-heading"><div><span class="kicker">{{ group.products.length }} ITENS</span><h2>{{ group.name }}</h2></div><button class="text-link" @click="startItem()"><Plus :size="15" /> Adicionar aqui</button></div><div v-if="group.products.length" class="item-list"><article v-for="item in group.products" :key="item.id" class="item-row"><img v-if="item.image_url" :src="item.image_url" :alt="''" class="item-image" /><span v-else class="item-image image-placeholder"><Utensils :size="17" /></span><div class="item-copy"><b>{{ item.name }}</b><p>{{ item.description || 'Sem descrição' }}</p></div><strong class="item-price">{{ money(item.price) }}</strong><span class="availability" :class="item.is_available ? 'available' : 'unavailable'">{{ item.is_available ? 'Disponível' : 'Indisponível' }}</span><div class="row-tools"><button class="icon-button" :title="item.is_available ? 'Marcar indisponível' : 'Marcar disponível'" @click="toggleItem(item)"><Check :size="16" /></button><button class="icon-button" title="Editar" @click="startItem(item)"><Edit3 :size="16" /></button><button class="icon-button danger-hover" title="Eliminar" @click="deleteItem(item)"><Trash2 :size="16" /></button></div></article></div><p v-else class="muted section-empty">Ainda não há produtos nesta categoria.</p></section>
    <section v-if="uncategorized.length" class="item-section"><div class="section-heading"><div><span class="kicker">{{ uncategorized.length }} ITENS</span><h2>Sem categoria</h2></div></div><div class="item-list"><article v-for="item in uncategorized" :key="item.id" class="item-row"><span class="item-image image-placeholder"><Utensils :size="17" /></span><div class="item-copy"><b>{{ item.name }}</b><p>{{ item.description }}</p></div><strong class="item-price">{{ money(item.price) }}</strong><span class="availability" :class="item.is_available ? 'available' : 'unavailable'">{{ item.is_available ? 'Disponível' : 'Indisponível' }}</span><div class="row-tools"><button class="icon-button" title="Editar" @click="startItem(item)"><Edit3 :size="16" /></button><button class="icon-button danger-hover" title="Eliminar" @click="deleteItem(item)"><Trash2 :size="16" /></button></div></article></div></section>
  </section>
</template>
