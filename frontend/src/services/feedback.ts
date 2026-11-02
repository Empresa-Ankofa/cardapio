import Swal from 'sweetalert2'
import { h, render, type Component } from 'vue'
import { Mail, MessageCircle, Phone } from '@lucide/vue'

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
      icon: 'info',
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
    const contactDetails = document.createElement('div')
    contactDetails.className = 'contact-details'
    const iconHosts: HTMLElement[] = []

    const appendDetail = (label: string, value: string) => {
      const row = document.createElement('div')
      row.className = 'contact-detail'
      const name = document.createElement('span')
      name.textContent = label
      const detail = document.createElement('b')
      detail.textContent = value
      row.append(name, detail)
      contactDetails.append(row)
    }

    const appendIcon = (link: HTMLAnchorElement, icon: Component) => {
      const host = document.createElement('span')
      host.className = 'contact-action-icon'
      render(h(icon, { size: 17, strokeWidth: 2 }), host)
      iconHosts.push(host)
      link.append(host)
    }

    if (options.phone) appendDetail('Telefone', options.phone)
    if (options.email) appendDetail('Email', options.email)
    if (contactDetails.childElementCount) content.append(contactDetails)

    const actions = document.createElement('div')
    actions.className = 'swal-contact-actions'

    const phone = options.phone?.trim().replace(/[^\d+]/g, '')
    if (phone) {
      const link = document.createElement('a')
      link.className = 'button outline contact-action'
      link.href = `tel:${phone}`
      appendIcon(link, Phone)
      link.append(document.createTextNode('Ligar'))
      actions.append(link)
    }

    const number = options.whatsapp?.replace(/\D/g, '')
    if (number) {
      const link = document.createElement('a')
      link.className = 'button primary contact-action'
      link.href = `https://wa.me/${number}?text=${encodeURIComponent(options.message)}`
      link.target = '_blank'
      link.rel = 'noopener noreferrer'
      appendIcon(link, MessageCircle)
      link.append(document.createTextNode('Continuar no WhatsApp'))
      actions.append(link)
    }

    if (options.email) {
      const link = document.createElement('a')
      link.className = 'button outline contact-action'
      link.href = `mailto:${options.email}?subject=${encodeURIComponent(options.title)}&body=${encodeURIComponent(options.message)}`
      appendIcon(link, Mail)
      link.append(document.createTextNode('Enviar email'))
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
      willClose: () => iconHosts.forEach(host => render(null, host)),
    })
  },
}
