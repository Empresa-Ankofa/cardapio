<script setup lang="ts">
import { onMounted, onUnmounted } from 'vue'
import { useRouter } from 'vue-router'

const router = useRouter()
function onSessionExpired() { router.push('/login') }
onMounted(() => window.addEventListener('mesa-session-expired', onSessionExpired))
onUnmounted(() => window.removeEventListener('mesa-session-expired', onSessionExpired))
</script>
<template><RouterView /></template>
