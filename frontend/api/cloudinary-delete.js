// Função serverless da Vercel: apaga do Cloudinary imagens substituídas/eliminadas.
// O API secret fica só aqui (variáveis de ambiente da Vercel), nunca no browser.
// Só apaga ficheiros das pastas do próprio utilizador/restaurante.
import { createRemoteJWKSet, jwtVerify } from 'jose'

const project = process.env.FIREBASE_PROJECT_ID || process.env.VITE_FIREBASE_PROJECT_ID
const cloud = process.env.CLOUDINARY_CLOUD_NAME || process.env.VITE_CLOUDINARY_CLOUD_NAME
const apiKey = process.env.CLOUDINARY_API_KEY
const apiSecret = process.env.CLOUDINARY_API_SECRET
const firebaseKeys = createRemoteJWKSet(new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'))

/** https://res.cloudinary.com/<cloud>/<tipo>/upload/[transformações/][v123/]<public_id>.<ext> */
function parseAsset(url) {
  const match = /^https:\/\/res\.cloudinary\.com\/([^/]+)\/(image|video|raw)\/upload\/(.+)$/.exec(String(url))
  if (!match || match[1] !== cloud) return null
  const parts = match[3].split('/')
  while (parts.length > 1 && (/^v\d+$/.test(parts[0]) || /^[a-z]{1,3}_[^/]+$/.test(parts[0]))) parts.shift()
  const publicId = decodeURIComponent(parts.join('/')).replace(/\.[a-z0-9]+$/i, '')
  return { type: match[2], publicId }
}

export default async function handler(request, response) {
  if (request.method !== 'POST') return response.status(405).json({ error: 'method not allowed' })
  if (!project || !cloud || !apiKey || !apiSecret) return response.status(501).json({ error: 'not configured' })

  const token = String(request.headers.authorization || '').replace(/^Bearer\s+/i, '')
  let uid
  try {
    const { payload } = await jwtVerify(token, firebaseKeys, { issuer: `https://securetoken.google.com/${project}`, audience: project })
    uid = payload.sub
  } catch { return response.status(401).json({ error: 'unauthorized' }) }

  // Perfil lido com o token do próprio utilizador (respeita as regras do Firestore).
  const profile = await fetch(`https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents/users/${uid}`, {
    headers: { Authorization: `Bearer ${token}` },
  })
  if (!profile.ok) return response.status(403).json({ error: 'forbidden' })
  const fields = (await profile.json()).fields || {}
  const number = key => fields[key]?.integerValue ? Number(fields[key].integerValue) : null
  if (fields.status?.stringValue !== 'ACTIVE') return response.status(403).json({ error: 'forbidden' })
  const id = number('id')
  const companyId = number('company_owner_id') ?? id
  const prefixes = [`cardapio/users/${id}/`]
  if (['OWNER', 'MANAGER', 'STAFF'].includes(fields.role?.stringValue)) prefixes.push(`cardapio/companies/${companyId}/`)

  const urls = Array.isArray(request.body?.urls) ? request.body.urls.slice(0, 50) : []
  const byType = {}
  for (const url of urls) {
    const asset = parseAsset(url)
    if (asset && prefixes.some(prefix => asset.publicId.startsWith(prefix))) (byType[asset.type] ??= []).push(asset.publicId)
  }

  const authorization = `Basic ${Buffer.from(`${apiKey}:${apiSecret}`).toString('base64')}`
  let deleted = 0
  for (const [type, publicIds] of Object.entries(byType)) {
    const query = publicIds.map(publicId => `public_ids[]=${encodeURIComponent(publicId)}`).join('&')
    const result = await fetch(`https://api.cloudinary.com/v1_1/${cloud}/resources/${type}/upload?${query}&invalidate=true`, {
      method: 'DELETE', headers: { Authorization: authorization },
    })
    if (result.ok) deleted += publicIds.length
  }
  return response.status(200).json({ deleted })
}
