import '@fontsource-variable/inter';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/base.css';
import { PulsePreview } from './PulsePreview';

createRoot(document.getElementById('variants-root')!).render(
  <StrictMode>
    <PulsePreview />
  </StrictMode>,
);
