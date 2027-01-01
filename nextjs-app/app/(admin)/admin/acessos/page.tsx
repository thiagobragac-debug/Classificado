'use client'

import React, { useEffect, useState } from 'react'
import { useDebounce } from 'use-debounce'
import { showToast } from '@/lib/toast'
import { usePagina, paginaAcabou } from '../_lib/usePagina'
import { useJanela } from '../_lib/useJanela'
import { barrasPorDia, barrasPorHora, type DiaDeAcesso } from '../_lib/acessos'
import Paginacao from '../_components/Paginacao'
import LinhaVazia from '../_components/LinhaVazia'
import GraficoDeBarras from '../_components/GraficoDeBarras'
import { AcessosDoUsuario, dataEHora } from '../_components/AcessosDoUsuario'

interface Painel { visitas: number; pessoas: number; celular: number; por_dia: DiaDeAcesso[]; por_hora: number[] }
interface Pessoa { id: string; nome: string | null; email: string | null; ultimo: string; visitas: number; dias: number; celular: number }
interface Visita { id: number; user_id: string; nome: string | null; email: string | null; inicio: string; aparelho: 'celular' | 'computador' }
type Lista = { ver: 'pessoas'; linhas: Pessoa[] } | { ver: 'visitas'; linhas: Visita[] }

const PERIODOS = [[7, '7 dias'], [30, '30 dias'], [90, '3 meses'], [180, '6 meses']] as const
const porcento = (parte: number, todo: number) => todo ? `${Math.round((parte / todo) * 100)}%` : '-'

async function ler<T>(params: Record<string, string>): Promise<T> {
  const r = await fetch('/api/admin/acessos?' + new URLSearchParams(params))
  const d = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(d.error || String(r.status))
  return d
}

export default function AdminAcessos() {
  const [dias, setDias] = useState(30)
  const [ver, setVer] = useState<'pessoas' | 'visitas'>('pessoas')
  const [busca, setBusca] = useState('')
  const [buscaPronta] = useDebounce(busca, 300)
  const [pagina, setPagina] = usePagina([dias, ver, buscaPronta].join('|'))

  const [painel, setPainel] = useState<Painel | null>(null)
  const [lista, setLista] = useState<Lista>({ ver: 'pessoas', linhas: [] })
  const [total, setTotal] = useState(0)
  const [carregando, setCarregando] = useState(true)
  const [desligado, setDesligado] = useState(false)
  const [pessoa, setPessoa] = useState<{ id: string; nome: string } | null>(null)
  const janela = useJanela(!!pessoa, () => setPessoa(null))

  useEffect(() => {
    let vale = true
    ler<Painel>({ dias: String(dias) })
      .then(d => { if (vale) setPainel(d) })
      .catch((e: Error) => { if (!vale) return; if (e.message === 'desligado') setDesligado(true); else showToast('Erro ao carregar os acessos: ' + e.message, 'error') })
    return () => { vale = false }
  }, [dias])

  useEffect(() => {
    let vale = true
    setCarregando(true)
    ler<{ linhas: never[]; total: number }>({ dias: String(dias), ver, busca: buscaPronta, pagina: String(pagina) })
      .then(d => {
        if (!vale) return
        if (paginaAcabou(pagina, d.linhas)) return setPagina(pagina - 1)
        setLista({ ver, linhas: d.linhas })
        setTotal(d.total)
      })
      .catch((e: Error) => { if (vale && e.message !== 'desligado') showToast('Erro ao carregar a lista: ' + e.message, 'error') })
      .finally(() => { if (vale) setCarregando(false) })
    return () => { vale = false }
  }, [dias, ver, buscaPronta, pagina, setPagina])

  const colunas = lista.ver === 'pessoas' ? ['Usuário', 'Último acesso', 'Visitas', 'Dias com acesso', 'Aparelho'] : ['Quando', 'Usuário', 'Aparelho']
  const quem = (id: string, nome: string | null, email: string | null) => (
    <>
      <button type="button" title="Ver histórico" onClick={() => setPessoa({ id, nome: nome || email || 'Sem nome' })}
        style={{ font: 'inherit', fontWeight: 600, cursor: 'pointer', color: 'var(--adm-accent)', background: 'none', border: 0, padding: 0, textAlign: 'left' }}>{nome || 'Sem nome'}</button>
      <div style={{ fontSize: '0.8rem', color: 'var(--adm-text-muted)' }}>{email || 'Sem e-mail'}</div>
    </>
  )

  return (
    <>
      <div className="adm-page-header" style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', alignItems: 'flex-start', justifyContent: 'space-between' }}>
        <div>
          <h1 className="adm-page-title">Acessos</h1>
          <p className="adm-page-sub">Quando e quanto os usuários com conta usam o site.</p>
        </div>
        <div role="group" aria-label="Período" className="adm-escolha">
          {PERIODOS.map(([n, nome]) => <button key={n} type="button" aria-pressed={dias === n} onClick={() => setDias(n)}>{nome}</button>)}
        </div>
      </div>

      {desligado ? (
        <div className="adm-card" role="status" style={{ padding: '24px' }}>O registro de acessos ainda não foi ligado no banco de dados. Assim que for, esta tela começa a mostrar as visitas.</div>
      ) : (
        <>
          <div className="adm-stats-grid adm-stats-grid--dupla">
            {([['Pessoas', painel?.pessoas.toLocaleString('pt-BR')], ['Visitas', painel?.visitas.toLocaleString('pt-BR')],
              ['Visitas por pessoa', painel && (painel.pessoas ? (painel.visitas / painel.pessoas).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) : '-')],
              ['Visitas pelo celular', painel && porcento(painel.celular, painel.visitas)]] as const).map(([nome, valor]) => (
              <div key={nome} className="adm-stat-card"><div><div className="adm-stat-val">{valor ?? '…'}</div><div className="adm-stat-lbl">{nome}</div></div></div>
            ))}
          </div>

          {painel && (
            <div className="adm-graficos">
              <div className="adm-card"><GraficoDeBarras titulo={painel.por_dia.length > 30 ? 'Visitas por semana' : 'Visitas por dia'} colunaNome={painel.por_dia.length > 30 ? 'Semana' : 'Dia'} unidade={['visita', 'visitas']} barras={barrasPorDia(painel.por_dia)} /></div>
              <div className="adm-card"><GraficoDeBarras titulo="Horários de maior uso" colunaNome="Horário" unidade={['visita', 'visitas']} barras={barrasPorHora(painel.por_hora)} /></div>
            </div>
          )}

          <div className="adm-card">
            <div className="adm-filter-bar">
              <div className="adm-search-wrap">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/></svg>
                <input aria-label="Buscar por nome ou e-mail" type="search" className="adm-search-input" placeholder="Buscar por nome ou e-mail..." value={busca} onChange={e => setBusca(e.target.value)} />
              </div>
              <div role="group" aria-label="Como mostrar" className="adm-escolha">
                <button type="button" aria-pressed={ver === 'pessoas'} onClick={() => setVer('pessoas')}>Por pessoa</button>
                <button type="button" aria-pressed={ver === 'visitas'} onClick={() => setVer('visitas')}>Visita por visita</button>
              </div>
            </div>
            <div className="adm-table-wrap" aria-busy={carregando}>
              <table className="adm-table adm-table--solta">
                <thead><tr>{colunas.map(c => <th key={c}>{c}</th>)}</tr></thead>
                <tbody>
                  {carregando && lista.linhas.length === 0 ? (
                    <tr><td colSpan={colunas.length} style={{ textAlign: 'center', padding: '20px' }}>Carregando...</td></tr>
                  ) : lista.linhas.length === 0 ? (
                    <LinhaVazia colunas={colunas.length} texto="Nenhuma visita neste período." filtrado={!!buscaPronta} onLimpar={() => setBusca('')} />
                  ) : lista.ver === 'pessoas' ? lista.linhas.map(l => (
                    <tr key={l.id}>
                      <td>{quem(l.id, l.nome, l.email)}</td>
                      <td style={{ whiteSpace: 'nowrap' }}>{dataEHora(l.ultimo)}</td>
                      <td>{l.visitas}</td>
                      <td>{l.dias}</td>
                      <td>{l.celular === l.visitas ? 'Celular' : l.celular === 0 ? 'Computador' : `Celular ${porcento(l.celular, l.visitas)}`}</td>
                    </tr>
                  )) : lista.linhas.map(l => (
                    <tr key={l.id}>
                      <td style={{ whiteSpace: 'nowrap' }}>{dataEHora(l.inicio)}</td>
                      <td>{quem(l.user_id, l.nome, l.email)}</td>
                      <td>{l.aparelho === 'celular' ? 'Celular' : 'Computador'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Paginacao pagina={pagina} porPagina={20} total={total} onMudar={setPagina} nome={ver === 'pessoas' ? 'pessoas' : 'visitas'} />
          </div>
          <p className="adm-page-sub" style={{ marginTop: '12px' }}>Conta como visita nova quando a pessoa volta depois de 30 minutos parada. Quem só olha sem entrar na conta não aparece. Horários de Brasília.</p>
        </>
      )}

      {pessoa && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
          onClick={e => { if (e.target === e.currentTarget) setPessoa(null) }}>
          <div ref={janela} style={{ background: 'var(--adm-surface)', padding: 'clamp(16px, 5vw, 30px)', borderRadius: '12px', width: '500px', maxWidth: '94%', maxHeight: '90vh', overflowY: 'auto', overflowWrap: 'anywhere' }}>
            <h2 style={{ margin: '0 0 15px' }}>{pessoa.nome}</h2>
            <AcessosDoUsuario key={pessoa.id} userId={pessoa.id} />
            <div style={{ textAlign: 'right', marginTop: '20px' }}><button type="button" className="adm-btn adm-btn--outline" onClick={() => setPessoa(null)}>Fechar</button></div>
          </div>
        </div>
      )}
    </>
  )
}
