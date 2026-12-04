# Agenda

Plataforma multitenant de agendamento para estabelecimentos de serviços (barbearias, salões, clínicas e similares). Cada estabelecimento é um tenant isolado no mesmo banco PostgreSQL, identificado pelo host da requisição.

Esta etapa entrega a fundação: autenticação própria no backend, isolamento por tenant com Row Level Security, RBAC, auditoria e uma SPA mínima de acesso (login, painel e redefinição de senha). Agenda, serviços, profissionais, página pública e personalização por tenant ainda não existem.

## Estrutura de pastas

```text
projeto_Agenda/
  apps/
    api/                 API Node.js + Fastify (TypeScript, ESM)
      src/
        auth/            login, sessão, CSRF, senhas, tokens
        audit/           registro e consulta de auditoria
        db/              pool, schema, migrações SQL, seed e bootstrap de role
        mail/            interface Mailer e implementação de log
        public/          rotas públicas por tenant
        tenancy/         resolução do tenant pelo host
      test/              testes de API e de isolamento
    web/                 SPA React + TypeScript + Vite
      src/               main.tsx, App.tsx, api.ts, theme.ts, styles.css
  packages/
    shared/              papéis e mapa de permissões compartilhados
  docs/                  arquitetura e segurança
```

## Pré-requisitos

- Node.js 24 (o projeto usa ESM e `npm workspaces`).
- PostgreSQL 17 local ou uma instância PostgreSQL no Railway.
- npm 11 ou superior.

## Passo a passo local

1. Copie o arquivo de exemplo e preencha os valores:

   ```bash
   cp .env.example .env
   ```

   O `.env` não é versionado. Use senhas próprias para `DATABASE_URL`, `DATABASE_OWNER_URL`, `APP_RUNTIME_PASSWORD` e `DEV_SEED_PASSWORD`.

2. Instale as dependências:

   ```bash
   npm install
   ```

3. Aplique as migrações com o role proprietário:

   ```bash
   npm run db:migrate
   ```

4. Crie (ou atualize) o role de runtime `app_runtime`:

   ```bash
   npm run db:bootstrap-runtime
   ```

5. Carregue os dados de desenvolvimento (tenant `demo`, host `localhost` e usuário `admin@demo.local`):

   ```bash
   npm run db:seed:dev
   ```

6. Suba a API na porta 3000:

   ```bash
   npm run dev:api
   ```

7. Em outro terminal, suba a SPA em `http://localhost:5173`:

   ```bash
   npm run dev:web
   ```

   O servidor de desenvolvimento do Vite encaminha `/api` para `http://localhost:3000` preservando o header `Host`, então o tenant `demo` é resolvido por `localhost`.

## Testes e verificações

```bash
npm run typecheck
npm test
npm run build
```

Os testes da API sobem um PostgreSQL embutido (`embedded-postgres`) em porta livre e diretório temporário, aplicam as migrações e configuram o role de runtime. Nenhum Docker é necessário.

## Runtime e role do banco

A aplicação em execução usa a conexão `DATABASE_URL`, que aponta para o role `app_runtime`. Esse role não é superusuário, não tem `BYPASSRLS` e não é proprietário das tabelas: ele só enxerga as linhas liberadas pelas políticas de Row Level Security, sempre com o `tenant_id` corrente definido na transação.

Migrações, bootstrap do role e seed usam `DATABASE_OWNER_URL` (role proprietário) e nunca devem ser expostos ao processo da API em produção. Não use o superusuário como `DATABASE_URL`.

## Documentação

- `docs/ARQUITETURA.md`: arquitetura aprovada, decisões e limites conhecidos.
- `docs/SEGURANCA.md`: checklist de segurança e LGPD desta etapa e pendências.
