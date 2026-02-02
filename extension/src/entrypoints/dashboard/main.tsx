// First, so a dark choice is applied before anything paints.
import '@neuralfeed/ui/theme-boot';
import '@fontsource-variable/inter/wght.css';
import '@fontsource/jetbrains-mono/latin-400.css';
import '@neuralfeed/ui/styles.css';
import '@neuralfeed/ui/dashboard.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { openDatabase } from '../../storage/db';
import { indexedDbSource } from '../../dashboard/source';
import { App } from './App';

const root = document.getElementById('root');
if (!root) throw new Error('The page has no #root element.');
createRoot(root).render(
  <StrictMode>
    <App source={indexedDbSource(openDatabase())} />
  </StrictMode>,
);
