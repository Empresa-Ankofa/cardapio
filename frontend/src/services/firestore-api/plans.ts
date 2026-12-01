import { collection, doc, getCountFromServer, query, runTransaction, setDoc, where } from 'firebase/firestore'
import { db } from '../firebase'
import { fail } from './errors'
import { downloadFile, uploadToCloudinary } from './cloudinary'
import { recordAudit } from './audit'
import { byNumber, currentUser, findAll, getById, newestFirst, newId, nowIso, numericParam, type RequestContext } from './shared'

export async function listActivePlans() {
  const plans = await findAll('plans', where('is_active', '==', true))
  return plans
    .map(plan => ({ id: plan.id, name: plan.name, slug: plan.slug, description: plan.description, price: plan.price, currency: plan.currency, max_menus: plan.max_menus ?? null }))
    .sort(byNumber('price'))
}

export function platformContact() {
  return {
    whatsapp: (import.meta.env.VITE_PLATFORM_WHATSAPP_NUMBER as string | undefined)?.trim() || null,
    email: (import.meta.env.VITE_PLATFORM_CONTACT_EMAIL as string | undefined)?.trim() || null,
  }
}

export async function platformPaymentMethods() {
  const settings = await getById('settings', 'platform')
  return [...(settings?.payment_methods ?? [])].sort(byNumber('sort_order'))
}

export async function subscription() {
  const user = currentUser()
  const ownerId = user.role === 'OWNER' ? Number(user.id)
    : user.role === 'MANAGER' && user.company_owner_id ? Number(user.company_owner_id)
      : user.role === 'STAFF' && user.can_view_dashboard && user.company_owner_id ? Number(user.company_owner_id)
        : null
  if (!ownerId) throw fail(403, 'Não tens permissão para consultar esta subscrição.')
  const current = await getById('subscriptions', ownerId)
  if (!current || current.status !== 'ACTIVE' || (current.expires_at && current.expires_at <= nowIso())) return undefined
  const plan = await getById('plans', current.plan_id)
  if (!plan) return undefined
  const menusUsed = (await getCountFromServer(query(collection(db, 'menus'), where('user_id', '==', ownerId)))).data().count
  return {
    status: current.status, started_at: current.started_at ?? null, expires_at: current.expires_at ?? null,
    plan_id: plan.id, name: plan.name, slug: plan.slug, price: plan.price, currency: plan.currency, max_menus: plan.max_menus ?? null,
    menus_used: menusUsed,
  }
}

// ---- Solicitações de alteração de plano (dono) ----

export async function listOwnRequests() {
  const user = currentUser()
  const requests = await findAll('upgrade_requests', where('user_id', '==', Number(user.id)))
  return requests.sort(newestFirst).map(request => ({
    id: request.id, status: request.status, message: request.message ?? null, admin_note: request.admin_note ?? null,
    payment_method_label: request.payment_method_label ?? null, price: request.price, currency: request.currency,
    has_proof: Boolean(request.proof_url), created_at: request.created_at, resolved_at: request.resolved_at ?? null,
    current_plan: request.current_plan, requested_plan: request.requested_plan,
  }))
}

export async function createUpgradeRequest({ body, files }: RequestContext) {
  const user = currentUser()
  if (user.role !== 'OWNER') throw fail(403, 'Apenas o dono pode solicitar uma alteração de plano.')
  if (!files.proof) throw fail(400, 'Anexa o comprovativo de pagamento.')
  const planId = Number(body.plan_id)
  const paymentMethodId = Number(body.payment_method_id)
  if (!Number.isSafeInteger(planId) || planId < 1 || !Number.isSafeInteger(paymentMethodId) || paymentMethodId < 1) throw fail(400, 'Dados inválidos.')
  const message = body.message ? String(body.message).trim().slice(0, 1000) : null
  const paymentMethod = (await platformPaymentMethods()).find(item => Number(item.id) === paymentMethodId)
  if (!paymentMethod) throw fail(400, 'Seleciona um método de pagamento disponível.')
  const ownerId = Number(user.id)
  const current = await getById('subscriptions', ownerId)
  if (!current || current.status !== 'ACTIVE' || (current.expires_at && current.expires_at <= nowIso())) throw fail(400, 'Não existe uma subscrição ativa.')
  if (Number(current.plan_id) === planId) throw fail(409, 'Este já é o teu plano atual.')
  const [plan, currentPlan] = await Promise.all([getById('plans', planId), getById('plans', current.plan_id)])
  if (!plan || !plan.is_active) throw fail(400, 'O plano selecionado não está disponível.')
  const pending = await findAll('upgrade_requests', where('user_id', '==', ownerId), where('status', '==', 'PENDING'))
  if (pending.some(request => Number(request.requested_plan_id) === planId)) throw fail(409, 'Já existe uma solicitação pendente para este plano.')
  const proofUrl = await uploadToCloudinary(files.proof, { folder: `upgrade-requests/${ownerId}` }, 'proof')
  const id = newId()
  await setDoc(doc(db, 'upgrade_requests', String(id)), {
    id, user_id: ownerId, owner_name: user.name, email: user.email,
    current_plan_id: Number(current.plan_id), current_plan: currentPlan?.name ?? null,
    requested_plan_id: planId, requested_plan: plan.name,
    payment_method_id: paymentMethodId, payment_method_label: paymentMethod.label,
    price: plan.price, currency: plan.currency, proof_url: proofUrl,
    status: 'PENDING', message, admin_note: null, created_at: nowIso(), resolved_at: null, resolved_by: null,
  })
  return { id, status: 'PENDING' }
}

export async function ownRequestProof({ params }: RequestContext) {
  const user = currentUser()
  if (user.role !== 'OWNER') throw fail(403, 'Apenas o dono pode consultar os seus comprovativos.')
  const id = numericParam(params.id)
  const request = await getById('upgrade_requests', id)
  if (!request || Number(request.user_id) !== Number(user.id)) throw fail(400, 'Comprovativo não disponível para esta solicitação.')
  const blob = await downloadFile(request.proof_url, 'Comprovativo não disponível para esta solicitação.')
  await recordAudit({ route: '/requests/:id/proof', method: 'GET', outcome: 'SUCCESS', httpStatus: 200, entityId: String(id) })
  return blob
}

export async function cancelRequest({ params }: RequestContext) {
  const user = currentUser()
  const id = numericParam(params.id)
  await runTransaction(db, async transaction => {
    const ref = doc(db, 'upgrade_requests', String(id))
    const request = (await transaction.get(ref)).data()
    if (!request || Number(request.user_id) !== Number(user.id) || request.status !== 'PENDING') {
      throw fail(400, 'A solicitação não está pendente ou não existe.')
    }
    transaction.update(ref, { status: 'CANCELLED', resolved_at: nowIso() })
  })
  return { id, status: 'CANCELLED' }
}
