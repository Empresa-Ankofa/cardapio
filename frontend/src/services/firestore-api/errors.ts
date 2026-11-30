import type { ApiError } from '../../types'

export class ApiFailure extends Error {
  readonly payload: ApiError
  constructor(payload: ApiError) { super(payload.message); this.payload = payload }
}

const defaultCodes: Record<number, string> = {
  400: 'BAD_REQUEST', 401: 'UNAUTHORIZED', 403: 'FORBIDDEN', 404: 'NOT_FOUND', 409: 'CONFLICT', 429: 'TOO_MANY_REQUESTS',
}

/** Equivalente às exceções HTTP do antigo backend. */
export function fail(statusCode: number, message: string, code?: string) {
  return new ApiFailure({ statusCode, code: code ?? defaultCodes[statusCode] ?? 'ERROR', message })
}
