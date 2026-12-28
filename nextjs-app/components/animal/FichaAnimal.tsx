import type { Lang } from '@/lib/constants';
import { fichaParaExibir, seloDaFicha } from '@/lib/anuncios/ficha-animal';
import styles from './ficha.module.css';

const TEXTO = {
  pt: { titulo: 'Ficha do animal', aviso: 'Dados informados pelo vendedor. Confira o registro na associação antes de comprar.' },
  es: { titulo: 'Ficha del animal', aviso: 'Datos informados por el vendedor. Verifica el registro en la asociación antes de comprar.' },
} as const;

/** Quadro com os dados do animal. Sem nenhum dado preenchido, não aparece. */
export function FichaAnimal({ ficha, lang, tema = 'claro', extra }: {
  ficha: unknown;
  lang: Lang;
  tema?: 'claro' | 'escuro' | 'admin';
  // Valores guardados fora da ficha (pai e mãe do lote).
  extra?: Record<string, string>;
}) {
  const grupos = fichaParaExibir(ficha, lang, extra);
  if (grupos.length === 0) return null;
  const selo = seloDaFicha(ficha);
  return (
    <section className={`${styles.ficha} ${styles[tema]}`} aria-label={TEXTO[lang].titulo}>
      <div className={styles.cabeca}>
        <h2 className={styles.titulo}>{TEXTO[lang].titulo}</h2>
        {selo && <span className={styles.selo}>{selo}</span>}
      </div>
      <div className={styles.grupos}>
        {grupos.map(g => (
          <div key={g.id}>
            <h3 className={styles.grupo}>{g.titulo}</h3>
            <dl className={styles.linhas}>
              {g.linhas.map(l => <div key={l.id}><dt>{l.rotulo}</dt><dd>{l.valor}</dd></div>)}
            </dl>
          </div>
        ))}
      </div>
      <p className={styles.aviso}>{TEXTO[lang].aviso}</p>
    </section>
  );
}
