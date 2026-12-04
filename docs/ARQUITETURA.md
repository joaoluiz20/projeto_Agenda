# Arquitetura

Resumo da arquitetura aprovada para a plataforma de agendamento multitenant. Descreve o que existe nesta etapa e o que ainda não existe.

## Visão geral

```text
Navegador (celular/desktop)
   |  https://{slug}.plataforma.example.com.br  ou  https://agenda.cliente.com.br
   v
Railway: serviço "app" (Node.js + Fastify)
   - API REST em /api
   - SPA React compilada servida como estático
   - Resolução do tenant pelo header Host (tabela tenant_domains)
   |                                  |
   v                                  v
Railway: PostgreSQL              Railway Bucket (S3-compatível)
   - RLS + FORCE RLS por tenant_id  - logos e capas, bucket privado
   - backups PITR + pg_dump         - acesso por URL assinada
```

Um único serviço Node atende API e frontend, o que reduz custo e operação e mantém todos os domínios apontando para o mesmo destino no Railway. O PostgreSQL é único e compartilhado por todos os tenants, com isolamento por RLS.

## Componentes

- **Backend**: Node.js LTS, TypeScript em ESM, Fastify 5 e validação de entrada com Zod. Monólito modular: `auth`, `audit`, `db`, `mail`, `public`, `tenancy`.
- **Frontend**: React + TypeScript + Vite, SPA com roteamento pelo `history` do navegador, sem biblioteca de rotas e sem biblioteca de UI. Tema aplicado por variáveis CSS em `document.documentElement`.
- **Banco**: PostgreSQL 17 no Railway, acesso por Kysely com consultas parametrizadas e migrações SQL versionadas em `apps/api/src/db/migrations`.
- **Armazenamento de imagens**: serviço compatível com S3 (Railway Bucket), bucket privado, leitura por URL assinada. Ainda não usado nesta etapa.
- **E-mail**: interface `Mailer` no backend. A implementação atual apenas registra em log o envio; o provedor transacional será plugado na mesma interface.
- **Versionamento e deploy**: GitHub para código, Railway para app, banco e bucket. Credenciais apenas em variáveis de ambiente; o repositório contém somente `.env.example` com placeholders.

## Isolamento por tenant

- O tenant é resolvido pelo header `Host` da requisição, normalizado sem porta e em minúsculas, consultando `tenant_domains` com status `verified` ou `active` e tenant com status `active`. Host desconhecido resulta em 404.
- Todas as tabelas de dados de tenant têm `tenant_id`, `ENABLE ROW LEVEL SECURITY` e `FORCE ROW LEVEL SECURITY`, com política `tenant_isolation` comparando `tenant_id` com o `app.tenant_id` definido na transação.
- `FORCE ROW LEVEL SECURITY` garante que nem o proprietário da tabela ignore as políticas.
- O runtime usa o role `app_runtime`, sem `SUPERUSER`, sem `BYPASSRLS` e sem ser proprietário das tabelas. Migrações, bootstrap do role e seed usam `DATABASE_OWNER_URL`.
- Cada requisição abre uma transação com o contexto do tenant (`withTenantContext`) e executa as consultas dentro dela.

## Autenticação e sessão

- Senhas com hash argon2id (memória 19 MiB, 2 iterações, paralelismo 1). Comparação de senha inexistente usa hash fictício para não revelar quais e-mails existem.
- Sessões opacas: token aleatório entregue em cookie `HttpOnly`, `SameSite=Lax`, `Path=/` e `Secure` quando `COOKIE_SECURE=true`; no banco fica apenas o hash SHA-256 do token.
- Expiração absoluta de 30 dias e expiração ociosa de 8 horas. `last_seen_at` é atualizado no máximo a cada 5 minutos.
- Logout revoga a sessão no banco e limpa o cookie.
- CSRF por double-submit: cookie `csrf` (ou `__Host-csrf` com `Secure`) legível pelo JavaScript e header `x-csrf-token` obrigatório em POST, PUT, PATCH e DELETE. Quando o header `Origin` está presente, ele precisa corresponder ao host da requisição.
- Redefinição de senha por token de uso único, válido por 60 minutos, armazenado apenas como hash. A confirmação revoga todas as sessões ativas do usuário.
- Rate limit global por IP no Fastify (300 requisições por minuto por padrão) e limite de login persistido no banco.

## Autorização

- Papéis: `TENANT_ADMIN`, `MANAGER` e `PROFESSIONAL`.
- O mapa de permissões fica em `packages/shared` (`PERMISSIONS` e `ROLE_PERMISSIONS`) e é a única fonte de verdade para backend e frontend.
- Rotas protegidas usam `requireAuth` e `requirePermission`, que consultam o papel do usuário na sessão.

## Auditoria

- Tabela `audit_logs` append-only: o role de runtime recebe apenas `SELECT` e `INSERT`, sem `UPDATE` ou `DELETE`.
- Eventos registrados nesta etapa: `auth.login.success`, `auth.login.failure`, `auth.login.locked`, `auth.logout`, `auth.password_reset.requested` e `auth.password_reset.completed`.
- O e-mail do ator é registrado como hash, não em texto claro.
- Consulta em `GET /api/audit-logs`, restrita à permissão `audit:read`.

## Decisões registradas

- **Usuário pertence a um único tenant.** O e-mail é único por tenant (`unique (tenant_id, email)`), não global. A mesma pessoa com acesso a dois estabelecimentos tem dois cadastros.
- **Sessão**: 30 dias absolutos e 8 horas ociosas.
- **Limite de login**: 5 falhas em 15 minutos bloqueiam novas tentativas por 15 minutos, contadas por IP e por e-mail. O bloqueio por e-mail permite negar acesso a um e-mail específico por meio de tentativas repetidas; risco aceito no MVP e registrado como pendência.
- **Token de redefinição de senha**: válido por 60 minutos, uso único.
- **Sem Supabase** em nenhuma camada.

## Limites e pendências de escala

- Domínios personalizados por serviço no Railway: 20 no plano Pro. Acima disso é necessário mais de um serviço, um proxy próprio (por exemplo Caddy em VPS) ou um balanceador na frente. Confirmar o limite atual na documentação oficial antes de contratar.
- Um único serviço Node atende todos os tenants; a escala horizontal exige que o estado fique apenas no PostgreSQL e no bucket, o que já é o caso.
- Backups: PITR do Railway e `pg_dump` offsite ainda precisam ser configurados e testados.
- Monitoramento e alertas de disponibilidade ainda não foram definidos.

## O que ainda não existe

- Super Admin da plataforma.
- Agenda, serviços, profissionais, clientes e agendamentos.
- Página pública de agendamento por estabelecimento.
- White label e personalização de tema por tenant (a estrutura de tema já permite injetar cores por tenant).
- Domínios personalizados ativos: a tabela `tenant_domains` e a resolução por host existem, mas o provisionamento de DNS e certificados não foi implementado.
- Envio real de e-mail, MFA e gestão de usuários pela interface.
