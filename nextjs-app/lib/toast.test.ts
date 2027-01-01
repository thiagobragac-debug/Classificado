// @vitest-environment happy-dom
import { beforeEach, expect, it } from 'vitest'
import { showToast } from './toast'

beforeEach(() => { document.body.innerHTML = '' })

it('aviso repetido não empilha; avisos diferentes convivem', () => {
  showToast('Salvo'); showToast('Salvo'); showToast('Outro')
  expect([...document.querySelectorAll('.tc-toast')].map(t => t.textContent?.trim())).toEqual(['Salvo', 'Outro'])
})

it('leva o botão de ação e não interpreta o texto como código', () => {
  showToast('<b>oi</b>', 'success', 8000, { texto: 'Entrar', href: '/login?redirectTo=%2F' })
  expect(document.querySelector('.tc-toast b')).toBeNull()
  expect(document.querySelector('.tc-toast a')?.getAttribute('href')).toBe('/login?redirectTo=%2F')
})
