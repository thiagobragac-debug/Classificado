'use client'

import React, { createContext, useContext, useEffect, useRef, useState, ReactNode } from 'react'
import { useLang } from '@/lib/idioma/lang-context'

/** `perigo` pinta o botão de confirmar de vermelho: para o que não tem volta. */
type Botoes = { cancel: string; confirm: string; perigo: boolean }

type ConfirmContextType = {
  /** `botoes` troca o texto dos botões quando a pergunta é sobre cancelar algo. */
  confirm: (message: string, title?: string, botoes?: Partial<Botoes>) => Promise<boolean>
}

const ConfirmContext = createContext<ConfirmContextType | undefined>(undefined)

// título/botões padrão hardcoded em português — o componente não tinha nenhuma noção de idioma, então
// qualquer chamador que não passasse um título traduzido (a maioria) mostrava "Confirmação" mesmo com
// tc_lang=es.
const DEFAULT_TITLE = { pt: 'Confirmação', es: 'Confirmación' } as const
const BUTTON_LABELS = { pt: { cancel: 'Voltar', confirm: 'Confirmar' }, es: { cancel: 'Volver', confirm: 'Confirmar' } } as const

export const useConfirm = () => {
  const context = useContext(ConfirmContext)
  if (!context) {
    throw new Error('useConfirm must be used within a ConfirmProvider')
  }
  return context
}

type PendingConfirm = { message: string; title: string; botoes?: Partial<Botoes>; resolve: (value: boolean) => void }

export const ConfirmProvider = ({ children }: { children: ReactNode }) => {
  const { lang } = useLang()
  // Um único slot de `resolver` era sobrescrito por uma segunda chamada de confirm() antes da primeira
  // ser respondida — o `await confirm(...)` da PRIMEIRA chamada ficava pendurado pra sempre (nunca
  // resolve), já que seu resolver foi perdido. Agora as chamadas entram numa fila e são exibidas uma
  // de cada vez, na ordem em que chegaram.
  const [queue, setQueue] = useState<PendingConfirm[]>([])
  const current = queue[0] ?? null
  const abertasRef = useRef(new Set<string>())

  const confirm = (msg: string, titleStr?: string, botoes?: Partial<Botoes>) => {
    // Clique duplo: a mesma pergunta já está na tela, e responder duas vezes faria a ação duas vezes.
    if (abertasRef.current.has(msg)) return Promise.resolve(false)
    abertasRef.current.add(msg)
    return new Promise<boolean>((responder) => {
      const resolve = (valor: boolean) => { abertasRef.current.delete(msg); responder(valor) }
      setQueue(q => [...q, { message: msg, title: titleStr ?? DEFAULT_TITLE[lang], botoes, resolve }])
    })
  }

  // Toque duplo: a janela some no primeiro toque e o segundo cairia no botão que estava atrás dela.
  const [amortecendo, setAmortecendo] = useState(false)
  useEffect(() => {
    if (!amortecendo) return
    const fim = setTimeout(() => setAmortecendo(false), 400)
    return () => clearTimeout(fim)
  }, [amortecendo])
  const responder = (valor: boolean) => {
    current?.resolve(valor)
    setQueue(q => q.slice(1))
    setAmortecendo(true)
  }
  const handleConfirm = () => responder(true)
  const handleCancel = () => responder(false)

  // Foco entra no diálogo (em Cancelar, a opção segura), fica preso nele e
  // volta para onde estava; Esc cancela.
  const dialogRef = useRef<HTMLDivElement>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!current) return
    const anterior = document.activeElement as HTMLElement | null
    cancelRef.current?.focus()
    return () => anterior?.focus?.()
  }, [current])

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { e.stopPropagation(); handleCancel(); return }
    if (e.key !== 'Tab') return
    const botoes = dialogRef.current?.querySelectorAll('button')
    if (!botoes?.length) return
    const primeiro = botoes[0], ultimo = botoes[botoes.length - 1]
    if (e.shiftKey && document.activeElement === primeiro) { e.preventDefault(); ultimo.focus() }
    else if (!e.shiftKey && document.activeElement === ultimo) { e.preventDefault(); primeiro.focus() }
  }

  return (
    <ConfirmContext.Provider value={{ confirm }}>
      {children}
      {amortecendo && !current && <div aria-hidden="true" style={{ position: 'fixed', inset: 0, zIndex: 99999 }} />}
      {current && (
        <div style={{
          position: 'fixed', inset: 0, zIndex: 99999,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          background: 'rgba(15, 23, 42, 0.5)', backdropFilter: 'blur(4px)'
        }}>
          <div ref={dialogRef} role="alertdialog" aria-modal="true" aria-labelledby="confirm-titulo" aria-describedby="confirm-mensagem" onKeyDown={handleKeyDown} style={{
            background: '#ffffff', borderRadius: '16px', padding: '24px',
            width: '90%', maxWidth: '400px',
            boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)',
            transform: 'translateY(0)', transition: 'all 0.3s ease-out'
          }}>
            <h3 id="confirm-titulo" style={{ margin: '0 0 12px 0', fontSize: '1.25rem', fontWeight: 700, color: '#0F172A' }}>
              {current.title}
            </h3>
            <p id="confirm-mensagem" style={{ margin: '0 0 24px 0', fontSize: '0.95rem', color: '#475569', lineHeight: 1.5 }}>
              {current.message}
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px' }}>
              <button
                ref={cancelRef}
                onClick={handleCancel}
                style={{
                  padding: '8px 16px', borderRadius: '8px', border: '1px solid #E2E8F0',
                  background: '#F8FAFC', color: '#475569', fontWeight: 600, fontSize: '0.9rem',
                  cursor: 'pointer'
                }}
                onMouseOver={(e) => e.currentTarget.style.background = '#F1F5F9'}
                onMouseOut={(e) => e.currentTarget.style.background = '#F8FAFC'}
              >
                {current.botoes?.cancel ?? BUTTON_LABELS[lang].cancel}
              </button>
              <button 
                onClick={handleConfirm}
                style={{
                  padding: '8px 16px', borderRadius: '8px', border: 'none',
                  background: current.botoes?.perigo ? '#B91C1C' : '#3B82F6', color: '#fff', fontWeight: 600, fontSize: '0.9rem',
                  cursor: 'pointer'
                }}
                onMouseOver={(e) => e.currentTarget.style.filter = 'brightness(1.1)'}
                onMouseOut={(e) => e.currentTarget.style.filter = 'brightness(1)'}
              >
                {current.botoes?.confirm ?? BUTTON_LABELS[lang].confirm}
              </button>
            </div>
          </div>
        </div>
      )}
    </ConfirmContext.Provider>
  )
}
