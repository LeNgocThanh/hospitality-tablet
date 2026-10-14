import { useEffect, useState } from 'react';
import App, { InstallBanner, UpdateBanner } from './App';
import { usePwaInstall, usePwaUpdate } from './hooks/usePwa';

export default function AppWithPwa() {
  const [dismissed, setDismissed] = useState(false);
  const [lang, setLang] = useState(() => window.localStorage.getItem('hospitality-tablet.lang') ?? 'vi');
  const { canInstall, install }   = usePwaInstall();
  const { needRefresh, update }   = usePwaUpdate();

  useEffect(() => {
    const onLangChange = (event: Event) => {
      const customEvent = event as CustomEvent<string>;
      if (typeof customEvent.detail === 'string') {
        setLang(customEvent.detail);
      }
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === 'hospitality-tablet.lang' && event.newValue) {
        setLang(event.newValue);
      }
    };

    window.addEventListener('hospitality-tablet-lang-changed', onLangChange as EventListener);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener('hospitality-tablet-lang-changed', onLangChange as EventListener);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  async function handleInstall() {
    await install();
    setDismissed(true);
  }

  return (
    <>
      {needRefresh && <UpdateBanner onUpdate={update} lang={lang as any} />}
      <App />
      {canInstall && !dismissed && (
        <InstallBanner onInstall={handleInstall} onDismiss={() => setDismissed(true)} lang={lang as any} />
      )}
    </>
  );
}
