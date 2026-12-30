# Tauze Class

Classificados do agronegócio (anúncios, eventos e leilões), em português e espanhol.
Site em produção: https://www.tauzeclass.com.br

O Tauze Class é um **classificado**: aproxima comprador e vendedor. A única venda
feita pelo site é a dos planos de anúncio.

## O que há em cada pasta

| Pasta | O que é | Situação |
|---|---|---|
| `nextjs-app/` | O site (Next.js + Supabase). É aqui que quase todo o trabalho acontece. | Em produção |
| `i18n-export/` | Saída da extração de textos para tradução (`nextjs-app/scripts/extract-i18n.mjs`). | Apoio |
| `.github/workflows/` | Verificações automáticas a cada envio (tipos, testes, build, telas). | Ativo |

Os aplicativos `mobile/` (Capacitor) e `app-android/` (Kotlin) foram retirados em 30/12/2026 e serão retomados em
outro momento. O código está no histórico: `git checkout b7a57ff -- mobile app-android` traz as pastas de volta.

## Como rodar o site na sua máquina

Veja [nextjs-app/README.md](nextjs-app/README.md).

## Branches e publicação

- `main`: o que está em produção. O Render publica sozinho a cada envio para ela.
- `staging`: onde as mudanças são preparadas e testadas antes de irem para a `main`.
- Mudança no banco entra como arquivo em `nextjs-app/supabase/migrations/` e é
  aplicada à mão no Supabase antes da publicação do código que depende dela.

## Cuidados

- Este repositório é **público**. Nada de chave, senha, e-mail pessoal ou relatório
  interno em arquivo versionado. As variáveis ficam em `nextjs-app/.env.local`
  (ignorado pelo git); o modelo está em `nextjs-app/.env.example`.
- A produção roda com pouca memória (512 MB). Não fazer varreduras pesadas contra ela.
