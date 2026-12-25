import { useEffect, useState } from 'react';

/** Changes when the app switches between light and dark. */
export function useDarkClass(): boolean {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'));
  useEffect(() => {
    const read = () => setDark(document.documentElement.classList.contains('dark'));
    const observer = new MutationObserver(read);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    read();
    return () => observer.disconnect();
  }, []);
  return dark;
}
