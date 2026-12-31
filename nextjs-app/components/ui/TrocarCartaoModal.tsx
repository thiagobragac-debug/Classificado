'use client'

import React, { useCallback, useEffect, useRef, useState } from 'react'
import { useVoltarFecha } from '@/lib/telas/voltar-fecha'
import { loadStripe, type Stripe } from '@stripe/stripe-js'
import { Elements } from '@stripe/react-stripe-js'
import { useAuth } from '@/components/AuthProvider'
import { useLang } from '@/lib/idioma/lang-context'
import { formatPrice } from '@/lib/currency'
import { diaEmBrasilia } from '@/lib/datas/dia-brasilia'
import { anoDoCartao, erroNoCartao } from './checkout-modal/validar-cartao'
import { StripeCartaoForm } from './StripeCartaoForm'

const TEXTOS = {
  pt: {
    titulo: 'Trocar cartão', fechar: 'Fechar', carregando: 'Abrindo...',
    semCobranca: 'Nada será cobrado agora. As próximas cobranças da assinatura serão feitas no cartão novo.',
    comAtraso: 'Há uma cobrança em atraso de {valor}. Ao confirmar, ela será feita agora no cartão novo.', valeAte: 'O pagamento é do período que já começou: o plano vale até {data}, e nesse dia vem a próxima cobrança.',
    botao: 'Salvar cartão novo', botaoAtraso: 'Trocar e pagar {valor}',
    nome: 'Nome no cartão', numero: 'Número do cartão', mes: 'Mês', ano: 'Ano', cvv: 'CVV',
    processando: 'Processando...', concluir: 'Concluir', tentarDeNovo: 'Tentar de novo', assinar: 'Ver planos',
    incompleto: 'Preencha todos os dados do cartão.',
    cartaoInvalido: 'Não foi possível validar o cartão. Confira os dados e tente novamente.',
    rede: 'Não conseguimos falar com o servidor. Verifique a conexão e tente novamente.',
    redeCobranca: 'A conexão caiu antes da resposta. Feche esta janela e confira a situação da assinatura antes de tentar de novo.',
    seguro: '🔒 Conexão segura. Não guardamos os dados do seu cartão.',
  },
  es: {
    titulo: 'Cambiar tarjeta', fechar: 'Cerrar', carregando: 'Abriendo...',
    semCobranca: 'No se cobrará nada ahora. Los próximos cobros de la suscripción se harán en la tarjeta nueva.',
    comAtraso: 'Hay un cobro atrasado de {valor}. Al confirmar, se hará ahora en la tarjeta nueva.', valeAte: 'El pago es del período que ya empezó: el plan vale hasta el {data}, y ese día viene el próximo cobro.',
    botao: 'Guardar tarjeta nueva', botaoAtraso: 'Cambiar y pagar {valor}',
    nome: 'Nombre en la tarjeta', numero: 'Número de la tarjeta', mes: 'Mes', ano: 'Año', cvv: 'CVV',
    processando: 'Procesando...', concluir: 'Listo', tentarDeNovo: 'Intentar de nuevo', assinar: 'Ver planes',
    incompleto: 'Completa todos los datos de la tarjeta.',
    cartaoInvalido: 'No fue posible validar la tarjeta. Revisa los datos e inténtalo de nuevo.',
    rede: 'No pudimos comunicarnos con el servidor. Verifica la conexión e inténtalo de nuevo.',
    redeCobranca: 'La conexión se cortó antes de la respuesta. Cierra esta ventana y revisa el estado de la suscripción antes de intentar de nuevo.',
    seguro: '🔒 Conexión segura. No guardamos los datos de tu tarjeta.',
  },
} as const

type Config = { gateway: string; publicKey: string; clientSecret: string; atraso: { valor: number; moeda: string; valeAte?: string } | null }
class ErroVisivel extends Error {}

const campo: React.CSSProperties = { width: '100%', padding: '12px 14px', border: '1px solid rgba(0,0,0,0.15)', borderRadius: '10px', background: '#f8fafc', boxSizing: 'border-box', fontSize: '1rem', color: '#1e293b' }
const rotulo: React.CSSProperties = { display: 'block', fontSize: '0.9rem', fontWeight: 600, color: '#475569', marginBottom: '6px' }
const botao: React.CSSProperties = { width: '100%', padding: '1rem', background: '#047857', color: '#fff', border: 'none', borderRadius: '10px', fontSize: '1.05rem', fontWeight: 600, cursor: 'pointer' }

/**
 * Troca o cartão da assinatura vigente. O número do cartão vai direto do navegador para a operadora.
 * `onOcupado`: aberta por cima da compra, que cuida do "voltar" e precisa saber se há cobrança em curso.
 */
export default function TrocarCartaoModal({ onClose, onTrocado, onOcupado }: { onClose: () => void; onTrocado?: () => void; onOcupado?: (ocupado: boolean) => void }) {
  const { session } = useAuth()
  const { lang: idioma } = useLang()
  const lang = idioma === 'es' ? 'es' : 'pt'
  const t = TEXTOS[lang]
  const token = session?.access_token
  const [config, setConfig] = useState<Config | null>(null)
  const [stripe, setStripe] = useState<Promise<Stripe | null> | null>(null)
  const [erro, setErro] = useState('')
  const [encerrada, setEncerrada] = useState(false)
  const [ocupado, setOcupado] = useState(false)
  const [sucesso, setSucesso] = useState('')
  const [c, setC] = useState({ nome: '', numero: '', mes: '', ano: '', cvv: '' })
  const dialogo = useRef<HTMLDivElement>(null)

  const chamar = useCallback(async (corpo: object) => {
    const r = await fetch('/api/subscriptions/card', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
      body: JSON.stringify(corpo),
    })
    return { status: r.status, ok: r.ok, dados: await r.json() }
  }, [token])

  const iniciar = useCallback(async (manterErro = false) => {
    if (!token) return
    if (!manterErro) setErro('')
    try {
      const { ok, dados } = await chamar({ acao: 'iniciar' })
      if (ok) {
        setConfig(dados)
        if (dados.gateway === 'stripe') setStripe(atual => atual || loadStripe(dados.publicKey))
      } else if (!manterErro) {
        setErro(dados.error || t.rede)
        setEncerrada(dados.code === 'assinatura_encerrada')
      }
    } catch {
      if (!manterErro) setErro(t.rede)
    }
  }, [chamar, t, token])

  useEffect(() => { void iniciar() }, [iniciar])
  useEffect(() => { dialogo.current?.focus() }, [])
  useEffect(() => { onOcupado?.(ocupado) }, [ocupado, onOcupado])
  useVoltarFecha(!onOcupado, onClose, ocupado)
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape' && !ocupado) onClose() }
    window.addEventListener('keydown', tecla)
    return () => window.removeEventListener('keydown', tecla)
  }, [ocupado, onClose])

  const trocar = async (cartao: string) => {
    let resposta
    try {
      resposta = await chamar({ acao: 'trocar', token: cartao, valorAtraso: config?.atraso?.valor })
    } catch {
      // Pode ter cobrado: não convida a repetir.
      setErro(config?.atraso ? t.redeCobranca : t.rede)
      return
    }
    if (resposta.ok) {
      setSucesso(resposta.dados.message)
      setC({ nome: '', numero: '', mes: '', ano: '', cvv: '' })
      onTrocado?.()
      return
    }
    setErro(resposta.dados.error || t.rede)
    setEncerrada(resposta.dados.code === 'assinatura_encerrada')
    if (resposta.dados.code === 'cobranca_incerta') onTrocado?.()
    // O SetupIntent da Stripe já foi usado e o valor em atraso pode ter mudado.
    await iniciar(true)
  }

  const enviarPagarme = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!config) return
    if (Object.values(c).some(v => !v.trim())) { setErro(t.incompleto); return }
    const errado = erroNoCartao(c, lang)
    if (errado) { setErro(errado); return }
    setOcupado(true)
    setErro('')
    try {
      const r = await fetch(`https://api.pagar.me/core/v5/tokens?appId=${config.publicKey}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'card', card: {
          number: c.numero.replace(/\D/g, ''), holder_name: c.nome.trim(),
          exp_month: parseInt(c.mes, 10), exp_year: anoDoCartao(c.ano), cvv: c.cvv.trim(),
        } }),
      })
      const dados = await r.json().catch(() => ({}))
      if (!r.ok || !dados.id) throw new ErroVisivel(t.cartaoInvalido)
      await trocar(dados.id)
    } catch (err) {
      setErro(err instanceof ErroVisivel ? err.message : t.rede)
    } finally {
      setOcupado(false)
    }
  }

  const valor = config?.atraso ? formatPrice(config.atraso.valor, config.atraso.moeda, lang) : ''
  const textoBotao = valor ? t.botaoAtraso.replace('{valor}', valor) : t.botao
  const input = (id: keyof typeof c, texto: string, extra: React.InputHTMLAttributes<HTMLInputElement>) => (
    <div>
      <label htmlFor={`tc-${id}`} style={rotulo}>{texto}</label>
      <input id={`tc-${id}`} type="text" style={campo} value={c[id]} onChange={e => setC(v => ({ ...v, [id]: e.target.value }))} {...extra} />
    </div>
  )

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.7)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999, padding: '1rem' }}>
      <div ref={dialogo} role="dialog" aria-modal="true" aria-labelledby="trocar-cartao-titulo" tabIndex={-1}
        style={{ outline: 'none', background: '#fff', color: '#1e293b', width: '100%', maxWidth: 460, borderRadius: 20, maxHeight: '90vh', overflowY: 'auto', boxShadow: '0 25px 50px -12px rgba(0,0,0,0.5)' }}>
        <div style={{ padding: '1rem 1.25rem', borderBottom: '1px solid rgba(0,0,0,0.08)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h3 id="trocar-cartao-titulo" style={{ fontSize: '1.2rem', margin: 0, fontWeight: 700 }}>{t.titulo}</h3>
          <button type="button" onClick={onClose} disabled={ocupado} aria-label={t.fechar}
            style={{ background: 'none', border: 'none', fontSize: '1.5rem', color: '#475569', width: 44, height: 44, cursor: ocupado ? 'not-allowed' : 'pointer', opacity: ocupado ? 0.4 : 1 }}>&times;</button>
        </div>
        <div style={{ padding: '1.25rem' }}>
          {sucesso ? (
            <>
              <p role="status" style={{ background: '#ecfdf5', border: '1px solid #6ee7b7', color: '#065f46', borderRadius: 10, padding: '1rem', margin: '0 0 1.25rem', fontWeight: 600 }}>{sucesso}</p>
              <button type="button" onClick={onClose} style={botao}>{t.concluir}</button>
            </>
          ) : (
            <>
              {config && !encerrada && (
                <p style={{ margin: '0 0 1rem', fontSize: '.95rem', lineHeight: 1.5, ...(valor ? { background: '#fffbeb', border: '1px solid #fcd34d', color: '#78350f', borderRadius: 10, padding: '.75rem 1rem', fontWeight: 600 } : { color: '#475569' }) }}>
                  {valor ? t.comAtraso.replace('{valor}', valor) : t.semCobranca}
                  {valor && config.atraso?.valeAte && <> {t.valeAte.replace('{data}', diaEmBrasilia(config.atraso.valeAte, lang))}</>}
                </p>
              )}
              {erro && (
                <div role="alert" style={{ color: '#991b1b', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 10, padding: 12, fontSize: '.9rem', marginBottom: '1rem' }}>⚠️ {erro}</div>
              )}
              {encerrada ? (
                <a href="/planos" style={{ ...botao, display: 'block', textAlign: 'center', textDecoration: 'none', boxSizing: 'border-box' }}>{t.assinar}</a>
              ) : !config ? (
                erro
                  ? <button type="button" onClick={() => void iniciar()} style={botao}>{t.tentarDeNovo}</button>
                  : <p style={{ textAlign: 'center', padding: '1.5rem 0', color: '#475569' }}>{t.carregando}</p>
              ) : config.gateway === 'stripe' ? (
                stripe && (
                  <Elements key={config.clientSecret} stripe={stripe} options={{ clientSecret: config.clientSecret, locale: lang === 'es' ? 'es-419' : 'pt-BR' }}>
                    <StripeCartaoForm lang={lang} rotulo={textoBotao} onSuccess={trocar} onError={setErro} onOcupado={setOcupado} />
                  </Elements>
                )
              ) : (
                <form onSubmit={enviarPagarme} noValidate style={{ display: 'grid', gap: '1rem' }}>
                  {input('nome', t.nome, { autoComplete: 'cc-name' })}
                  {input('numero', t.numero, { autoComplete: 'cc-number', inputMode: 'numeric', placeholder: '0000 0000 0000 0000' })}
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '.75rem' }}>
                    {input('mes', t.mes, { autoComplete: 'cc-exp-month', inputMode: 'numeric', maxLength: 2, placeholder: 'MM' })}
                    {input('ano', t.ano, { autoComplete: 'cc-exp-year', inputMode: 'numeric', maxLength: 4, placeholder: 'AAAA' })}
                    {input('cvv', t.cvv, { autoComplete: 'cc-csc', inputMode: 'numeric', maxLength: 4, placeholder: '000' })}
                  </div>
                  <button type="submit" disabled={ocupado} style={{ ...botao, ...(ocupado ? { background: '#94a3b8', cursor: 'not-allowed' } : {}) }}>
                    {ocupado ? t.processando : textoBotao}
                  </button>
                </form>
              )}
              <p style={{ margin: '1rem 0 0', fontSize: '.8rem', color: '#475569', textAlign: 'center' }}>{t.seguro}</p>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
