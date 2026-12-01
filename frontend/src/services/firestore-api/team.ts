import { sendPasswordResetEmail } from 'firebase/auth'
import { doc, setDoc, updateDoc, where } from 'firebase/firestore'
import { auth, db } from '../firebase'
import { fail } from './errors'
import { callFunction } from './functions'
import {
  byText, currentUser, findAll, findUserById, getById, newId, numericParam, nowIso, requireMainAdmin, restaurantOwnerId,
  type Data, type RequestContext,
} from './shared'

const adminPermissionIds = ['reports', 'requests', 'plans', 'users', 'activity']

// ---- Perfil da empresa ----

export async function companyPaymentMethods() {
  const ownerId = restaurantOwnerId(currentUser())
  const company = await getById('companies', ownerId)
  return company?.payment_methods ?? []
}

/** Guia inicial: regista que o restaurante já partilhou/descarregou/imprimiu um QR Code. */
export async function markQrShared() {
  const ownerId = restaurantOwnerId(currentUser())
  const company = await getById('companies', ownerId)
  if (!company?.qr_shared_at) await setDoc(doc(db, 'companies', String(ownerId)), { qr_shared_at: nowIso() }, { merge: true })
  return { qr_shared: true }
}

export async function updateCompanyProfile({ body }: RequestContext) {
  const user = currentUser()
  const ownerId = restaurantOwnerId(user)
  const keys = ['company_name', 'offers_delivery', 'accepts_cash', 'accepts_postpaid', 'payment_instructions', 'payment_methods']
  if (keys.every(key => body[key] === undefined)) throw fail(400, 'Indica pelo menos uma definição para atualizar.')
  const company = await getById('companies', ownerId) ?? {}
  const companyName = String(body.company_name ?? '').trim().slice(0, 160) || company.company_name || user.company_name || user.name
  const offersDelivery = body.offers_delivery ?? Boolean(company.offers_delivery)
  const acceptsCash = body.accepts_cash ?? Boolean(company.accepts_cash)
  const acceptsPostpaid = body.accepts_postpaid ?? Boolean(company.accepts_postpaid)
  const paymentInstructions = body.payment_instructions === undefined
    ? company.payment_instructions ?? null
    : String(body.payment_instructions ?? '').trim().slice(0, 1000) || null
  const changes: Data = {
    company_name: companyName, offers_delivery: Boolean(offersDelivery), accepts_cash: Boolean(acceptsCash),
    accepts_postpaid: Boolean(acceptsPostpaid), payment_instructions: paymentInstructions,
  }
  if (body.payment_methods !== undefined) {
    if (!Array.isArray(body.payment_methods) || body.payment_methods.length > 10) throw fail(400, 'Métodos de pagamento inválidos.')
    const methods = body.payment_methods.map((method: Data, index: number) => ({
      id: Number(method.id) || newId() + index,
      method_type: ['IBAN', 'EXPRESS', 'OTHER'].includes(method.method_type) ? method.method_type : 'OTHER',
      label: String(method.label ?? '').trim().slice(0, 120),
      value: String(method.value ?? '').trim().slice(0, 500),
      account_holder: method.method_type === 'IBAN' ? String(method.account_holder ?? '').trim().slice(0, 120) || null : null,
      sort_order: index,
    }))
    if (methods.some((method: Data) => !method.label || !method.value || (method.method_type === 'IBAN' && !method.account_holder))) {
      throw fail(400, 'Preenche o nome e os dados de cada método de pagamento.')
    }
    changes.payment_methods = methods
  }
  await setDoc(doc(db, 'companies', String(ownerId)), changes, { merge: true })
  return {
    company_name: companyName, offers_delivery: changes.offers_delivery, accepts_cash: changes.accepts_cash,
    accepts_postpaid: changes.accepts_postpaid, payment_instructions: paymentInstructions,
  }
}

// ---- Equipa do restaurante ----

function staffView(member: Data) {
  return {
    id: member.id, name: member.name, email: member.email, role: member.role, status: member.status, created_at: member.created_at ?? null,
    can_view_dashboard: Boolean(member.can_view_dashboard), can_manage_menus: Boolean(member.can_manage_menus),
    can_manage_orders: Boolean(member.can_manage_orders), can_view_reports: Boolean(member.can_view_reports),
  }
}

export async function listStaff() {
  const ownerId = restaurantOwnerId(currentUser())
  const members = await findAll('users', where('company_owner_id', '==', ownerId))
  return members.filter(member => ['STAFF', 'MANAGER'].includes(member.role) && member.status !== 'REMOVED').sort(byText('name')).map(staffView)
}

/** A conta é criada pela função /api/accounts (o browser já não cria contas). */
export async function createStaff({ body }: RequestContext) {
  restaurantOwnerId(currentUser())
  return callFunction('accounts', { action: 'create-staff', name: body.name, email: body.email, role: body.role })
}

export async function updateStaffPermissions({ params, body }: RequestContext) {
  const ownerId = restaurantOwnerId(currentUser())
  const id = numericParam(params.id)
  const member = await findUserById(id, ownerId)
  if (!member || member.data.role !== 'STAFF' || member.data.status === 'REMOVED') throw fail(400, 'Funcionário não encontrado.')
  const permissions = {
    can_view_dashboard: body.can_view_dashboard ?? Boolean(member.data.can_view_dashboard),
    can_manage_menus: body.can_manage_menus ?? Boolean(member.data.can_manage_menus),
    can_manage_orders: body.can_manage_orders ?? Boolean(member.data.can_manage_orders),
    can_view_reports: body.can_view_reports ?? Boolean(member.data.can_view_reports),
  }
  if (!Object.values(permissions).some(Boolean)) throw fail(400, 'O funcionário precisa de pelo menos uma permissão.')
  await updateDoc(member.ref, permissions)
  return { id, ...permissions }
}

/** Remove de vez (conta e perfil) pela função /api/accounts. */
export async function removeStaff({ params }: RequestContext) {
  restaurantOwnerId(currentUser())
  return callFunction('accounts', { action: 'remove-staff', id: numericParam(params.id) })
}

// ---- Equipa da plataforma ----

/** O servidor cria a conta; o convite chega por email para o membro definir a palavra-passe. */
export async function invitePlatformStaff({ body }: RequestContext) {
  requireMainAdmin('Apenas o admin principal pode convidar a equipa da plataforma.')
  const { email } = await callFunction<{ email: string }>('accounts', { action: 'invite-platform-staff', email: body.email, permissions: body.permissions })
  try { await sendPasswordResetEmail(auth, email, { url: `${window.location.origin}/login` }) }
  catch { throw fail(400, 'O acesso foi criado, mas não foi possível enviar o email. Pede ao membro para usar "Esqueci-me da palavra-passe".') }
  return { message: 'Convite administrativo enviado.' }
}

export async function listPlatformStaff() {
  requireMainAdmin('Apenas o admin principal pode gerir a equipa da plataforma.')
  const members = await findAll('users', where('role', '==', 'PLATFORM_STAFF'))
  return members.filter(member => member.status !== 'REMOVED').sort(byText('name')).map(member => ({
    id: member.id, name: member.name, email: member.email, admin_permissions: member.admin_permissions ?? [], created_at: member.created_at ?? null,
  }))
}

export async function updatePlatformStaffPermissions({ params, body }: RequestContext) {
  requireMainAdmin('Apenas o admin principal pode gerir a equipa da plataforma.')
  const permissions = [...new Set((Array.isArray(body.permissions) ? body.permissions : []).filter((item: string) => adminPermissionIds.includes(item)))]
  if (!permissions.length) throw fail(400, 'Seleciona pelo menos uma permissão para o membro.')
  const id = numericParam(params.id)
  const member = await findUserById(id)
  if (!member || member.data.role !== 'PLATFORM_STAFF' || member.data.status === 'REMOVED') throw fail(400, 'Membro da equipa não encontrado.')
  await updateDoc(member.ref, { admin_permissions: permissions })
  return { id, admin_permissions: permissions }
}

export async function removePlatformStaff({ params }: RequestContext) {
  requireMainAdmin('Apenas o admin principal pode gerir a equipa da plataforma.')
  return callFunction('accounts', { action: 'remove-platform-staff', id: numericParam(params.id) })
}
