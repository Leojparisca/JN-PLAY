import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Root } from './components/Root';
import { registerAppServiceWorker } from './infrastructure/pwa/registerSw';
import './styles/tokens.css';
import './styles/base.css';
import './styles/variables.css';
import './styles/design-system.css';
import './styles/global.css';
import './styles/layout.css';

const container = document.getElementById('root');
if (container) {
  createRoot(container).render(
    <StrictMode>
      <Root />
    </StrictMode>,
  );
}

const splash = document.getElementById('jn-splash');
if (splash) {
  requestAnimationFrame(() => {
    window.setTimeout(() => {
      splash.classList.add('is-leaving');
      window.setTimeout(() => splash.remove(), 340);
    }, 180);
  });
}

void registerAppServiceWorker();
