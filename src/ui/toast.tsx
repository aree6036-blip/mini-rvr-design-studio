import { useEffect, useState } from 'react';

export type ToastTone = 'info' | 'ok' | 'warn' | 'danger';
interface ToastItem {
  id: number;
  text: string;
  tone: ToastTone;
}

let push: ((t: ToastItem) => void) | null = null;
let seq = 0;

/** Show a non-blocking notification. */
export function toast(text: string, tone: ToastTone = 'info') {
  push?.({ id: ++seq, text, tone });
}

export function ToastHost() {
  const [items, setItems] = useState<ToastItem[]>([]);
  useEffect(() => {
    push = (t) => {
      setItems((xs) => [...xs.slice(-4), t]);
      setTimeout(() => setItems((xs) => xs.filter((x) => x.id !== t.id)), t.tone === 'danger' ? 9000 : 4000);
    };
    return () => {
      push = null;
    };
  }, []);
  return (
    <div className="toasts" role="status" aria-live="polite">
      {items.map((t) => (
        <div key={t.id} className={`toast ${t.tone}`}>
          {t.text}
        </div>
      ))}
    </div>
  );
}

/** Run an async action and report errors as toasts. */
export async function attempt<T>(fn: () => Promise<T>, success?: string): Promise<T | undefined> {
  try {
    const r = await fn();
    if (success) toast(success, 'ok');
    return r;
  } catch (e) {
    toast((e as Error).message ?? String(e), 'danger');
    return undefined;
  }
}
