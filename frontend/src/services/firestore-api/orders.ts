import { doc, limit, orderBy, runTransaction, where } from 'firebase/firestore'
import { db } from '../firebase'
import { fail } from './errors'
import { downloadFile, uploadToCloudinary } from './cloudinary'
import { recordAudit } from './audit'
import { callFunction } from './functions'
import { currentUser, findAll, getById, nowIso, numericParam, orderOwnerId, type Data, type RequestContext } from './shared'

/** Campos visíveis ao cliente na página de acompanhamento (order_tracking/{token}). */
function trackingFields(order: Data) {
  const keys = ['order_code', 'menu_name', 'fulfillment', 'table_reference', 'payment_type', 'payment_status', 'paid_method', 'paid_at',
    'total', 'currency', 'payment_method_label', 'status', 'rejection_reason', 'created_at', 'updated_at', 'company_name', 'items']
  return Object.fromEntries(keys.map(key => [key, order[key] ?? null]))
}

// ---- POST /public/menus/:slug/orders ----
// O pedido é criado pela função /api/orders: preços, total e limite por IP são calculados no servidor.

export async function createPublicOrder({ params, body, files }: RequestContext) {
  const isTransfer = body.payment_type === 'TRANSFER'
  if (isTransfer && (!files.proof || !body.payment_method_id)) throw fail(400, 'Escolhe o método de transferência e anexa o comprovativo.')
  let items: unknown
  try { items = JSON.parse(String(body.items)) } catch { throw fail(400, 'A lista de produtos é inválida.') }
  const proofUrl = isTransfer ? await uploadToCloudinary(files.proof, { purpose: 'order-proof', slug: params.slug }, 'proof') : null
  return callFunction<{ code: string; tracking_token: string }>('orders', {
    slug: params.slug,
    customer_name: body.customer_name, customer_phone: body.customer_phone,
    fulfillment: body.fulfillment, payment_type: body.payment_type,
    payment_method_id: body.payment_method_id ? Number(body.payment_method_id) : null,
    delivery_address: body.delivery_address ?? null, table_reference: body.table_reference ?? null,
    items, proof_url: proofUrl,
  })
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
