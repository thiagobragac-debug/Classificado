// ============================================
//   TAUZE CLASS — Supabase Client (Next.js)
//   Mesma lógica do supabase.js original,
//   agora tipada e compatível com SSR.
// ============================================



export { SUPABASE_URL, SUPABASE_ANON, flattenOne, getSupabase } from '@/lib/dados/cliente'
export { getSession, getCurrentUser, loginWithEmail, type NovaConta, signupWithEmail, loginWithGoogleIdToken, NATIVE_GOOGLE_NEXT_KEY, loginWithGoogle, resetPassword, logout } from '@/lib/dados/conta'
export { type AdFilters, getAds, type AdPayload, createAd, RascunhoJaEnviado, updateAd } from '@/lib/dados/anuncios'
export { safeFileExt, uploadAdImage, deleteAdImages, uploadAdVideo, deleteAdVideo } from '@/lib/dados/arquivos'
export { getMyMessages, SendMessageError, sendMessage, CHAVE_NAO_LIDAS, contarNaoLidas, marcarConversaLida } from '@/lib/dados/mensagens'
export { placeBid, placeLotBid } from '@/lib/dados/lances'
export { getBanners } from '@/lib/dados/banners'
export { rpcToggleFav, getMyFavorites, getMyFavoriteIds, updateProfile, getMyAds, contarDestaques, alterarDestaque, deleteAd, renovarAnuncio, getAdQuotaPending, applyAdQuotaGraceSelection, toggleAdStatus, getMyBilling, PLAN_META } from '@/lib/dados/painel'
