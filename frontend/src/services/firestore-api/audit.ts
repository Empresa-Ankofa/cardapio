import { doc, limit, orderBy, setDoc } from 'firebase/firestore'
import { db } from '../firebase'
import { session } from '../session'
import { fail } from './errors'
import { findAll, newId, nowIso, requireAdmin, type Data, type RequestContext } from './shared'

const sensitiveKey = /password|passphrase|token|secret|authorization|cookie|verification.?code|reset.?code|email|phone|address|iban|payment|proof|receipt|customer|items|rejection.?reason/i

export function sanitizeAuditDetails(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined || typeof value === 'boolean' || typeof value === 'number') return value ?? null
  if (typeof value === 'string') return value.slice(0, 1000)
  if (depth >= 4) return '[truncated]'
  if (Array.isArray(value)) return value.slice(0, 20).map(item => sanitizeAuditDetails(item, depth + 1))
  if (typeof value === 'object') {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>)
      .filter(([key]) => !sensitiveKey.test(key))
      .slice(0, 30)
      .map(([key, item]) => [key, sanitizeAuditDetails(item, depth + 1)]))
  }
  return String(value).slice(0, 1000)
}

function entityType(route: string) {
  if (route.includes('/orders')) return 'order'
  if (route.includes('/auth/staff') || route.includes('/auth/admin/staff')) return 'user'
  if (route.startsWith('/uploads/')) return 'upload'
  if (route.includes('/categories')) return 'category'
  if (route.includes('/items')) return 'item'
  if (route.includes('/menus')) return 'menu'
  if (route.includes('/users')) return 'user'
  if (route.includes('/plans')) return 'plan'
  if (route.includes('/requests')) return 'request'
  if (route.includes('/auth/profile') || route.includes('/auth/change-password')) return 'profile'
  if (route.startsWith('/auth/')) return 'account'
  return 'system'
}

interface AuditInput {
  route: string
  method: string
  outcome: 'SUCCESS' | 'FAILURE'
  httpStatus: number
  context?: RequestContext
  result?: Data | null
  error?: unknown
  entityId?: string | null
}

/** Regista um evento de auditoria (best effort: nunca falha o pedido). */
export async function recordAudit(input: AuditInput) {
  const actor = session.user
  if (!actor) return
  const params = input.context?.params ?? {}
  const entityId = input.entityId ?? params.id ?? params.menuId ?? input.result?.id ?? input.result?.code ?? null
  const details: Data | null = input.context ? { input: input.context.body } : null
  const file = input.context ? Object.values(input.context.files)[0] : undefined
  if (details && file) details.file = { type: file.type, size: file.size }
  if (details && input.error) details.failure = input.error instanceof Error ? input.error.message : 'Request failed'
  const id = newId()
  try {
    await setDoc(doc(db, 'audit_logs', String(id)), {
      id,
      actor_user_id: Number(actor.id),
      actor_name: actor.name ?? null,
      actor_email: actor.email ?? null,
      actor_role: actor.role,
      actor_company_id: actor.role === 'OWNER' ? Number(actor.id) : actor.company_owner_id ?? null,
      action: `${input.method} ${input.route}`,
      method: input.method,
      route: input.route,
      entity_type: entityType(input.route),
      entity_id: entityId === null ? null : String(entityId),
      outcome: input.outcome,
      http_status: input.httpStatus,
      ip_address: null,
      user_agent: navigator.userAgent.slice(0, 512),
      details: details === null ? null : sanitizeAuditDetails(details),
      created_at: nowIso(),
    })
  } catch { /* A auditoria nunca deve bloquear a operação. */ }
}

// ---- GET /admin/audit-logs ----

function positiveInteger(value: string | null, fallback: number, max: number) {
  if (value === null) return fallback
  const parsed = Number(value)
  if (!Number.isSafeInteger(parsed) || parsed < 1) throw fail(400, 'Indica um número de página válido.')
  return Math.min(parsed, max)
}

function validDate(value: string | null) {
  if (!value) return null
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(`${value}T00:00:00Z`))) {
    throw fail(400, 'Indica uma data válida no formato AAAA-MM-DD.')
  }
  return value
}

let auditCache: { at: number; logs: Data[] } | null = null

export async function listAuditLogs(context: RequestContext) {
  requireAdmin('activity')
  const q = context.query
  const page = positiveInteger(q.get('page'), 1, 1_000_000)
  const pageSize = positiveInteger(q.get('pageSize'), 25, 100)
  const search = q.get('search')?.trim().slice(0, 120).toLowerCase()
  const action = q.get('action')
  const outcome = q.get('outcome')
  const role = q.get('role')
  const from = validDate(q.get('from'))
  const to = validDate(q.get('to'))

  // Sem pesquisa de texto no Firestore: lê os 500 eventos mais recentes e filtra no browser.
  // A lista fica em cache 1 minuto para mudar de página/filtro sem novas leituras.
  if (!auditCache || Date.now() - auditCache.at > 60_000) {
    auditCache = { at: Date.now(), logs: await findAll('audit_logs', orderBy('created_at', 'desc'), limit(500)) }
  }
  const logs = auditCache.logs
  const actions = [...new Set(logs.map(item => String(item.action)))].sort()
  const filtered = logs.filter(item => {
    if (search) {
      const haystack = [item.actor_name, item.actor_email, item.action, item.route, item.entity_type, JSON.stringify(item.details ?? '')]
        .join(' ').toLowerCase()
      if (!haystack.includes(search)) return false
    }
    if (action && item.action !== action.slice(0, 255)) return false
    if ((outcome === 'SUCCESS' || outcome === 'FAILURE') && item.outcome !== outcome) return false
    if (role && ['ADMIN', 'PLATFORM_STAFF', 'OWNER', 'MANAGER', 'STAFF'].includes(role) && item.actor_role !== role) return false
    const day = new Date(item.created_at)
    const localDay = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`
    if (from && localDay < from) return false
    if (to && localDay > to) return false
    return true
  })
  const offset = (page - 1) * pageSize
  return { items: filtered.slice(offset, offset + pageSize), total: filtered.length, page, pageSize, actions }
}
