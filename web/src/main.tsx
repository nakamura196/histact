import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, RouterProvider } from 'react-router';
import { RootLayout } from './RootLayout';
import { pageRoutes } from './routes';
import './styles.css';
import iconUrl from './icon.svg?url';

// Point the favicon at the bundled icon (hashed URL).
document.querySelector<HTMLLinkElement>('link[rel="icon"]')?.setAttribute('href', iconUrl);

// Japanese has no URL prefix, English is under /en (the same URLs as the earlier Next app).
// `/ja/...` is accepted too and behaves like the unprefixed path.
const router = createBrowserRouter([
  { path: '/en', element: <RootLayout locale="en" />, children: pageRoutes() },
  { path: '/ja', element: <RootLayout locale="ja" />, children: pageRoutes() },
  { path: '/', element: <RootLayout locale="ja" />, children: pageRoutes() },
]);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>
);
