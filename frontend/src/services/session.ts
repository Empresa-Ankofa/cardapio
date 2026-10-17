import { reactive } from 'vue'
import type { User } from '../types'

export const session = reactive<{ token: string | null; user: User | null }>({ token: null, user: null })
export function beginSession(token: string, user: User) { session.token = token; session.user = user }
export function endSession() { session.token = null; session.user = null }
