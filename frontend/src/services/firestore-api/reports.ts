import { orderBy, where } from 'firebase/firestore'
import { fail } from './errors'
import { currentUser, findAll, findUserById, periodRange, type Data, type RequestContext } from './shared'

function reportsOwnerId() {
  const user = currentUser()
  if (user.role === 'OWNER') return Number(user.id)
  if (user.role === 'MANAGER' && user.company_owner_id) return Number(user.company_owner_id)
  if (user.role === 'STAFF' && user.can_view_reports && user.company_owner_id) return Number(user.company_owner_id)
  throw fail(403, 'Não tens permissão para consultar os relatórios.')
}

function sumBy<T extends Data>(rows: T[], key: (row: T) => string, init: (row: T) => Data, add: (target: Data, row: T) => void) {
  const map = new Map<string, Data>()
  rows.forEach(row => { const k = key(row); if (!map.has(k)) map.set(k, init(row)); add(map.get(k)!, row) })
  return [...map.values()]
}

const round = (value: number) => Math.round(value * 100) / 100

export async function restaurantReport({ query }: RequestContext) {
  const ownerId = reportsOwnerId()
  const range = periodRange(query.get('period'), query.get('date'), 'day')
  const orders = await findAll('orders', where('company_owner_id', '==', ownerId),
    where('created_at', '>=', range.startIso), where('created_at', '<', range.endIso), orderBy('created_at', 'desc'))

  const statusCounts: Record<string, number> = {}
  const revenueByCurrency: Record<string, number> = {}
  for (const order of orders) {
    statusCounts[order.status] = (statusCounts[order.status] ?? 0) + 1
    if (order.payment_status === 'PAID') revenueByCurrency[order.currency] = round((revenueByCurrency[order.currency] ?? 0) + Number(order.total))
  }
  const paid = orders.filter(order => order.payment_status === 'PAID')
  const series = sumBy(orders, order => `${range.bucket(order.created_at)}|${order.currency}`,
    order => ({ bucket: range.bucket(order.created_at), currency: order.currency, order_count: 0, revenue: 0 }),
    (target, order) => { target.order_count += 1; if (order.payment_status === 'PAID') target.revenue = round(target.revenue + Number(order.total)) })
    .sort((a, b) => String(a.bucket).localeCompare(String(b.bucket)))
  const topItems = sumBy(paid.flatMap(order => (order.items ?? []).map((item: Data) => ({ ...item, currency: order.currency }))),
    item => `${item.item_name}|${item.currency}`,
    item => ({ item_name: item.item_name, quantity: 0, total: 0, currency: item.currency }),
    (target, item) => { target.quantity += Number(item.quantity); target.total = round(target.total + Number(item.line_total)) })
    .sort((a, b) => b.quantity - a.quantity || b.total - a.total).slice(0, 10)
  const paymentBreakdown = sumBy(paid, order => `${order.payment_type}|${order.paid_method}|${order.currency}`,
    order => ({ payment_type: order.payment_type, paid_method: order.paid_method, currency: order.currency, order_count: 0, total: 0 }),
    (target, order) => { target.order_count += 1; target.total = round(target.total + Number(order.total)) })
    .sort((a, b) => `${a.payment_type}${a.paid_method}${a.currency}`.localeCompare(`${b.payment_type}${b.paid_method}${b.currency}`))

  return {
    period: range.period, date: range.date, start_date: range.startDate,
    summary: { orders_total: orders.length, status_counts: statusCounts, revenue_by_currency: revenueByCurrency },
    series, top_items: topItems, payment_breakdown: paymentBreakdown,
  }
}

export async function staffActivity({ query }: RequestContext) {
  const user = currentUser()
  if (!['OWNER', 'MANAGER', 'STAFF'].includes(user.role)) throw fail(403, 'Este relatório está disponível para a equipa do restaurante.')
  const isManager = user.role === 'OWNER' || user.role === 'MANAGER'
  const ownerId = user.role === 'OWNER' ? Number(user.id) : Number(user.company_owner_id)
  if (!ownerId) throw fail(403, 'Não foi possível identificar o restaurante.')
  const range = periodRange(query.get('period'), query.get('date'), 'day')
  const employeeInput = query.get('employee_id')

  let employeeId: number | null = null
  if (!isManager) {
    employeeId = Number(user.id)
    if (employeeInput && Number(employeeInput) !== employeeId) throw fail(403, 'Só podes consultar o teu próprio relatório de atividade.')
  } else if (employeeInput && employeeInput !== 'all') {
    employeeId = Number(employeeInput)
    if (!Number.isSafeInteger(employeeId) || employeeId < 1) throw fail(400, 'Funcionário inválido.')
    const member = await findUserById(employeeId, ownerId)
    if (!member || Number(member.data.company_owner_id) !== ownerId || !['STAFF', 'MANAGER'].includes(member.data.role)) {
      throw fail(400, 'Este funcionário não pertence ao restaurante.')
    }
  }

  const [members, logs] = await Promise.all([
    findAll('users', where('company_owner_id', '==', ownerId)),
    findAll('audit_logs', where('actor_company_id', '==', ownerId),
      where('created_at', '>=', range.startIso), where('created_at', '<', range.endIso), orderBy('created_at', 'desc')),
  ])
  const team = members.filter(member => ['STAFF', 'MANAGER'].includes(member.role) && member.status !== 'REMOVED'
    && (employeeId === null || Number(member.id) === employeeId))
  const teamIds = new Set(team.map(member => Number(member.id)))
  const staffLogs = logs.filter(log => ['STAFF', 'MANAGER'].includes(log.actor_role) && teamIds.has(Number(log.actor_user_id)))

  const employees = team.map(member => {
    const own = staffLogs.filter(log => Number(log.actor_user_id) === Number(member.id))
    return {
      id: member.id, name: member.name, total_actions: own.length,
      successful_actions: own.filter(log => log.outcome === 'SUCCESS').length,
      failed_actions: own.filter(log => log.outcome === 'FAILURE').length,
      last_activity: own[0]?.created_at ?? null,
    }
  }).sort((a, b) => b.total_actions - a.total_actions || String(a.name).localeCompare(String(b.name), 'pt'))
  const events = staffLogs.slice(0, 500).map(log => ({
    employee_id: log.actor_user_id, employee_name: log.actor_name, action: log.action, entity_type: log.entity_type,
    entity_id: log.entity_id, outcome: log.outcome, http_status: log.http_status, created_at: log.created_at,
  }))
  return { period: range.period, date: range.date, start_date: range.startDate, employees, events }
}
