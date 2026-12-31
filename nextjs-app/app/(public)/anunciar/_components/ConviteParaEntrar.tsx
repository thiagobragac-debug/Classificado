import { useLang } from '@/lib/idioma/lang-context'

const TRANSLATIONS = {
  pt: {
    dados: 'Para publicar e enviar fotos, você precisa de uma conta grátis. Entre agora ou preencha primeiro: o que você escrever fica guardado neste aparelho por 24 horas.',
    fotos: 'Entre ou crie sua conta grátis para enviar as fotos e publicar. O que você já escreveu fica guardado neste aparelho por 24 horas e volta quando você entrar.',
    entrar: 'Entrar',
    criar: 'Criar conta grátis',
  },
  es: {
    dados: 'Para publicar y subir fotos necesitas una cuenta gratis. Ingresa ahora o completa primero: lo que escribas queda guardado en este dispositivo por 24 horas.',
    fotos: 'Ingresa o crea tu cuenta gratis para subir las fotos y publicar. Lo que ya escribiste queda guardado en este dispositivo por 24 horas y vuelve cuando ingreses.',
    entrar: 'Ingresar',
    criar: 'Crear cuenta gratis',
  },
} as const

export function ConviteParaEntrar({ etapa, aoIr }: { etapa: 'dados' | 'fotos'; aoIr: (destino: 'entrar' | 'criar') => void }) {
  const { lang } = useLang()
  const tr = TRANSLATIONS[lang]
  return (
    <div role="note" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '.75rem 1rem', background: '#f0fdf4', border: '1px solid #bbf7d0', color: '#14532d', borderRadius: '.75rem', padding: '.9rem 1rem', marginBottom: '1rem', fontSize: '.92rem', lineHeight: 1.5 }}>
      <span style={{ flex: '1 1 260px' }}>{tr[etapa]}</span>
      <span style={{ display: 'flex', flexWrap: 'wrap', gap: '.5rem' }}>
        <button type="button" className="btn btn--primary" onClick={() => aoIr('entrar')}>{tr.entrar}</button>
        <button type="button" className="btn btn--outline" onClick={() => aoIr('criar')}>{tr.criar}</button>
      </span>
    </div>
  )
}
