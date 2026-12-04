# Segurança e LGPD

Checklist do que está implementado nesta etapa e do que permanece pendente. Baseado no código atual de `apps/api` e `apps/web`.

## Implementado

### Isolamento de dados

- `tenant_id` em todas as tabelas de dados de tenant, com `ENABLE ROW LEVEL SECURITY` e `FORCE ROW LEVEL SECURITY`.
- Política `tenant_isolation` comparando `tenant_id` com o `app.tenant_id` da transação corrente.
- Separação de roles: `app_runtime` (runtime, sem `SUPERUSER`, sem `BYPASSRLS`, não proprietário das tabelas) e role proprietário usado apenas em migrações, bootstrap e seed.
- Testes automatizados de isolamento entre tenants em `apps/api/test/db/isolation.test.ts`.

### Entrada e saída

- Validação de corpo de requisição com Zod em todas as rotas de escrita, com mensagens em português.
- Consultas parametrizadas via Kysely, sem concatenação de SQL com dados de entrada.
- `@fastify/helmet` habilitado com a configuração padrão (inclui CSP, `X-Content-Type-Options`, `X-Frame-Options` e `Referrer-Policy`).
- Erros 5xx retornam mensagem genérica e o detalhe fica apenas no log do servidor.

### Sessão e autenticação

- Hash de senha argon2id; nenhuma senha é armazenada ou registrada em texto claro.
- Token de sessão opaco, com apenas o hash SHA-256 no banco, entregue em cookie `HttpOnly` e `SameSite=Lax`, com `Secure` quando `COOKIE_SECURE=true`.
- Expiração absoluta de 30 dias e ociosa de 8 horas; logout revoga a sessão no banco.
- Token de redefinição de senha de uso único, válido por 60 minutos, armazenado como hash; a confirmação revoga as sessões ativas do usuário.
- Resposta uniforme no pedido de redefinição (202), sem revelar se o e-mail existe.
- Comparação de senha com hash fictício quando o usuário não existe, para reduzir diferença de tempo de resposta.

### Proteção contra abuso e CSRF

- CSRF double-submit: cookie `csrf` (ou `__Host-csrf` com `Secure`) mais header `x-csrf-token` em POST, PUT, PATCH e DELETE, com comparação em tempo constante.
- Verificação de `Origin` contra o host da requisição quando o header está presente.
- Rate limit global por IP no Fastify (300 requisições por minuto por padrão).
- Limite de login persistido no banco: 5 falhas em 15 minutos bloqueiam por 15 minutos, por IP e por e-mail.

### Auditoria

- `audit_logs` append-only: o role de runtime tem apenas `SELECT` e `INSERT`, sem `UPDATE` e `DELETE`.
- Registro de login com sucesso, falha e bloqueio, logout e ciclo de redefinição de senha.
- E-mail do ator gravado como hash, não em texto claro.
- Consulta restrita à permissão `audit:read`.

### Credenciais e configuração

- Nenhum segredo no repositório: apenas `.env.example` com placeholders. `.env` e `.env.*` estão no `.gitignore`.
- Configuração validada na inicialização com Zod; a aplicação não sobe com variável obrigatória ausente.
- Senhas e tokens não são impressos em log nem em relatório.

## Pendências

- **Backups**: configurar PITR no Railway e `pg_dump` offsite com teste de restauração periódico.
- **Retenção**: definir prazo de retenção de `audit_logs`, `sessions`, `login_attempts` e `password_reset_tokens`, com rotina de expurgo.
- **LGPD**: implementar exportação e exclusão de dados do titular, registro de base legal e aviso de privacidade.
- **Subprocessadores**: formalizar DPA com Railway (app, banco e bucket) e com o futuro provedor de e-mail.
- **MFA**: exigir segundo fator para o Super Admin, que ainda não existe.
- **WAF e CSP refinada**: revisar a política de CSP e avaliar WAF na entrega do front, quando a SPA for servida pelo serviço Node em produção.
- **Bloqueio por e-mail**: o limite por e-mail permite negar acesso a um endereço específico por tentativas repetidas; risco aceito no MVP, candidato a mitigação com desafio progressivo.
- **Monitoramento**: alertas de erro, de indisponibilidade e de picos de falha de login ainda não configurados.
