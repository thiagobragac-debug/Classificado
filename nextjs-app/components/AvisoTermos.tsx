'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useLang } from '@/lib/idioma/lang-context';

const CHAVE = 'tc_termos_3_visto';
/** Publicação dos Termos 3.1: quem criou a conta depois já aceitou esta versão. Trocar junto com a CHAVE. */
const PUBLICADOS_EM = Date.parse('2026-12-28T10:24:00Z');
const T = {
  pt: { texto: 'Atualizamos os Termos de Uso. Confira o que mudou e a data em que passam a valer.', ler: 'Ler os Termos', ok: 'Entendi' },
  es: { texto: 'Actualizamos los Términos de Uso. Mira qué cambió y desde qué fecha rigen.', ler: 'Leer los Términos', ok: 'Entendido' },
} as const;

/** Os Termos prometem avisar mudanças com 10 dias de antecedência: aviso no painel, até ser fechado. */
export default function AvisoTermos({ contaCriadaEm }: { contaCriadaEm?: string }) {
  const { lang } = useLang();
  const t = T[lang as 'pt' | 'es'] ?? T.pt;
  const [mostrar, setMostrar] = useState(false);
  const contaNova = !!contaCriadaEm && Date.parse(contaCriadaEm) >= PUBLICADOS_EM;
  useEffect(() => { try { setMostrar(!localStorage.getItem(CHAVE)); } catch { setMostrar(true); } }, []);
  if (contaNova || !mostrar) return null;
  const fechar = () => { try { localStorage.setItem(CHAVE, '1'); } catch { /* sem armazenamento: volta na próxima visita */ } setMostrar(false); };
  return (
    <div role="status" style={{ gridColumn: '1 / -1', background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: '.85rem', color: '#1e3a8a', fontSize: '.9rem' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '.5rem 1rem', padding: '.85rem 1rem' }}>
        <span style={{ flex: '1 1 260px' }}>{t.texto}</span>
        <Link href="/institucional?page=termos" style={{ color: '#1d4ed8', fontWeight: 600, textDecoration: 'underline' }}>{t.ler}</Link>
        <button type="button" onClick={fechar} style={{ background: 'none', border: '1px solid #1d4ed8', borderRadius: '6px', color: '#1d4ed8', padding: '.35rem .9rem', font: 'inherit', cursor: 'pointer' }}>{t.ok}</button>
      </div>
    </div>
  );
}
