import { reactive } from 'vue'

export const mediaLoading = reactive({
  active: false,
  label: '',
  progress: null as number | null,
})

export type UploadProgress = (percentage: number) => void

export async function withMediaLoading<T>(label: string, task: (report: UploadProgress) => Promise<T>): Promise<T> {
  mediaLoading.label = label
  mediaLoading.progress = null
  mediaLoading.active = true
  try {
    return await task(percentage => { mediaLoading.progress = Math.min(100, Math.max(0, Math.floor(percentage))) })
  } finally {
    mediaLoading.active = false
    mediaLoading.progress = null
  }
}
