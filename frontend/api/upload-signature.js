// Assina uploads para o Cloudinary (substitui o preset "unsigned").
// Só autoriza pastas do próprio utilizador/restaurante; comprovativos de pedidos públicos têm limite por IP.
import { createHash } from 'node:crypto'
import { clientIp, currentUser, endpoint, fail, firebase, rateLimit } from './_lib/server.js'

const cloud = process.env.CLOUDINARY_CLOUD_NAME || process.env.VITE_CLOUDINARY_CLOUD_NAME
const apiKey = process.env.CLOUDINARY_API_KEY
const apiSecret = process.env.CLOUDINARY_API_SECRET
const formats = { image: 'jpg,jpeg,png,webp', video: 'mp4,webm', proof: 'pdf,jpg,jpeg,png,webp' }

async function folderFor(request, body) {
  const kind = body.kind
  if (!formats[kind]) throw fail(400, 'Tipo de ficheiro inválido.')

  // Comprovativo de um pedido público (cliente sem conta).
  if (body.purpose === 'order-proof') {
    if (kind !== 'proof') throw fail(400, 'Tipo de ficheiro inválido.')
    const slug = String(body.slug || '')
    const { db } = firebase()
    const snapshot = (await db.doc(`public_menus/${slug}`).get()).data()
      ?? (await db.collection('menus').where('slug', '==', slug).where('is_published', '==', true).limit(1).get()).docs[0]?.data()
    if (!snapshot) throw fail(400, 'Este menu não está disponível para pedidos.')
    await rateLimit(`upload:${clientIp(request)}`, 10, 15 * 60_000, 'Atingiste o limite de envios. Tenta novamente mais tarde.')
    return `orders/${snapshot.user_id}`
  }

  const user = await currentUser(request)
  const folder = String(body.folder || '')
  const companyFolder = /^companies\/(\d+)\/(brand|menus\/\d+)$/.exec(folder)
  if (companyFolder && Number(companyFolder[1]) === Number(user.companyId) && ['OWNER', 'MANAGER', 'STAFF'].includes(user.role) && kind !== 'proof') return folder
  if (folder === `users/${user.id}/profile` && kind === 'image') return folder
  if (folder === `upgrade-requests/${user.id}` && kind === 'proof' && user.role === 'OWNER') return folder
  throw fail(403, 'Não tens permissão para carregar ficheiros nesta pasta.')
}

export default endpoint(async (request, body) => {
  if (!cloud || !apiKey || !apiSecret) throw fail(501, 'O serviço de ficheiros não está configurado.', 'NOT_CONFIGURED')
  const folder = `cardapio/${await folderFor(request, body)}`
  const timestamp = Math.floor(Date.now() / 1000)
  const params = { allowed_formats: formats[body.kind], folder, timestamp }
  const toSign = Object.keys(params).sort().map(key => `${key}=${params[key]}`).join('&')
  const signature = createHash('sha1').update(toSign + apiSecret).digest('hex')
  return { cloud_name: cloud, api_key: apiKey, signature, ...params }
})
