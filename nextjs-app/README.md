# Tauze Class: o site

Next.js (App Router, saída `standalone`) + Supabase (banco, login, arquivos).
Pagamento dos planos por Pagar.me (Brasil) e Stripe (exterior). Asaas e Mercado Pago estão no
código como reserva, desligados. Hospedado no Render.

> A versão do Next.js usada aqui tem mudanças em relação às anteriores.
> Antes de mexer em código, leia `AGENTS.md`.

## Rodar na sua máquina

Precisa de Node 22.

```bash
npm ci
cp .env.example .env.local   # e preencha os valores
npm run dev                  # http://localhost:3000
```

As variáveis estão explicadas em [`.env.example`](.env.example). As chaves dos
gateways de pagamento e do envio de e-mail não são variáveis de ambiente: são
gravadas pelo painel de administração e ficam no banco.

## Comandos

| Comando | Para quê |
|---|---|
| `npm run dev` | Site em modo de desenvolvimento |
| `npx tsc --noEmit` | Conferir os tipos |
| `npm test` | Testes automáticos (Vitest) |
| `npm run test:e2e` | Testes de tela (Playwright) |
| `npm run lint` | Lint (sem erros; o CI barra erro novo) |
| `npm run build` | Versão de produção. Copia `public` e `.next/static` para `.next/standalone` |
| `npm run start:standalone` | Sobe a versão de produção montada |

`npx next build` sozinho **não** copia os arquivos estáticos; use `npm run build`.

## Onde fica cada coisa

| Caminho | Conteúdo |
|---|---|
| `app/(public)/` | Páginas do site: início, listagem, anúncio, anunciar, planos, painel, leilões, eventos, login |
| `app/(admin)/admin/` | Painel de administração |
| `app/api/` | Rotas do servidor: checkout, webhooks dos gateways, mensagens, rotinas agendadas, admin |
| `components/` | Componentes de tela reaproveitados |
| `app/estilos/` | Estilos globais por assunto; a ordem está em `app/globals.css` |
| `lib/` | O que é comum a tudo: Supabase, textos, moeda, avisos de tela |
| `lib/gateways/` | Pagamento: operadoras, webhooks, cobrança, troca de plano |
| `lib/pricing/` | Preço, promoção, cupom e diferença entre planos |
| `lib/dados/`, `lib/services/` | Leituras e gravações do banco (navegador e servidor) |
| `lib/datas/`, `lib/telas/` | Datas de Brasília e somas de mês; comportamento comum das telas |
| `lib/anuncios/`, `lib/leiloes/`, `lib/contas/` | Regras de cada assunto |
| `lib/emails/` | Montagem e envio dos e-mails |
| `lib/seguranca/` | Acesso, limites de uso, limpeza de textos e endereços |
| `lib/idioma/`, `lib/local/`, `lib/hooks/` | Português/espanhol, estado e cidade, hooks do React |
| `proxy.ts` | Passa por todas as requisições: idioma, sessão, cabeçalhos de segurança (CSP) |
| `supabase/migrations/` | Mudanças do banco, em ordem de data |
| `supabase/functions/` | Funções que rodam no Supabase |
| `scripts/` | Rotinas de manutenção e de validação (`scripts/validacao/`) |
| `tests/` | Testes de tela (Playwright) |
| `docs/` | Roteiros de publicação e de validação |

Os testes unitários ficam ao lado do arquivo testado (`*.test.ts` / `*.test.tsx`).

## Banco de dados

`supabase/estrutura-inicial.sql` é a fotografia da estrutura da produção (tabelas, funções,
regras de acesso e dados de referência; nenhum dado de pessoa). Para montar um banco novo,
rode esse arquivo e depois só as migrations posteriores à que o cabeçalho dele cita. Para
atualizá-lo: `node scripts/exportar-estrutura-banco.mjs <última migration aplicada>` (só leitura).

Uma migration nova é aplicada à mão no Supabase (editor SQL) antes de publicar o
código que depende dela.

## Textos e idiomas

Português e espanhol. Textos compartilhados em `lib/constants.ts`; os de cada tela
ficam no próprio arquivo, num objeto com as chaves `pt` e `es`. O endereço em
espanhol é o mesmo com `/es` na frente.
