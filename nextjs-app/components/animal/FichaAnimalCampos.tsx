'use client';

import type { Lang } from '@/lib/constants';
import { gruposDaFicha, type CampoFicha, type Especie } from '@/lib/anuncios/ficha-animal';
import styles from './ficha.module.css';

/** Campos da ficha, usados no Anunciar e no cadastro de lotes do painel. */
export function FichaAnimalCampos({ especie, valores, onMudar, erros = {}, lang, classeInput, ocultar = [], admin = false }: {
  especie: Especie;
  valores: Record<string, unknown>;
  onMudar: (campo: string, valor: string) => void;
  erros?: Record<string, string | undefined>;
  lang: Lang;
  classeInput: string;
  ocultar?: string[];
  admin?: boolean;
}) {
  const opcional = 'Opcional';
  const controle = (c: CampoFicha) => {
    const id = `ficha-${c.id}`;
    const comum = {
      id, className: classeInput, value: String(valores[c.id] ?? ''),
      'aria-invalid': erros[c.id] ? true : undefined,
      'aria-describedby': erros[c.id] ? `${id}-erro` : undefined,
      onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => onMudar(c.id, e.target.value),
    };
    if (c.opcoes) return (
      <select {...comum}>
        <option value="">{lang === 'es' ? 'No informar' : 'Não informar'}</option>
        {c.opcoes(especie).map(o => <option key={o.value} value={o.value}>{o[lang]}</option>)}
      </select>
    );
    if (c.tipo === 'data') return <input {...comum} type="date" min="1980-01-01" />;
    return (
      <>
        <input {...comum} type="text" autoComplete="off" maxLength={c.maxTexto ?? 80} placeholder={c.exemplo?.[lang] ?? opcional}
          inputMode={c.tipo === 'numero' && (c.min ?? 0) >= 0 ? 'decimal' : undefined}
          list={c.sugestoes ? `${id}-lista` : undefined} />
        {c.sugestoes && <datalist id={`${id}-lista`}>{c.sugestoes(especie).map(s => <option key={s} value={s} />)}</datalist>}
      </>
    );
  };

  return (
    <div className={admin ? styles.tudoAdmin : undefined}>
      {gruposDaFicha(especie, valores.sexo).map(g => {
        const campos = g.campos.filter(c => !ocultar.includes(c.id));
        return campos.length > 0 && (
          <div key={g.id} role="group" aria-label={g.titulo[lang]}>
            <h4 className={styles.secao}>{g.titulo[lang]}</h4>
            <div className={styles.campos}>
              {campos.map(c => (
                <div key={c.id} className={c.largo ? styles.largo : undefined}>
                  <label htmlFor={`ficha-${c.id}`} className={styles.rotulo}>{c.rotulo[lang]}{c.unidade ? ` (${c.unidade})` : ''}</label>
                  {controle(c)}
                  {erros[c.id] && <span id={`ficha-${c.id}-erro`} role="alert" className={styles.erro}>{erros[c.id]}</span>}
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function ChaveFicha({ ligada, onMudar, lang }: { ligada: boolean; onMudar: (v: boolean) => void; lang: Lang }) {
  return (
    <label className={styles.chave}>
      <input type="checkbox" checked={ligada} onChange={e => onMudar(e.target.checked)} />
      <i aria-hidden="true" />
      <span>
        {lang === 'es' ? 'Este animal tiene registro' : 'Este animal tem registro'}
        <small>{lang === 'es' ? 'Agrega registro, genealogía y evaluación genética' : 'Inclua registro, genealogia e avaliação genética'}</small>
      </span>
    </label>
  );
}

export function DicaFicha({ lang }: { lang: Lang }) {
  return <p className={styles.dica}>{lang === 'es' ? 'Todo es opcional: solo aparece en el anuncio lo que completes.' : 'Tudo é opcional: só aparece no anúncio o que você preencher.'}</p>;
}
