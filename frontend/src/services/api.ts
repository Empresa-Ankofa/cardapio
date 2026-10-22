import { endSession, session } from './session'
import type { ApiError } from '../types'
import { withMediaLoading, type UploadProgress } from './media-loading'

const baseUrl = import.meta.env.VITE_API_URL ?? 'http://localhost:3000/api'
export async function apiFile(path: string): Promise<Blob> {
  const headers = new Headers()
  if (session.token) headers.set('Authorization', `Bearer ${session.token}`)
  const response = await fetch(`${baseUrl}${path}`, { headers })
  if (!response.ok) {
    const body = await response.json().catch(() => null)
    throw new ApiFailure(body ?? { statusCode: response.status, code: 'FILE_ERROR', message: 'Não foi possível abrir o ficheiro.' })
  }
  return response.blob()
}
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
export function uploadFile<T>(path: string, file: File, onProgress?: UploadProgress): Promise<T> {
  const upload = (report: UploadProgress) => new Promise<T>((resolve, reject) => {
    const body = new FormData()
    body.append('file', file)
    const request = new XMLHttpRequest()
    request.open('POST', `${baseUrl}${path}`)
    if (session.token) request.setRequestHeader('Authorization', `Bearer ${session.token}`)
    request.timeout = 120_000
    request.upload.onprogress = event => {
      if (event.lengthComputable) report(event.loaded / event.total * 100)
    }
    request.onload = () => {
      if (request.status === 401 && session.token) {
        endSession()
        window.dispatchEvent(new Event('mesa-session-expired'))
      }
      try {
        const response = request.status === 204 ? null : JSON.parse(request.responseText)
        if (request.status < 200 || request.status >= 300) {
          reject(new ApiFailure(response ?? { statusCode: request.status, code: 'UPLOAD_ERROR', message: 'Não foi possível carregar o ficheiro.' }))
          return
        }
        report(100)
        resolve(response?.data as T)
      } catch {
        reject(new Error('O servidor devolveu uma resposta inválida ao carregar o ficheiro.'))
      }
    }
    request.onerror = () => reject(new Error('Não foi possível contactar o servidor para carregar o ficheiro.'))
    request.ontimeout = () => reject(new Error('O carregamento demorou demasiado. Tenta novamente.'))
    request.onabort = () => reject(new Error('O carregamento foi interrompido.'))
    report(0)
    request.send(body)
  })
  return onProgress ? upload(onProgress) : withMediaLoading('A carregar o ficheiro…', upload)
}
