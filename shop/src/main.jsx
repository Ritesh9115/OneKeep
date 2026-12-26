import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import './styles/index.css';

// Start downloading the landing page's code now instead of after the app shell has rendered
if (['/', '/home'].includes(window.location.pathname)) {
  import('./features/home/HomePage').catch(() => {});
}

// Once the first screen has settled, fetch the most visited pages so opening them is instant
window.addEventListener('load', () => {
  if (navigator.connection?.saveData) return;
  const whenIdle = window.requestIdleCallback || ((fn) => setTimeout(fn, 1));
  setTimeout(() => whenIdle(() => {
    Promise.allSettled([
      import('./features/discovery/DiscoveryPage'),
      import('./features/reels/ReelsPage'),
      import('./features/products/ProductDetailPage'),
      import('./features/profile/ProfilePage'),
    ]);
  }), 3000);
});

const rootElement = document.getElementById('root');

if (rootElement) {
  ReactDOM.createRoot(rootElement).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>
  );
}

