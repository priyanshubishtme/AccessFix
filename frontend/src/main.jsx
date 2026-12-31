import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import { applyTheme, readTheme } from './lib/theme.js';
import { migrateHistory, onHistoryStorage } from './lib/historyStore.js';
import './index.css';

migrateHistory();
window.addEventListener('storage', onHistoryStorage);
applyTheme(readTheme());

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
