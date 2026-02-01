// First, so a dark system appearance applies before anything paints.
import '@neuralfeed/ui/theme-boot';
import '@neuralfeed/ui/styles.css';
import './mac.css';
import { StrictMode, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';

/** Renders a window's page, drawn with the Mac platform layer (system font and accent). */
export function mount(page: ReactNode): void {
  const root = document.getElementById('root');
  if (!root) throw new Error('The page has no #root element.');
  document.documentElement.classList.add('platform-mac');
  createRoot(root).render(<StrictMode>{page}</StrictMode>);
}
