import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.tsx';
import { FleetErrorBoundary } from './components/FleetErrorBoundary.tsx';
import { SafetyLauncher } from './components/SafetyLauncher.tsx';
import './index.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <FleetErrorBoundary><App /></FleetErrorBoundary>
    {/* HSE Safety Centre: separate boundary so it can never take the dashboard down. */}
    <FleetErrorBoundary><SafetyLauncher /></FleetErrorBoundary>
  </React.StrictMode>,
);
