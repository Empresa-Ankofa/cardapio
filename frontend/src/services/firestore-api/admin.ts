import { collection, doc, getCountFromServer, orderBy, query, runTransaction, setDoc, updateDoc, where, writeBatch } from 'firebase/firestore'
import { db } from '../firebase'
import { fail } from './errors'
import { downloadFile } from './cloudinary'
import { recordAudit } from './audit'
import { createPlatformAccount } from './team'
import {
  byNumber, findAll, findUserById, getById, isEmail, newestFirst, newId, nowIso, numericParam, periodRange, requireAdmin, text,
  type Data, type RequestContext,
} from './shared'

const count = async (name: string, ...filters: ReturnType<typeof where>[]) =>
  (await getCountFromServer(query(collection(db, name), ...filters))).data().count

export async function dashboard() {
  requireAdmin('reports')
  const [users, menus, publishedMenus, pendingRequests, activePlans] = await Promise.all([
    count('users'), count('menus'), count('menus', where('is_published', '==', true)),
    count('upgrade_requests', where('status', '==', 'PENDING')), count('plans', where('is_active', '==', true)),
  ])
  return { users, menus, published_menus: publishedMenus, pending_requests: pendingRequests, active_plans: activePlans }
}

// ---- Utilizadores ----

export async function listUsers() {
  requireAdmin('users')
  const [users, subscriptions, plans, menus] = await Promise.all([findAll('users'), findAll('subscriptions'), findAll('plans'), findAll('menus')])
  const planNames = new Map(plans.map(plan => [Number(plan.id), plan.name]))
  const subscriptionByOwner = new Map(subscriptions.filter(item => item.status === 'ACTIVE').map(item => [Number(item.user_id), item]))
  const menuCount = new Map<number, number>()
  menus.forEach(menu => menuCount.set(Number(menu.user_id), (menuCount.get(Number(menu.user_id)) ?? 0) + 1))
  return users.filter(user => user.status !== 'REMOVED').sort(newestFirst).map(user => ({
    id: user.id, name: user.name, email: user.email, role: user.role, status: user.status, created_at: user.created_at ?? null,
    plan: planNames.get(Number(subscriptionByOwner.get(Number(user.id))?.plan_id)) ?? null,
    menu_count: menuCount.get(Number(user.id)) ?? 0,
  }))
}

export async function createOwner({ body }: RequestContext) {
  requireAdmin('users')
  const name = text(body.name, 'O nome', 2, 120)
  const companyName = text(body.company_name, 'O nome da empresa', 2, 160)
  if (!isEmail(body.email)) throw fail(400, 'Indica um email válido.')
  const email = String(body.email).toLowerCase().trim()
  const [freePlan] = await findAll('plans', where('slug', '==', 'free'), where('is_active', '==', true))
  if (!freePlan) throw fail(400, 'O plano Free não está configurado.')
  const created = await createPlatformAccount(email, { name, role: 'OWNER', company_owner_id: null, can_manage_orders: false })
  const batch = writeBatch(db)
  batch.set(doc(db, 'subscriptions', String(created.id)), { user_id: created.id, plan_id: Number(freePlan.id), status: 'ACTIVE', started_at: nowIso(), expires_at: null })
  batch.set(doc(db, 'companies', String(created.id)), {
    company_name: companyName, owner_status: 'ACTIVE', logo_url: null, profile_image_url: null,
    offers_delivery: false, accepts_cash: false, accepts_postpaid: false, payment_instructions: null, payment_methods: [],
  }, { merge: true })
  await batch.commit()
  return { id: created.id, name, email, company_name: companyName, role: 'OWNER', status: 'ACTIVE', initial_password: created.initialPassword }
}

export async function setUserStatus({ params, body }: RequestContext) {
  const admin = requireAdmin('users')
  const id = numericParam(params.id)
  const status = body.status
  if (status !== 'ACTIVE' && status !== 'BLOCKED') throw fail(400, 'Estado inválido.')
  if (id === Number(admin.id) && status === 'BLOCKED') throw fail(403, 'Não podes bloquear a tua própria conta.')
  const target = await findUserById(id)
  if (!target || target.data.status === 'REMOVED') throw fail(400, 'Utilizador não encontrado.')
  if (target.data.role === 'ADMIN' && target.data.status === 'ACTIVE' && status === 'BLOCKED') {
    const activeAdmins = (await findAll('users', where('role', '==', 'ADMIN'))).filter(user => user.status === 'ACTIVE')
    if (activeAdmins.length <= 1) throw fail(409, 'Não podes bloquear o último administrador ativo.')
  }
  await updateDoc(target.ref, { status })
  if (target.data.role === 'OWNER') await setDoc(doc(db, 'companies', String(id)), { owner_status: status }, { merge: true })
  return { id, status }
}

// ---- Planos ----

export async function listAllPlans() {
  requireAdmin('plans')
  const [plans, subscriptions] = await Promise.all([findAll('plans'), findAll('subscriptions', where('status', '==', 'ACTIVE'))])
  return plans.map(plan => ({
    ...plan, subscriptions: subscriptions.filter(item => Number(item.plan_id) === Number(plan.id)).length,
  })).sort(byNumber('price'))
}

function planFields(body: Data, partial: boolean) {
  const fields: Data = {}
  const has = (key: string) => body[key] !== undefined
  if (!partial || has('name')) fields.name = text(body.name, 'O nome', partial ? 2 : 1, 100)
  if (!partial || has('slug')) {
    const slug = String(body.slug ?? '').trim()
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slug.length > 80) throw fail(400, 'Slug inválido.')
    fields.slug = slug
  }
  if (!partial || has('description')) fields.description = String(body.description ?? '').slice(0, 500)
  if (!partial || has('price')) {
    const price = Number(body.price)
    if (!Number.isFinite(price) || price < 0) throw fail(400, 'Preço inválido.')
    fields.price = Math.round(price * 100) / 100
  }
  if (!partial || has('currency')) {
    const currency = String(body.currency ?? '')
    if (!/^[A-Za-z]{3}$/.test(currency)) throw fail(400, 'Moeda inválida.')
    fields.currency = currency.toUpperCase()
  }
  if (has('max_menus') || !partial) {
    const max = body.max_menus ?? null
    if (max !== null && (!Number.isInteger(max) || max < 1)) throw fail(400, 'Limite de menus inválido.')
    fields.max_menus = max
  }
  if (has('is_active')) fields.is_active = Boolean(body.is_active)
  else if (!partial) fields.is_active = true
  return fields
}

async function assertUniquePlanSlug(slug: string, exceptId?: number) {
  const existing = await findAll('plans', where('slug', '==', slug))
  if (existing.some(plan => Number(plan.id) !== exceptId)) throw fail(409, 'Este slug já existe.')
}

export async function createPlan({ body }: RequestContext) {
  requireAdmin('plans')
  const fields = planFields(body, false)
  await assertUniquePlanSlug(fields.slug)
  const id = newId()
  await setDoc(doc(db, 'plans', String(id)), { id, ...fields, created_at: nowIso() })
  return { id }
}

export async function updatePlan({ params, body }: RequestContext) {
  requireAdmin('plans')
  const id = numericParam(params.id)
  const fields = planFields(body, true)
  if (!Object.keys(fields).length) throw fail(400, 'Indica os campos a atualizar.')
  if (!await getById('plans', id)) throw fail(400, 'Plano não encontrado.')
  if (fields.slug) await assertUniquePlanSlug(fields.slug, id)
  await updateDoc(doc(db, 'plans', String(id)), fields)
  return { id }
}

// ---- Solicitações de plano ----

export async function listRequests() {
  requireAdmin('requests')
  const requests = await findAll('upgrade_requests')
  return requests.sort(newestFirst).map(request => ({
    id: request.id, user_id: request.user_id, owner_name: request.owner_name, email: request.email,
    current_plan_id: request.current_plan_id, current_plan: request.current_plan,
    requested_plan_id: request.requested_plan_id, requested_plan: request.requested_plan,
    price: request.price, currency: request.currency, payment_method_label: request.payment_method_label ?? null,
    has_proof: Boolean(request.proof_url), status: request.status, message: request.message ?? null,
    admin_note: request.admin_note ?? null, created_at: request.created_at,
  }))
}

export async function requestProof({ params }: RequestContext) {
  requireAdmin('requests')
  const id = numericParam(params.id)
  const request = await getById('upgrade_requests', id)
  const blob = await downloadFile(request?.proof_url, 'Comprovativo não disponível para esta solicitação.')
  await recordAudit({ route: '/admin/requests/:id/proof', method: 'GET', outcome: 'SUCCESS', httpStatus: 200, entityId: String(id) })
  return blob
}

export async function decideRequest({ params, body }: RequestContext) {
  const admin = requireAdmin('requests')
  const id = numericParam(params.id)
  const status = body.status
  if (status !== 'APPROVED' && status !== 'REJECTED') throw fail(400, 'Decisão inválida.')
  const note = String(body.admin_note ?? '').trim()
  if (status === 'REJECTED' && note.length < 3) throw fail(400, 'Indica o motivo da rejeição, com pelo menos 3 caracteres.')
  if (note.length > 1000) throw fail(400, 'A nota é demasiado longa.')
  const request = await getById('upgrade_requests', id)
  if (!request) throw fail(400, 'Solicitação não encontrada.')
  if (Number(request.user_id) === Number(admin.id)) throw fail(403, 'Não podes aprovar a tua própria solicitação.')
  const owner = status === 'APPROVED' ? await findUserById(Number(request.user_id)) : null
  await runTransaction(db, async transaction => {
    const requestRef = doc(db, 'upgrade_requests', String(id))
    const current = (await transaction.get(requestRef)).data()
    if (!current) throw fail(400, 'Solicitação não encontrada.')
    if (current.status !== 'PENDING') throw fail(409, 'Esta solicitação já foi resolvida.')
    if (status === 'APPROVED') {
      if (!owner || owner.data.role !== 'OWNER' || owner.data.status !== 'ACTIVE') throw fail(409, 'O proprietário não está elegível para ativação.')
      const subscriptionRef = doc(db, 'subscriptions', String(request.user_id))
      const subscription = (await transaction.get(subscriptionRef)).data()
      if (!subscription || subscription.status !== 'ACTIVE' || Number(subscription.plan_id) !== Number(current.current_plan_id)) {
        throw fail(409, 'A subscrição mudou desde a criação do pedido.')
      }
      const plan = (await transaction.get(doc(db, 'plans', String(current.requested_plan_id)))).data()
      if (!plan?.is_active) throw fail(409, 'O plano solicitado está inativo e não pode ser aprovado.')
      transaction.update(subscriptionRef, { plan_id: Number(current.requested_plan_id), status: 'ACTIVE', started_at: nowIso(), expires_at: null })
    }
    transaction.update(requestRef, { status, admin_note: note || null, resolved_at: nowIso(), resolved_by: admin.id })
  })
  return { id, status }
}

// ---- Métodos de pagamento da plataforma ----

export async function adminPaymentMethods() {
  requireAdmin('plans')
  const settings = await getById('settings', 'platform')
  return [...(settings?.payment_methods ?? [])].sort(byNumber('sort_order'))
}

export async function replacePaymentMethods({ body }: RequestContext) {
  requireAdmin('plans')
  if (!Array.isArray(body.payment_methods) || body.payment_methods.length > 10) throw fail(400, 'Métodos de pagamento inválidos.')
  const methods = body.payment_methods.map((method: Data, index: number) => ({
    id: newId() + index,
    method_type: ['IBAN', 'EXPRESS', 'OTHER'].includes(method.method_type) ? method.method_type : 'OTHER',
    label: String(method.label ?? '').trim().slice(0, 120),
    value: String(method.value ?? '').trim().slice(0, 500),
    account_holder: method.method_type === 'IBAN' ? String(method.account_holder ?? '').trim().slice(0, 120) || null : null,
    sort_order: index,
  }))
  if (methods.some((method: Data) => method.label.length < 2 || method.value.length < 2 || (method.method_type === 'IBAN' && !method.account_holder))) {
    throw fail(400, 'Preenche o nome, os dados e o titular de cada IBAN.')
  }
  await setDoc(doc(db, 'settings', 'platform'), { payment_methods: methods }, { merge: true })
  return { message: 'Métodos de pagamento da plataforma atualizados.' }
}

// ---- Relatório da plataforma ----

function inPeriod(range: { startIso: string; endIso: string }) {
  return [where('created_at', '>=', range.startIso), where('created_at', '<', range.endIso), orderBy('created_at', 'desc')]
}

export async function platformReport({ query: q }: RequestContext) {
  requireAdmin('reports')
  const range = periodRange(q.get('period'), q.get('date'), 'month')
  const [users, menus, orders, upgrades, audits, owners] = await Promise.all([
    findAll('users', ...inPeriod(range)), findAll('menus', ...inPeriod(range)), findAll('orders', ...inPeriod(range)),
    findAll('upgrade_requests', ...inPeriod(range)), findAll('audit_logs', ...inPeriod(range)),
    findAll('users', where('role', '==', 'OWNER')),
  ])
  const group = <T extends Data>(rows: T[], key: (row: T) => string, init: (row: T) => Data, add: (target: Data, row: T) => void) => {
    const map = new Map<string, Data>()
    rows.forEach(row => { const k = key(row); if (!map.has(k)) map.set(k, init(row)); add(map.get(k)!, row) })
    return [...map.values()]
  }
  const paidStatuses = ['APPROVED', 'PREPARING', 'READY', 'COMPLETED']
  const accounts = group(users.filter(user => user.status !== 'REMOVED'), user => `${user.role}|${user.status}`,
    user => ({ role: user.role, status: user.status, total: 0 }), target => { target.total += 1 })
  const orderGroups = group(orders, order => `${order.currency}|${order.status}`, order => ({ currency: order.currency, status: order.status, total: 0, revenue: 0 }),
    (target, order) => { target.total += 1; if (paidStatuses.includes(order.status)) target.revenue += Number(order.total) })
  const upgradeGroups = group(upgrades, request => `${request.currency}|${request.status}`,
    request => ({ currency: request.currency, status: request.status, total: 0, revenue: 0 }),
    (target, request) => { target.total += 1; if (request.status === 'APPROVED') target.revenue += Number(request.price ?? 0) })
  const auditActions = group(audits, log => `${log.action}|${log.entity_type}|${log.outcome}`,
    log => ({ action: log.action, entity_type: log.entity_type, outcome: log.outcome, total: 0 }), target => { target.total += 1 })
    .sort((a, b) => b.total - a.total).slice(0, 20)
  const companyById = new Map<number, Data>(await Promise.all(owners.map(async owner => [Number(owner.id), (await getById('companies', owner.id)) ?? {}] as [number, Data])))
  const topRestaurants = owners.filter(owner => owner.status !== 'REMOVED').map(owner => {
    const ownerOrders = orders.filter(order => Number(order.company_owner_id) === Number(owner.id))
    return {
      owner_id: owner.id, restaurant_owner: owner.name, company_name: companyById.get(Number(owner.id))?.company_name ?? null,
      orders_count: ownerOrders.length,
      revenue: ownerOrders.filter(order => paidStatuses.includes(order.status)).reduce((sum, order) => sum + Number(order.total), 0),
      currency: ownerOrders.map(order => order.currency).sort().pop() ?? 'AOA',
    }
  }).sort((a, b) => b.orders_count - a.orders_count || b.revenue - a.revenue).slice(0, 20)
  const platformStaff = group(audits.filter(log => log.actor_role === 'PLATFORM_STAFF'), log => String(log.actor_user_id),
    log => ({ id: log.actor_user_id, name: log.actor_name, actions: 0, failed_actions: 0 }),
    (target, log) => { target.actions += 1; if (log.outcome === 'FAILURE') target.failed_actions += 1 })
    .sort((a, b) => b.actions - a.actions).slice(0, 20)
  return {
    period: range.period, date: range.date, start_date: range.startDate,
    accounts,
    menus: { total: menus.length, published: menus.filter(menu => menu.is_published).length },
    orders: orderGroups, upgrades: upgradeGroups, audit_actions: auditActions,
    top_restaurants: topRestaurants, platform_staff: platformStaff,
  }
}

