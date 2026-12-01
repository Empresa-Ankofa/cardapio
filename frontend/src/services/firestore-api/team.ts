import { FirebaseError } from 'firebase/app'
import { isSignInWithEmailLink, sendPasswordResetEmail, sendSignInLinkToEmail, signInWithEmailLink, updatePassword } from 'firebase/auth'
import { deleteDoc, doc, setDoc, updateDoc, where } from 'firebase/firestore'
import { auth, createAccount, db } from '../firebase'
import { beginSession, loadProfile } from '../session'
import { fail } from './errors'
import {
  byText, currentUser, findAll, findUserByEmail, findUserById, getById, isEmail, newId, nowIso, numericParam, randomHex,
  requireMainAdmin, restaurantOwnerId, text, type Data, type RequestContext,
} from './shared'

const adminPermissionIds = ['reports', 'requests', 'plans', 'users', 'activity']

/** Mesmo gerador do antigo backend (8 caracteres, fácil de ditar). */
export function generateInitialPassword() {
  const pick = (source: string) => source[crypto.getRandomValues(new Uint32Array(1))[0] % source.length]
  const syllables = Array.from({ length: 3 }, () => `${pick('bcdfghjkmnprstvz')}${pick('aeou')}`).join('')
  return `${syllables}${pick('23456789')}${pick('23456789')}`
}

/**
 * Cria (ou reativa, se tinha sido removido) o utilizador no Firebase Auth e em users/{uid}.
 * Devolve a palavra-passe inicial a mostrar na UI.
 */
export async function createPlatformAccount(email: string, profile: Data) {
  const existing = await findUserByEmail(email)
  if (existing && existing.data.status !== 'REMOVED') throw fail(400, 'Este email já está associado a uma conta.')
  const password = generateInitialPassword()
  let uid: string
  let initialPassword = password
  if (existing) {
    // A conta de Auth continua a existir: reaproveita-a e envia um email para definir nova palavra-passe.
    uid = existing.ref.id
    await sendPasswordResetEmail(auth, email).catch(() => {})
    initialPassword = 'Enviámos um email para definir a palavra-passe'
  } else {
    try { uid = await createAccount(email, password) }
    catch (error) {
      if (error instanceof FirebaseError && error.code === 'auth/email-already-in-use') throw fail(400, 'Este email já está associado a uma conta.')
      if (error instanceof FirebaseError && error.code === 'auth/invalid-email') throw fail(400, 'Indica um email válido.')
      throw error
    }
  }
  const id = existing ? Number(existing.data.id) : newId()
  await setDoc(doc(db, 'users', uid), {
    id, uid, email, status: 'ACTIVE', company_owner_id: null, admin_permissions: [],
    can_view_dashboard: false, can_manage_menus: false, can_manage_orders: true, can_view_reports: false,
    created_at: existing?.data.created_at ?? nowIso(), ...profile,
  })
  return { id, uid, initialPassword }
}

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

export async function createStaff({ body }: RequestContext) {
  const ownerId = restaurantOwnerId(currentUser())
  const name = text(body.name, 'O nome', 2, 120)
  if (!isEmail(body.email)) throw fail(400, 'Indica um email válido.')
  const email = String(body.email).toLowerCase().trim()
  const role = body.role === 'MANAGER' ? 'MANAGER' : 'STAFF'
  const created = await createPlatformAccount(email, { name, role, company_owner_id: ownerId })
  return { id: created.id, name, email, role, initial_password: created.initialPassword }
}

export async function updateStaffPermissions({ params, body }: RequestContext) {
  const ownerId = restaurantOwnerId(currentUser())
  const id = numericParam(params.id)
  const member = await findUserById(id)
  if (!member || Number(member.data.company_owner_id) !== ownerId || member.data.role !== 'STAFF' || member.data.status === 'REMOVED') {
    throw fail(400, 'Funcionário não encontrado.')
  }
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

export async function removeStaff({ params }: RequestContext) {
  const user = currentUser()
  const ownerId = restaurantOwnerId(user)
  const id = numericParam(params.id)
  if (id === Number(user.id)) throw fail(400, 'Não podes remover o teu próprio acesso.')
  const member = await findUserById(id)
  if (!member || Number(member.data.company_owner_id) !== ownerId || !['STAFF', 'MANAGER'].includes(member.data.role) || member.data.status === 'REMOVED') {
    throw fail(400, 'Funcionário não encontrado.')
  }
  // Sem backend não é possível apagar a conta de Auth de outra pessoa: o perfil fica REMOVED e deixa de entrar.
  await updateDoc(member.ref, { status: 'REMOVED' })
  return { message: 'Acesso removido.' }
}

// ---- Convites da equipa da plataforma (link de acesso enviado pelo Firebase Auth) ----

export async function invitePlatformStaff({ body }: RequestContext) {
  requireMainAdmin('Apenas o admin principal pode convidar a equipa da plataforma.')
  const permissions = [...new Set((Array.isArray(body.permissions) ? body.permissions : []).filter((item: string) => adminPermissionIds.includes(item)))]
  if (!permissions.length) throw fail(400, 'Seleciona pelo menos uma permissão para o membro.')
  if (!isEmail(body.email)) throw fail(400, 'Indica um email válido.')
  const email = String(body.email).toLowerCase().trim()
  const existing = await findUserByEmail(email)
  if (existing && existing.data.status !== 'REMOVED') throw fail(400, 'Este email já está associado a uma conta.')
  const token = randomHex(32)
  await setDoc(doc(db, 'invitations', token), {
    email, permissions, created_at: nowIso(), expires_at: new Date(Date.now() + 48 * 3600_000).toISOString(),
  })
  try {
    await sendSignInLinkToEmail(auth, email, { url: `${window.location.origin}/accept-admin-invitation?token=${token}`, handleCodeInApp: true })
  } catch (error) {
    await deleteDoc(doc(db, 'invitations', token)).catch(() => {})
    throw error instanceof FirebaseError ? fail(400, 'Não foi possível enviar o convite. Confirma o email e tenta novamente.') : error
  }
  return { message: 'Convite administrativo enviado.' }
}

/** Aceitar convite: entra pelo link do email, define a palavra-passe e cria o perfil. */
export async function acceptPlatformInvitation({ body }: RequestContext) {
  const token = String(body.token ?? '')
  const invalid = () => fail(400, 'Este convite é inválido ou expirou.')
  if (!/^[a-f0-9]{64}$/i.test(token)) throw invalid()
  const name = text(body.name, 'O nome', 2, 120)
  const password = String(body.password ?? '')
  if (password.length < 6 || password.length > 100) throw fail(400, 'A palavra-passe deve ter pelo menos 6 caracteres.')
  const invitation = await getById('invitations', token)
  if (!invitation || invitation.expires_at <= nowIso()) throw invalid()
  if (!isSignInWithEmailLink(auth, window.location.href)) throw fail(400, 'Abre este convite a partir do link recebido no email.')
  let credential
  try { credential = await signInWithEmailLink(auth, invitation.email, window.location.href) }
  catch { throw invalid() }
  await updatePassword(credential.user, password)
  const uid = credential.user.uid
  const previous = await getById('users', uid)
  await setDoc(doc(db, 'users', uid), {
    id: previous?.id ?? newId(), uid, name, email: invitation.email, status: 'ACTIVE', created_at: previous?.created_at ?? nowIso(),
    invitation_token: token, role: 'PLATFORM_STAFF', admin_permissions: invitation.permissions ?? [], company_owner_id: null,
    can_view_dashboard: false, can_manage_menus: false, can_manage_orders: false, can_view_reports: false,
  })
  await deleteDoc(doc(db, 'invitations', token)).catch(() => {})
  const user = await loadProfile(uid)
  beginSession(user)
  return { user }
}

// ---- Equipa da plataforma ----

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
  const id = numericParam(params.id)
  const member = await findUserById(id)
  if (!member || member.data.role !== 'PLATFORM_STAFF' || member.data.status === 'REMOVED') throw fail(400, 'Membro da equipa não encontrado.')
  await updateDoc(member.ref, { status: 'REMOVED' })
  return { message: 'Acesso removido.' }
}
