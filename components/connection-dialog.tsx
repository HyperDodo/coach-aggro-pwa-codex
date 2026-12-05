'use client';

import { useEffect, useRef, useState } from 'react';
import { Check, Eye, EyeOff, LoaderCircle, Plug, X } from 'lucide-react';
import type { Connection, Provider } from '@/lib/trainer';

export const PROVIDER_NAMES: Record<Provider, string> = {
  openrouter: 'OpenRouter',
  cheapai: 'CheapAI',
  routerhub: 'RouterHub',
  custom: 'Свой провайдер',
};

export type LlmRequest = {
  action: 'test' | 'reply' | 'analysis';
  connection: Connection;
  scenario?: { title: string; role: string; context: string; difficulty: 'easy' | 'medium' | 'hard' };
  messages?: { role: 'assistant' | 'user'; content: string }[];
};

type LlmResponse = {
  ok: true;
  reply?: string;
  analysis?: import('@/lib/trainer').Analysis;
};

export async function callLlm(body: LlmRequest, signal: AbortSignal): Promise<LlmResponse> {
  const response = await fetch('/api/llm', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    cache: 'no-store',
    signal,
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || result?.ok !== true) {
    throw new Error(result?.error || 'Сервис временно недоступен. Попробуйте ещё раз.');
  }
  return result;
}

export function connectionReady(connection: Connection) {
  return Boolean(connection.apiKey.trim() && connection.model.trim() &&
    (connection.provider !== 'custom' || connection.baseURL?.trim()));
}

type Props = {
  initial: Connection;
  onClose: () => void;
  onSave: (connection: Connection) => void;
};

export function ConnectionDialog({ initial, onClose, onSave }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const pendingRequest = useRef<AbortController | null>(null);
  const [values, setValues] = useState(initial);
  const [visible, setVisible] = useState(false);
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null);

  useEffect(() => {
    dialog.current?.showModal();
    return () => pendingRequest.current?.abort();
  }, []);

  function update(patch: Partial<Connection>) {
    pendingRequest.current?.abort();
    pendingRequest.current = null;
    setLoading(false);
    setFeedback(null);
    setValues(current => ({ ...current, ...patch }));
  }

  async function testConnection() {
    if (pendingRequest.current) return;
    if (!connectionReady(values)) {
      setFeedback({ ok: false, message: 'Заполните API-ключ, ID модели и Base URL, если он нужен.' });
      return;
    }
    const request = new AbortController();
    pendingRequest.current = request;
    setFeedback(null);
    setLoading(true);
    try {
      await callLlm({ action: 'test', connection: values }, request.signal);
      if (!request.signal.aborted) setFeedback({ ok: true, message: 'Подключение работает.' });
    } catch (error) {
      if (!request.signal.aborted) {
        setFeedback({ ok: false, message: error instanceof Error ? error.message : 'Не удалось подключиться.' });
      }
    } finally {
      if (pendingRequest.current === request) {
        pendingRequest.current = null;
        setLoading(false);
      }
    }
  }

  return (
    <dialog
      ref={dialog}
      className="connection-dialog"
      aria-labelledby="connection-title"
      onCancel={event => { event.preventDefault(); onClose(); }}
      onClick={event => { if (event.target === event.currentTarget) onClose(); }}
    >
      <div className="dialog-inner" data-testid="connection-dialog">
        <div className="dialog-heading">
          <span className="surface-icon"><Plug size={21} /></span>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Закрыть настройки"><X size={21} /></button>
        </div>
        <h2 id="connection-title">Подключение модели</h2>
        <p>Ключ хранится в памяти этой вкладки и передаётся выбранному провайдеру для запроса.</p>
        <form className="connection-form" onSubmit={event => { event.preventDefault(); onSave(values); }}>
          <label htmlFor="provider">Провайдер</label>
          <select id="provider" value={values.provider} onChange={event => {
            update({ provider: event.target.value as Provider, apiKey: '', model: '', baseURL: '' });
          }}>
            {Object.entries(PROVIDER_NAMES).map(([id, name]) => <option value={id} key={id}>{name}</option>)}
          </select>
          {values.provider === 'custom' && (
            <div className="field-group">
              <label htmlFor="base-url">Base URL</label>
              <input id="base-url" type="url" placeholder="https://provider.example/v1" value={values.baseURL ?? ''}
                onChange={event => update({ baseURL: event.target.value })} autoComplete="off" />
              <small>Адрес должен быть разрешён владельцем сервера.</small>
            </div>
          )}
          <label htmlFor="api-key">API-ключ</label>
          <div className="password-field">
            <input id="api-key" type={visible ? 'text' : 'password'} placeholder="Введите ключ" value={values.apiKey}
              onChange={event => update({ apiKey: event.target.value })} autoComplete="off" spellCheck={false} />
            <button type="button" className="icon-button" onClick={() => setVisible(value => !value)}
              aria-label={visible ? 'Скрыть ключ' : 'Показать ключ'}>{visible ? <EyeOff size={19} /> : <Eye size={19} />}</button>
          </div>
          <label htmlFor="model-id">ID модели</label>
          <input id="model-id" value={values.model} placeholder="Введите ID модели"
            onChange={event => update({ model: event.target.value })} autoComplete="off" spellCheck={false} />
          {feedback && <div data-testid="connection-feedback" role="status" className={feedback.ok ? 'success-text' : 'error-text'}>
            {feedback.ok && <Check size={17} />}{feedback.message}
          </div>}
          <div className="dialog-actions">
            <button className="button button-secondary" type="button" onClick={testConnection} disabled={loading}>
              {loading ? <LoaderCircle className="spinner" size={17} /> : <Plug size={17} />}
              Проверить подключение
            </button>
            <button className="button button-primary" type="submit">Готово</button>
          </div>
        </form>
      </div>
    </dialog>
  );
}
