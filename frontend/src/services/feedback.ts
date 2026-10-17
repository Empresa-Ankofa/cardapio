import Swal from 'sweetalert2'

const toast = Swal.mixin({
  toast: true,
  position: 'top-end',
  showConfirmButton: false,
  timer: 3200,
  timerProgressBar: true,
  customClass: { popup: 'mesa-toast' },
})

export const feedback = {
  success(title: string, text?: string) {
    return toast.fire({ icon: 'success', title, text })
  },

  error(title: string, text?: string) {
    return toast.fire({ icon: 'error', title, text, timer: 5200 })
  },

  async confirm(title: string, text: string, confirmText = 'Confirmar') {
    const result = await Swal.fire({
      icon: 'warning',
      title,
      text,
      showCancelButton: true,
      confirmButtonText: confirmText,
      cancelButtonText: 'Cancelar',
      reverseButtons: true,
      focusCancel: true,
      customClass: { popup: 'mesa-dialog' },
    })
    return result.isConfirmed
  },

  async note(title: string, text: string, placeholder: string) {
    const result = await Swal.fire({
      title,
      text,
      input: 'textarea',
      inputPlaceholder: placeholder,
      showCancelButton: true,
      confirmButtonText: 'Continuar',
      cancelButtonText: 'Cancelar',
      reverseButtons: true,
      focusCancel: true,
      customClass: { popup: 'mesa-dialog' },
    })
    return result.isConfirmed ? String(result.value ?? '') : null
  },
}
