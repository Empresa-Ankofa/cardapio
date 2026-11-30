import { fail } from './errors'
import type { UploadProgress } from '../media-loading'

const cloudName = import.meta.env.VITE_CLOUDINARY_CLOUD_NAME as string | undefined
const uploadPreset = import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET as string | undefined

export type UploadKind = 'image' | 'video' | 'proof'

const rules: Record<UploadKind, { types: string[]; maxBytes: number; typeError: string; sizeError: string }> = {
  image: {
    types: ['image/jpeg', 'image/png', 'image/webp'], maxBytes: 5 * 1024 * 1024,
    typeError: 'Usa uma imagem PNG, JPEG ou WebP.', sizeError: 'A imagem não pode exceder 5 MB.',
  },
  video: {
    types: ['video/mp4', 'video/webm'], maxBytes: 12 * 1024 * 1024,
    typeError: 'Usa um vídeo MP4 ou WebM.', sizeError: 'O vídeo não pode exceder 12 MB.',
  },
  proof: {
    types: ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'], maxBytes: 10 * 1024 * 1024,
    typeError: 'Anexa um PDF, PNG, JPEG ou WebP.', sizeError: 'O comprovativo não pode exceder 10 MB.',
  },
}

/**
 * Upload direto do browser para o Cloudinary com um preset *unsigned*.
 * (Fase atual: sem backend. Mais tarde passa a upload assinado por uma Cloud Function.)
 */
export function uploadToCloudinary(file: File | undefined, folder: string, kind: UploadKind, report?: UploadProgress): Promise<string> {
  if (!file || !file.size) {
    return Promise.reject(fail(400, kind === 'video' ? 'Seleciona um vídeo para carregar.' : kind === 'proof' ? 'Anexa o comprovativo.' : 'Seleciona uma imagem para carregar.'))
  }
  const rule = rules[kind]
  if (!rule.types.includes(file.type)) return Promise.reject(fail(400, rule.typeError))
  if (file.size > rule.maxBytes) return Promise.reject(fail(400, rule.sizeError))
  if (!cloudName || !uploadPreset) {
    return Promise.reject(fail(500, 'O Cloudinary não está configurado (VITE_CLOUDINARY_CLOUD_NAME / VITE_CLOUDINARY_UPLOAD_PRESET).', 'UPLOAD_NOT_CONFIGURED'))
  }
  const resource = kind === 'video' ? 'video' : kind === 'image' ? 'image' : 'auto'
  return new Promise((resolve, reject) => {
    const body = new FormData()
    body.append('file', file)
    body.append('upload_preset', uploadPreset)
    body.append('folder', `cardapio/${folder}`)
    const request = new XMLHttpRequest()
    request.open('POST', `https://api.cloudinary.com/v1_1/${cloudName}/${resource}/upload`)
    request.timeout = 120_000
    request.upload.onprogress = event => { if (event.lengthComputable) report?.(event.loaded / event.total * 100) }
    request.onload = () => {
      let response: { secure_url?: string; error?: { message?: string } } | null = null
      try { response = JSON.parse(request.responseText) } catch { /* resposta inválida */ }
      if (request.status < 200 || request.status >= 300 || !response?.secure_url) {
        reject(fail(400, response?.error?.message ? `Não foi possível carregar o ficheiro: ${response.error.message}` : 'Não foi possível carregar o ficheiro.', 'UPLOAD_ERROR'))
        return
      }
      report?.(100)
      resolve(response.secure_url)
    }
    request.onerror = () => reject(new Error('Não foi possível contactar o serviço de ficheiros.'))
    request.ontimeout = () => reject(new Error('O carregamento demorou demasiado. Tenta novamente.'))
    request.onabort = () => reject(new Error('O carregamento foi interrompido.'))
    report?.(0)
    request.send(body)
  })
}

/** Lê um ficheiro (ex.: comprovativo) já carregado. */
export async function downloadFile(url: string | null | undefined, missingMessage: string): Promise<Blob> {
  if (!url) throw fail(400, missingMessage)
  const response = await fetch(url)
  if (!response.ok) throw fail(response.status, 'Não foi possível abrir o ficheiro.', 'FILE_ERROR')
  return response.blob()
}
