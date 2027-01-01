'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { getSession, getSupabase } from '@/lib/supabase';

// Avisa o banco que a pessoa conectada está usando o site (Admin > Usuários > Último acesso).
// Quem decide se é visita nova é o banco (registrar_visita); aqui só se evita avisar a cada clique.
const CHAVE = 'tc_visita';
const ESPERA_MS = 5 * 60_000;

async function avisar() {
  if (document.visibilityState !== 'visible') return;
  const uid = (await getSession())?.user?.id;
  if (!uid) return;
  try {
    const [quem, quando] = (localStorage.getItem(CHAVE) || '').split('|');
    if (quem === uid && Date.now() - Number(quando) < ESPERA_MS) return;
    localStorage.setItem(CHAVE, `${uid}|${Date.now()}`);
  } catch { /* navegador sem armazenamento: avisa assim mesmo */ }
  await getSupabase().rpc('registrar_visita', { p_aparelho: matchMedia('(pointer: coarse)').matches ? 'celular' : 'computador' });
}
const avisarSemAtrapalhar = () => { avisar().catch(() => {}); };

export function RegistraVisita() {
  const pathname = usePathname();
  useEffect(avisarSemAtrapalhar, [pathname]);
  useEffect(() => {
    document.addEventListener('visibilitychange', avisarSemAtrapalhar);
    return () => document.removeEventListener('visibilitychange', avisarSemAtrapalhar);
  }, []);
  return null;
}
