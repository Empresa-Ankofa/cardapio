import type { UploadProgress } from '../media-loading'
import { fail } from './errors'
import type { Data, RequestContext } from './shared'
import { listAuditLogs, recordAudit } from './audit'
import * as menus from './menus'
import * as orders from './orders'
import * as plans from './plans'
import * as team from './team'
import * as admin from './admin'
import * as reports from './reports'

type Handler = (context: RequestContext, report?: UploadProgress) => Promise<unknown> | unknown
interface Route { method: string; pattern: string; handler: Handler; regex: RegExp; keys: string[] }

const table: [string, string, Handler][] = [
  // Conta / perfil
  ['POST', '/auth/logout', () => ({ message: 'Sessão terminada.' })],
  ['GET', '/auth/payment-methods', team.companyPaymentMethods],
  ['PATCH', '/auth/profile', team.updateCompanyProfile],
  ['POST', '/auth/qr-shared', team.markQrShared],
  // Equipa do restaurante
  ['GET', '/auth/staff', team.listStaff],
  ['POST', '/auth/staff', team.createStaff],
  ['PATCH', '/auth/staff/:id/permissions', team.updateStaffPermissions],
  ['DELETE', '/auth/staff/:id', team.removeStaff],
  // Equipa da plataforma
  ['GET', '/auth/admin/staff', team.listPlatformStaff],
  ['POST', '/auth/admin/staff/invitations', team.invitePlatformStaff],
  ['POST', '/auth/admin/staff/accept', team.acceptPlatformInvitation],
  ['PATCH', '/auth/admin/staff/:id/permissions', team.updatePlatformStaffPermissions],
  ['DELETE', '/auth/admin/staff/:id', team.removePlatformStaff],
  // Menus
  ['GET', '/menus', menus.listMenus],
  ['POST', '/menus', menus.createMenu],
  ['GET', '/menus/:id', menus.getMenu],
  ['PATCH', '/menus/:id', menus.updateMenu],
  ['DELETE', '/menus/:id', menus.deleteMenu],
  ['PATCH', '/menus/:id/publish', menus.publishMenu],
  ['GET', '/menus/:menuId/categories', menus.listCategories],
  ['POST', '/menus/:menuId/categories', menus.createCategory],
  ['PATCH', '/categories/:id', menus.updateCategory],
  ['DELETE', '/categories/:id', menus.deleteCategory],
  ['GET', '/menus/:menuId/items', menus.listItems],
  ['POST', '/menus/:menuId/items', menus.createItem],
  ['PATCH', '/items/:id', menus.updateItem],
  ['DELETE', '/items/:id', menus.deleteItem],
  // Uploads
  ['POST', '/uploads/menus/:menuId', menus.uploadMenuImage],
  ['POST', '/uploads/menus/:menuId/video', menus.uploadMenuVideo],
  ['POST', '/uploads/company-logo', menus.uploadCompanyLogo],
  ['POST', '/uploads/profile', menus.uploadProfileImage],
  // Público
  ['GET', '/public/menus/:slug', menus.publicMenu],
  ['POST', '/public/menus/:slug/orders', orders.createPublicOrder],
  ['GET', '/public/orders/:token', orders.trackPublicOrder],
  ['GET', '/public/contact', plans.platformContact],
  ['GET', '/public/payment-methods', plans.platformPaymentMethods],
  // Pedidos
  ['GET', '/orders', orders.listOrders],
  ['GET', '/orders/:id/proof', orders.orderProof],
  ['PATCH', '/orders/:id/status', orders.updateOrderStatus],
  ['PATCH', '/orders/:id/payment', orders.markOrderPaid],
  // Planos e subscrição
  ['GET', '/plans', plans.listActivePlans],
  ['GET', '/subscription', plans.subscription],
  ['GET', '/requests', plans.listOwnRequests],
  ['POST', '/requests', plans.createUpgradeRequest],
  ['GET', '/requests/:id/proof', plans.ownRequestProof],
  ['PATCH', '/requests/:id/cancel', plans.cancelRequest],
  // Relatórios
  ['GET', '/reports', reports.restaurantReport],
  ['GET', '/reports/staff-activity', reports.staffActivity],
  // Administração
  ['GET', '/admin/dashboard', admin.dashboard],
  ['GET', '/admin/users', admin.listUsers],
  ['POST', '/admin/users', admin.createOwner],
  ['PATCH', '/admin/users/:id/status', admin.setUserStatus],
  ['GET', '/admin/plans', admin.listAllPlans],
  ['POST', '/admin/plans', admin.createPlan],
  ['PATCH', '/admin/plans/:id', admin.updatePlan],
  ['GET', '/admin/requests', admin.listRequests],
  ['GET', '/admin/requests/:id/proof', admin.requestProof],
  ['PATCH', '/admin/requests/:id', admin.decideRequest],
  ['GET', '/admin/payment-methods', admin.adminPaymentMethods],
  ['PATCH', '/admin/payment-methods', admin.replacePaymentMethods],
  ['GET', '/admin/reports', admin.platformReport],
  ['GET', '/admin/audit-logs', listAuditLogs],
]

const routes: Route[] = table.map(([method, pattern, handler]) => {
  const keys: string[] = []
  const source = pattern.replace(/:([a-zA-Z]+)/g, (_match, key: string) => { keys.push(key); return '([^/]+)' })
  return { method, pattern, handler, keys, regex: new RegExp(`^${source}$`) }
})

function parseBody(body: BodyInit | null | undefined) {
  const values: Data = {}
  const files: Record<string, File> = {}
  if (body instanceof FormData) {
    body.forEach((value, key) => { if (value instanceof File) files[key] = value; else values[key] = value })
  } else if (typeof body === 'string' && body) {
    try { Object.assign(values, JSON.parse(body)) } catch { throw fail(400, 'Pedido inválido.') }
  }
  return { values, files }
}

/** Executa a rota pedida pelas views contra o Firebase/Cloudinary. */
export async function dispatch(path: string, method: string, body?: BodyInit | null, extraFiles?: Record<string, File>, report?: UploadProgress) {
  const url = new URL(path, 'http://app.local')
  const pathname = url.pathname.replace(/\/+$/, '') || '/'
  let route: Route | undefined
  let match: RegExpExecArray | null = null
  for (const candidate of routes) {
    if (candidate.method !== method) continue
    match = candidate.regex.exec(pathname)
    if (match) { route = candidate; break }
  }
  if (!route || !match) throw fail(404, 'Recurso não encontrado.')
  const { values, files } = parseBody(body)
  const params = Object.fromEntries(route.keys.map((key, index) => [key, decodeURIComponent(match![index + 1])]))
  const context: RequestContext = { method, params, query: url.searchParams, body: values, files: { ...files, ...extraFiles } }
  const audited = method !== 'GET'
  try {
    const result = await route.handler(context, report)
    if (audited) {
      void recordAudit({
        route: route.pattern, method, outcome: 'SUCCESS', httpStatus: method === 'POST' ? 201 : 200, context,
        result: result && typeof result === 'object' && !(result instanceof Blob) ? result as Data : null,
      })
    }
    return result
  } catch (error) {
    const status = (error as { payload?: { statusCode?: number } }).payload?.statusCode ?? 500
    if (audited) void recordAudit({ route: route.pattern, method, outcome: 'FAILURE', httpStatus: status, context, error })
    throw error
  }
}
