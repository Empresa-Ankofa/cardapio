<script setup lang="ts">
import { computed, ref } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { ArrowLeft, ArrowRight, KeyRound, Leaf } from '@lucide/vue'
import { requestPasswordReset, resetPassword } from '../services/auth'
import { feedback } from '../services/feedback'

const props = defineProps<{ mode: 'request' | 'reset' }>()
const route = useRoute()
const router = useRouter()
const email = ref('')
const password = ref('')
const confirmPassword = ref('')
const busy = ref(false)
const error = ref('')
// O Firebase envia o código como ?oobCode=… (configurar o "action URL" do template para /reset-password).
const resetToken = computed(() => typeof route.query.oobCode === 'string' ? route.query.oobCode : '')
const isReset = computed(() => props.mode === 'reset')

async function submit() {
  error.value = ''
  if (isReset.value && password.value !== confirmPassword.value) {
    error.value = 'As palavras-passe não coincidem.'
    void feedback.error('Confirma a palavra-passe', error.value)
    return
  }
  if (isReset.value && !resetToken.value) {
    error.value = 'Este link não tem um token válido. Pede um novo link de recuperação.'
    void feedback.error('Link inválido', error.value)
    return
  }

  busy.value = true
  try {
    if (isReset.value) {
      await resetPassword(resetToken.value, password.value)
      void feedback.success('Palavra-passe alterada', 'Já podes entrar com a nova palavra-passe.')
      await router.replace('/login')
    } else {
      await requestPasswordReset(email.value)
      void feedback.success('Pedido enviado', 'Se existir uma conta com esse email, receberás instruções em breve.')
    }
  } catch (cause) {
    error.value = (cause as Error).message || 'Não foi possível concluir o pedido.'
    void feedback.error(isReset.value ? 'Não foi possível redefinir' : 'Não foi possível enviar', error.value)
  } finally { busy.value = false }
}
</script>
<template>
  <main class="auth-page reset-page">
    <section class="auth-story"><div class="auth-brand"><span class="brand-mark"><Leaf :size="20" /></span><b>cardá<span>pio</span></b></div><div class="story-copy"><span class="kicker">ACESSO À TUA CONTA</span><h1>Voltamos a pôr<br><em>tudo no sítio.</em></h1><p>Vamos ajudar-te a criar uma nova palavra-passe para continuares a gerir os teus cardápios.</p><div class="story-rule"><span></span><small>ACESSO SEGURO À TUA CONTA</small></div></div><div class="story-foot"><span>SUPORTE DE CONTA</span><span>CARDÁPIO DIGITAL</span></div></section>
    <section class="auth-form-side"><div class="auth-form-wrap"><div class="mobile-brand"><span class="brand-mark"><Leaf :size="20" /></span><b>cardá<span>pio</span></b></div><span class="reset-icon"><KeyRound :size="20" /></span><span class="kicker">{{ isReset ? 'NOVA PALAVRA-PASSE' : 'RECUPERAÇÃO DE CONTA' }}</span><h2>{{ isReset ? 'Define uma nova palavra-passe' : 'Esqueceste-te da palavra-passe?' }}</h2><p class="muted">{{ isReset ? 'Escolhe uma palavra-passe com pelo menos 6 caracteres.' : 'Introduz o email da tua conta. Se estiver registado, enviamos um link válido por 20 minutos.' }}</p>
      <form class="stack-form" @submit.prevent="submit">
        <label v-if="!isReset">Email<input v-model.trim="email" type="email" autocomplete="email" required placeholder="nome@restaurante.ao" /></label>
        <template v-else><label>Nova palavra-passe<input v-model="password" type="password" autocomplete="new-password" minlength="6" maxlength="100" required placeholder="Pelo menos 6 caracteres" /></label><label>Confirmar palavra-passe<input v-model="confirmPassword" type="password" autocomplete="new-password" minlength="6" maxlength="100" required placeholder="Repete a palavra-passe" /></label></template>
        <p v-if="error" class="form-error" role="alert">{{ error }}</p>
        <button class="button primary full" :disabled="busy">{{ busy ? 'A processar…' : isReset ? 'Guardar nova palavra-passe' : 'Enviar link de recuperação' }}<ArrowRight v-if="!busy" :size="17" /></button>
      </form><RouterLink class="reset-back-link" to="/login"><ArrowLeft :size="15" /> Voltar ao login</RouterLink>
    </div><div class="auth-copyright"><span>© 2026 <a href="https://ankofa.com" target="_blank" rel="noopener noreferrer">Ankofa</a></span><span>Uma mesa, muitas histórias.</span></div></section>
+  </main>
+</template>
