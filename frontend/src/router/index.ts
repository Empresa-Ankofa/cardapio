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

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', redirect: '/app' },
    { path: '/login', component: AuthView, meta: { guest: true } },
    { path: '/confirm-email', component: EmailVerificationView },
    { path: '/forgot-password', component: PasswordResetView, props: { mode: 'request' }, meta: { guest: true } },
    { path: '/reset-password', component: PasswordResetView, props: { mode: 'reset' }, meta: { guest: true } },
    { path: '/m/:slug', component: PublicMenuView },
    { path: '/app', component: WorkspaceLayout, meta: { auth: true, role: 'OWNER' }, children: [
      { path: '', component: DashboardView },
      { path: 'menus', component: MenusView },
      { path: 'menus/:id/items', component: ItemsView },
      { path: 'plans', component: PlansView },
      { path: 'requests', component: PlansView, props: { requestsOnly: true } },
    ] },
    { path: '/admin', component: AdminLayout, meta: { auth: true, role: 'ADMIN' }, children: [
      { path: '', component: AdminView },
      { path: 'users', component: AdminView, props: { section: 'users' } },
      { path: 'plans', component: AdminView, props: { section: 'plans' } },
      { path: 'requests', component: AdminView, props: { section: 'requests' } },
      { path: 'activity', component: AdminActivityView },
    ] },
    { path: '/:pathMatch(.*)*', redirect: '/app' },
  ],
})

router.beforeEach((to) => {
  if (to.meta.auth && !session.user) return { path: '/login', query: { next: to.fullPath } }
  if (to.meta.role && session.user?.role !== to.meta.role) return session.user?.role === 'ADMIN' ? '/admin' : '/app'
  if (to.meta.guest && session.user) return session.user.role === 'ADMIN' ? '/admin' : '/app'
})
export default router
