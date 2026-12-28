import { getSession, updateProfile } from '../supabase';

// Com a confirmação de e-mail ligada, o cadastro termina sem sessão e não dá
// para gravar o perfil. O que a pessoa digitou espera neste navegador até o
// primeiro acesso. O documento NÃO entra aqui: fica para o perfil.
const CHAVE = 'tc_cadastro_pendente';
const VALIDADE = 7 * 86400000;

export function guardarCadastroPendente(email: string, perfil: Record<string, string>) {
  try {
    localStorage.setItem(CHAVE, JSON.stringify({ email: email.trim().toLowerCase(), perfil, em: Date.now() }));
  } catch { /* sem armazenamento: a pessoa completa no perfil */ }
}

/** Grava no perfil o que ficou guardado, se for da mesma conta. Nunca lança. */
export async function aplicarCadastroPendente(): Promise<boolean> {
  try {
    const cru = localStorage.getItem(CHAVE);
    if (!cru) return false;
    const { email, perfil, em } = JSON.parse(cru);
    if (!em || Date.now() - em > VALIDADE) { localStorage.removeItem(CHAVE); return false; }
    const session = await getSession();
    // Outra conta no mesmo navegador: não gravar os dados de uma na outra.
    if (!session || session.user.email?.toLowerCase() !== email) return false;
    await updateProfile(session.user.id, perfil);
    localStorage.removeItem(CHAVE);
    return true;
  } catch (e) {
    console.error('[cadastro] não foi possível completar o perfil:', e);
    return false;
  }
}
