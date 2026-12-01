import { deleteDoc, doc, getCountFromServer, query, collection, runTransaction, setDoc, updateDoc, where, writeBatch } from 'firebase/firestore'
import { db } from '../firebase'
import { fail } from './errors'
import { deleteFiles, uploadToCloudinary } from './cloudinary'
import {
  byNumber, byText, currentUser, findAll, getById, menuOwnerId, newId, nowIso, numericParam, optionalText, restaurantOwnerId, text,
  type Data, type RequestContext,
} from './shared'
import type { UploadProgress } from '../media-loading'

function normalizeSlug(value: unknown) {
  return String(value ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
}

function validateSlug(slug: string) {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slug.length > 160) throw fail(400, 'O endereço público precisa de pelo menos uma letra ou número.')
}

function validateUrl(value: unknown) {
  if (value === undefined || value === null || value === '') return
  if (typeof value !== 'string' || !/^https?:\/\//i.test(value) || value.length > 2048) throw fail(400, 'Carrega o ficheiro pelo seletor de ficheiros.')
}

async function ownedMenu(id: number, ownerId: number) {
  const menu = await getById('menus', id)
  if (!menu || Number(menu.user_id) !== ownerId) throw fail(404, 'Menu não encontrado.')
  return menu
}

async function countItems(menuId: number) {
  const snapshot = await getCountFromServer(query(collection(db, 'items'), where('menu_id', '==', menuId)))
  return snapshot.data().count
}

/** Garante que o plano do dono permite mais um menu. */
async function assertMenuCapacity(ownerId: number) {
  const subscription = await getById('subscriptions', ownerId)
  const active = subscription?.status === 'ACTIVE' && (!subscription.expires_at || subscription.expires_at > nowIso())
  if (!subscription || !active) throw fail(403, 'Não existe uma subscrição ativa.')
  const plan = await getById('plans', subscription.plan_id)
  const limit = plan?.max_menus ?? null
  if (limit === null) return
  const used = (await getCountFromServer(query(collection(db, 'menus'), where('user_id', '==', ownerId)))).data().count
  if (used >= Number(limit)) throw fail(403, 'Atingiste o limite de menus do teu plano.', 'MENU_LIMIT_REACHED')
}

// ---- Ficheiros sem uso (Cloudinary) ----

/** Apaga ficheiros antigos, exceto os que ainda são usados pelo restaurante (ex.: logótipo partilhado). */
export async function deleteUnusedFiles(ownerId: number, urls: (string | null | undefined)[]) {
  const candidates = urls.filter((url): url is string => Boolean(url))
  if (!candidates.length) return
  try {
    const [menus, company] = await Promise.all([findAll('menus', where('user_id', '==', ownerId)), getById('companies', ownerId)])
    const inUse = new Set([company?.logo_url, company?.profile_image_url, ...menus.flatMap(menu => [menu.logo_url, menu.cover_url, menu.video_url])])
    deleteFiles(candidates.filter(url => !inUse.has(url)))
  } catch { /* limpeza é best effort */ }
}

// ---- Menu público em snapshot ----
// Cada menu publicado tem um documento public_menus/{slug} com tudo o que a página pública precisa.
// Uma visita custa 2 leituras (snapshot + empresa) em vez de 10 + 1 por produto.

async function buildPublicPayload(menu: Data, ownerMenus: Data[]) {
  const ownerId = Number(menu.user_id)
  const [subscription, categories, items] = await Promise.all([
    getById('subscriptions', ownerId),
    findAll('categories', where('menu_id', '==', Number(menu.id))),
    findAll('items', where('menu_id', '==', Number(menu.id))),
  ])
  const plan = subscription?.status === 'ACTIVE' ? await getById('plans', subscription.plan_id) : null
  const categoryNames = new Map(categories.map(category => [Number(category.id), category.name]))
  return {
    menu_id: Number(menu.id),
    user_id: ownerId,
    name: menu.name,
    slug: menu.slug,
    description: menu.description ?? null,
    menu_logo_url: menu.logo_url ?? null,
    cover_url: menu.cover_url ?? null,
    video_url: menu.video_url ?? null,
    phone: menu.phone ?? null,
    address: menu.address ?? null,
    currency: plan?.currency ?? null,
    published_menus: ownerMenus.filter(item => item.is_published).map(item => ({ name: item.name, slug: item.slug })).sort(byText('name')),
    categories: categories
      .map(category => ({ id: category.id, name: category.name, description: category.description ?? null, sort_order: category.sort_order ?? 0 }))
      .sort((a, b) => byNumber('sort_order')(a, b) || byText('name')(a, b)),
    items: items
      .map(item => ({
        id: item.id, name: item.name, description: item.description ?? null, price: item.price, image_url: item.image_url ?? null,
        is_available: Boolean(item.is_available), sort_order: item.sort_order ?? 0,
        category_name: item.category_id ? categoryNames.get(Number(item.category_id)) ?? null : null,
      }))
      .sort((a, b) => byNumber('sort_order')(a, b) || byText('name')(a, b)),
    updated_at: nowIso(),
  }
}

async function writePublicMenu(menu: Data, ownerMenus: Data[]) {
  try {
    if (menu.is_published) await setDoc(doc(db, 'public_menus', menu.slug), await buildPublicPayload(menu, ownerMenus))
    else await deleteDoc(doc(db, 'public_menus', menu.slug))
  } catch { /* o snapshot é uma otimização: a página pública tem alternativa */ }
}

/** Atualiza o snapshot de um menu (após mudanças em categorias/produtos). */
async function refreshPublicMenu(menuId: number) {
  const menu = await getById('menus', menuId)
  if (!menu?.is_published) return
  await writePublicMenu(menu, await findAll('menus', where('user_id', '==', Number(menu.user_id))))
}

/** Atualiza os snapshots de todos os menus do restaurante (nomes/publicação mudam a lista "outros menus"). */
async function refreshOwnerPublicMenus(ownerId: number) {
  try {
    const menus = await findAll('menus', where('user_id', '==', ownerId))
    await Promise.all(menus.map(menu => writePublicMenu(menu, menus)))
  } catch { /* best effort */ }
}

let snapshotsChecked = false
/** Uma vez por sessão: cria snapshots que faltem (ex.: menus criados antes desta otimização). */
async function ensurePublicMenus(menus: Data[]) {
  if (snapshotsChecked) return
  snapshotsChecked = true
  try {
    for (const menu of menus.filter(item => item.is_published)) {
      if (!await getById('public_menus', menu.slug)) await writePublicMenu(menu, menus)
    }
  } catch { /* best effort */ }
}

// ---- Menus ----

export async function listMenus() {
  const ownerId = menuOwnerId(currentUser(), true)
  const menus = await findAll('menus', where('user_id', '==', ownerId))
  void ensurePublicMenus(menus)
  const withCounts: Data[] = await Promise.all(menus.map(async menu => ({ ...menu, product_count: await countItems(Number(menu.id)) })))
  return withCounts.sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)))
}

export async function createMenu({ body }: RequestContext) {
  const ownerId = menuOwnerId(currentUser())
  const name = text(body.name, 'O nome', 2, 160)
  const slug = normalizeSlug(body.slug)
  validateSlug(slug)
  if (body.logo_url || body.cover_url || body.video_url) throw fail(400, 'Carrega as imagens e o vídeo pelo seletor de ficheiros.')
  await assertMenuCapacity(ownerId)
  const id = newId()
  const now = nowIso()
  await runTransaction(db, async transaction => {
    const slugRef = doc(db, 'slugs', slug)
    if ((await transaction.get(slugRef)).exists()) throw fail(409, 'Este endereço público já está em uso.')
    transaction.set(slugRef, { menu_id: id, user_id: ownerId })
    transaction.set(doc(db, 'menus', String(id)), {
      id, user_id: ownerId, name, slug,
      description: optionalText(body.description, 1500) ?? null,
      logo_url: null, cover_url: null, video_url: null,
      phone: optionalText(body.phone, 40) ?? null,
      address: optionalText(body.address, 300) ?? null,
      is_published: false, created_at: now, updated_at: now,
    })
  })
  return { id }
}

export async function getMenu({ params }: RequestContext) {
  return ownedMenu(numericParam(params.id), menuOwnerId(currentUser()))
}

export async function updateMenu({ params, body }: RequestContext) {
  const id = numericParam(params.id)
  const ownerId = menuOwnerId(currentUser())
  const current = await ownedMenu(id, ownerId)
  const changes: Data = {}
  if (body.name !== undefined) changes.name = text(body.name, 'O nome', 2, 160)
  if (body.description !== undefined) changes.description = optionalText(body.description, 1500)
  if (body.phone !== undefined) changes.phone = optionalText(body.phone, 40)
  if (body.address !== undefined) changes.address = optionalText(body.address, 300)
  for (const key of ['logo_url', 'cover_url', 'video_url']) {
    if (body[key] === undefined) continue
    validateUrl(body[key])
    changes[key] = body[key] || null
  }
  let newSlug: string | null = null
  if (body.slug !== undefined) {
    newSlug = normalizeSlug(body.slug)
    validateSlug(newSlug)
    if (newSlug !== current.slug) changes.slug = newSlug
    else newSlug = null
  }
  if (!Object.keys(changes).length && body.slug === undefined) throw fail(400, 'Indica pelo menos um campo para atualizar.')
  changes.updated_at = nowIso()
  await runTransaction(db, async transaction => {
    if (newSlug) {
      const slugRef = doc(db, 'slugs', newSlug)
      if ((await transaction.get(slugRef)).exists()) throw fail(409, 'Este endereço público já está em uso.')
      transaction.set(slugRef, { menu_id: id, user_id: ownerId })
      transaction.delete(doc(db, 'slugs', current.slug))
    }
    transaction.update(doc(db, 'menus', String(id)), changes)
  })
  if (newSlug) { try { await deleteDoc(doc(db, 'public_menus', current.slug)) } catch { /* não existia */ } }
  await refreshOwnerPublicMenus(ownerId)
  const replaced = ['logo_url', 'cover_url', 'video_url'].filter(key => key in changes && changes[key] !== current[key]).map(key => current[key])
  await deleteUnusedFiles(ownerId, replaced)
  return { id }
}

export async function deleteMenu({ params }: RequestContext) {
  const id = numericParam(params.id)
  const ownerId = menuOwnerId(currentUser())
  const menu = await ownedMenu(id, ownerId)
  const [categories, items] = await Promise.all([
    findAll('categories', where('menu_id', '==', id)),
    findAll('items', where('menu_id', '==', id)),
  ])
  const refs = [
    doc(db, 'menus', String(id)), doc(db, 'slugs', menu.slug),
    ...categories.map(item => doc(db, 'categories', String(item.id))),
    ...items.map(item => doc(db, 'items', String(item.id))),
  ]
  for (let start = 0; start < refs.length; start += 450) {
    const batch = writeBatch(db)
    refs.slice(start, start + 450).forEach(ref => batch.delete(ref))
    await batch.commit()
  }
  if (menu.is_published) { try { await deleteDoc(doc(db, 'public_menus', menu.slug)) } catch { /* não existia */ } }
  await refreshOwnerPublicMenus(ownerId)
  await deleteUnusedFiles(ownerId, [menu.logo_url, menu.cover_url, menu.video_url, ...items.map(item => item.image_url)])
  return { id }
}

export async function publishMenu({ params, body }: RequestContext) {
  if (typeof body.is_published !== 'boolean') throw fail(400, 'Indica o estado de publicação.')
  const id = numericParam(params.id)
  const ownerId = menuOwnerId(currentUser())
  await ownedMenu(id, ownerId)
  await updateDoc(doc(db, 'menus', String(id)), { is_published: body.is_published, updated_at: nowIso() })
  await refreshOwnerPublicMenus(ownerId)
  return { id, is_published: body.is_published }
}

// ---- Categorias ----

export async function listCategories({ params }: RequestContext) {
  const menuId = numericParam(params.menuId)
  await ownedMenu(menuId, menuOwnerId(currentUser()))
  const categories = await findAll('categories', where('menu_id', '==', menuId))
  return categories.sort((a, b) => byNumber('sort_order')(a, b) || byText('name')(a, b))
}

export async function createCategory({ params, body }: RequestContext) {
  const menuId = numericParam(params.menuId)
  const ownerId = menuOwnerId(currentUser())
  await ownedMenu(menuId, ownerId)
  const id = newId()
  await setDoc(doc(db, 'categories', String(id)), {
    id, menu_id: menuId, user_id: ownerId,
    name: text(body.name, 'O nome', 1, 120),
    description: optionalText(body.description, 500) ?? null,
    sort_order: Number.isInteger(body.sort_order) ? body.sort_order : 0,
    created_at: nowIso(),
  })
  await refreshPublicMenu(menuId)
  return { id }
}

async function ownedCategory(id: number, ownerId: number) {
  const category = await getById('categories', id)
  if (!category || Number(category.user_id) !== ownerId) throw fail(404, 'Categoria não encontrada.')
  return category
}

export async function updateCategory({ params, body }: RequestContext) {
  const id = numericParam(params.id)
  const category = await ownedCategory(id, menuOwnerId(currentUser()))
  const changes: Data = {}
  if (body.name !== undefined) changes.name = text(body.name, 'O nome', 1, 120)
  if (body.description !== undefined) changes.description = optionalText(body.description, 500)
  if (body.sort_order !== undefined) changes.sort_order = Number(body.sort_order) || 0
  if (!Object.keys(changes).length) throw fail(400, 'Indica pelo menos um campo para atualizar.')
  await updateDoc(doc(db, 'categories', String(id)), changes)
  await refreshPublicMenu(Number(category.menu_id))
  return { id }
}

export async function deleteCategory({ params }: RequestContext) {
  const id = numericParam(params.id)
  const category = await ownedCategory(id, menuOwnerId(currentUser()))
  const items = await findAll('items', where('category_id', '==', id))
  const batch = writeBatch(db)
  items.forEach(item => batch.update(doc(db, 'items', String(item.id)), { category_id: null }))
  batch.delete(doc(db, 'categories', String(id)))
  await batch.commit()
  await refreshPublicMenu(Number(category.menu_id))
  return { id }
}

// ---- Produtos ----

async function checkCategory(menuId: number, categoryId: unknown) {
  if (categoryId === undefined || categoryId === null) return
  const category = await getById('categories', Number(categoryId))
  if (!category || Number(category.menu_id) !== menuId) throw fail(400, 'A categoria não pertence a este menu.')
}

function price(value: unknown) {
  const parsed = Number(value)
  if (!Number.isFinite(parsed) || parsed < 0 || Math.round(parsed * 100) !== Math.round(parsed * 100 * 1000) / 1000) {
    throw fail(400, 'Indica um preço válido.')
  }
  return Math.round(parsed * 100) / 100
}

export async function listItems({ params }: RequestContext) {
  const menuId = numericParam(params.menuId)
  await ownedMenu(menuId, menuOwnerId(currentUser()))
  const items = await findAll('items', where('menu_id', '==', menuId))
  return items.sort((a, b) => byNumber('sort_order')(a, b) || byText('name')(a, b))
}

export async function createItem({ params, body }: RequestContext) {
  const menuId = numericParam(params.menuId)
  const ownerId = menuOwnerId(currentUser())
  await ownedMenu(menuId, ownerId)
  validateUrl(body.image_url)
  await checkCategory(menuId, body.category_id)
  const id = newId()
  await setDoc(doc(db, 'items', String(id)), {
    id, menu_id: menuId, user_id: ownerId,
    category_id: body.category_id ?? null,
    name: text(body.name, 'O nome', 1, 160),
    description: optionalText(body.description, 1000) ?? null,
    price: price(body.price),
    image_url: body.image_url || null,
    is_available: body.is_available ?? true,
    sort_order: Number.isInteger(body.sort_order) ? body.sort_order : 0,
    created_at: nowIso(),
  })
  await refreshPublicMenu(menuId)
  return { id }
}

async function ownedItem(id: number, ownerId: number) {
  const item = await getById('items', id)
  if (!item || Number(item.user_id) !== ownerId) throw fail(404, 'Produto não encontrado.')
  return item
}

export async function updateItem({ params, body }: RequestContext) {
  const id = numericParam(params.id)
  const ownerId = menuOwnerId(currentUser())
  const item = await ownedItem(id, ownerId)
  await checkCategory(Number(item.menu_id), body.category_id)
  const changes: Data = {}
  if (body.category_id !== undefined) changes.category_id = body.category_id
  if (body.name !== undefined) changes.name = text(body.name, 'O nome', 1, 160)
  if (body.description !== undefined) changes.description = optionalText(body.description, 1000)
  if (body.price !== undefined) changes.price = price(body.price)
  if (body.image_url !== undefined) { validateUrl(body.image_url); changes.image_url = body.image_url || null }
  if (body.is_available !== undefined) changes.is_available = Boolean(body.is_available)
  if (body.sort_order !== undefined) changes.sort_order = Number(body.sort_order) || 0
  if (!Object.keys(changes).length) throw fail(400, 'Indica pelo menos um campo para atualizar.')
  await updateDoc(doc(db, 'items', String(id)), changes)
  await refreshPublicMenu(Number(item.menu_id))
  if ('image_url' in changes && changes.image_url !== item.image_url) await deleteUnusedFiles(ownerId, [item.image_url])
  return { id }
}

export async function deleteItem({ params }: RequestContext) {
  const id = numericParam(params.id)
  const ownerId = menuOwnerId(currentUser())
  const item = await ownedItem(id, ownerId)
  await deleteDoc(doc(db, 'items', String(id)))
  await refreshPublicMenu(Number(item.menu_id))
  await deleteUnusedFiles(ownerId, [item.image_url])
  return { id }
}

// ---- Menu público ----

/** Snapshot do menu publicado (1 leitura). Sem snapshot (dados antigos), monta-o a partir das coleções. */
async function loadPublicSnapshot(slug: string): Promise<Data | null> {
  const snapshot = await getById('public_menus', slug)
  if (snapshot) return snapshot
  const [menu] = await findAll('menus', where('slug', '==', slug), where('is_published', '==', true))
  if (!menu) return null
  const ownerMenus = await findAll('menus', where('user_id', '==', Number(menu.user_id)), where('is_published', '==', true))
  return buildPublicPayload(menu, ownerMenus)
}

export async function publicMenu({ params }: RequestContext) {
  const snapshot = await loadPublicSnapshot(params.slug)
  if (!snapshot) throw fail(404, 'Menu não encontrado.')
  const company = await getById('companies', snapshot.user_id)
  if (company?.owner_status && company.owner_status !== 'ACTIVE') throw fail(404, 'Menu não encontrado.')
  return {
    name: snapshot.name,
    slug: snapshot.slug,
    description: snapshot.description,
    company_name: company?.company_name ?? snapshot.name,
    logo_url: company?.logo_url ?? snapshot.menu_logo_url ?? null,
    cover_url: snapshot.cover_url,
    video_url: snapshot.video_url,
    phone: snapshot.phone,
    address: snapshot.address,
    offers_delivery: Boolean(company?.offers_delivery),
    accepts_cash: Boolean(company?.accepts_cash),
    accepts_postpaid: Boolean(company?.accepts_postpaid),
    payment_instructions: company?.payment_instructions ?? null,
    currency: snapshot.currency,
    payment_methods: company?.payment_methods ?? [],
    published_menus: snapshot.published_menus,
    categories: snapshot.categories,
    items: snapshot.items,
  }
}

// ---- Uploads (Cloudinary) ----

export async function uploadMenuImage(context: RequestContext, report?: UploadProgress) {
  const menuId = numericParam(context.params.menuId)
  const ownerId = menuOwnerId(currentUser())
  const menu = await getById('menus', menuId)
  if (!menu || Number(menu.user_id) !== ownerId) throw fail(400, 'Este menu não pertence à tua conta.')
  return { url: await uploadToCloudinary(context.files.file, { folder: `companies/${ownerId}/menus/${menuId}` }, 'image', report) }
}

export async function uploadMenuVideo(context: RequestContext, report?: UploadProgress) {
  const menuId = numericParam(context.params.menuId)
  const ownerId = menuOwnerId(currentUser())
  const menu = await getById('menus', menuId)
  if (!menu || Number(menu.user_id) !== ownerId) throw fail(400, 'Este menu não pertence à tua conta.')
  return { url: await uploadToCloudinary(context.files.file, { folder: `companies/${ownerId}/menus/${menuId}` }, 'video', report) }
}

export async function uploadCompanyLogo(context: RequestContext, report?: UploadProgress) {
  const user = currentUser()
  let ownerId: number
  try { ownerId = restaurantOwnerId(user) } catch { throw fail(403, 'Apenas o dono ou gerente pode alterar a identidade do restaurante.') }
  const url = await uploadToCloudinary(context.files.file, { folder: `companies/${ownerId}/brand` }, 'image', report)
  const company = await getById('companies', ownerId)
  await setDoc(doc(db, 'companies', String(ownerId)), {
    company_name: company?.company_name ?? user.company_name ?? user.name, logo_url: url,
  }, { merge: true })
  if (company?.logo_url !== url) await deleteUnusedFiles(ownerId, [company?.logo_url])
  return { url }
}

export async function uploadProfileImage(context: RequestContext, report?: UploadProgress) {
  const user = currentUser()
  const url = await uploadToCloudinary(context.files.file, { folder: `users/${user.id}/profile` }, 'image', report)
  const company = await getById('companies', user.id)
  await setDoc(doc(db, 'companies', String(user.id)), {
    company_name: company?.company_name ?? user.company_name ?? user.name, profile_image_url: url,
  }, { merge: true })
  if (company?.profile_image_url !== url) await deleteUnusedFiles(Number(user.id), [company?.profile_image_url])
  return { url }
}
