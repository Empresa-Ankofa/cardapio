<script setup lang="ts">
import { feedback } from '../services/feedback'

function open(title: string, text: string, confirmText = 'Confirmar') {
  return feedback.confirm(title, text, confirmText)
}

defineExpose({ open })
</script>
<template><span hidden aria-hidden="true" /></template>
