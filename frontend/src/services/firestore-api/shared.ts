import { collection, doc, getDoc, getDocs, query, where, type QueryConstraint } from 'firebase/firestore'
import { db } from '../firebase'
import { session } from '../session'
import { fail } from './errors'
import type { User } from '../../types'

export type Data = Record<string, any>

/** Contexto de cada pedido encaminhado pelo router (equivalente ao request do Nest). */
export interface RequestContext {
  method: string
  params: Record<string, string>
  query: URLSearchParams
  body: Data
  files: Record<string, File>
}

export const nowIso = () => new Date().toISOString()

/** Ids numéricos (como no MySQL) para não alterar as rotas nem os tipos das views. */
export function newId() {
  return Date.now() * 1000 + Math.floor(Math.random() * 1000)
}

export function randomHex(bytes: number) {
  const values = crypto.getRandomValues(new Uint8Array(bytes))
  return [...values].map(value => value.toString(16).padStart(2, '0')).join('')
}

export function numericParam(value: string | undefined, label = 'Identificador') {
  const parsed = Number(value)
  if (!Number.isSafeInteger(parsed) || parsed < 1) throw fail(400, `${label} inválido.`)
  return parsed
}

export function currentUser(): User {
  if (!session.user) throw fail(401, 'Autenticação necessária.')
  return session.user
}

export async function getById<T = Data>(name: string, id: string | number): Promise<T | null> {
  const snapshot = await getDoc(doc(db, name, String(id)))
  return snapshot.exists() ? snapshot.data() as T : null
}

export async function findAll<T = Data>(name: string, ...constraints: QueryConstraint[]): Promise<T[]> {
  const snapshot = await getDocs(query(collection(db, name), ...constraints))
  return snapshot.docs.map(item => item.data() as T)
}

/** Utilizadores guardam-se em users/{uid}; as rotas usam o id numérico. */
export async function findUserById(id: number) {
  const snapshot = await getDocs(query(collection(db, 'users'), where('id', '==', id)))
  const found = snapshot.docs[0]
  return found ? { ref: found.ref, data: found.data() as Data } : null
}

export async function findUserByEmail(email: string) {
  const snapshot = await getDocs(query(collection(db, 'users'), where('email', '==', email.toLowerCase().trim())))
  const found = snapshot.docs[0]
  return found ? { ref: found.ref, data: found.data() as Data } : null
}

export const byText = (key: string) => (a: Data, b: Data) => String(a[key] ?? '').localeCompare(String(b[key] ?? ''), 'pt')
export const byNumber = (key: string) => (a: Data, b: Data) => Number(a[key] ?? 0) - Number(b[key] ?? 0)
export const newestFirst = (a: Data, b: Data) => String(b.created_at ?? '').localeCompare(String(a.created_at ?? ''))

export function text(value: unknown, label: string, min: number, max: number) {
  const result = typeof value === 'string' ? value.trim() : ''
  if (result.length < min || result.length > max) throw fail(400, min > 0 ? `${label} deve ter entre ${min} e ${max} caracteres.` : `${label} é demasiado longo.`)
  return result
}

export function optionalText(value: unknown, max: number) {
  if (value === undefined) return undefined
  if (value === null) return null
  return String(value).trim().slice(0, max) || null
}

export function isEmail(value: unknown) {
  return typeof value === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim()) && value.length <= 190
}

// ---- Permissões (iguais às do antigo backend) ----

export function menuOwnerId(user: User, readOnly = false) {
  if (user.role === 'OWNER') return Number(user.id)
  if (user.role === 'MANAGER' && user.company_owner_id) return Number(user.company_owner_id)
  if (user.role === 'STAFF' && user.company_owner_id) {
    const allowed = readOnly ? user.can_view_dashboard || user.can_manage_menus : user.can_manage_menus
    if (allowed) return Number(user.company_owner_id)
  }
  throw fail(403, 'Não tens permissão para gerir os menus deste restaurante.')
}

export function orderOwnerId(user: User) {
  if (user.role === 'OWNER') return Number(user.id)
  if (user.role === 'MANAGER' && user.company_owner_id) return Number(user.company_owner_id)
  if (user.role === 'STAFF' && user.company_owner_id && user.can_manage_orders) return Number(user.company_owner_id)
  throw fail(401, 'Acesso reservado ao dono e à equipa do restaurante.')
}

export function restaurantOwnerId(user: User) {
  if (user.role === 'OWNER') return Number(user.id)
  if (user.role === 'MANAGER' && user.company_owner_id) return Number(user.company_owner_id)
  throw fail(401, 'Apenas o dono ou gerente pode gerir o restaurante.')
}

/** Equivalente ao AdminGuard: ADMIN tem tudo; PLATFORM_STAFF precisa da permissão da área. */
export function requireAdmin(permission: string | null) {
  const user = currentUser()
  if (user.role === 'ADMIN') return user
  if (user.role === 'PLATFORM_STAFF' && permission && user.admin_permissions?.includes(permission)) return user
  throw fail(403, 'Não tens permissão para esta área da administração.')
}

export function requireMainAdmin(message: string) {
  const user = currentUser()
  if (user.role !== 'ADMIN') throw fail(401, message)
  return user
}

// ---- Períodos dos relatórios (hora local) ----

export function periodRange(periodInput: string | null, dateInput: string | null, defaultPeriod: 'day' | 'month') {
  const period = periodInput ?? defaultPeriod
  if (!['day', 'month', 'year'].includes(period)) throw fail(400, 'Escolhe um período diário, mensal ou anual.')
  const today = new Date()
  const date = dateInput ?? `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date)
  const check = match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : null
  if (!match || !check || check.getMonth() !== Number(match[2]) - 1 || check.getDate() !== Number(match[3])) {
    throw fail(400, 'Indica uma data válida no formato AAAA-MM-DD.')
  }
  const [year, month, day] = [Number(match[1]), Number(match[2]) - 1, Number(match[3])]
  const start = period === 'year' ? new Date(year, 0, 1) : period === 'month' ? new Date(year, month, 1) : new Date(year, month, day)
  const end = period === 'year' ? new Date(year + 1, 0, 1) : period === 'month' ? new Date(year, month + 1, 1) : new Date(year, month, day + 1)
  const pad = (value: number) => String(value).padStart(2, '0')
  const startDate = `${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(start.getDate())}`
  const bucket = (iso: string) => {
    const value = new Date(iso)
    if (period === 'year') return `${value.getFullYear()}-${pad(value.getMonth() + 1)}`
    if (period === 'month') return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`
    return `${pad(value.getHours())}:00`
  }
  return { period, date, startDate, startIso: start.toISOString(), endIso: end.toISOString(), bucket }
}
