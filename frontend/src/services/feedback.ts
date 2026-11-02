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

  async undo(title: string, text: string, actionText = 'Desfazer') {
    const result = await toast.fire({
      icon: 'success',
      title,
      text,
      showConfirmButton: true,
      confirmButtonText: actionText,
      timer: 6000,
    })
    return result.isConfirmed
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

  async contactOptions(options: { title: string; text: string; phone?: string | null; whatsapp?: string | null; email?: string | null; message: string }) {
    const content = document.createElement('div')
    const description = document.createElement('p')
    description.textContent = options.text
    content.append(description)
    const actions = document.createElement('div')
    actions.className = 'swal-contact-actions'

    const phone = options.phone?.trim().replace(/[^\d+]/g, '')
    if (phone) {
      const link = document.createElement('a')
      link.className = 'button outline'
      link.href = `tel:${phone}`
      link.textContent = 'Ligar'
      actions.append(link)
    }

    const number = options.whatsapp?.replace(/\D/g, '')
    if (number) {
      const link = document.createElement('a')
      link.className = 'button primary'
      link.href = `https://wa.me/${number}?text=${encodeURIComponent(options.message)}`
      link.target = '_blank'
      link.rel = 'noopener noreferrer'
      link.textContent = 'Continuar no WhatsApp'
      actions.append(link)
    }

    if (options.email) {
      const link = document.createElement('a')
      link.className = 'button outline'
      link.href = `mailto:${options.email}?subject=${encodeURIComponent(options.title)}&body=${encodeURIComponent(options.message)}`
      link.textContent = 'Enviar email'
      actions.append(link)
    }

    if (!actions.childElementCount) {
      const hint = document.createElement('p')
      hint.textContent = 'Os contactos da equipa ainda não estão configurados. Tenta novamente mais tarde.'
      content.append(hint)
    } else content.append(actions)

    await Swal.fire({
      icon: 'success',
      title: options.title,
      html: content,
      showConfirmButton: false,
      showCloseButton: true,
      customClass: { popup: 'mesa-dialog' },
    })
  },
}
