import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter';
import RecordingOverlay from './RecordingOverlay';

createRoot(document.getElementById('overlay-root')!).render(
  <StrictMode>
    <RecordingOverlay />
  </StrictMode>
);
