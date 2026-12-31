import emailjs from '@emailjs/browser'

const { REACT_APP_SERVICE_ID: SERVICE, REACT_APP_TEMPLATE_ID: TEMPLATE, REACT_APP_PUBLIC_KEY: KEY } = import.meta.env
const ELSEWHERE = 'You can also reach me on LinkedIn.'

export function contact(form: HTMLFormElement) {
  const status = form.querySelector<HTMLElement>('#status')!, button = form.querySelector('button')!
  const fields = [...form.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea')]
  fields.forEach(f => f.addEventListener('input', () => { if (f.checkValidity()) f.removeAttribute('aria-invalid') }))
  form.addEventListener('submit', async e => {
    e.preventDefault()
    if (button.disabled) return
    fields.forEach(f => { f.value = f.type === 'email' ? f.value.trim() : f.value; f.toggleAttribute('aria-invalid', false); if (!f.checkValidity() || !f.value.trim()) f.setAttribute('aria-invalid', 'true') })
    const bad = fields.find(f => f.getAttribute('aria-invalid') === 'true')
    if (bad) { status.textContent = bad.type === 'email' && bad.value ? 'Check the e-mail address.' : `Fill in the ${bad.name === 'email' ? 'e-mail' : bad.name}.`; bad.focus(); return }
    if (!SERVICE || !TEMPLATE || !KEY) { status.textContent = `The form is not connected. ${ELSEWHERE}`; return }
    button.disabled = true; status.textContent = 'Sending…'
    try {
      await emailjs.sendForm(SERVICE, TEMPLATE, form, KEY)
      status.textContent = 'Message sent.'; form.reset()
    } catch {
      status.textContent = `The message did not go out. Try again in a minute. ${ELSEWHERE}`
    } finally { button.disabled = false }
  })
}
