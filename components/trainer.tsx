'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowDownRight, ArrowLeft, ArrowRight, Check, CircleAlert, Clock3, Flag, FlaskConical, LoaderCircle, MessageCircle, Pause, Send, Settings2, Square, Timer, Zap } from 'lucide-react';
import { callLlm, ConnectionDialog, connectionReady, PROVIDER_NAMES } from '@/components/connection-dialog';
import { StartScreen } from '@/components/start-screen';
import {
  DEMO_REVIEW_QUESTIONS, DIFFICULTIES, SCENARIOS, demoReply, makeAlternateScenario, makeScenario,
  type Analysis, type Category, type Connection, type Difficulty, type Message, type Mode, type Scenario, type Trigger,
} from '@/lib/trainer';

type Turn = {
  reply: string;
  impulse: string | null;
  milliseconds: number;
  paused: boolean;
};

type Round = {
  id: number;
  scenario: Scenario;
  mode: Mode;
  connection: Connection | null;
  messages: Message[];
  turns: Turn[];
};

type Pending = { controller: AbortController; turn?: Turn };
type Review = { round: Round; analysis?: Analysis; error?: string; loading?: boolean };
const PAUSE_DURATION = 10_000;
const DEFAULT_CONNECTION: Connection = { provider: 'openrouter', apiKey: '', model: '' };

function scenarioData({ title, role, context, difficulty }: Scenario) {
  return { title, role, context, difficulty };
}

function durationLabel(milliseconds: number) {
  const seconds = Math.round(milliseconds / 1000);
  return seconds < 60 ? `${seconds} с` : `${Math.floor(seconds / 60)} мин ${seconds % 60} с`;
}

function sameDestination(first: Connection, second: Connection) {
  return first.provider === second.provider && (first.provider !== 'custom' ||
    first.baseURL?.trim().replace(/\/+$/, '') === second.baseURL?.trim().replace(/\/+$/, ''));
}

export function Trainer() {
  const [category, setCategory] = useState<Category>('work');
  const [scenarioId, setScenarioId] = useState(SCENARIOS[0].id);
  const [difficulty, setDifficulty] = useState<Difficulty>('medium');
  const [mode, setMode] = useState<Mode>('training');
  const [customContext, setCustomContext] = useState('');
  const [customTrigger, setCustomTrigger] = useState<Trigger>('result');
  const [live, setLive] = useState(false);
  const [connection, setConnection] = useState<Connection>(DEFAULT_CONNECTION);
  const [settings, setSettings] = useState(false);
  const [startError, setStartError] = useState('');
  const [round, setRound] = useState<Round | null>(null);
  const [review, setReview] = useState<Review | null>(null);
  const [draft, setDraft] = useState('');
  const [impulse, setImpulse] = useState<string | null>(null);
  const [pauseUntil, setPauseUntil] = useState<number | null>(null);
  const [remaining, setRemaining] = useState(10);
  const [loading, setLoading] = useState(false);
  const [replyError, setReplyError] = useState('');
  const [intensity, setIntensity] = useState<number | null>(null);
  const roundCounter = useRef(0);
  const request = useRef<Pending | null>(null);
  const shownAt = useRef(0);
  const didPause = useRef(false);
  const messageEnd = useRef<HTMLDivElement>(null);
  const roundHeading = useRef<HTMLHeadingElement>(null);
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  const shouldFocusMain = useRef(false);

  useEffect(() => {
    if (!pauseUntil) return;
    const timer = window.setInterval(() => {
      const seconds = Math.ceil((pauseUntil - performance.now()) / 1000);
      if (seconds <= 0) setPauseUntil(null);
      setRemaining(Math.max(0, seconds));
    }, 100);
    return () => window.clearInterval(timer);
  }, [pauseUntil]);

  useEffect(() => {
    if (round?.messages.at(-1)?.role === 'assistant') shownAt.current = performance.now();
  }, [round?.messages]);

  useEffect(() => {
    if (round && !review && shouldFocusMain.current) {
      shouldFocusMain.current = false;
      window.scrollTo(0, 0);
      roundHeading.current?.focus({ preventScroll: true });
    } else if (round && !review && round.messages.length > 1) {
      messageEnd.current?.scrollIntoView({ block: 'nearest' });
    }
  }, [round, review]);

  useEffect(() => {
    if (review?.round.id) {
      window.scrollTo(0, 0);
      reviewHeading.current?.focus({ preventScroll: true });
    }
  }, [review?.round.id]);

  useEffect(() => () => request.current?.controller.abort(), []);

  function cancelRequest() {
    const previous = request.current;
    request.current = null;
    previous?.controller.abort();
    setLoading(false);
    return previous;
  }

  function clearComposer() {
    setDraft('');
    setImpulse(null);
    setPauseUntil(null);
    setReplyError('');
    didPause.current = false;
  }

  async function loadOpening(current: Round) {
    if (!current.connection || request.current) return;
    const controller = new AbortController();
    const pending = { controller };
    request.current = pending;
    setLoading(true);
    setReplyError('');
    try {
      const result = await callLlm({ action: 'reply', connection: current.connection,
        scenario: scenarioData(current.scenario), messages: [] }, controller.signal);
      if (request.current !== pending) return;
      if (!result.reply) throw new Error('Собеседник не прислал реплику.');
      setRound({ ...current, messages: [{ role: 'assistant', content: result.reply }] });
    } catch (error) {
      if (request.current === pending) setReplyError(error instanceof Error ? error.message : 'Не удалось получить реплику.');
    } finally {
      if (request.current === pending) {
        request.current = null;
        setLoading(false);
      }
    }
  }

  function begin(scenario: Scenario, roundMode: Mode, roundConnection: Connection | null) {
    cancelRequest();
    clearComposer();
    setReview(null);
    setIntensity(null);
    shouldFocusMain.current = true;
    const customOpening = scenario.id === 'custom' && Boolean(roundConnection);
    const current: Round = {
      id: ++roundCounter.current,
      scenario, mode: roundMode, connection: roundConnection, turns: [],
      messages: customOpening ? [] : [{ role: 'assistant', content: scenario.opening }],
    };
    setRound(current);
    if (customOpening) void loadOpening(current);
  }

  function startRound() {
    setStartError('');
    if (scenarioId === 'custom' && !customContext.trim()) {
      setStartError('Опишите свой случай в двух-трёх предложениях.');
      return;
    }
    if (live && !connectionReady(connection)) {
      setStartError('Добавьте API-ключ и ID модели или выберите демо.');
      setSettings(true);
      return;
    }
    begin(makeScenario(scenarioId, difficulty, customContext, category, customTrigger), mode, live ? connection : null);
  }

  async function analyze(current: Round) {
    if (!current.connection || !current.turns.length || request.current) return;
    const controller = new AbortController();
    const pending = { controller };
    request.current = pending;
    setReview({ round: current, loading: true });
    try {
      const result = await callLlm({ action: 'analysis', connection: current.connection,
        scenario: scenarioData(current.scenario), messages: current.messages }, controller.signal);
      if (request.current !== pending) return;
      if (!result.analysis) throw new Error('Провайдер не прислал разбор.');
      setReview({ round: current, analysis: result.analysis });
    } catch (error) {
      if (request.current === pending) {
        setReview({ round: current, error: error instanceof Error ? error.message : 'Не удалось получить разбор.' });
      }
    } finally {
      if (request.current === pending) request.current = null;
    }
  }

  function finish(current: Round) {
    setPauseUntil(null);
    setReview({ round: current });
    if (current.connection && current.turns.length) void analyze(current);
  }

  function stopRound() {
    if (!round || review) return;
    const inFlight = cancelRequest()?.turn;
    finish(inFlight ? {
      ...round,
      turns: [...round.turns, inFlight],
      messages: [...round.messages, { role: 'user', content: inFlight.reply }],
    } : round);
  }

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const reply = draft.trim();
    if (!round || review || request.current || !round.messages.length || !reply) return;
    const turn: Turn = { reply, impulse, milliseconds: Math.max(0, performance.now() - shownAt.current), paused: didPause.current };
    const current: Round = {
      ...round, turns: [...round.turns, turn], messages: [...round.messages, { role: 'user', content: reply }],
    };
    const controller = new AbortController();
    const pending = { controller, turn };
    request.current = pending;
    setLoading(true);
    setReplyError('');
    setPauseUntil(null);
    try {
      const response = round.connection
        ? (await callLlm({ action: 'reply', connection: round.connection,
          scenario: scenarioData(round.scenario), messages: current.messages }, controller.signal)).reply
        : demoReply(round.scenario, current.messages);
      if (request.current !== pending) return;
      if (!response) throw new Error('Собеседник не прислал реплику.');
      current.messages.push({ role: 'assistant', content: response });
      request.current = null;
      setLoading(false);
      clearComposer();
      setRound(current);
    } catch (error) {
      if (request.current === pending) {
        setReplyError(error instanceof Error ? error.message : 'Не удалось отправить ответ.');
      }
    } finally {
      if (request.current === pending) {
        request.current = null;
        setLoading(false);
      }
    }
  }

  function goToStart() {
    cancelRequest();
    clearComposer();
    setRound(null);
    setReview(null);
    setStartError('');
    window.scrollTo(0, 0);
  }

  function togglePause() {
    if (pauseUntil) {
      setPauseUntil(null);
    } else {
      didPause.current = true;
      setRemaining(10);
      setPauseUntil(performance.now() + PAUSE_DURATION);
    }
  }

  const providerName = PROVIDER_NAMES[connection.provider];
  const isTraining = round?.mode === 'training';
  const maxTurns = isTraining ? 3 : 2;
  const completed = Boolean(round && round.turns.length >= maxTurns);
  const turnNumber = Math.min((round?.turns.length ?? 0) + 1, maxTurns);
  const brand = <><span className="brand-mark"><Pause size={21} strokeWidth={3} /></span><span>пауза<span className="brand-dot">.</span></span></>;

  return (
    <>
      <header className="site-header">
        <div className="header-content">
          {review ? <button type="button" className="wordmark" onClick={goToStart} aria-label="Пауза, главный экран">{brand}</button>
            : <span className="wordmark">{brand}</span>}
          {round && !review ? (
            <span className="header-context">{isTraining ? 'Тренировка' : 'Проверка'}</span>
          ) : (
            <button type="button" className="button button-secondary settings-button" onClick={() => setSettings(true)}>
              <Settings2 size={17} /> Настройки
            </button>
          )}
        </div>
      </header>
      {!round && (
        <main className="site-main start-main" data-testid="start-screen">
          <StartScreen category={category} scenarioId={scenarioId} difficulty={difficulty} mode={mode}
            customContext={customContext} customTrigger={customTrigger} live={live} providerName={providerName}
            onCategory={value => {
              setCategory(value);
              setScenarioId(SCENARIOS.find(scenario => scenario.category === value)!.id);
              setCustomTrigger(value === 'work' ? 'result' : 'dismissal');
              setStartError('');
            }}
            onScenario={setScenarioId} onDifficulty={setDifficulty} onMode={setMode} onCustomContext={setCustomContext}
            onCustomTrigger={setCustomTrigger} onLive={value => { setLive(value); setStartError(''); }}
            onStart={startRound} onSettings={() => setSettings(true)} startError={startError} />
        </main>
      )}
      {round && !review && (
        <main className="site-main flow-main" data-testid="chat-screen">
          <div className="flow-meta">
            <span className="mode-label">{round.connection ? <MessageCircle size={16} /> : <FlaskConical size={16} />}
              {round.connection ? PROVIDER_NAMES[round.connection.provider] : 'Демо'}</span>
            {!completed && <button type="button" className="button button-secondary stop-button" onClick={stopRound}><Square size={15} /> Остановить</button>}
          </div>
          <section className="chat-card surface" aria-labelledby="chat-title">
            <div className="chat-head">
              <div className="chat-context">
                <p className="eyebrow">{round.scenario.role} <span>·</span> {DIFFICULTIES[round.scenario.difficulty]} сложность</p>
                <h1 id="chat-title" ref={roundHeading} tabIndex={-1}>{round.scenario.title}</h1>
                <p>{round.scenario.context}</p>
              </div>
              <div className="turn-progress" aria-label={`Ход ${turnNumber} из ${maxTurns}`}>
                <span>Ход {turnNumber} / {maxTurns}</span>
                <div aria-hidden="true">{Array.from({ length: maxTurns }, (_, index) => <i key={index} data-active={index <= round.turns.length} />)}</div>
              </div>
            </div>
            <div className="transcript" aria-live="polite" aria-label="Диалог">
              {round.messages.map((message, index) => (
                <div className={`transcript-row ${message.role}`} key={index} data-testid={`${message.role}-message`}>
                  {message.role === 'assistant' && <span className="message-icon"><MessageCircle size={18} /></span>}
                  <div className="transcript-message">
                    <span>{message.role === 'assistant' ? round.scenario.role : 'Вы'}</span>
                    <p>{message.content}</p>
                  </div>
                </div>
              ))}
              {loading && <div className="pending-message" role="status"><LoaderCircle size={17} className="spinner" /> Собеседник отвечает…</div>}
              <div ref={messageEnd} />
            </div>
            {replyError && <p className="chat-error error-text" role="alert"><CircleAlert size={18} /> {replyError}</p>}
            {!round.messages.length && replyError && <div className="opening-retry">
              <button type="button" className="button button-secondary" onClick={() => loadOpening(round)}>Повторить запрос</button>
            </div>}
            {completed ? (
              <div className="composer completed-round">
                <button className="button button-primary" type="button" onClick={() => finish(round)}>К разбору <ArrowRight size={17} /></button>
              </div>
            ) : Boolean(round.messages.length) && (
              <form className="composer" onSubmit={send}>
                <label htmlFor="reply">Ваш ответ</label>
                <textarea id="reply" value={draft} onChange={event => setDraft(event.target.value)} readOnly={loading}
                  maxLength={3000} rows={3} placeholder="Напишите сообщение…" />
                <div className="composer-actions">
                  {isTraining && <div className="composer-tools">
                    <button className={`button button-secondary pause-button${pauseUntil ? ' pausing' : ''}`} type="button"
                      onClick={togglePause} disabled={loading}>
                      <Pause size={17} /> {pauseUntil ? 'Закончить паузу' : 'Пауза'}
                    </button>
                    <button className="button quiet-button" type="button" disabled={!draft.trim() || impulse !== null || loading}
                      onClick={() => setImpulse(draft)}>
                      {impulse !== null ? <Check size={17} /> : <Flag size={17} />}
                      {impulse !== null ? 'Первый импульс сохранён' : 'Сохранить первый импульс'}
                    </button>
                  </div>}
                  <button className="button button-primary send-button" type="submit" disabled={loading || !draft.trim()}>
                    Отправить <Send size={17} />
                  </button>
                </div>
                {pauseUntil && <div className="pause-countdown" role="timer" aria-label={`Осталось ${remaining} секунд`}>
                  <Timer size={17} /> <span>Пауза</span> <strong>{remaining} с</strong>
                </div>}
              </form>
            )}
          </section>
        </main>
      )}
      {review && (
        <main className="site-main flow-main" data-testid="review-screen">
          <button type="button" className="text-button back-button" onClick={goToStart}><ArrowLeft size={17} /> К настройкам раунда</button>
          <section className="review-heading">
            <span className="surface-icon"><ArrowDownRight size={24} /></span>
            <div>
              <p className="eyebrow">{review.round.scenario.title} <span>·</span> {isTraining ? 'Тренировка' : 'Проверка'}</p>
              <h1 tabIndex={-1} ref={reviewHeading}>{review.round.turns.length ? 'Разбор раунда' : 'Раунд завершён'}</h1>
            </div>
          </section>
          {review.round.turns.length ? (
            <div className="review-content">
              {review.loading && <section className="surface review-panel" role="status">
                <p className="status-line"><LoaderCircle size={20} className="spinner" /> Модель разбирает диалог…</p>
              </section>}
              {review.error && <section className="surface review-panel">
                <h2>Разбор пока недоступен</h2>
                <p className="error-text" role="alert"><CircleAlert size={18} /> {review.error}</p>
                <button className="button button-secondary" type="button" onClick={() => {
                  const previous = review.round.connection;
                  const current = previous && connectionReady(connection) && sameDestination(previous, connection)
                    ? { ...review.round, connection } : review.round;
                  void analyze(current);
                }}>Повторить разбор</button>
              </section>}
              {review.analysis && <AnalysisPanel analysis={review.analysis} />}
              {!review.round.connection && <section className="surface review-panel">
                <p className="eyebrow"><FlaskConical size={16} /> Демо</p>
                <h2>Вопросы для саморазбора</h2>
                <ul className="self-review">{DEMO_REVIEW_QUESTIONS.map(question => <li key={question}>{question}</li>)}</ul>
              </section>}
              <TurnsPanel turns={review.round.turns} showPause={Boolean(isTraining)} />
              <details className="surface review-panel transcript-panel">
                <summary>Весь диалог</summary>
                <div className="review-transcript">
                  {review.round.messages.map((message, index) => <div key={index}>
                    <strong>{message.role === 'user' ? 'Вы' : review.round.scenario.role}</strong><p>{message.content}</p>
                  </div>)}
                </div>
              </details>
              <section className="surface review-panel intensity-panel">
                <h2>Насколько хотелось ответить резко?</h2>
                <p>Оценка по желанию.</p>
                <div className="intensity-options" role="group" aria-label="Желание ответить резко, от 0 до 10">
                  {Array.from({ length: 11 }, (_, i) => <button key={i} type="button" aria-pressed={i === intensity}
                    onClick={() => setIntensity(value => value === i ? null : i)}>{i}</button>)}
                </div>
                <div className="scale-labels"><span>Совсем не хотелось</span><span>Очень сильно</span></div>
              </section>
            </div>
          ) : <p className="empty-review">Вы завершили раунд до отправки ответа.</p>}
          <div className="review-actions">
            <button className="button button-primary" type="button" onClick={goToStart}>Новый раунд <ArrowRight size={18} /></button>
            {isTraining && Boolean(review.round.turns.length) && (
              <button className="button button-secondary" type="button" onClick={() => begin(
                makeAlternateScenario(review.round.scenario), 'check', review.round.connection,
              )}><Zap size={17} /> Пройти проверку</button>
            )}
          </div>
        </main>
      )}
      {settings && <ConnectionDialog initial={connection} onClose={() => setSettings(false)} onSave={value => {
        setConnection(value);
        setSettings(false);
        setStartError('');
      }} />}
    </>
  );
}

function AnalysisPanel({ analysis }: { analysis: Analysis }) {
  return (
    <section className="surface review-panel model-review">
      <h2>Что сработало</h2>
      <p>{analysis.whatWorked}</p>
      {analysis.sharpQuote && <div className="tone-quote"><span>Замечание к тону</span><blockquote>«{analysis.sharpQuote}»</blockquote></div>}
      <h3>Почему это важно</h3>
      <p>{analysis.whyItMatters}</p>
      <div className="alternative">
        <h3>Вариант ответа</h3><blockquote>{analysis.alternativeReply}</blockquote>
      </div>
      <h3>Фокус на следующий раз</h3>
      <p>{analysis.nextFocus}</p>
    </section>
  );
}

function TurnsPanel({ turns, showPause }: { turns: Turn[]; showPause: boolean }) {
  return (
    <section className="surface review-panel">
      <h2>Ваши ответы</h2>
      {turns.map((turn, index) => (
        <div className="turn-summary" key={index}>
          <h3>Ход {index + 1}</h3>
          <div className="turn-metrics">
            <span><Clock3 size={15} /> Время до отправки <strong>{durationLabel(turn.milliseconds)}</strong></span>
            {showPause && <span><Pause size={15} /> Пауза <strong>{turn.paused ? 'использована' : 'не использована'}</strong></span>}
          </div>
          <div className={`reply-comparison${turn.impulse === null ? '' : ' has-impulse'}`} data-testid="reply-comparison">
            {turn.impulse !== null && <div><h4>Первый импульс</h4><p>{turn.impulse}</p></div>}
            <div><h4>Отправленный ответ</h4><p>{turn.reply}</p></div>
          </div>
        </div>
      ))}
    </section>
  );
}
