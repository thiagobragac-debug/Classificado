'use client';

import { useState } from 'react';
import { useLang } from '@/lib/idioma/lang-context';
import { logout } from '@/lib/dados/conta';
import styles from '../painel.module.css';

const TEXTOS = {
  pt: {
    titulo: 'Excluir minha conta',
    resumo: 'Apaga seus dados, anúncios e fotos deste site. Não tem volta.',
    abrir: 'Quero excluir minha conta',
    itens: [
      'Seus anúncios, fotos, favoritos e documentos são apagados.',
      'Se você tem plano pago, a cobrança é cancelada e o plano termina na hora. O tempo que falta não é devolvido.',
      'Se você assinou há menos de 7 dias e quer o dinheiro de volta, use antes a opção de desistência em Assinatura e Faturas.',
      'Guardamos só o que a lei exige, como o registro de pagamentos, sem o seu nome.',
    ],
    confirme: 'Para confirmar, digite o e-mail da sua conta:',
    cancelar: 'Manter minha conta', excluir: 'Excluir para sempre', excluindo: 'Excluindo...',
    pronto: 'Sua conta foi excluída.', prontoDetalhe: 'Seus dados, anúncios e fotos foram apagados. Obrigado por ter usado o Tauze Class.', inicio: 'Ir para a página inicial',
    erros: {
      email_diferente: 'O e-mail digitado não é o desta conta.',
      entrar_de_novo: 'Por segurança, saia da conta, entre de novo e repita o pedido em até 30 minutos.',
      sem_login: 'Sua sessão terminou. Entre de novo para continuar.',
      muitas: 'Muitas tentativas. Tente de novo em 10 minutos.',
      conta_de_administrador: 'Conta de administrador não pode ser excluída por aqui.',
      assinatura_em_curso: 'Sua conta ainda tem um plano em curso. Cancele em Assinatura e Faturas e tente de novo.',
      compra_em_andamento: 'Há uma compra sendo processada. Espere 15 minutos e tente de novo.',
      denuncia_em_analise: 'Um anúncio seu está em análise pela nossa equipe. Assim que ela terminar, você poderá excluir a conta. Se precisar, fale com a gente em Contato.',
      venceu_leilao_recente: 'Você deu o maior lance em um leilão que terminou há pouco, e a leiloeira ainda pode precisar do seu contato. Tente de novo em alguns dias.',
      maior_lance_em_leilao_ao_vivo: 'Você tem o maior lance em um leilão ao vivo. Espere o encerramento.',
      falhou: 'Não foi possível excluir a conta agora. Tente de novo em alguns minutos ou fale com a gente em Contato.',
    } as Record<string, string>,
  },
  es: {
    titulo: 'Eliminar mi cuenta',
    resumo: 'Borra tus datos, anuncios y fotos de este sitio. No se puede deshacer.',
    abrir: 'Quiero eliminar mi cuenta',
    itens: [
      'Se borran tus anuncios, fotos, favoritos y documentos.',
      'Si tienes un plan pago, el cobro se cancela y el plan termina en el momento. El tiempo restante no se devuelve.',
      'Si te suscribiste hace menos de 7 días y quieres tu dinero de vuelta, usa antes la opción de desistimiento en Suscripción y Facturas.',
      'Guardamos solo lo que exige la ley, como el registro de pagos, sin tu nombre.',
    ],
    confirme: 'Para confirmar, escribe el correo de tu cuenta:',
    cancelar: 'Conservar mi cuenta', excluir: 'Eliminar para siempre', excluindo: 'Eliminando...',
    pronto: 'Tu cuenta fue eliminada.', prontoDetalhe: 'Tus datos, anuncios y fotos se borraron. Gracias por haber usado Tauze Class.', inicio: 'Ir a la página de inicio',
    erros: {
      email_diferente: 'El correo escrito no es el de esta cuenta.',
      entrar_de_novo: 'Por seguridad, cierra la sesión, vuelve a entrar y repite el pedido en hasta 30 minutos.',
      sem_login: 'Tu sesión terminó. Vuelve a entrar para continuar.',
      muitas: 'Demasiados intentos. Inténtalo de nuevo en 10 minutos.',
      conta_de_administrador: 'Una cuenta de administrador no se puede eliminar por aquí.',
      assinatura_em_curso: 'Tu cuenta todavía tiene un plan en curso. Cancélalo en Suscripción y Facturas e inténtalo de nuevo.',
      compra_em_andamento: 'Hay una compra en proceso. Espera 15 minutos e inténtalo de nuevo.',
      denuncia_em_analise: 'Nuestro equipo está analizando un anuncio tuyo. En cuanto termine, podrás eliminar la cuenta. Si lo necesitas, escríbenos en Contacto.',
      venceu_leilao_recente: 'Hiciste la oferta más alta en un remate que terminó hace poco, y la rematadora todavía puede necesitar tu contacto. Inténtalo de nuevo en unos días.',
      maior_lance_em_leilao_ao_vivo: 'Tienes la oferta más alta en un remate en vivo. Espera a que termine.',
      falhou: 'No se pudo eliminar la cuenta ahora. Inténtalo de nuevo en unos minutos o escríbenos en Contacto.',
    } as Record<string, string>,
  },
};

export function ExcluirMinhaConta({ email }: { email: string }) {
  const { lang } = useLang();
  const t = TEXTOS[lang === 'es' ? 'es' : 'pt'];
  const [aberto, setAberto] = useState(false);
  const [digitado, setDigitado] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState('');
  const [excluida, setExcluida] = useState(false);
  const confere = !!email && digitado.trim().toLowerCase() === email.toLowerCase();

  const excluir = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!confere || enviando) return;
    setEnviando(true);
    setErro('');
    try {
      const res = await fetch('/api/account/delete', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: digitado.trim() }) });
      if (res.ok) {
        setExcluida(true);
        return;
      }
      const { error } = await res.json().catch(() => ({ error: '' }));
      setErro(t.erros[error] || t.erros.falhou);
    } catch {
      setErro(t.erros.falhou);
    }
    setEnviando(false);
  };

  if (excluida) return (
    <div role="alertdialog" aria-modal="true" aria-labelledby="conta-excluida" style={{ position: 'fixed', inset: 0, zIndex: 99999, display: 'grid', placeItems: 'center', padding: '1.5rem', background: 'var(--clr-bg)' }}>
      <div style={{ maxWidth: 420, textAlign: 'center' }}>
        <h2 id="conta-excluida" style={{ fontSize: '1.4rem', margin: '0 0 .5rem' }}>{t.pronto}</h2>
        <p style={{ color: 'var(--clr-text-muted)', margin: '0 0 1.25rem' }}>{t.prontoDetalhe}</p>
        {/* A sessão já não existe no servidor: sair pode dar erro e tem de levar à página inicial mesmo assim. */}
        {/* eslint-disable-next-line @next/next/no-location-assign-relative-destination -- recarrega tudo: a sessão acabou */}
        <button type="button" autoFocus className={styles.secondaryButton} onClick={() => { void logout().catch(() => window.location.assign('/')); }}>{t.inicio}</button>
      </div>
    </div>
  );

  return (
    <section className={styles.card} aria-labelledby="excluir-conta-titulo" style={{ marginTop: '1.5rem', padding: '1.5rem' }}>
      <h2 id="excluir-conta-titulo" style={{ fontSize: '1.05rem', fontWeight: 700, margin: 0 }}>{t.titulo}</h2>
      <p style={{ color: 'var(--clr-text-muted)', fontSize: '.9rem', margin: '.35rem 0 1rem' }}>{t.resumo}</p>
      {!aberto ? (
        <button type="button" className={styles.secondaryButton} onClick={() => setAberto(true)}>{t.abrir}</button>
      ) : (
        <form onSubmit={excluir}>
          <ul style={{ margin: '0 0 1rem', paddingLeft: '1.2rem', fontSize: '.9rem', lineHeight: 1.6 }}>
            {t.itens.map(i => <li key={i}>{i}</li>)}
          </ul>
          <label htmlFor="excluir-conta-email" style={{ display: 'block', fontWeight: 600, fontSize: '.9rem', marginBottom: '.35rem' }}>{t.confirme}</label>
          <input id="excluir-conta-email" type="email" autoComplete="off" className={styles.formInput} style={{ maxWidth: 380 }}
            value={digitado} onChange={e => setDigitado(e.target.value)} />
          {erro && <p role="alert" style={{ color: 'var(--clr-error)', fontSize: '.9rem', margin: '.6rem 0 0' }}>{erro}</p>}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '.75rem', marginTop: '1rem' }}>
            <button type="button" className={styles.secondaryButton} disabled={enviando} onClick={() => { setAberto(false); setDigitado(''); setErro(''); }}>{t.cancelar}</button>
            <button type="submit" disabled={!confere || enviando}
              style={{ padding: '.7rem 1.2rem', borderRadius: '.6rem', border: 'none', fontWeight: 700, color: '#fff', background: '#b91c1c', cursor: confere && !enviando ? 'pointer' : 'not-allowed', opacity: confere && !enviando ? 1 : 0.5 }}>
              {enviando ? t.excluindo : t.excluir}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
