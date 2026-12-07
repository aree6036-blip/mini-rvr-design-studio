import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './ui/theme.css';
import { App } from './App';
import { loadPrefs, preloadViewState } from './state/prefs';

document.documentElement.dataset.theme = 'dark';
void Promise.all([loadPrefs(), preloadViewState()]).finally(() => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
});
