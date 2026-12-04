export type Theme = {
  primaryColor: string;
  backgroundColor: string;
  textColor: string;
};

export const defaultTheme: Theme = {
  primaryColor: '#1f6f5c',
  backgroundColor: '#f4f6f5',
  textColor: '#1b1f1d'
};

export function applyTheme(theme: Theme, root: HTMLElement = document.documentElement): void {
  root.style.setProperty('--color-primary', theme.primaryColor);
  root.style.setProperty('--color-background', theme.backgroundColor);
  root.style.setProperty('--color-text', theme.textColor);
}
