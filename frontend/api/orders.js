// Cria pedidos públicos no servidor: preços e total calculados a partir do menu publicado,
// limite de pedidos por IP e comprovativo obrigatoriamente da pasta do restaurante.
import { clientIp, endpoint, fail, firebase, newId, nowIso, randomHex, rateLimit } from './_lib/server.js'
import { randomBytes } from 'node:crypto'

const cloud = process.env.CLOUDINARY_CLOUD_NAME || process.env.VITE_CLOUDINARY_CLOUD_NAME
const codeAlphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'
const trackingKeys = ['order_code', 'menu_name', 'fulfillment', 'table_reference', 'payment_type', 'payment_status', 'paid_method', 'paid_at',
  'total', 'currency', 'payment_method_label', 'status', 'rejection_reason', 'created_at', 'updated_at', 'company_name', 'items']

/** Menu publicado: snapshot (1 leitura) ou, se ainda não existir, as coleções. */
async function publishedMenu(db, slug) {
  const snapshot = (await db.doc(`public_menus/${slug}`).get()).data()
  if (snapshot) return snapshot
  const menu = (await db.collection('menus').where('slug', '==', slug).where('is_published', '==', true).limit(1).get()).docs[0]?.data()
  if (!menu) return null
  const items = (await db.collection('items').where('menu_id', '==', Number(menu.id)).get()).docs.map(doc => doc.data())
  const subscription = (await db.doc(`subscriptions/${menu.user_id}`).get()).data()
  const plan = subscription?.status === 'ACTIVE' ? (await db.doc(`plans/${subscription.plan_id}`).get()).data() : null
  return { menu_id: Number(menu.id), user_id: Number(menu.user_id), name: menu.name, currency: plan?.currency ?? null, items }
}

export default endpoint(async (request, body) => {
  const { db } = firebase()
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
  const proofUrl = body.proof_url ? String(body.proof_url) : null
  if (isTransfer && (!proofUrl || !paymentMethodId)) throw fail(400, 'Escolhe o método de transferência e anexa o comprovativo.')
  if (!isTransfer && proofUrl) throw fail(400, 'Não anexes comprovativo para pagamento em dinheiro.')
  if (isDineIn !== isPostpaid) throw fail(400, 'Pedidos no restaurante usam pagamento pós-pago; os outros pedidos usam transferência ou dinheiro na entrega/levantamento.')
  if (isDineIn && !tableReference) throw fail(400, 'Indica a mesa.')
  if (!isDineIn && tableReference) throw fail(400, 'A mesa só deve ser indicada para consumo no restaurante.')

  const requested = Array.isArray(body.items) ? body.items : []
  if (requested.length < 1 || requested.length > 30) throw fail(400, 'O pedido deve ter entre 1 e 30 produtos.')
  const quantities = new Map()
  for (const item of requested) {
    if (!Number.isSafeInteger(item?.id) || item.id < 1 || !Number.isSafeInteger(item?.quantity) || item.quantity < 1 || item.quantity > 20) {
      throw fail(400, 'Um dos produtos ou quantidades é inválido.')
    }
    quantities.set(item.id, (quantities.get(item.id) ?? 0) + item.quantity)
  }
  if ([...quantities.values()].some(quantity => quantity > 20)) throw fail(400, 'A quantidade máxima por produto é 20.')

  await rateLimit(`order:${clientIp(request)}`, 10, 15 * 60_000, 'Atingiste o limite de pedidos enviados. Tenta novamente mais tarde.')

  const menu = await publishedMenu(db, String(body.slug ?? ''))
  if (!menu) throw fail(400, 'Este menu não está disponível para pedidos.')
  const ownerId = Number(menu.user_id)
  const company = (await db.doc(`companies/${ownerId}`).get()).data()
  if (company?.owner_status && company.owner_status !== 'ACTIVE') throw fail(400, 'Este menu não está disponível para pedidos.')
  if (fulfillment === 'DELIVERY' && !company?.offers_delivery) throw fail(400, 'Este restaurante não disponibiliza entrega.')
  if (fulfillment === 'DELIVERY' && !deliveryAddress) throw fail(400, 'Indica a morada para entrega.')
  if (isDineIn && !company?.accepts_postpaid) throw fail(400, 'Este restaurante não aceita pedidos pós-pagos.')
  if (proofUrl && !proofUrl.startsWith(`https://res.cloudinary.com/${cloud}/`) || proofUrl && !proofUrl.includes(`/cardapio/orders/${ownerId}/`)) {
    throw fail(400, 'Anexa o comprovativo pelo formulário do pedido.')
  }
  let paymentMethodLabel
  if (isTransfer) {
    const method = (company?.payment_methods ?? []).find(item => Number(item.id) === paymentMethodId)
    if (!method) throw fail(400, 'Seleciona um método de transferência disponível neste restaurante.')
    paymentMethodLabel = String(method.label)
  } else {
    if (!isPostpaid && !company?.accepts_cash) throw fail(400, 'Este restaurante não aceita pagamento em dinheiro.')
    paymentMethodLabel = isPostpaid ? 'Pós-pago no restaurante' : fulfillment === 'DELIVERY' ? 'Dinheiro na entrega' : 'Dinheiro no levantamento'
  }

  const menuItems = new Map((menu.items ?? []).map(item => [Number(item.id), item]))
  const items = [...quantities.keys()].map(id => menuItems.get(id))
  if (items.some(item => !item || !item.is_available)) throw fail(400, 'Um ou mais produtos já não estão disponíveis. Atualiza o menu e tenta novamente.')
  const lines = items.map(item => {
    const quantity = quantities.get(Number(item.id))
    const unitCents = Math.round(Number(item.price) * 100)
    return { item_name: String(item.name), unit_price: unitCents / 100, quantity, line_total: unitCents * quantity / 100 }
  })
  const total = Math.round(lines.reduce((sum, item) => sum + item.line_total * 100, 0)) / 100

  const id = newId()
  const trackingToken = randomHex(32)
  const code = [...randomBytes(4)].map(byte => codeAlphabet[byte & 31]).join('')
  const now = nowIso()
  const order = {
    id, menu_id: Number(menu.menu_id), menu_name: menu.name, company_owner_id: ownerId, company_name: company?.company_name ?? null,
    order_code: code, tracking_token: trackingToken,
    customer_name: customerName, customer_phone: customerPhone, fulfillment,
    delivery_address: fulfillment === 'DELIVERY' ? deliveryAddress : null,
    table_reference: isDineIn ? tableReference.slice(0, 30) : null,
    total, currency: menu.currency ?? 'AOA',
    payment_type: paymentType, payment_method_id: paymentMethodId, payment_method_label: paymentMethodLabel,
    payment_status: 'UNPAID', paid_method: null, paid_by: null, paid_by_name: null, paid_at: null,
    proof_url: proofUrl, has_proof: Boolean(proofUrl),
    status: 'PENDING', rejection_reason: null, reviewed_by: null,
    items: lines, items_summary: lines.map(item => `${item.quantity} x ${item.item_name}`).join(', '),
    created_at: now, updated_at: now,
  }
  const batch = db.batch()
  batch.set(db.doc(`orders/${id}`), order)
  batch.set(db.doc(`order_tracking/${trackingToken}`), {
    ...Object.fromEntries(trackingKeys.map(key => [key, order[key] ?? null])), company_owner_id: ownerId, order_id: id,
  })
  await batch.commit()
  return { code, tracking_token: trackingToken }
})
