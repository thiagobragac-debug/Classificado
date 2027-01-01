'use client'
import { useEffect, useState } from 'react'

export interface Acessos { ultimo: string | null; visitas: number; dias: number }
interface Visita { inicio: string; aparelho: 'celular' | 'computador' }

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`
export const dataEHora = (iso: string) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).replace(',', ' às')
export const resumoDeVisitas = (a: Acessos) => a.visitas ? `${plural(a.visitas, 'visita', 'visitas')} em ${plural(a.dias, 'dia', 'dias')}` 
  // Entrou há pouco, mas antes de o site começar a contar visitas.
  : a.ultimo && Date.now() - new Date(a.ultimo).getTime() < 30 * 86_400_000 ? 'último login' : 'sem visitas em 30 dias'

/** Agrupa as visitas pelo dia, mantendo a ordem em que chegam (mais recente primeiro). */
export function porDia(visitas: Visita[]) {
  const dias: { dia: string; visitas: Visita[] }[] = []
  for (const v of visitas) {
    const dia = new Date(v.inicio).toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' })
    if (dias.at(-1)?.dia === dia) dias.at(-1)!.visitas.push(v)
    else dias.push({ dia, visitas: [v] })
  }
  return dias
}

export function AcessosDoUsuario({ userId, acessos }: { userId: string; /** Sem isto, mostra só o histórico. */ acessos?: Acessos | null }) {
  const [dados, setDados] = useState<{ visitas: Visita[]; total: number } | null>(null)
  const [erro, setErro] = useState(false)
  useEffect(() => {
    let vale = true
    fetch('/api/admin/users?visitas=' + encodeURIComponent(userId))
      .then(async r => { if (!r.ok) throw new Error(String(r.status)); return r.json() })
      .then(d => { if (vale) setDados(d) })
      .catch(() => { if (vale) setErro(true) })
    return () => { vale = false }
  }, [userId])

  const rotulo = { fontSize: '0.8rem', color: 'var(--adm-text-muted)' }
  return (
    <section aria-label="Acessos ao site" style={{ background: 'var(--adm-bg)', padding: '15px', borderRadius: '8px', border: '1px solid var(--adm-border)' }}>
      <h3 style={{ margin: '0 0 12px', fontSize: '1rem' }}>Acessos ao site</h3>
      {acessos !== undefined && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '15px' }}>
          <div><div style={rotulo}>Último acesso</div><div style={{ fontWeight: 500 }}>{acessos?.ultimo ? dataEHora(acessos.ultimo) : 'Nunca entrou'}</div></div>
          <div><div style={rotulo}>Últimos 30 dias</div><div style={{ fontWeight: 500 }}>{acessos ? resumoDeVisitas(acessos) : '-'}</div></div>
        </div>
      )}
      <div style={{ ...rotulo, margin: acessos === undefined ? '0 0 6px' : '15px 0 6px' }}>Histórico (guardado por 6 meses)</div>
      {erro ? <div role="alert">Não foi possível carregar o histórico. Feche e abra de novo.</div>
        : !dados ? <div style={rotulo}>Carregando...</div>
        : dados.visitas.length === 0 ? <div style={{ fontSize: '0.9rem' }}>Nenhuma visita registrada ainda.</div>
        : (
          <ul tabIndex={0} aria-label="Visitas por dia" style={{ listStyle: 'none', margin: 0, padding: 0, maxHeight: '220px', overflowY: 'auto' }}>
            {porDia(dados.visitas).map(d => (
              <li key={d.dia} style={{ padding: '8px 0', borderTop: '1px solid var(--adm-border)', fontSize: '0.9rem' }}>
                <strong>{d.dia}</strong> <span style={rotulo}>{plural(d.visitas.length, 'visita', 'visitas')}</span>
                <div>{d.visitas.map(v => `${new Date(v.inicio).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })} no ${v.aparelho}`).join(' · ')}</div>
              </li>
            ))}
          </ul>
        )}
      {dados && dados.total > dados.visitas.length && <div style={{ ...rotulo, marginTop: '6px' }}>Mostrando as {dados.visitas.length} mais recentes de {dados.total}.</div>}
    </section>
  )
}
