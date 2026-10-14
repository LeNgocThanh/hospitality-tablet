import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import AppWithPwa from './AppWithPwa';

createRoot(document.getElementById('root')!).render(
  <StrictMode><AppWithPwa /></StrictMode>
);
