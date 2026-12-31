import Link from 'next/link'

interface Acao { href: string; texto: string }

/** Página curta com um recado e o próximo passo (pagamento concluído ou não). */
export function PaginaDeAviso({ titulo, mensagem, certo, etiqueta, principal, secundaria }: {
  titulo: string; mensagem: string; certo?: boolean; etiqueta?: string; principal: Acao; secundaria: Acao
}) {
  return (
    <div className="container" style={{ marginTop: 'var(--header-h)', minHeight: '65vh', display: 'flex', alignItems: 'center', justifyContent: 'center', paddingBlock: '3rem' }}>
      <div style={{ maxWidth: 520, width: '100%', background: 'var(--clr-surface)', border: '1px solid var(--clr-border)', borderRadius: '1rem', padding: 'clamp(1.5rem, 5vw, 2.5rem)', textAlign: 'center', boxShadow: 'var(--shadow-sm)' }}>
        {certo && (
          <div style={{ width: 64, height: 64, borderRadius: '50%', background: 'var(--clr-primary-pale)', color: 'var(--clr-primary)', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 1.25rem' }}>
            <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true"><polyline points="20 6 9 17 4 12"></polyline></svg>
          </div>
        )}
        <h1 style={{ fontSize: '1.6rem', fontWeight: 800, color: 'var(--clr-text)', marginBottom: '0.75rem' }}>{titulo}</h1>
        <p role="status" style={{ color: 'var(--clr-text-muted)', lineHeight: 1.6, marginBottom: '1.5rem' }}>{mensagem}</p>
        {etiqueta && <p style={{ display: 'inline-block', background: 'var(--clr-primary-pale)', color: 'var(--clr-primary-mid)', padding: '0.4rem 1rem', borderRadius: '2rem', fontWeight: 700, fontSize: '0.95rem', marginBottom: '1.5rem' }}>{etiqueta}</p>}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          <Link href={principal.href} className="btn btn--primary btn--lg" style={{ justifyContent: 'center' }}>{principal.texto}</Link>
          <Link href={secundaria.href} className="btn btn--outline btn--lg" style={{ justifyContent: 'center' }}>{secundaria.texto}</Link>
        </div>
      </div>
    </div>
  )
}
