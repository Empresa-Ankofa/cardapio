import { createRouter, createWebHistory } from 'vue-router'
import { session } from '../services/session'
import AuthView from '../views/AuthView.vue'
import WorkspaceLayout from '../layouts/WorkspaceLayout.vue'
import AdminLayout from '../layouts/AdminLayout.vue'
import DashboardView from '../views/DashboardView.vue'
import MenusView from '../views/MenusView.vue'
import ItemsView from '../views/ItemsView.vue'
import PlansView from '../views/PlansView.vue'
import AdminView from '../views/AdminView.vue'
import PublicMenuView from '../views/PublicMenuView.vue'
import PasswordResetView from '../views/PasswordResetView.vue'
import EmailVerificationView from '../views/EmailVerificationView.vue'
import AdminActivityView from '../views/AdminActivityView.vue'
import OrdersView from '../views/OrdersView.vue'
import TeamView from '../views/TeamView.vue'
import OrderTrackingView from '../views/OrderTrackingView.vue'
import AcceptInvitationView from '../views/AcceptInvitationView.vue'
import ReportsView from '../views/ReportsView.vue'
import PlatformPaymentsView from '../views/PlatformPaymentsView.vue'
import AdminTeamView from '../views/AdminTeamView.vue'
import AdminReportsView from '../views/AdminReportsView.vue'

function workspacePath() {
  const user = session.user
  if (!user) return '/login'
  if (user.role === 'ADMIN') return '/admin'
  if (user.role === 'PLATFORM_STAFF') {
    const permissions = user.admin_permissions ?? []
    if (permissions.includes('reports')) return '/admin/reports'
    if (permissions.includes('requests')) return '/admin/requests'
    if (permissions.includes('plans')) return '/admin/plans'
    if (permissions.includes('users')) return '/admin/users'
    if (permissions.includes('activity')) return '/admin/activity'
    return '/login'
  }
  if (user.role === 'OWNER' || user.can_view_dashboard) return '/app'
  if (user.can_manage_menus) return '/app/menus'
  if (user.can_manage_orders) return '/app/orders'
  if (user.role === 'STAFF') return '/app/reports'
  return '/login'
}

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', redirect: '/app' },
    { path: '/login', component: AuthView, meta: { guest: true } },
    { path: '/confirm-email', component: EmailVerificationView },
    { path: '/accept-invitation', component: AcceptInvitationView },
    { path: '/accept-admin-invitation', component: AcceptInvitationView, props: { platform: true } },
    { path: '/forgot-password', component: PasswordResetView, props: { mode: 'request' }, meta: { guest: true } },
    { path: '/reset-password', component: PasswordResetView, props: { mode: 'reset' }, meta: { guest: true } },
    { path: '/m/:slug', component: PublicMenuView },
    { path: '/pedido/:token', component: OrderTrackingView },
    { path: '/app', component: WorkspaceLayout, meta: { auth: true, roles: ['OWNER', 'STAFF'] }, children: [
      { path: '', component: DashboardView, meta: { permission: 'can_view_dashboard' } },
      { path: 'menus', component: MenusView, meta: { permission: 'can_manage_menus' } },
      { path: 'menus/:id/items', component: ItemsView, meta: { permission: 'can_manage_menus' } },
      { path: 'plans', component: PlansView, meta: { role: 'OWNER' } },
      { path: 'requests', redirect: { path: '/app/plans', query: { requests: '1' } }, meta: { role: 'OWNER' } },
      { path: 'orders', component: OrdersView, meta: { permission: 'can_manage_orders' } },
      { path: 'reports', component: ReportsView, meta: { permission: 'can_view_reports' } },
      { path: 'team', component: TeamView, meta: { role: 'OWNER' } },
    ] },
    { path: '/admin', component: AdminLayout, meta: { auth: true, roles: ['ADMIN', 'PLATFORM_STAFF'] }, children: [
      { path: '', component: AdminView, meta: { adminPermission: 'reports' } },
      { path: 'users', component: AdminView, props: { section: 'users' }, meta: { adminPermission: 'users' } },
      { path: 'plans', component: AdminView, props: { section: 'plans' }, meta: { adminPermission: 'plans' } },
      { path: 'requests', component: AdminView, props: { section: 'requests' }, meta: { adminPermission: 'requests' } },
      { path: 'payments', component: PlatformPaymentsView, meta: { adminPermission: 'plans' } },
      { path: 'team', component: AdminTeamView, meta: { role: 'ADMIN' } },
      { path: 'reports', component: AdminReportsView, meta: { adminPermission: 'reports' } },
      { path: 'activity', component: AdminActivityView, meta: { adminPermission: 'activity' } },
    ] },
    { path: '/:pathMatch(.*)*', redirect: '/app' },
  ],
})

router.beforeEach((to) => {
  if (to.meta.auth && !session.user) return { path: '/login', query: { next: to.fullPath } }
  if (Array.isArray(to.meta.roles) && !(to.meta.roles as string[]).includes(session.user?.role ?? '')) return workspacePath()
  if (to.meta.role && session.user?.role !== to.meta.role) return workspacePath()
  const adminPermission = to.meta.adminPermission as string | undefined
  if (adminPermission && session.user?.role === 'PLATFORM_STAFF' && !session.user.admin_permissions?.includes(adminPermission)) return workspacePath()
  const permission = to.meta.permission as keyof import('../types').User | undefined
  if (permission && session.user?.role === 'STAFF' && !session.user[permission] && to.path !== '/app/reports') return workspacePath()
  if (to.meta.guest && session.user) return workspacePath()
})
export default router
