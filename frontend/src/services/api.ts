// Camada de dados da app. As views continuam a chamar as mesmas rotas de sempre
// (ex.: api('/menus'), send('/orders/1/status', 'PATCH', …)), mas agora tudo é
// resolvido diretamente no Firebase (Auth + Firestore) e no Cloudinary — sem backend.
import { FirebaseError } from 'firebase/app'
import { endSession, session } from './session'
import { withMediaLoading, type UploadProgress } from './media-loading'
import { ApiFailure, fail } from './firestore-api/errors'
import { dispatch } from './firestore-api/router'

export { ApiFailure }

function normalizeError(error: unknown): never {
  if (error instanceof ApiFailure) {
    if (error.payload.statusCode === 401 && session.user) {
      endSession()
      window.dispatchEvent(new Event('mesa-session-expired'))
    }
    throw error
  }
  if (error instanceof FirebaseError) {
    if (error.code === 'permission-denied') throw fail(403, 'Não tens permissão para realizar esta operação.')
    if (error.code === 'unavailable') throw fail(503, 'Sem ligação. Verifica a internet e tenta novamente.', 'NETWORK_ERROR')
    console.error('[firebase]', error)
    throw fail(500, `Não foi possível concluir o pedido. (${error.code})`, error.code)
  }
  throw error
}

export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  try { return await dispatch(path, (options.method ?? 'GET').toUpperCase(), options.body) as T }
  catch (error) { normalizeError(error) }
}

export const send = <T>(path: string, method: string, value?: unknown) =>
  api<T>(path, { method, body: value === undefined ? undefined : JSON.stringify(value) })

export async function apiFile(path: string): Promise<Blob> {
  try {
    const result = await dispatch(path, 'GET')
    if (!(result instanceof Blob)) throw fail(400, 'Não foi possível abrir o ficheiro.', 'FILE_ERROR')
    return result
  } catch (error) { normalizeError(error) }
}

export function uploadFile<T>(path: string, file: File, onProgress?: UploadProgress): Promise<T> {
  const upload = async (report: UploadProgress) => {
    try { return await dispatch(path, 'POST', null, { file }, report) as T }
    catch (error) { normalizeError(error) }
  }
  return onProgress ? upload(onProgress) : withMediaLoading('A carregar o ficheiro…', upload)
}
