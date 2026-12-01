import { reactive, watch } from 'vue'
import { onAuthStateChanged, signOut } from 'firebase/auth'
import { doc, getDoc } from 'firebase/firestore'
import { auth, db } from './firebase'
import type { User } from '../types'

const storageKey = 'mesa-verde:session'
const roles = ['OWNER', 'MANAGER', 'STAFF', 'ADMIN', 'PLATFORM_STAFF']

/** Conta inexistente ou bloqueada no Firestore: a sessão não pode continuar. */
export class AccountUnavailable extends Error {
	readonly reason: 'NOT_FOUND' | 'BLOCKED'
	constructor(reason: 'NOT_FOUND' | 'BLOCKED') {
		super(reason === 'NOT_FOUND' ? 'Esta conta não tem acesso à plataforma.' : 'Esta conta está bloqueada.')
		this.reason = reason
	}
}

function readStoredUser(): User | null {
	try {
		const stored = localStorage.getItem(storageKey)
		if (!stored) return null
		const value = JSON.parse(stored) as { user?: User }
		return value.user?.id && roles.includes(value.user.role) ? value.user : null
	} catch { return null }
}

// O perfil fica em cache para a app abrir logo; a autenticação em si é gerida pelo Firebase Auth.
export const session = reactive<{ user: User | null }>({ user: readStoredUser() })

watch(() => session.user, (user) => {
	try {
		if (user) localStorage.setItem(storageKey, JSON.stringify({ user }))
		else localStorage.removeItem(storageKey)
	} catch { /* O armazenamento local pode estar indisponível. */ }
}, { deep: true })

// Se a sessão do Firebase terminar (ex.: noutro separador), limpa o perfil em cache.
onAuthStateChanged(auth, (firebaseUser) => {
	if (!firebaseUser && session.user) session.user = null
})

/** Lê users/{uid} e companies/{dono} e devolve o mesmo formato que o antigo /auth/me. */
export async function loadProfile(uid: string): Promise<User> {
	const snapshot = await getDoc(doc(db, 'users', uid))
	if (!snapshot.exists()) throw new AccountUnavailable('NOT_FOUND')
	const data = snapshot.data() as User
	if (data.status !== 'ACTIVE' || !roles.includes(data.role)) throw new AccountUnavailable('BLOCKED')
	const ownerId = data.company_owner_id ?? data.id
	const company = (await getDoc(doc(db, 'companies', String(ownerId)))).data() ?? {}
	return {
		...data,
		admin_permissions: data.admin_permissions ?? [],
		company_name: company.company_name ?? null,
		company_logo_url: company.logo_url ?? null,
		avatar_url: company.profile_image_url ?? null,
		offers_delivery: Boolean(company.offers_delivery),
		accepts_cash: Boolean(company.accepts_cash),
		accepts_postpaid: Boolean(company.accepts_postpaid),
		payment_instructions: company.payment_instructions ?? null,
		qr_shared: Boolean(company.qr_shared_at),
	}
}

export function beginSession(user: User) {
	session.user = user
}

export function endSession() {
	session.user = null
	void signOut(auth).catch(() => { /* Já não havia sessão no Firebase. */ })
}

export async function restoreSession() {
	await auth.authStateReady()
	const firebaseUser = auth.currentUser
	if (!firebaseUser) { if (session.user) endSession(); return }
	try {
		session.user = await withTimeout(loadProfile(firebaseUser.uid), 4000)
	} catch (error) {
		// Conta removida ou bloqueada: termina a sessão. Falha de rede: mantém o perfil em cache.
		if (error instanceof AccountUnavailable) endSession()
	}
}

function withTimeout<T>(promise: Promise<T>, ms: number) {
	return new Promise<T>((resolve, reject) => {
		const timer = window.setTimeout(() => reject(new Error('timeout')), ms)
		promise.then(resolve, reject).finally(() => window.clearTimeout(timer))
	})
}
