import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter';
import '@fontsource/jetbrains-mono/400.css';
import '../tokens.css';
import '../base.css';
import '../panel.css';
import './window.css';
import { Window } from './Window';

const root = document.getElementById('root');
if (root === null) throw new Error('app.html has no #root');
createRoot(root).render(
  <StrictMode>
    <Window />
  </StrictMode>,
);
