import { feedback } from './feedback'

type ValidatedField = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement

const notifiedForms = new WeakSet<HTMLFormElement>()

function fieldLabel(field: ValidatedField) {
  const label = field.labels?.[0]
  const text = label && Array.from(label.childNodes)
    .filter(node => node.nodeType === 3)
    .map(node => node.textContent?.trim())
    .find(Boolean)
  return text || field.getAttribute('aria-label') || 'Este campo'
}

function validationMessage(field: ValidatedField) {
  const label = fieldLabel(field)
  const { validity } = field
  if (validity.valueMissing) return `${label} é obrigatório.`
  if (validity.typeMismatch) {
    return field instanceof HTMLInputElement && field.type === 'email'
      ? 'Introduz um endereço de email válido.'
      : 'Introduz um endereço URL válido, incluindo https://.'
  }
  if (validity.tooShort && (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)) return `${label} deve ter pelo menos ${field.minLength} caracteres.`
  if (validity.tooLong && (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)) return `${label} deve ter no máximo ${field.maxLength} caracteres.`
  if (validity.rangeUnderflow && field instanceof HTMLInputElement) return `${label} não pode ser inferior a ${field.min}.`
  if (validity.rangeOverflow && field instanceof HTMLInputElement) return `${label} não pode ser superior a ${field.max}.`
  if (validity.stepMismatch) return 'Usa um valor permitido para este campo.'
  if (validity.patternMismatch) return 'Usa apenas letras minúsculas, números e hífens neste endereço.'
  if (validity.badInput) return `Introduz um valor válido para ${label.toLowerCase()}.`
  return `Revê o valor de ${label.toLowerCase()}.`
}

export function showLocalizedValidation(event: Event) {
  const field = event.target
  if (!(field instanceof HTMLInputElement || field instanceof HTMLSelectElement || field instanceof HTMLTextAreaElement)) return

  event.preventDefault()
  const form = field.form
  if (form && notifiedForms.has(form)) return
  if (form) {
    notifiedForms.add(form)
    window.setTimeout(() => notifiedForms.delete(form), 0)
  }

  void feedback.error('Verifica este campo', validationMessage(field))
  field.focus()
}
