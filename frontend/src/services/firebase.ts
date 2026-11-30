import { initializeApp, type FirebaseApp } from 'firebase/app'
import { createUserWithEmailAndPassword, getAuth, inMemoryPersistence, setPersistence, signOut, type Auth } from 'firebase/auth'
import { getFirestore } from 'firebase/firestore'

const env = import.meta.env
const config = {
  apiKey: env.VITE_FIREBASE_API_KEY,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: env.VITE_FIREBASE_PROJECT_ID,
  appId: env.VITE_FIREBASE_APP_ID,
}

const firebaseApp = initializeApp(config)

export const auth = getAuth(firebaseApp)
auth.languageCode = 'pt'
export const db = getFirestore(firebaseApp)

// Instância secundária: cria contas para outras pessoas sem trocar a sessão de quem está a criar.
let secondary: { app: FirebaseApp; auth: Auth } | null = null
async function secondaryAuth() {
  if (!secondary) {
    const app = initializeApp(config, 'account-creator')
    const creatorAuth = getAuth(app)
    await setPersistence(creatorAuth, inMemoryPersistence)
    secondary = { app, auth: creatorAuth }
  }
  return secondary.auth
}

/** Cria uma conta email/palavra-passe e devolve o uid. */
export async function createAccount(email: string, password: string) {
  const creatorAuth = await secondaryAuth()
  const credential = await createUserWithEmailAndPassword(creatorAuth, email, password)
  await signOut(creatorAuth)
  return credential.user.uid
}
