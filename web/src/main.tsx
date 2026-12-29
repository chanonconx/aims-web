import { getLang, loadLang, setLang, tr, type Lang } from './i18n.ts';
import { errorText } from './fields.ts';
import '@fontsource/ibm-plex-sans-thai/400.css';
import '@fontsource/ibm-plex-sans-thai/600.css';
import './styles.css';
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { api, type User } from './api.ts';
import { Icon } from './icons.tsx';
import { ChatPanel } from './ChatPanel.tsx';
import { HistoryPage } from './HistoryPage.tsx';
import { LinePage } from './LinePage.tsx';
import { PipingPage } from './PipingPage.tsx';

function useHash() {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const update = () => setHash(location.hash);
    window.addEventListener('hashchange', update);
    return () => window.removeEventListener('hashchange', update);
  }, []);
  return hash.replace(/^#/, '') || '/';
}

/** Switches the language. Shows the language it switches to, in that language. */
function LangButton({ onChange }: { onChange: (lang: Lang) => void }) {
  const next = getLang() === 'en' ? 'th' : 'en';
  return (
    <button type="button" className="lang" lang={next} aria-label={next === 'th' ? 'เปลี่ยนเป็นภาษาไทย' : 'Switch to English'} onClick={() => onChange(setLang(next))}>
      <b aria-hidden>{next === 'th' ? 'TH' : 'EN'}</b><span>{next === 'th' ? 'ภาษาไทย' : 'English'}</span>
    </button>
  );
}

function SignIn({ onSignIn, onLang }: { onSignIn: (u: User) => void; onLang: (lang: Lang) => void }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <main className="sign-in">
      <svg className="sign-in-art" viewBox="-200 -200 400 400" aria-hidden><circle r="150" /><path d="M0 -150A150 150 0 0 1 150 0" /><circle className="req" r="143" /></svg>
      <form onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        try { onSignIn(await api<User>('POST', '/login', Object.fromEntries(new FormData(e.currentTarget)))); }
        catch (err) { setError((err as Error).message); setBusy(false); }
      }}>
        <LangButton onChange={onLang} />
        <h1>AIMS Web</h1>
        <p className="muted">{tr('Sign in to view piping inspection data.')}</p>
        <label><span>{tr('Username')}</span><input name="username" autoComplete="username" required autoFocus /></label>
        <label><span>{tr('Password')}</span><input name="password" type="password" autoComplete="current-password" required /></label>
        {error && <p className="error" role="alert">{errorText(error)}</p>}
        <button className="primary" disabled={busy}>{tr('Sign in')}</button>
      </form>
    </main>
  );
}

function App() {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  // Every text is looked up while rendering, so changing this state redraws the whole app in the new language.
  const [, onLang] = useState(getLang);
  const [version, setVersion] = useState(0);
  const [chatOpen, setChatOpen] = useState(false);
  const path = useHash();
  useEffect(() => {
    api<User>('GET', '/me').then(setUser, () => setUser(null));
    const out = () => setUser(null);
    window.addEventListener('signed-out', out);
    return () => window.removeEventListener('signed-out', out);
  }, []);

  if (user === undefined) return null;
  if (!user) return <SignIn onSignIn={setUser} onLang={onLang} />;

  const page = { version, canEdit: user.role === 'editor', onChange: () => setVersion((v) => v + 1) };
  const lineId = /^\/lines\/(\d+)$/.exec(path)?.[1];
  return (
    <div className="app">
      <nav className="sidebar">
        <a className="brand" href="#/"><Icon name="pipe" size={26} /><span>AIMS Web</span></a>
        <a href="#/" aria-current={path !== '/history' ? 'page' : undefined}><Icon name="pipe" /><span>{tr('Piping')}</span></a>
        <a href="#/history" aria-current={path === '/history' ? 'page' : undefined}><Icon name="history" /><span>{tr('History')}</span></a>
        <span className="grow" />
        <span className="who">{user.display_name}<small>{user.role === 'viewer' ? tr('View only') : tr('Can edit')}</small></span>
        <LangButton onChange={onLang} />
        <button onClick={() => api('POST', '/logout').finally(() => setUser(null))}><Icon name="out" /><span>{tr('Sign out')}</span></button>
      </nav>
      <main key={path}>
        {lineId ? <LinePage id={Number(lineId)} {...page} /> : path === '/history' ? <HistoryPage version={version} /> : <PipingPage {...page} />}
      </main>
      {chatOpen
        ? <ChatPanel user={user} onChange={page.onChange} onClose={() => setChatOpen(false)} />
        : <button className="open-chat" onClick={() => setChatOpen(true)}><Icon name="chat" size={22} />{tr('Ask the assistant')}</button>}
    </div>
  );
}

loadLang();
createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
