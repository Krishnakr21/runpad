import { StrictMode, Suspense, lazy, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { newPadId } from './api.ts';
import { AccountPage } from './pages/account.tsx';
import { FilesPage } from './pages/files.tsx';
import { HomePage } from './pages/home.tsx';
import './styles.css';

// The editor is large, so the other pages don't load it.
const PadPage = lazy(async () => ({ default: (await import('./pages/pad.tsx')).PadPage }));

function choosePage(path: string): [title: string, page: ReactNode] {
  if (path === '/') return ['RunPad: write and run code together', <HomePage />];
  if (path === '/login') return ['Log in · RunPad', <AccountPage mode="login" />];
  if (path === '/signup') return ['Sign up · RunPad', <AccountPage mode="signup" />];
  if (path === '/files') return ['Your files · RunPad', <FilesPage />];
  if (path === '/new') {
    const id = newPadId();
    history.replaceState(null, '', `/p/${id}`);
    return ['RunPad', <PadPage id={id} />];
  }
  const id = /^\/p\/([a-z0-9]{16})$/.exec(path)?.[1];
  if (id) return ['RunPad', <PadPage id={id} />];
  return [
    'Page not found · RunPad',
    <main className="account">
      <h1>Page not found</h1>
      <p>Check the link, or <a href="/">go to the home page</a>.</p>
    </main>,
  ];
}

const [title, page] = choosePage(location.pathname);
document.title = title;
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Suspense>{page}</Suspense>
  </StrictMode>,
);
