// Base partilhada das funções serverless (Vercel). Ficheiros em pastas "_" não são rotas.
// Corre com o Firebase Admin (service account em FIREBASE_SERVICE_ACCOUNT): ignora as regras do
// Firestore, por isso todas as validações de negócio e permissões são feitas aqui.
import { createHash, randomBytes, randomInt } from 'node:crypto'
import { cert, getApps, initializeApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { getFirestore } from 'firebase-admin/firestore'

export class HttpError extends Error {
  constructor(status, message, code) { super(message); this.status = status; this.code = code }
}
export const fail = (status, message, code) => new HttpError(status, message, code ?? ({ 400: 'BAD_REQUEST', 401: 'UNAUTHORIZED', 403: 'FORBIDDEN', 404: 'NOT_FOUND', 409: 'CONFLICT', 429: 'TOO_MANY_REQUESTS' })[status] ?? 'ERROR')

let services = null
export function firebase() {
  if (services) return services
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT
  if (!raw) throw fail(501, 'Serviço temporariamente indisponível. Tenta novamente mais tarde.', 'NOT_CONFIGURED')
  const app = getApps()[0] ?? initializeApp({ credential: cert(JSON.parse(raw)) })
  services = { auth: getAuth(app), db: getFirestore(app) }
  return services
}

/** Envolve um handler: só POST, JSON, erros no mesmo formato que a app espera. */
export function endpoint(fn) {
  return async (request, response) => {
    if (request.method !== 'POST') return response.status(405).json({ statusCode: 405, code: 'METHOD_NOT_ALLOWED', message: 'Método não permitido.' })
    try {
      const data = await fn(request, typeof request.body === 'object' && request.body ? request.body : {})
      response.status(200).json({ data })
    } catch (error) {
      if (!(error instanceof HttpError)) console.error(error)
      const status = error instanceof HttpError ? error.status : 500
      response.status(status).json({
        statusCode: status, code: error instanceof HttpError ? error.code : 'ERROR',
        message: error instanceof HttpError ? error.message : 'Não foi possível concluir o pedido.',
      })
    }
  }
}

/** Utilizador autenticado (ID token do Firebase) com perfil ativo. */
export async function currentUser(request, { optional = false } = {}) {
  const token = String(request.headers.authorization || '').replace(/^Bearer\s+/i, '')
  if (!token) { if (optional) return null; throw fail(401, 'Autenticação necessária.') }
  const { auth, db } = firebase()
  let decoded
  try { decoded = await auth.verifyIdToken(token) } catch { throw fail(401, 'Sessão inválida ou expirada.') }
  const snapshot = await db.doc(`users/${decoded.uid}`).get()
  const user = snapshot.data()
  if (!user || user.status !== 'ACTIVE') throw fail(403, 'Conta indisponível.')
  return { ...user, uid: decoded.uid, companyId: user.company_owner_id ?? user.id }
}

export function hasAdminPermission(user, permission) {
  return user.role === 'ADMIN' || (user.role === 'PLATFORM_STAFF' && (user.admin_permissions ?? []).includes(permission))
}

export function clientIp(request) {
  return String(request.headers['x-forwarded-for'] || request.socket?.remoteAddress || 'unknown').split(',')[0].trim()
}

/** Limite de pedidos por chave (ex.: IP) numa janela de tempo, guardado no Firestore. */
export async function rateLimit(key, max, windowMs, message) {
  const { db } = firebase()
  const ref = db.doc(`rate_limits/${createHash('sha256').update(key).digest('hex')}`)
  await db.runTransaction(async transaction => {
    const now = Date.now()
    const current = (await transaction.get(ref)).data()
    const fresh = !current || now - current.since >= windowMs
    if (!fresh && current.count >= max) throw fail(429, message)
    transaction.set(ref, fresh ? { count: 1, since: now, expires_at: new Date(now + windowMs) } : { ...current, count: current.count + 1 })
  })
}

export const nowIso = () => new Date().toISOString()
export const newId = () => Date.now() * 1000 + randomInt(1000)
export const randomHex = bytes => randomBytes(bytes).toString('hex')

export function text(value, label, min, max) {
  const result = typeof value === 'string' ? value.trim() : ''
  if (result.length < min || result.length > max) throw fail(400, `${label} deve ter entre ${min} e ${max} caracteres.`)
  return result
}
export const isEmail = value => typeof value === 'string' && value.length <= 190 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())
