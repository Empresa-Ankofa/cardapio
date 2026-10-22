import { reactive, watch } from 'vue'
import type { User } from '../types'

const storageKey = 'mesa-verde:session'
const apiUrl = import.meta.env.VITE_API_URL ?? 'http://localhost:3000/api'

function readStoredSession() {
	try {
		const stored = localStorage.getItem(storageKey)
		if (!stored) return { token: null, user: null }
		const value = JSON.parse(stored) as { token?: unknown; user?: User }
		if (typeof value.token !== 'string' || !value.user?.id || !['OWNER', 'STAFF', 'ADMIN', 'PLATFORM_STAFF'].includes(value.user.role)) return { token: null, user: null }
		return { token: value.token, user: value.user }
	} catch { return { token: null, user: null } }
}

export const session = reactive<{ token: string | null; user: User | null }>(readStoredSession())

watch(session, (current) => {
	try {
		if (current.token && current.user) localStorage.setItem(storageKey, JSON.stringify({ token: current.token, user: current.user }))
		else localStorage.removeItem(storageKey)
	} catch { /* O armazenamento local pode estar indisponível. */ }
}, { deep: true })

export function beginSession(token: string, user: User) {
	session.token = token
	session.user = user
	try { localStorage.setItem(storageKey, JSON.stringify({ token, user })) } catch { /* O armazenamento local pode estar indisponível. */ }
}

export function endSession() {
	session.token = null
	session.user = null
	try { localStorage.removeItem(storageKey) } catch { /* O armazenamento local pode estar indisponível. */ }
}

export async function restoreSession() {
	if (!session.token) return
	const controller = new AbortController()
	const timeout = window.setTimeout(() => controller.abort(), 2500)
	try {
		const response = await fetch(`${apiUrl}/auth/me`, {
			headers: { Authorization: `Bearer ${session.token}` },
			signal: controller.signal,
			cache: 'no-store',
		})
		if (response.status === 401) { endSession(); return }
		if (!response.ok) return
		const body = await response.json()
		const user = body?.data as User | undefined
		if (!user?.id || !['OWNER', 'STAFF', 'ADMIN', 'PLATFORM_STAFF'].includes(user.role)) { endSession(); return }
		session.user = user
	} catch {
		// Mantém a sessão em cache quando a API está temporariamente indisponível.
	} finally { window.clearTimeout(timeout) }
}
