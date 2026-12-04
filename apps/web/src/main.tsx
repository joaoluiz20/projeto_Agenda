import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { applyTheme, defaultTheme } from './theme';
import './styles.css';

const container = document.getElementById('root');

if (container === null) {
  throw new Error('Elemento raiz não encontrado.');
}

applyTheme(defaultTheme);

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>
);
