# Roteiro de publicação — 26/12/2026

Leva os commits `794034e`, `6cdc84c` e `26f43e9` da `staging` para a `main`. No ar hoje: `fcaad9d`.
Nada deste roteiro foi executado.

**Regras**
- Os três commits vão juntos. Os dois primeiros sozinhos gravam as fotos de anúncio ilegíveis.
- As migrations 1 a 7 entram antes do código. A 8 (`070000`) entra por último, depois do autenticador cadastrado.
- Evitar o horário das rotinas diárias: por volta de 02:17 de Brasília (05:17 UTC), e elas podem atrasar.
- Tempo estimado: não medido. O deploy no Render é a parte mais demorada.

## Etapa 0 — Condições para começar

- [ ] Banco de produção ligado (`ACTIVE_HEALTHY`) e nenhuma outra sessão usando o staging.
- [ ] `https://www.tauzeclass.com.br/api/health` responde 200 e `/listagem` mostra anúncios. O `/api/health` sozinho não basta: ele responde 200 mesmo com o banco pausado.
- [ ] Árvore limpa e `origin/main` ainda em `fcaad9d`.
- [ ] Celular com aplicativo autenticador à mão, e acesso ao painel do Supabase para o caso de perder o celular.
- [ ] Backup: o plano gratuito não lista nenhum backup do banco. Exportar ao menos `ads`, `profiles`, `user_secrets`, `subscriptions`, `coupons`, `messages`, `platform_settings` e `webhook_failures` (contém dados pessoais e chaves: guardar fora do repositório).
- [ ] Anotar as contagens. Referência de 26/12: ads 1229, messages 5, profiles 79, subscriptions 3, webhook_failures 914.

```sql
select 'ads' t, count(*) from ads union all select 'messages', count(*) from messages
union all select 'profiles', count(*) from profiles union all select 'subscriptions', count(*) from subscriptions
union all select 'webhook_failures', count(*) from webhook_failures
union all select 'webhook_failures > 180 dias', count(*) from webhook_failures where created_at < now() - interval '180 days';

-- quem é admin e quem já tem autenticador
select u.id, exists (select 1 from auth.mfa_factors f where f.user_id = u.id and f.status = 'verified') as tem_autenticador
from user_secrets u where u.is_admin;
```

A última linha da primeira consulta é o que a rotina nova apagará na primeira execução (00:30 de Brasília). Se for importante guardar, exportar antes.

## Etapa 1 — Migrations 1 a 7

No SQL Editor do projeto `rfzuzuobwuanmbrcthqe`, um arquivo por vez, nesta ordem. **Parar no primeiro erro.** Todas foram aplicadas sem erro no staging.

| # | Arquivo | Efeito com o site atual ainda no ar |
|---|---|---|
| 1 | `20261225230000_moderacao_pausa_sem_edicao_e_segredos_s3.sql` | Nenhum na tela: o botão de pausar só troca o status |
| 2 | `20261226010000_endurecimento_leilao_views_kyc_reviews.sql` | Avaliar vendedor passa a exigir e-mail confirmado |
| 3 | `20261226020000_trava_email_user_secrets.sql` | Nenhum na tela |
| 4 | `20261226030000_cupom_cota_e_purga_falhas_webhook.sql` | Cupom vencido ou desativado é recusado na cobrança; agenda o expurgo de falhas com mais de 180 dias |
| 5 | `20261226040000_ads_archive_colunas_faltantes.sql` | Nenhum |
| 6 | `20261226050000_cupom_uso_unico_por_usuario.sql` | Nenhum: a versão antiga da função continua existindo |
| 7 | `20261226060000_mensagens_sem_exclusao_bilateral.sql` | Nenhum: o site e o app não apagam mensagens |

Conferência (esperado: 3 funções, 1 tabela, 5 gatilhos, 1 rotina, `false`):

```sql
select 'funcoes', count(*)::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.oid::regprocedure::text in ('coupon_used_by_user(uuid,uuid)','try_apply_coupon(uuid,uuid,uuid)','revert_coupon_usage(uuid,uuid)')
union all select 'tabela', count(*)::text from pg_tables where schemaname = 'public' and tablename = 'coupon_redemptions'
union all select 'gatilhos', count(*)::text from pg_trigger where tgname in ('guard_ads_views_count','guard_auctions_owner_write','guard_user_secrets_kyc_lock','guard_user_secrets_email','guard_ad_moderation')
union all select 'rotina', count(*)::text from cron.job where jobname = 'purge-old-webhook-failures'
union all select 'apagar mensagem', has_table_privilege('authenticated', 'public.messages', 'DELETE')::text;
```

## Etapa 2 — Variáveis no Render

Nenhuma é obrigatória.
- `HEALTH_TOKEN` (opcional): esconde memória e uptime no `/api/health`. Se definir, usar o mesmo valor no ambiente do monitor, senão ele para de ler a memória.
- `CSP_MERCADOPAGO_BRICK=true`: somente se voltar a usar o Mercado Pago.

## Etapa 3 — Publicar o código

```powershell
git push origin staging
```

O serviço `tauze-class-staging` do Render pode publicar sozinho com esse push e gasta a mesma cota mensal de horas do site.

```powershell
git push origin staging:main
```

- [ ] CI verde no GitHub (tipos, testes e build).
- [ ] Deploy `26f43e9` (ou o commit final) como "Live" no Render, sem "Ran out of memory".

## Etapa 4 — Conferir o site no ar

Sem varrer páginas nem imagens: o servidor tem 512 MB e já caiu por isso.

- [ ] Início, `/listagem`, um anúncio, `/planos` e `/login` abrem; console sem erro de CSP em `/planos`.
- [ ] **Foto:** publicar um anúncio de teste com foto, abrir a imagem e a miniatura, e excluir o anúncio. É o item mais importante.
- [ ] Pausar e reativar um anúncio próprio.
- [ ] Enviar uma mensagem entre duas contas suas.
- [ ] Em `/planos`, o formulário de pagamento aparece. Não concluir: as chaves são reais.

## Etapa 5 — Duas etapas no admin

- [ ] Entrar em `/admin`; o site leva a `/verificacao-admin`.
- [ ] Ler o QR code e digitar o código. O painel abre.
- [ ] Sair e entrar de novo: pede só o código.
- [ ] Repetir com cada conta de admin que deva continuar com acesso.

## Etapa 6 — Migration 8

Só com a etapa 5 concluída: `20261226070000_admin_exige_duas_etapas.sql`.

- [ ] Recarregar `/admin`: anúncios, usuários e assinaturas aparecem com dados.
- [ ] Aprovar ou recusar um anúncio de teste.

Celular perdido: Supabase > Authentication > Users > o admin > remover o fator. O próximo acesso pede novo cadastro.

## Etapa 7 — Função de arquivamento (independente, pode ficar para depois)

`data-retention-job` tem deploy próprio e exige a migration 5. Só foi testada em simulação, e ela remove anúncios antigos da tabela principal ao arquivar. Publicar não a executa.

```powershell
npx supabase functions deploy data-retention-job --project-ref rfzuzuobwuanmbrcthqe
```

## Etapa 8 — Dia seguinte

- [ ] "Daily maintenance cron" verde no GitHub.
- [ ] Contagens iguais às da etapa 0, salvo atividade real e o expurgo.
- [ ] Eventos do Render sem queda por memória.

## Voltar atrás

| Situação | O que fazer |
|---|---|
| Erro numa migration | Parar. O código atual funciona com as anteriores já aplicadas |
| Código com defeito, antes da etapa 6 | Render > Deploys > rollback para `fcaad9d`. As migrations 1 a 7 podem ficar |
| Código com defeito, depois da etapa 6 | **Primeiro** rodar o SQL abaixo, **depois** o rollback. O site antigo não tem a tela do código, e o painel ficaria sem dados |
| Admin sem acesso | O mesmo SQL abaixo |

```sql
create or replace function public.is_admin() returns boolean
language plpgsql stable security definer set search_path to 'public' as $$
begin
  return exists (select 1 from public.user_secrets where id = auth.uid() and is_admin = true);
end; $$;
```

## Não coberto pelos testes

- Compra pela Pagar.me: a chave de testes não funciona mais. O cupom novo também passa por esse caminho.
- Tela de trocar a senha do admin com o código.
- Função de arquivamento em banco real.
