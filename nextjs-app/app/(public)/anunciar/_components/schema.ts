import { z } from 'zod';
import type { Lang } from '@/lib/constants';
import { errosDaFicha } from '@/lib/anuncios/ficha-animal';

// Mensagens de validação Zod deste formulário — dependem do idioma ativo.
// Padrão local de TRANSLATIONS (mesmo usado em components/ads/AdsSidebar.tsx),
// já que essas mensagens não têm equivalente no dicionário global I18N.
const MESSAGES = {
  pt: {
    tituloMin: 'O título deve ter no mínimo 5 caracteres',
    tituloMax: 'O título deve ter no máximo 100 caracteres',
    categoria: 'A categoria é obrigatória',
    subcategoria: 'A subcategoria é obrigatória',
    descricaoMin: 'A descrição deve ter no mínimo 10 caracteres',
    descricaoMax: 'A descrição deve ter no máximo 5000 caracteres',
    pais: 'O país é obrigatório',
    estado: 'O estado é obrigatório',
    cidade: 'A cidade é obrigatória',
    cidadeMax: 'O nome da cidade deve ter no máximo 150 caracteres',
    fotoUrl: 'A foto deve ser uma URL válida',
    fotoMax: 'Você pode enviar no máximo 30 fotos',
    videoUrl: 'O vídeo deve ser uma URL válida',
    precoAlto: 'Este preço é alto demais. Confira os números',
    precoInvalido: 'O preço deve ser um número válido e não negativo',
    fichaNumero: (min: string, max: string) => `Digite um número entre ${min} e ${max}`,
    fichaData: 'Confira a data: ela não pode ser futura',
    fichaValor: 'Escolha uma das opções',
  },
  es: {
    tituloMin: 'El título debe tener al menos 5 caracteres',
    tituloMax: 'El título debe tener como máximo 100 caracteres',
    categoria: 'La categoría es obligatoria',
    subcategoria: 'La subcategoría es obligatoria',
    descricaoMin: 'La descripción debe tener al menos 10 caracteres',
    descricaoMax: 'La descripción debe tener como máximo 5000 caracteres',
    pais: 'El país es obligatorio',
    estado: 'El estado es obligatorio',
    cidade: 'La ciudad es obligatoria',
    cidadeMax: 'El nombre de la ciudad debe tener como máximo 150 caracteres',
    fotoUrl: 'La foto debe ser una URL válida',
    fotoMax: 'Puedes enviar un máximo de 30 fotos',
    videoUrl: 'El video debe ser una URL válida',
    precoAlto: 'Este precio es demasiado alto. Revisa los números',
    precoInvalido: 'El precio debe ser un número válido y no negativo',
    fichaNumero: (min: string, max: string) => `Escribe un número entre ${min} y ${max}`,
    fichaData: 'Revisa la fecha: no puede ser futura',
    fichaValor: 'Elige una de las opciones',
  },
} as const;

// Mesma normalização usada no submit do wizard (AnunciarWizard.tsx): o valor
// vem do CurrencyInput (react-number-format) já sem separador de milhar,
// mas aceitamos também vírgula decimal (padrão BR) por segurança, já que
// initialData/parsed também alimentam este campo a partir de `price.toString()`.
function isValidPrecoString(value: string): boolean {
  const clean = value.replace(/[^\d.,]/g, '').replace(',', '.');
  if (clean === '') return true;
  const num = Number(clean);
  return !isNaN(num) && num >= 0;
}

const textoVisivel = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();

const PRECO_MAXIMO = 999_999_999_999.99; // o banco recusa de 1 trilhão em diante (ads_price_valido)

// Fábrica do schema: as mensagens de erro variam com `lang`, mas o
// FORMATO dos dados é o mesmo nos dois idiomas — por isso AnuncioFormValues
// (abaixo) pode continuar sendo inferido de uma única instância fixa.
export function createAnuncioSchema(lang: Lang = 'pt') {
  const m = MESSAGES[lang] ?? MESSAGES.pt;

  return z.object({
    // trim: só espaços não é texto, e era aceito.
    titulo: z.string().trim().min(5, m.tituloMin).max(100, m.tituloMax),
    categoria: z.string().min(1, m.categoria),
    subcategoria: z.string().min(1, m.subcategoria),
    finalidade: z.string().nullable().optional(),
    // O editor guarda HTML: conta só o texto que aparece.
    descricao: z.string().refine(v => textoVisivel(v).length >= 10, m.descricaoMin).max(5000, m.descricaoMax),
    moeda: z.string(),
    preco: z.string().nullable().optional().refine(
      (val) => !val || isValidPrecoString(val),
      m.precoInvalido
    ).refine((val) => !val || !(Number(val.replace(/[^\d.,]/g, '').replace(',', '.')) > PRECO_MAXIMO), m.precoAlto),
    aNegociar: z.boolean(),
    unidadePreco: z.string().nullable().optional(),
    condicao: z.string().nullable().optional(),
    pais: z.string().min(1, m.pais),
    estado: z.string().min(1, m.estado),
    cidade: z.string().trim().min(1, m.cidade).max(150, m.cidadeMax),
    // Coordenadas opcionais — só preenchidas quando o vendedor usa "Usar
    // minha localização" (StepLocation.tsx). Nunca exigidas (quem digita a
    // cidade na mão publica normalmente, só fica fora da busca por raio em
    // KM). Ver lib/local/geo-cascade.ts / lib/services/ads.service.ts.
    lat: z.number().nullable().optional(),
    lng: z.number().nullable().optional(),
    // O máximo de 6 aqui é só um teto de segurança (evita payload gigante) —
    // o limite real do plano do usuário (5/15/30) é aplicado no banco
    // (enforce_ad_media_plan_limits) e refletido na UI do StepPhotos, que
    // busca o valor real em vez de confiar num número fixo.
    fotos: z.array(z.string().url(m.fotoUrl)).max(30, m.fotoMax),
    // BUG CORRIGIDO (verificação ao vivo, 2026-08-25): .url() sozinho rejeita
    // string vazia — como o valor padrão do campo é '' (nenhum vídeo
    // escolhido ainda), a validação do formulário inteiro falhava sempre,
    // pra qualquer usuário, mesmo sem nunca tocar no campo de vídeo. O botão
    // "Publicar Anúncio" ficava mudo (sem toast, sem navegação) porque o
    // react-hook-form nunca considerava o formulário válido.
    video: z.union([z.literal(''), z.string().url(m.videoUrl)]).nullable().optional(),
    // Ficha do animal (lib/anuncios/ficha-animal.ts): tudo opcional, só valida o preenchido.
    ficha: z.record(z.string(), z.any()).optional().superRefine((ficha, ctx) => {
      for (const c of errosDaFicha(ficha)) {
        const n = (v?: number) => String(v ?? '').replace('.', ',');
        ctx.addIssue({
          code: 'custom', path: [c.id],
          message: c.tipo === 'numero' ? m.fichaNumero(n(c.min), n(c.max)) : c.tipo === 'data' ? m.fichaData : m.fichaValor,
        });
      }
    }),
  });
}

// Instância fixa em PT usada apenas para inferir o tipo TS do formulário
// (o formato dos campos não muda entre idiomas, só as mensagens de erro).
export const AnuncioSchema = createAnuncioSchema('pt');

export type AnuncioFormValues = z.infer<typeof AnuncioSchema>;

// Re-export AdPayload from supabase.ts para uso no wizard
// status: apenas 'draft' | 'pending' — 'active' é definido pelo servidor após moderação
export type { AdPayload as InsertAdDTO } from '@/lib/supabase';
