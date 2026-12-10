import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './index.css';
import './responsive.css';
import './summaryCards.css';
import './avatars.css';
import './donorDashboard.css';
import './donationHistory.css';
import './donationAppeals.css';

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
