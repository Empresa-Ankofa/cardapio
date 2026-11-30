import { doc, limit, orderBy, runTransaction, where, writeBatch } from 'firebase/firestore'
import { db } from '../firebase'
import { fail } from './errors'
import { downloadFile, uploadToCloudinary } from './cloudinary'
import { recordAudit } from './audit'
import { currentUser, findAll, getById, newId, nowIso, numericParam, orderOwnerId, randomHex, type Data, type RequestContext } from './shared'

const codeAlphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'

function createOrderCode() {
  return [...crypto.getRandomValues(new Uint8Array(4))].map(byte => codeAlphabet[byte & 31]).join('')
}

/** Campos visíveis ao cliente na página de acompanhamento (order_tracking/{token}). */
function trackingFields(order: Data) {
  const keys = ['order_code', 'menu_name', 'fulfillment', 'table_reference', 'payment_type', 'payment_status', 'paid_method', 'paid_at',
    'total', 'currency', 'payment_method_label', 'status', 'rejection_reason', 'created_at', 'updated_at', 'company_name', 'items']
  return Object.fromEntries(keys.map(key => [key, order[key] ?? null]))
}

// Limite simples por browser (o antigo backend limitava por IP).
function enforceLocalRateLimit() {
  try {
    const key = 'cardapio:order-attempts'
    const now = Date.now()
    const stored = JSON.parse(localStorage.getItem(key) ?? 'null') as { count: number; since: number } | null
    const current = stored && now - stored.since < 15 * 60_000 ? stored : { count: 0, since: now }
    if (current.count >= 10) throw fail(429, 'Atingiste o limite de pedidos enviados. Tenta novamente mais tarde.')
    localStorage.setItem(key, JSON.stringify({ count: current.count + 1, since: current.since }))
  } catch (error) {
    if ((error as { payload?: unknown }).payload) throw error
  }
}

// ---- POST /public/menus/:slug/orders ----

export async function createPublicOrder({ params, body, files }: RequestContext) {
  enforceLocalRateLimit()
  const proof = files.proof
  const paymentType = String(body.payment_type ?? '')
  const fulfillment = String(body.fulfillment ?? '')
  if (!['PICKUP', 'DELIVERY', 'DINE_IN'].includes(fulfillment)) throw fail(400, 'Modo de entrega inválido.')
  if (!['TRANSFER', 'CASH', 'POSTPAID'].includes(paymentType)) throw fail(400, 'Tipo de pagamento inválido.')
  const customerName = String(body.customer_name ?? '').trim()
  const customerPhone = String(body.customer_phone ?? '').trim()
  if (customerName.length < 2 || customerName.length > 120) throw fail(400, 'Indica o teu nome.')
  if (customerPhone.length < 5 || customerPhone.length > 40) throw fail(400, 'Indica um telefone válido.')
  const isTransfer = paymentType === 'TRANSFER'
  const isPostpaid = paymentType === 'POSTPAID'
  const isDineIn = fulfillment === 'DINE_IN'
  const paymentMethodId = body.payment_method_id ? Number(body.payment_method_id) : null
  const tableReference = String(body.table_reference ?? '').trim()
  const deliveryAddress = String(body.delivery_address ?? '').trim().slice(0, 500)
  if (isTransfer && (!proof || !paymentMethodId)) throw fail(400, 'Escolhe o método de transferência e anexa o comprovativo.')
  if (!isTransfer && proof) throw fail(400, 'Não anexes comprovativo para pagamento em dinheiro.')
  if (isDineIn !== isPostpaid) throw fail(400, 'Pedidos no restaurante usam pagamento pós-pago; os outros pedidos usam transferência ou dinheiro na entrega/levantamento.')
  if (isDineIn && !tableReference) throw fail(400, 'Indica a mesa.')
  if (!isDineIn && tableReference) throw fail(400, 'A mesa só deve ser indicada para consumo no restaurante.')

  let requested: { id: number; quantity: number }[]
  try { requested = JSON.parse(String(body.items)) } catch { throw fail(400, 'A lista de produtos é inválida.') }
  if (!Array.isArray(requested) || requested.length < 1 || requested.length > 30) throw fail(400, 'O pedido deve ter entre 1 e 30 produtos.')
  const quantities = new Map<number, number>()
  for (const item of requested) {
    if (!Number.isSafeInteger(item?.id) || item.id < 1 || !Number.isSafeInteger(item?.quantity) || item.quantity < 1 || item.quantity > 20) {
      throw fail(400, 'Um dos produtos ou quantidades é inválido.')
    }
    quantities.set(item.id, (quantities.get(item.id) ?? 0) + item.quantity)
  }
  if ([...quantities.values()].some(quantity => quantity > 20)) throw fail(400, 'A quantidade máxima por produto é 20.')

  const [menu] = await findAll('menus', where('slug', '==', params.slug), where('is_published', '==', true))
  if (!menu) throw fail(400, 'Este menu não está disponível para pedidos.')
  const ownerId = Number(menu.user_id)
  const [company, subscription] = await Promise.all([getById('companies', ownerId), getById('subscriptions', ownerId)])
  if (company?.owner_status && company.owner_status !== 'ACTIVE') throw fail(400, 'Este menu não está disponível para pedidos.')
  if (fulfillment === 'DELIVERY' && !company?.offers_delivery) throw fail(400, 'Este restaurante não disponibiliza entrega.')
  if (fulfillment === 'DELIVERY' && !deliveryAddress) throw fail(400, 'Indica a morada para entrega.')
  if (isDineIn && !company?.accepts_postpaid) throw fail(400, 'Este restaurante não aceita pedidos pós-pagos.')
  let paymentMethodLabel: string
  if (isTransfer) {
    const method = (company?.payment_methods ?? []).find((item: Data) => Number(item.id) === paymentMethodId)
    if (!method) throw fail(400, 'Seleciona um método de transferência disponível neste restaurante.')
    paymentMethodLabel = String(method.label)
  } else {
    if (!isPostpaid && !company?.accepts_cash) throw fail(400, 'Este restaurante não aceita pagamento em dinheiro.')
    paymentMethodLabel = isPostpaid ? 'Pós-pago no restaurante' : fulfillment === 'DELIVERY' ? 'Dinheiro na entrega' : 'Dinheiro no levantamento'
  }

  const items = await Promise.all([...quantities.keys()].map(id => getById('items', id)))
  if (items.some(item => !item || Number(item.menu_id) !== Number(menu.id) || !item.is_available)) {
    throw fail(400, 'Um ou mais produtos já não estão disponíveis. Atualiza o menu e tenta novamente.')
  }
  const snapshots = (items as Data[]).map(item => {
    const quantity = quantities.get(Number(item.id))!
    const unitCents = Math.round(Number(item.price) * 100)
    return { item_name: String(item.name), unit_price: unitCents / 100, quantity, line_total: unitCents * quantity / 100 }
  })
  const total = Math.round(snapshots.reduce((sum, item) => sum + item.line_total * 100, 0)) / 100
  const plan = subscription?.status === 'ACTIVE' ? await getById('plans', subscription.plan_id) : null

  const proofUrl = isTransfer ? await uploadToCloudinary(proof, `orders/${ownerId}`, 'proof') : null
  const id = newId()
  const trackingToken = randomHex(32)
  const code = createOrderCode()
  const now = nowIso()
  const order = {
    id, menu_id: Number(menu.id), menu_name: menu.name, company_owner_id: ownerId, company_name: company?.company_name ?? null,
    order_code: code, tracking_token: trackingToken,
    customer_name: customerName, customer_phone: customerPhone, fulfillment,
    delivery_address: fulfillment === 'DELIVERY' ? deliveryAddress : null,
    table_reference: isDineIn ? tableReference.slice(0, 30) : null,
    total, currency: plan?.currency ?? 'AOA',
    payment_type: paymentType, payment_method_id: paymentMethodId, payment_method_label: paymentMethodLabel,
    payment_status: 'UNPAID', paid_method: null, paid_by: null, paid_by_name: null, paid_at: null,
    proof_url: proofUrl, has_proof: Boolean(proofUrl),
    status: 'PENDING', rejection_reason: null, reviewed_by: null,
    items: snapshots, items_summary: snapshots.map(item => `${item.quantity} x ${item.item_name}`).join(', '),
    created_at: now, updated_at: now,
  }
  const batch = writeBatch(db)
  batch.set(doc(db, 'orders', String(id)), order)
  batch.set(doc(db, 'order_tracking', trackingToken), { ...trackingFields(order), company_owner_id: ownerId, order_id: id })
  await batch.commit()
  return { code, tracking_token: trackingToken }
}

// ---- GET /public/orders/:token ----

export async function trackPublicOrder({ params }: RequestContext) {
  if (!/^[a-f0-9]{64}$/i.test(params.token)) throw fail(400, 'Link de acompanhamento inválido.')
  const tracked = await getById('order_tracking', params.token)
  if (!tracked) throw fail(400, 'Pedido não encontrado. Confirma o link recebido.')
  return trackingFields(tracked)
}

// ---- Gestão de pedidos ----

const orderStatuses = ['PENDING', 'APPROVED', 'REJECTED', 'PREPARING', 'READY', 'COMPLETED', 'CANCELLED']

export async function listOrders({ query }: RequestContext) {
  const ownerId = orderOwnerId(currentUser())
  const status = query.get('status')
  const paymentStatus = query.get('payment_status')
  if (status && !orderStatuses.includes(status)) throw fail(400, 'Filtro de estado inválido.')
  if (paymentStatus && !['UNPAID', 'PAID'].includes(paymentStatus)) throw fail(400, 'Filtro de pagamento inválido.')
  const constraints = [where('company_owner_id', '==', ownerId)]
  if (status) constraints.push(where('status', '==', status))
  if (paymentStatus) constraints.push(where('payment_status', '==', paymentStatus))
  const orders = await findAll('orders', ...constraints, orderBy('created_at', 'desc'), limit(200))
  return orders.map(({ proof_url: _proof, tracking_token: _token, items: _items, ...order }) => order)
}

async function ownedOrder(id: number, ownerId: number) {
  const order = await getById('orders', id)
  if (!order || Number(order.company_owner_id) !== ownerId) throw fail(400, 'Pedido não encontrado.')
  return order
}

export async function orderProof(context: RequestContext) {
  const id = numericParam(context.params.id)
  const order = await ownedOrder(id, orderOwnerId(currentUser()))
  const blob = await downloadFile(order.proof_url, 'Este pedido não tem comprovativo de transferência.')
  await recordAudit({ route: '/orders/:id/proof', method: 'GET', outcome: 'SUCCESS', httpStatus: 200, entityId: String(id) })
  return blob
}

const transitions: Record<string, string[]> = {
  PENDING: ['APPROVED', 'REJECTED'], APPROVED: ['PREPARING', 'CANCELLED'], PREPARING: ['READY'], READY: ['COMPLETED'],
}

export async function updateOrderStatus({ params, body }: RequestContext) {
  const user = currentUser()
  const ownerId = orderOwnerId(user)
  const id = numericParam(params.id)
  const status = String(body.status ?? '')
  if (!['APPROVED', 'REJECTED', 'PREPARING', 'READY', 'COMPLETED', 'CANCELLED'].includes(status)) throw fail(400, 'Estado inválido.')
  const rejectionReason = String(body.rejection_reason ?? '').trim().slice(0, 500)
  if (status === 'REJECTED' && !rejectionReason) throw fail(400, 'Indica o motivo da rejeição para informar o cliente.')
  await runTransaction(db, async transaction => {
    const ref = doc(db, 'orders', String(id))
    const snapshot = await transaction.get(ref)
    const order = snapshot.data()
    if (!order || Number(order.company_owner_id) !== ownerId) throw fail(400, 'Pedido não encontrado.')
    if (!transitions[order.status]?.includes(status)) throw fail(400, 'Esta alteração de estado não é permitida.')
    const now = nowIso()
    const changes: Data = status === 'APPROVED' && order.payment_type === 'TRANSFER'
      ? { status, rejection_reason: null, reviewed_by: user.id, payment_status: 'PAID', paid_method: 'TRANSFER', paid_by: user.id, paid_by_name: user.name, paid_at: now, updated_at: now }
      : { status, rejection_reason: status === 'REJECTED' ? rejectionReason : null, reviewed_by: user.id, updated_at: now }
    transaction.update(ref, changes)
    if (order.tracking_token) transaction.update(doc(db, 'order_tracking', order.tracking_token), trackingFields({ ...order, ...changes }))
  })
  return { message: 'Estado do pedido atualizado.' }
}

export async function markOrderPaid({ params, body }: RequestContext) {
  const user = currentUser()
  const ownerId = orderOwnerId(user)
  const id = numericParam(params.id)
  const method = String(body.method ?? '')
  if (!['CASH', 'CARD', 'TRANSFER', 'OTHER'].includes(method)) throw fail(400, 'Método de pagamento inválido.')
  await runTransaction(db, async transaction => {
    const ref = doc(db, 'orders', String(id))
    const order = (await transaction.get(ref)).data()
    if (!order || Number(order.company_owner_id) !== ownerId) throw fail(400, 'Pedido não encontrado.')
    if (['PENDING', 'REJECTED', 'CANCELLED'].includes(String(order.status))) throw fail(400, 'Confirma o pedido antes de registar o pagamento.')
    if (order.payment_status === 'PAID') throw fail(409, 'Este pedido já está marcado como pago.')
    const now = nowIso()
    const changes = { payment_status: 'PAID', paid_method: method, paid_by: user.id, paid_by_name: user.name, paid_at: now, updated_at: now }
    transaction.update(ref, changes)
    if (order.tracking_token) transaction.update(doc(db, 'order_tracking', order.tracking_token), trackingFields({ ...order, ...changes }))
  })
  return { message: 'Pagamento registado.' }
}
