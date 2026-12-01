// Gestão de contas no servidor (Firebase Admin): criar e remover acessos.
// O registo público no Firebase Auth fica desligado; só esta função cria contas.
import { randomInt } from 'node:crypto'
import { currentUser, endpoint, fail, firebase, hasAdminPermission, isEmail, newId, nowIso, text } from './_lib/server.js'

const adminPermissionIds = ['reports', 'requests', 'plans', 'users', 'activity']

/** Palavra-passe inicial (8 caracteres, fácil de ditar) — igual à do sistema antigo. */
function initialPassword() {
  const pick = source => source[randomInt(source.length)]
  return Array.from({ length: 3 }, () => `${pick('bcdfghjkmnprstvz')}${pick('aeou')}`).join('') + pick('23456789') + pick('23456789')
}

/** Cria a conta no Auth (ou reaproveita uma conta de Auth sem perfil) e o perfil users/{uid}. */
async function createAccount(email, password, profile) {
  const { auth, db } = firebase()
  let uid
  try {
    uid = (await auth.createUser({ email, password, emailVerified: true, displayName: profile.name })).uid
  } catch (error) {
    if (error?.code !== 'auth/email-already-exists') throw error
    const existing = await auth.getUserByEmail(email)
    if ((await db.doc(`users/${existing.uid}`).get()).exists) throw fail(400, 'Este email já está associado a uma conta.')
    uid = existing.uid
    await auth.updateUser(uid, { password, disabled: false, displayName: profile.name })
  }
  const id = newId()
  await db.doc(`users/${uid}`).set({
    id, uid, email, status: 'ACTIVE', company_owner_id: null, admin_permissions: [],
    can_view_dashboard: false, can_manage_menus: false, can_manage_orders: true, can_view_reports: false,
    created_at: nowIso(), ...profile,
  })
  return { id, uid }
}

/** Remove de vez: conta de Auth e perfil (o email pode voltar a ser usado). */
async function deleteAccount(target) {
  const { auth, db } = firebase()
  try { await auth.deleteUser(target.uid) } catch (error) { if (error?.code !== 'auth/user-not-found') throw error }
  await db.doc(`users/${target.uid}`).delete()
}

async function findUser(id) {
  const { db } = firebase()
  const doc = (await db.collection('users').where('id', '==', Number(id)).limit(1).get()).docs[0]
  return doc ? { ...doc.data(), uid: doc.id } : null
}

const actions = {
  async 'create-staff'(user, body) {
    if (!['OWNER', 'MANAGER'].includes(user.role)) throw fail(401, 'Apenas o dono ou gerente pode gerir o restaurante.')
    const name = text(body.name, 'O nome', 2, 120)
    if (!isEmail(body.email)) throw fail(400, 'Indica um email válido.')
    const email = String(body.email).toLowerCase().trim()
    const role = body.role === 'MANAGER' ? 'MANAGER' : 'STAFF'
    const password = initialPassword()
    const created = await createAccount(email, password, { name, role, company_owner_id: Number(user.companyId) })
    return { id: created.id, name, email, role, initial_password: password }
  },

  async 'remove-staff'(user, body) {
    if (!['OWNER', 'MANAGER'].includes(user.role)) throw fail(401, 'Apenas o dono ou gerente pode gerir o restaurante.')
    if (Number(body.id) === Number(user.id)) throw fail(400, 'Não podes remover o teu próprio acesso.')
    const target = await findUser(body.id)
    if (!target || Number(target.company_owner_id) !== Number(user.companyId) || !['STAFF', 'MANAGER'].includes(target.role)) {
      throw fail(400, 'Funcionário não encontrado.')
    }
    await deleteAccount(target)
    return { message: 'Acesso removido.' }
  },

  async 'create-owner'(user, body) {
    if (!hasAdminPermission(user, 'users')) throw fail(403, 'Não tens permissão para esta área da administração.')
    const name = text(body.name, 'O nome', 2, 120)
    const companyName = text(body.company_name, 'O nome da empresa', 2, 160)
    if (!isEmail(body.email)) throw fail(400, 'Indica um email válido.')
    const email = String(body.email).toLowerCase().trim()
    const { db } = firebase()
    const freePlan = (await db.collection('plans').where('slug', '==', 'free').where('is_active', '==', true).limit(1).get()).docs[0]?.data()
    if (!freePlan) throw fail(400, 'O plano Free não está configurado.')
    const password = initialPassword()
    const created = await createAccount(email, password, { name, role: 'OWNER', can_manage_orders: false })
    const batch = db.batch()
    batch.set(db.doc(`subscriptions/${created.id}`), { user_id: created.id, plan_id: Number(freePlan.id), status: 'ACTIVE', started_at: nowIso(), expires_at: null })
    batch.set(db.doc(`companies/${created.id}`), {
      company_name: companyName, owner_status: 'ACTIVE', logo_url: null, profile_image_url: null,
      offers_delivery: false, accepts_cash: false, accepts_postpaid: false, payment_instructions: null, payment_methods: [],
    }, { merge: true })
    await batch.commit()
    return { id: created.id, name, email, company_name: companyName, role: 'OWNER', status: 'ACTIVE', initial_password: password }
  },

  async 'invite-platform-staff'(user, body) {
    if (user.role !== 'ADMIN') throw fail(401, 'Apenas o admin principal pode convidar a equipa da plataforma.')
    const permissions = [...new Set((Array.isArray(body.permissions) ? body.permissions : []).filter(item => adminPermissionIds.includes(item)))]
    if (!permissions.length) throw fail(400, 'Seleciona pelo menos uma permissão para o membro.')
    if (!isEmail(body.email)) throw fail(400, 'Indica um email válido.')
    const email = String(body.email).toLowerCase().trim()
    const local = email.split('@')[0].replace(/[._-]+/g, ' ').trim()
    const name = local ? local.replace(/\b\w/g, letter => letter.toUpperCase()) : 'Membro da equipa'
    // Palavra-passe aleatória que ninguém conhece: o membro define a sua pelo email de "definir palavra-passe".
    await createAccount(email, `${initialPassword()}${initialPassword()}`, {
      name, role: 'PLATFORM_STAFF', admin_permissions: permissions, can_manage_orders: false,
    })
    return { email }
  },

  async 'remove-platform-staff'(user, body) {
    if (user.role !== 'ADMIN') throw fail(401, 'Apenas o admin principal pode gerir a equipa da plataforma.')
    const target = await findUser(body.id)
    if (!target || target.role !== 'PLATFORM_STAFF') throw fail(400, 'Membro da equipa não encontrado.')
    await deleteAccount(target)
    return { message: 'Acesso removido.' }
  },
}

export default endpoint(async (request, body) => {
  const action = actions[body.action]
  if (!action) throw fail(400, 'Ação inválida.')
  return action(await currentUser(request), body)
})
