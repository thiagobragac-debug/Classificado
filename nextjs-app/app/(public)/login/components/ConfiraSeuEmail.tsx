import { useEffect, useRef } from 'react'
import { useLang } from '@/lib/idioma/lang-context'

const TRANSLATIONS = {
  pt: {
    titulo: 'Confira seu e-mail',
    enviado: 'Enviamos um link para',
    passo: 'Abra o e-mail e toque em "Confirmar e criar senha". Só depois disso dá para entrar.',
    demora: 'Se não chegar em alguns minutos, olhe a caixa de spam.',
    entrar: 'Já criei minha senha: entrar',
    voltar: 'O e-mail está errado? Voltar ao cadastro',
  },
  es: {
    titulo: 'Revisa tu correo',
    enviado: 'Enviamos un enlace a',
    passo: 'Abre el correo y toca "Confirmar y crear contraseña". Solo después podrás ingresar.',
    demora: 'Si no llega en unos minutos, revisa el correo no deseado.',
    entrar: 'Ya creé mi contraseña: ingresar',
    voltar: '¿El correo está mal? Volver al registro',
  },
} as const

export function ConfiraSeuEmail({ email, aoEntrar, aoVoltar }: { email: string; aoEntrar: () => void; aoVoltar: () => void }) {
  const { lang } = useLang()
  const tr = TRANSLATIONS[lang]
  // O botão do cadastro fica no fim de um formulário comprido.
  const caixa = useRef<HTMLDivElement>(null)
  useEffect(() => { caixa.current?.scrollIntoView({ block: 'center' }) }, [])
  return (
    <div ref={caixa} role="status" style={{ textAlign: 'center' }}>
      <svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="var(--clr-primary)" strokeWidth="1.8" aria-hidden="true" style={{ margin: '0 auto 1rem', display: 'block' }}><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"></path><polyline points="22,6 12,13 2,6"></polyline></svg>
      <h2 style={{ fontSize: '1.35rem', margin: '0 0 0.75rem', color: 'var(--clr-text)' }}>{tr.titulo}</h2>
      <p style={{ color: 'var(--clr-text)', lineHeight: 1.55, margin: '0 0 0.75rem', overflowWrap: 'anywhere' }}>{tr.enviado} <strong>{email}</strong>.</p>
      <p style={{ color: 'var(--clr-text)', lineHeight: 1.55, margin: '0 0 0.75rem' }}>{tr.passo}</p>
      <p style={{ color: 'var(--clr-text-muted)', fontSize: '0.9rem', margin: '0 0 1.5rem' }}>{tr.demora}</p>
      <button type="button" className="btn btn--outline btn--lg" style={{ width: '100%', justifyContent: 'center' }} onClick={aoEntrar}>{tr.entrar}</button>
      <button type="button" onClick={aoVoltar} style={{ background: 'none', border: 'none', minHeight: 44, marginTop: '0.5rem', color: 'var(--clr-text-muted)', cursor: 'pointer', fontSize: '0.9rem', textDecoration: 'underline' }}>{tr.voltar}</button>
    </div>
  )
}
