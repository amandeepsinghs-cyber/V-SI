import React from 'react';
import ReactDOM from 'react-dom/client';
import '@fontsource-variable/plus-jakarta-sans';
import '@fontsource/jetbrains-mono';
import './design-system/tokens.css';
import './design-system/base.css';
import { App } from './app/App';
import { V2App } from './v2/V2App';
import './design-system/components.css';
import './design-system/screens.css';
import './shell/shell.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {new URLSearchParams(window.location.search).has('v1') ? <App /> : <V2App />}
  </React.StrictMode>,
);
