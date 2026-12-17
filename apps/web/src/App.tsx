import { useEffect, useState, type FormEvent } from 'react';
import {
  ApiError,
  confirmPasswordReset,
  fetchCurrentUser,
  fetchTenant,
  login,
  logout,
  register,
  requestPasswordReset,
  type SessionUser
} from './api';

const LOGIN_PATH = '/entrar';
const PANEL_PATH = '/painel';
const RESET_PATH = '/redefinir-senha';
const PASSWORD_MIN_LENGTH = 12;

type AuthMode = 'login' | 'register' | 'reset';

const KNOWN_PATHS = new Set([LOGIN_PATH, PANEL_PATH, RESET_PATH]);

const ROLE_LABELS: Record<string, string> = {
  TENANT_ADMIN: 'Administrador',
  MANAGER: 'Gerente',
  PROFESSIONAL: 'Profissional'
};

const PERMISSION_LABELS: Record<string, string> = {
  'services:manage': 'Gerenciar serviços',
  'professionals:manage': 'Gerenciar profissionais',
  'customers:manage': 'Gerenciar clientes',
  'appointments:manage': 'Gerenciar agendamentos',
  'appointments:own:read': 'Ver os próprios agendamentos',
  'appointments:own:manage': 'Gerenciar os próprios agendamentos',
  'schedule:manage': 'Gerenciar a agenda do estabelecimento',
  'schedule:own:manage': 'Gerenciar a própria agenda',
  'settings:read': 'Ver configurações',
  'settings:manage': 'Gerenciar configurações',
  'users:manage': 'Gerenciar usuários',
  'audit:read': 'Consultar registros de auditoria'
};

type Route = {
  pathname: string;
  search: URLSearchParams;
};

function currentRoute(): Route {
  return {
    pathname: window.location.pathname,
    search: new URLSearchParams(window.location.search)
  };
}

function navigate(to: string, options: { replace?: boolean } = {}): void {
  if (options.replace) {
    window.history.replaceState(null, '', to);
  } else {
    window.history.pushState(null, '', to);
  }

  window.dispatchEvent(new PopStateEvent('popstate'));
}

function useRoute(): Route {
  const [route, setRoute] = useState<Route>(currentRoute);

  useEffect(() => {
    const onPopState = () => setRoute(currentRoute());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  return route;
}

function LoginPage() {
  const [tenantName, setTenantName] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [mode, setMode] = useState<AuthMode>('login');

  useEffect(() => {
    let active = true;

    fetchTenant()
      .then((tenant) => {
        if (active) {
          setTenantName(tenant.name);
        }
      })
      .catch(() => {
        if (active) {
          setTenantName(null);
        }
      });

    return () => {
      active = false;
    };
  }, []);

  async function handleLogin(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setSubmitting(true);

    try {
      await login(email, password);
      navigate(PANEL_PATH, { replace: true });
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Não foi possível entrar.');
      setSubmitting(false);
    }
  }

  async function handleResetRequest(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setSubmitting(true);

    try {
      const result = await requestPasswordReset(email);
      setNotice(result.message);
    } catch (caught) {
      setError(
        caught instanceof ApiError ? caught.message : 'Não foi possível enviar as instruções.'
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRegister(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setSubmitting(true);

    try {
      await register(name, email, password);
      navigate(PANEL_PATH, { replace: true });
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Não foi possível criar a conta.');
      setSubmitting(false);
    }
  }

  function switchMode(next: AuthMode): void {
    setMode(next);
    setError(null);
    setNotice(null);
  }

  return (
    <main className="page">
      <section className="card">
        <header className="card-header">
          <p className="eyebrow">Agenda</p>
          <h1>{tenantName ?? 'Acesso ao painel'}</h1>
          <p className="muted">
            {mode === 'reset'
              ? 'Informe seu e-mail para receber o link de redefinição de senha.'
              : mode === 'register'
                ? 'Crie sua conta para acessar o painel.'
                : 'Entre com seu e-mail e senha.'}
          </p>
        </header>

        {mode === 'reset' ? (
          <form className="form" onSubmit={handleResetRequest} noValidate>
            <label className="field">
              <span>E-mail</span>
              <input
                type="email"
                name="email"
                autoComplete="email"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
            </label>

            {error !== null && (
              <p className="alert" role="alert">
                {error}
              </p>
            )}

            {notice !== null && (
              <p className="notice" role="status">
                {notice}
              </p>
            )}

            <button type="submit" className="button" disabled={submitting}>
              {submitting ? 'Enviando...' : 'Enviar instruções'}
            </button>

            <button type="button" className="link" onClick={() => switchMode('login')}>
              Voltar para o login
            </button>
          </form>
        ) : mode === 'register' ? (
          <form className="form" onSubmit={handleRegister} noValidate>
            <label className="field">
              <span>Nome</span>
              <input
                type="text"
                name="name"
                autoComplete="name"
                required
                minLength={2}
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            </label>

            <label className="field">
              <span>E-mail</span>
              <input
                type="email"
                name="email"
                autoComplete="email"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
            </label>

            <label className="field">
              <span>Senha</span>
              <input
                type="password"
                name="password"
                autoComplete="new-password"
                required
                minLength={PASSWORD_MIN_LENGTH}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
              <small className="hint">Mínimo de {PASSWORD_MIN_LENGTH} caracteres.</small>
            </label>

            {error !== null && (
              <p className="alert" role="alert">
                {error}
              </p>
            )}

            <button type="submit" className="button" disabled={submitting}>
              {submitting ? 'Criando conta...' : 'Criar conta'}
            </button>

            <button type="button" className="link" onClick={() => switchMode('login')}>
              Já tenho conta
            </button>
          </form>
        ) : (
          <form className="form" onSubmit={handleLogin} noValidate>
            <label className="field">
              <span>E-mail</span>
              <input
                type="email"
                name="email"
                autoComplete="email"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
            </label>

            <label className="field">
              <span>Senha</span>
              <input
                type="password"
                name="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
            </label>

            {error !== null && (
              <p className="alert" role="alert">
                {error}
              </p>
            )}

            {notice !== null && (
              <p className="notice" role="status">
                {notice}
              </p>
            )}

            <button type="submit" className="button" disabled={submitting}>
              {submitting ? 'Entrando...' : 'Entrar'}
            </button>

            <button type="button" className="link" onClick={() => switchMode('register')}>
              Criar conta
            </button>

            <button type="button" className="link" onClick={() => switchMode('reset')}>
              Esqueci minha senha
            </button>
          </form>
        )}
      </section>
    </main>
  );
}

function PanelPage() {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;

    fetchCurrentUser()
      .then((current) => {
        if (active) {
          setUser(current);
          setLoading(false);
        }
      })
      .catch((caught) => {
        if (!active) {
          return;
        }

        if (caught instanceof ApiError && caught.status === 401) {
          navigate(LOGIN_PATH, { replace: true });
          return;
        }

        setError(caught instanceof ApiError ? caught.message : 'Não foi possível carregar o painel.');
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  async function handleLogout(): Promise<void> {
    await logout().catch(() => undefined);
    navigate(LOGIN_PATH, { replace: true });
  }

  if (loading) {
    return (
      <main className="page">
        <p className="muted">Carregando...</p>
      </main>
    );
  }

  if (user === null) {
    return (
      <main className="page">
        <p className="alert" role="alert">
          {error ?? 'Não foi possível carregar o painel.'}
        </p>
      </main>
    );
  }

  return (
    <main className="page">
      <section className="card">
        <header className="card-header">
          <p className="eyebrow">Painel</p>
          <h1>{user.name}</h1>
          <p className="muted">{user.email}</p>
        </header>

        <dl className="summary">
          <div>
            <dt>Papel</dt>
            <dd>{ROLE_LABELS[user.role] ?? user.role}</dd>
          </div>
          <div>
            <dt>Permissões</dt>
            <dd>{user.permissions.length}</dd>
          </div>
        </dl>

        <h2>Permissões</h2>
        <ul className="permissions">
          {user.permissions.map((permission) => (
            <li key={permission}>{PERMISSION_LABELS[permission] ?? permission}</li>
          ))}
        </ul>

        <button type="button" className="button secondary" onClick={handleLogout}>
          Sair
        </button>
      </section>
    </main>
  );
}

function ResetPasswordPage({ token }: { token: string | null }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setError(null);

    if (token === null || token.length === 0) {
      setError('Link inválido ou expirado.');
      return;
    }

    setSubmitting(true);

    try {
      await confirmPasswordReset(token, password);
      setDone(true);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Não foi possível redefinir a senha.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="page">
      <section className="card">
        <header className="card-header">
          <p className="eyebrow">Agenda</p>
          <h1>Redefinir senha</h1>
          <p className="muted">Defina uma nova senha para acessar o painel.</p>
        </header>

        {done ? (
          <>
            <p className="notice" role="status">
              Senha redefinida. Entre novamente com a nova senha.
            </p>
            <button
              type="button"
              className="button"
              onClick={() => navigate(LOGIN_PATH, { replace: true })}
            >
              Ir para o login
            </button>
          </>
        ) : (
          <form className="form" onSubmit={handleSubmit} noValidate>
            <label className="field">
              <span>Nova senha</span>
              <input
                type="password"
                name="password"
                autoComplete="new-password"
                required
                minLength={PASSWORD_MIN_LENGTH}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
              <small className="hint">
                Mínimo de {PASSWORD_MIN_LENGTH} caracteres.
              </small>
            </label>

            {error !== null && (
              <p className="alert" role="alert">
                {error}
              </p>
            )}

            <button type="submit" className="button" disabled={submitting}>
              {submitting ? 'Salvando...' : 'Salvar nova senha'}
            </button>

            <button
              type="button"
              className="link"
              onClick={() => navigate(LOGIN_PATH, { replace: true })}
            >
              Voltar para o login
            </button>
          </form>
        )}
      </section>
    </main>
  );
}

export function App() {
  const route = useRoute();

  useEffect(() => {
    if (!KNOWN_PATHS.has(route.pathname)) {
      navigate(LOGIN_PATH, { replace: true });
    }
  }, [route.pathname]);

  if (route.pathname === PANEL_PATH) {
    return <PanelPage />;
  }

  if (route.pathname === RESET_PATH) {
    return <ResetPasswordPage token={route.search.get('token')} />;
  }

  return <LoginPage />;
}
