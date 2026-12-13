import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './index.css';
import './responsive.css';
import './summaryCards.css';
import './avatars.css';
import './donorDashboard.css';
import './donationHistory.css';
import { landingAddress, navigationTypeOf } from './lib/startRoute.js';

// Opening BloodLink afresh always starts on the landing page, even when the address bar filled in an old screen such
// as /#login; a refresh or back / forward keeps the screen (lib/startRoute.js). Done here, once, before the first
// render: replaceState changes the address without adding a history step or firing hashchange. Not in App.jsx,
// because a hot update during development re-runs that module and would drop the screen on every save.
const { pathname, search, hash } = window.location;
const startAt = landingAddress({ navigationType: navigationTypeOf(), pathname, search, hash });
if (startAt !== null) window.history.replaceState(window.history.state, '', startAt);

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
