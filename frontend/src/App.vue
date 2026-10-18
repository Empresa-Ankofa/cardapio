<script setup lang="ts">
import { onMounted, onUnmounted } from 'vue'
import { useRouter } from 'vue-router'
import { showLocalizedValidation } from './services/form-validation'
import MediaLoading from './components/MediaLoading.vue'

const router = useRouter()
function onSessionExpired() { router.push('/login') }
onMounted(() => {
	window.addEventListener('mesa-session-expired', onSessionExpired)
	document.addEventListener('invalid', showLocalizedValidation, true)
})
onUnmounted(() => {
	window.removeEventListener('mesa-session-expired', onSessionExpired)
	document.removeEventListener('invalid', showLocalizedValidation, true)
})
</script>
<template><RouterView /><MediaLoading /></template>
