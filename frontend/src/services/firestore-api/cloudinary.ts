import { auth } from '../firebase'
import { fail } from './errors'
import { callFunction } from './functions'
import type { UploadProgress } from '../media-loading'

const cloudName = import.meta.env.VITE_CLOUDINARY_CLOUD_NAME as string | undefined

export type UploadKind = 'image' | 'video' | 'proof'
/** Destino do upload: uma pasta do utilizador/restaurante, ou o comprovativo de um pedido público. */
type UploadTarget = { folder: string } | { purpose: 'order-proof'; slug: string }
interface UploadSignature { cloud_name: string; api_key: string; signature: string; timestamp: number; folder: string; allowed_formats: string }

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
 * Reduz fotos antes do upload (máx. 1600 px, WebP): poupa armazenamento e tráfego no plano gratuito.
 * Se a versão comprimida não for mais pequena, ou o browser não suportar, envia o original.
 */
async function compressImage(file: File, maxSide = 1600, quality = 0.82): Promise<File> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) return file
  try {
    const bitmap = await createImageBitmap(file)
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height))
    const width = Math.max(1, Math.round(bitmap.width * scale))
    const height = Math.max(1, Math.round(bitmap.height * scale))
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, width, height)
    bitmap.close()
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/webp', quality))
    if (!blob || blob.type !== 'image/webp' || blob.size >= file.size) return file
    return new File([blob], `${file.name.replace(/\.[^.]+$/, '') || 'imagem'}.webp`, { type: 'image/webp' })
  } catch { return file }
}

/** Entrega otimizada: o Cloudinary escolhe o melhor formato e qualidade para cada aparelho. */
function optimizedUrl(url: string) {
  return url.replace('/image/upload/', '/image/upload/f_auto,q_auto/')
}

/**
 * Upload direto do browser para o Cloudinary, assinado pela função /api/upload-signature
 * (só para pastas autorizadas). Imagens são comprimidas antes de enviar e guardadas com URL otimizada.
 */
export async function uploadToCloudinary(file: File | undefined, target: UploadTarget, kind: UploadKind, report?: UploadProgress): Promise<string> {
  if (!file || !file.size) {
    throw fail(400, kind === 'video' ? 'Seleciona um vídeo para carregar.' : kind === 'proof' ? 'Anexa o comprovativo.' : 'Seleciona uma imagem para carregar.')
  }
  const rule = rules[kind]
  if (!rule.types.includes(file.type)) throw fail(400, rule.typeError)
  if (kind !== 'video') file = await compressImage(file)
  if (file.size > rule.maxBytes) throw fail(400, rule.sizeError)
  const signed = await callFunction<UploadSignature>('upload-signature', { kind, ...target })
  const upload = file
  const resource = kind === 'video' ? 'video' : kind === 'image' ? 'image' : 'auto'
  const url = await new Promise<string>((resolve, reject) => {
    const body = new FormData()
    body.append('file', upload)
    body.append('api_key', signed.api_key)
    body.append('timestamp', String(signed.timestamp))
    body.append('signature', signed.signature)
    body.append('folder', signed.folder)
    body.append('allowed_formats', signed.allowed_formats)
    const request = new XMLHttpRequest()
    request.open('POST', `https://api.cloudinary.com/v1_1/${signed.cloud_name}/${resource}/upload`)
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
  return kind === 'image' ? optimizedUrl(url) : url
}

/**
 * Apaga do Cloudinary ficheiros que deixaram de ser usados (substituídos ou eliminados).
 * Passa pela função /api/cloudinary-delete da Vercel, que guarda o API secret.
 * Best effort: nunca bloqueia nem falha a operação principal.
 */
export function deleteFiles(urls: (string | null | undefined)[]) {
  const list = [...new Set(urls.filter((url): url is string => typeof url === 'string' && url.includes(`res.cloudinary.com/${cloudName}/`)))]
  const user = auth.currentUser
  if (!list.length || !user) return
  void user.getIdToken()
    .then(token => fetch('/api/cloudinary-delete', {
      method: 'POST', keepalive: true,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ urls: list }),
    }))
    .catch(() => { /* fica para uma limpeza futura */ })
}

/** Lê um ficheiro (ex.: comprovativo) já carregado. */
export async function downloadFile(url: string | null | undefined, missingMessage: string): Promise<Blob> {
  if (!url) throw fail(400, missingMessage)
  const response = await fetch(url)
  if (!response.ok) throw fail(response.status, 'Não foi possível abrir o ficheiro.', 'FILE_ERROR')
  return response.blob()
}
