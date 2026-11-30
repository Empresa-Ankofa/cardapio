import { collection, doc, getDocs, limit, query, setDoc, writeBatch } from 'firebase/firestore'
import type { User as FirebaseUser } from 'firebase/auth'
import { db } from '../firebase'
import { getById, newId, nowIso } from './shared'

const bootstrapEmail = (import.meta.env.VITE_BOOTSTRAP_ADMIN_EMAIL as string | undefined)?.trim().toLowerCase()

/** O email do administrador principal (configurado no .env e no firestore.rules). */
export function isBootstrapAdmin(firebaseUser: FirebaseUser) {
  return Boolean(bootstrapEmail && firebaseUser.email?.toLowerCase() === bootstrapEmail && firebaseUser.emailVerified !== false)
}

const defaultPlans = [
  { name: 'Free', slug: 'free', description: 'Plano gratuito para começar.', price: 0, currency: 'AOA', max_menus: 3 },
  { name: 'Starter', slug: 'starter', description: 'Mais espaço para o teu restaurante.', price: 15000, currency: 'AOA', max_menus: 10 },
  { name: 'Pro', slug: 'pro', description: 'Menus para operações em crescimento.', price: 35000, currency: 'AOA', max_menus: 30 },
]

/**
 * Primeiro arranque (base de dados vazia): cria o perfil ADMIN para o email configurado,
 * os planos iniciais (iguais aos do antigo schema.sql) e as definições da plataforma.
 */
export async function bootstrapAdmin(firebaseUser: FirebaseUser) {
  const email = firebaseUser.email!.toLowerCase()
  await setDoc(doc(db, 'users', firebaseUser.uid), {
    id: newId(), uid: firebaseUser.uid, name: firebaseUser.displayName || 'Administrador', email,
    role: 'ADMIN', status: 'ACTIVE', company_owner_id: null, admin_permissions: [],
    can_view_dashboard: false, can_manage_menus: false, can_manage_orders: false, can_view_reports: false,
    created_at: nowIso(),
  })
  const existingPlans = await getDocs(query(collection(db, 'plans'), limit(1)))
  if (existingPlans.empty) {
    const batch = writeBatch(db)
    defaultPlans.forEach((plan, index) => {
      const id = newId() + index
      batch.set(doc(db, 'plans', String(id)), { id, ...plan, is_active: true, created_at: nowIso() })
    })
    await batch.commit()
  }
  if (!await getById('settings', 'platform')) await setDoc(doc(db, 'settings', 'platform'), { payment_methods: [] })
}
