'use client'

import React, { useEffect, useRef, useState } from 'react'

const BOTAO: React.CSSProperties = { padding: '4px 10px', border: '1px solid var(--adm-border)', borderRadius: 6, background: 'var(--adm-surface)', color: 'var(--adm-text)', cursor: 'pointer', fontSize: '.85rem' }

/**
 * Edita o texto de uma página pronta sem desmontar a página. O editor dos anúncios (Quill) só conhece
 * parágrafo, lista e link: abrir a Ajuda nele e salvar apagava caixas, perguntas que abrem e cores.
 * Aqui o próprio HTML é editado no lugar, e só avisa mudança quando a pessoa digita.
 */
export default function EditorDePagina({ value, onChange, rotulo }: { value: string; onChange: (html: string) => void; rotulo: string }) {
  const caixa = useRef<HTMLDivElement>(null)
  const [codigo, setCodigo] = useState(false)
  // O navegador é dono do conteúdo enquanto se digita: redesenhar a cada letra levaria o cursor ao começo.
  useEffect(() => {
    if (!caixa.current || caixa.current.innerHTML === value) return
    caixa.current.innerHTML = value
    // Perguntas fechadas esconderiam o texto a editar. "data-aberta" lembra de fechar de novo ao salvar.
    caixa.current.querySelectorAll('details:not([open])').forEach(d => { d.setAttribute('open', ''); d.setAttribute('data-aberta', '') })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [codigo])

  const avisar = () => {
    if (!caixa.current) return
    const copia = caixa.current.cloneNode(true) as HTMLElement
    copia.querySelectorAll('[data-aberta]').forEach(d => { d.removeAttribute('open'); d.removeAttribute('data-aberta') })
    onChange(copia.innerHTML)
  }
  // execCommand é antigo, mas é o único comando de formatação que todo navegador tem sem biblioteca.
  const formatar = (comando: string, valor?: string) => { caixa.current?.focus(); document.execCommand(comando, false, valor); avisar() }
  const criarLink = () => {
    const url = window.prompt('Endereço do link (comece com https://)')?.trim()
    if (url && /^(https?:\/\/|mailto:|\/|\?)/i.test(url)) formatar('createLink', url)
  }

  return (
    <div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, padding: 8, borderBottom: '1px solid var(--adm-border)' }}>
        {!codigo && <>
          <button type="button" style={BOTAO} onMouseDown={e => e.preventDefault()} onClick={() => formatar('bold')}><b>Negrito</b></button>
          <button type="button" style={BOTAO} onMouseDown={e => e.preventDefault()} onClick={() => formatar('italic')}><i>Itálico</i></button>
          <button type="button" style={BOTAO} onMouseDown={e => e.preventDefault()} onClick={() => formatar('insertUnorderedList')}>Lista</button>
          <button type="button" style={BOTAO} onMouseDown={e => e.preventDefault()} onClick={criarLink}>Link</button>
        </>}
        <button type="button" style={{ ...BOTAO, marginLeft: 'auto' }} onClick={() => setCodigo(c => !c)}>{codigo ? 'Ver a página' : 'Ver o código'}</button>
      </div>
      {codigo ? (
        <textarea aria-label={`${rotulo} (código)`} value={value} onChange={e => onChange(e.target.value)} spellCheck={false}
          style={{ width: '100%', minHeight: 320, padding: 12, border: 0, fontFamily: 'monospace', fontSize: '.8rem', background: 'var(--adm-surface)', color: 'var(--adm-text)' }} />
      ) : (
        <div ref={caixa} role="textbox" aria-multiline="true" aria-label={rotulo} contentEditable suppressContentEditableWarning
          onInput={avisar}
          onClick={e => { if ((e.target as HTMLElement).closest('a, summary')) e.preventDefault() }}
          onPaste={e => { e.preventDefault(); document.execCommand('insertText', false, e.clipboardData.getData('text/plain')) }}
          style={{ minHeight: 320, maxHeight: 480, overflowY: 'auto', padding: 16, background: '#fff', color: '#1f2937', lineHeight: 1.6 }} />
      )}
    </div>
  )
}
