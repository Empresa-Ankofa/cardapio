import {
  EmailAuthProvider, GoogleAuthProvider, confirmPasswordReset, getAdditionalUserInfo, linkWithCredential,
  reauthenticateWithCredential, sendPasswordResetEmail, signInWithEmailAndPassword, signInWithPopup, signOut,
  updatePassword, type AuthCredential, type User as FirebaseUser,
} from 'firebase/auth'
import { FirebaseError } from 'firebase/app'
import { auth } from './firebase'
import { ApiFailure } from './api'
import { AccountUnavailable, beginSession, loadProfile } from './session'
import { bootstrapAdmin, isBootstrapAdmin } from './firestore-api/bootstrap'
import type { User } from '../types'

const messages: Record<string, string> = {
  'auth/invalid-credential': 'Email ou senha incorretos.',
  'auth/invalid-login-credentials': 'Email ou senha incorretos.',
  'auth/wrong-password': 'Email ou senha incorretos.',
  'auth/user-not-found': 'Email ou senha incorretos.',
  'auth/invalid-email': 'Email ou senha incorretos.',
  'auth/user-disabled': 'Email ou senha incorretos.',
  'auth/too-many-requests': 'Demasiadas tentativas. Aguarda alguns minutos.',
  'auth/network-request-failed': 'Não foi possível contactar o servidor.',
  'auth/weak-password': 'A palavra-passe deve ter pelo menos 6 caracteres.',
  'auth/password-does-not-meet-requirements': 'A palavra-passe deve ter pelo menos 6 caracteres.',
  'auth/expired-action-code': 'Este link é inválido ou expirou. Pede um novo link de recuperação.',
  'auth/invalid-action-code': 'Este link é inválido ou expirou. Pede um novo link de recuperação.',
  'auth/popup-blocked': 'O navegador bloqueou a janela do Google. Permite pop-ups e tenta novamente.',
  'auth/requires-recent-login': 'Por segurança, termina a sessão e entra novamente antes de alterar a palavra-passe.',
}

function failure(code: string, message: string, statusCode = 400) {
  return new ApiFailure({ statusCode, code, message })
}

function translate(error: unknown): ApiFailure {
  if (error instanceof ApiFailure) return error
  if (error instanceof AccountUnavailable) return failure(error.reason, error.reason === 'BLOCKED' ? 'Email ou senha incorretos.' : 'Esta conta não está registada na plataforma. Solicita acesso à nossa equipa.', 401)
  if (error instanceof FirebaseError) {
    if (!messages[error.code]) console.error('[auth]', error)
    return failure(error.code, messages[error.code] ?? `Não foi possível concluir o pedido. (${error.code})`)
  }
  return failure('UNKNOWN', 'Não foi possível contactar o servidor.')
}

/** Credencial Google à espera de ser ligada a uma conta existente (email/palavra-passe). */
let pendingGoogleCredential: AuthCredential | null = null

async function openSession(firebaseUser: FirebaseUser): Promise<User> {
  let user: User
  try { user = await loadProfile(firebaseUser.uid) }
  catch (error) {
    // Primeiro arranque: o administrador principal ainda não tem perfil no Firestore.
    if (!(error instanceof AccountUnavailable && error.reason === 'NOT_FOUND' && isBootstrapAdmin(firebaseUser))) throw error
    await bootstrapAdmin(firebaseUser)
    user = await loadProfile(firebaseUser.uid)
  }
  beginSession(user)
  return user
}

export async function signInWithPassword(email: string, password: string): Promise<User> {
  try {
    const { user: firebaseUser } = await signInWithEmailAndPassword(auth, email.trim().toLowerCase(), password)
    if (pendingGoogleCredential) {
      await linkWithCredential(firebaseUser, pendingGoogleCredential).catch(() => { /* Já estava ligada. */ })
      pendingGoogleCredential = null
    }
    return await openSession(firebaseUser)
  } catch (error) {
    if (error instanceof AccountUnavailable) await signOut(auth).catch(() => {})
    throw translate(error)
  }
}

/** Devolve null quando o utilizador fecha a janela do Google. */
export async function signInWithGoogle(): Promise<User | null> {
  const provider = new GoogleAuthProvider()
  provider.setCustomParameters({ prompt: 'select_account' })
  let result
  try { result = await signInWithPopup(auth, provider) }
  catch (error) {
    if (error instanceof FirebaseError) {
      if (error.code === 'auth/popup-closed-by-user' || error.code === 'auth/cancelled-popup-request') return null
      if (error.code === 'auth/account-exists-with-different-credential') {
        pendingGoogleCredential = GoogleAuthProvider.credentialFromError(error)
        throw failure('LINK_REQUIRED', 'Já existe uma conta com este email. Entra uma vez com email e palavra-passe para ligar o Google à tua conta.', 409)
      }
    }
    throw translate(error)
  }
  try { return await openSession(result.user) }
  catch (error) {
    // As contas são criadas pela equipa: uma conta Google desconhecida não entra e não fica registada.
    if (error instanceof AccountUnavailable && getAdditionalUserInfo(result)?.isNewUser) await result.user.delete().catch(() => signOut(auth))
    else await signOut(auth).catch(() => {})
    throw translate(error)
  }
}

export async function requestPasswordReset(email: string) {
  try { await sendPasswordResetEmail(auth, email.trim().toLowerCase(), { url: `${window.location.origin}/login` }) }
  catch (error) {
    // Mensagem genérica: não revela se o email existe.
    if (error instanceof FirebaseError && (error.code === 'auth/user-not-found' || error.code === 'auth/invalid-email')) return
    throw translate(error)
  }
}

export async function resetPassword(code: string, password: string) {
  try { await confirmPasswordReset(auth, code, password) }
  catch (error) { throw translate(error) }
}

export async function changePassword(currentPassword: string, newPassword: string) {
  const firebaseUser = auth.currentUser
  if (!firebaseUser?.email) throw failure('NO_SESSION', 'Sessão inválida. Inicia sessão novamente.', 401)
  if (!firebaseUser.providerData.some(provider => provider.providerId === 'password')) {
    throw failure('GOOGLE_ONLY', 'A tua conta entra com o Google. Usa "Esqueci-me da palavra-passe" no login para criar uma palavra-passe.')
  }
  if (currentPassword === newPassword) throw failure('SAME_PASSWORD', 'Escolhe uma palavra-passe diferente da atual.')
  try {
    await reauthenticateWithCredential(firebaseUser, EmailAuthProvider.credential(firebaseUser.email, currentPassword))
  } catch (error) {
    if (error instanceof FirebaseError && ['auth/invalid-credential', 'auth/wrong-password', 'auth/invalid-login-credentials'].includes(error.code)) {
      throw failure('WRONG_PASSWORD', 'A palavra-passe atual está incorreta.')
    }
    throw translate(error)
  }
  try { await updatePassword(firebaseUser, newPassword) }
  catch (error) { throw translate(error) }
  return { message: 'Palavra-passe alterada com sucesso.' }
}
