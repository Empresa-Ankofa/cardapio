<script setup lang="ts">
import { onUnmounted, watch } from 'vue'
import { mediaLoading } from '../services/media-loading'

let previousOverflow = ''
let previousFocus: HTMLElement | null = null
watch(() => mediaLoading.active, active => {
  const app = document.getElementById('app')
  if (active) {
    previousOverflow = document.body.style.overflow
    previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
    previousFocus?.blur()
    document.body.style.overflow = 'hidden'
  } else {
    document.body.style.overflow = previousOverflow
  }
  if (app) app.inert = active
  if (!active && previousFocus?.isConnected) previousFocus.focus()
}, { flush: 'sync' })
onUnmounted(() => {
  document.body.style.overflow = previousOverflow
  const app = document.getElementById('app')
  if (app) app.inert = false
})
</script>
<template>
  <Teleport to="body">
    <div v-if="mediaLoading.active" class="media-loading-backdrop">
      <section class="media-loading-card" role="dialog" aria-modal="true" aria-labelledby="media-loading-title" aria-describedby="media-loading-description" aria-busy="true">
        <div class="media-loading-ring" role="progressbar" aria-label="Carregamento de ficheiros" :aria-valuenow="mediaLoading.progress ?? undefined" :aria-valuemin="0" :aria-valuemax="100">
          <span>{{ mediaLoading.progress === null ? '…' : `${mediaLoading.progress}%` }}</span>
        </div>
        <h2 id="media-loading-title">{{ mediaLoading.label }}</h2>
        <p id="media-loading-description" role="status">{{ mediaLoading.progress === 100 ? 'Envio concluído. A processar e guardar os ficheiros…' : 'Aguarda, por favor. Não feches esta página.' }}</p>
      </section>
    </div>
  </Teleport>
</template>
