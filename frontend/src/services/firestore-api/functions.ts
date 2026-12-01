import { auth } from '../firebase'
import { ApiFailure, fail } from './errors'

/** Chama uma função serverless da Vercel (/api/<nome>), enviando o login quando existe. */
export async function callFunction<T = unknown>(name: string, body: unknown): Promise<T> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (auth.currentUser) headers.Authorization = `Bearer ${await auth.currentUser.getIdToken()}`
  let response: Response
  try { response = await fetch(`/api/${name}`, { method: 'POST', headers, body: JSON.stringify(body) }) }
  catch { throw fail(503, 'Sem ligação. Verifica a internet e tenta novamente.', 'NETWORK_ERROR') }
  const payload = await response.json().catch(() => null)
  if (!response.ok) {
    throw new ApiFailure(payload?.message ? payload : { statusCode: response.status, code: 'ERROR', message: 'Não foi possível concluir o pedido.' })
  }
  return payload?.data as T
}
