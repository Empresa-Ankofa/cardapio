import { endSession, session } from './session'
import type { ApiError } from '../types'

const baseUrl = import.meta.env.VITE_API_URL ?? 'http://localhost:3000/api'
export class ApiFailure extends Error {
  readonly payload: ApiError
  constructor(payload: ApiError) { super(payload.message); this.payload = payload }
}

export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers)
  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json')
  if (session.token) headers.set('Authorization', `Bearer ${session.token}`)
  const response = await fetch(`${baseUrl}${path}`, { ...options, headers })
  const body = response.status === 204 ? null : await response.json().catch(() => null)
  if (response.status === 401 && session.token) {
    endSession()
    window.dispatchEvent(new Event('mesa-session-expired'))
  }
  if (!response.ok) throw new ApiFailure(body ?? { statusCode: response.status, code: 'NETWORK_ERROR', message: 'Não foi possível concluir o pedido.' })
  return body?.data as T
}
export const send = <T>(path: string, method: string, value?: unknown) => api<T>(path, { method, body: value === undefined ? undefined : JSON.stringify(value) })
export function uploadFile<T>(path: string, file: File) {
  const body = new FormData()
  body.append('file', file)
  return api<T>(path, { method: 'POST', body })
}
