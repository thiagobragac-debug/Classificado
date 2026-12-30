'use client'

import { useEffect, useState } from 'react'

// Anúncio ainda sem tradução gravada, lido em espanhol. O tradutor embutido no navegador
// (Chrome e Edge no computador) é grátis e não envia o texto para fora; nos outros, o link
// abre a página no Google Tradutor. Traduz os textos marcados com data-traduzir.
interface Tradutor { translate(texto: string): Promise<string>; destroy?(): void }
interface TradutorDoNavegador {
  availability(o: { sourceLanguage: string; targetLanguage: string }): Promise<string>
  create(o: { sourceLanguage: string; targetLanguage: string }): Promise<Tradutor>
}
const PAR = { sourceLanguage: 'pt', targetLanguage: 'es' }
const doNavegador = () => (globalThis as { Translator?: TradutorDoNavegador }).Translator

export function TraduzirAnuncio({ urlEmPortugues }: { urlEmPortugues: string }) {
  const [situacao, setSituacao] = useState<'link' | 'botao' | 'traduzindo' | 'pronto'>('link')

  useEffect(() => {
    let vivo = true
    doNavegador()?.availability(PAR).then(d => { if (vivo && d !== 'unavailable') setSituacao('botao') }).catch(() => {})
    return () => { vivo = false }
  }, [])

  async function traduzir() {
    setSituacao('traduzindo')
    try {
      const tradutor = await doNavegador()!.create(PAR)
      const nos: Text[] = []
      for (const area of document.querySelectorAll('[data-traduzir]')) {
        const w = document.createTreeWalker(area, NodeFilter.SHOW_TEXT)
        while (w.nextNode()) if (w.currentNode.nodeValue?.trim()) nos.push(w.currentNode as Text)
      }
      // Traduz tudo antes de trocar: uma falha no meio não deixa o anúncio em duas línguas.
      const textos: string[] = []
      for (const n of nos) {
        // O tradutor tira os espaços das pontas; sem eles as palavras colam no negrito vizinho.
        const [, antes, texto, depois] = n.nodeValue!.match(/^(\s*)([\s\S]*?)(\s*)$/)!
        textos.push(antes + (await tradutor.translate(texto)).trim() + depois)
      }
      nos.forEach((n, i) => { n.nodeValue = textos[i] })
      tradutor.destroy?.()
      setSituacao('pronto')
    } catch {
      setSituacao('link')
    }
  }

  const estilo = { color: 'var(--clr-primary)', fontWeight: 600, textDecoration: 'underline' } as const
  return (
    <p role="status" style={{ marginTop: '.75rem', fontSize: '.85rem', color: 'var(--clr-text-muted)' }}>
      {situacao === 'pronto' ? 'Traducción automática del portugués.' : <>Anuncio publicado en portugués. </>}
      {situacao === 'traduzindo' && 'La primera vez el navegador descarga el idioma y puede tardar un minuto. '}
      {situacao === 'link' && (
        <a href={`https://translate.google.com/translate?sl=pt&tl=es&u=${encodeURIComponent(urlEmPortugues)}`} target="_blank" rel="noopener noreferrer nofollow" style={estilo}>Traducir al español</a>
      )}
      {(situacao === 'botao' || situacao === 'traduzindo') && (
        <button type="button" onClick={traduzir} disabled={situacao === 'traduzindo'} style={{ ...estilo, background: 'none', border: 0, padding: '.4rem 0', cursor: 'pointer', font: 'inherit' }}>
          {situacao === 'traduzindo' ? 'Traduciendo…' : 'Traducir al español'}
        </button>
      )}
    </p>
  )
}
