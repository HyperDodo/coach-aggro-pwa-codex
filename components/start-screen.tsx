import {
  ArrowDown,
  ArrowRight,
  AudioLines,
  BriefcaseBusiness,
  CircleAlert,
  Clock3,
  Files,
  House,
  MessageSquare,
  Pause,
  PenLine,
  Quote,
  Settings2,
  ShieldCheck,
  Zap,
} from 'lucide-react';
import type { FormEvent } from 'react';
import './start-screen.css';
import {
  DIFFICULTIES,
  makeScenario,
  SCENARIOS,
  type Category,
  type Difficulty,
  type Mode,
  type Trigger,
} from '@/lib/trainer';

type StartScreenProps = {
  category: Category;
  scenarioId: string;
  difficulty: Difficulty;
  mode: Mode;
  customContext: string;
  customTrigger: Trigger;
  live: boolean;
  providerName: string;
  onCategory: (category: Category) => void;
  onScenario: (scenarioId: string) => void;
  onDifficulty: (difficulty: Difficulty) => void;
  onMode: (mode: Mode) => void;
  onCustomContext: (context: string) => void;
  onCustomTrigger: (trigger: Trigger) => void;
  onLive: (live: boolean) => void;
  onStart: () => void;
  onSettings: () => void;
  startError?: string;
};

const categoryOptions = [
  { id: 'work', label: 'Рабочие', icon: BriefcaseBusiness },
  { id: 'personal', label: 'Личные', icon: House },
] as const;

const difficultyOptions = ['easy', 'medium', 'hard'] as const;

const modeOptions = [
  { id: 'training', label: 'Тренировка', description: 'Пауза и первый импульс', icon: Pause },
  { id: 'check', label: 'Проверка', description: 'Обычный чат и разбор в конце', icon: Zap },
] as const;

const triggerOptions = {
  result: { label: 'Не тот результат', icon: Files },
  deadline: { label: 'Срыв срока', icon: Clock3 },
  dismissal: { label: 'Обесценивание просьбы', icon: MessageSquare },
} satisfies Record<Trigger, { label: string; icon: typeof Files }>;

const recommended = makeScenario('separate-files', 'medium');

export function StartScreen({
  category,
  scenarioId,
  difficulty,
  mode,
  customContext,
  customTrigger,
  live,
  providerName,
  onCategory,
  onScenario,
  onDifficulty,
  onMode,
  onCustomContext,
  onCustomTrigger,
  onLive,
  onStart,
  onSettings,
  startError,
}: StartScreenProps) {
  const visibleScenarios = SCENARIOS.filter((scenario) => scenario.category === category);
  const dataRecipient = providerName === 'Свой провайдер' ? 'провайдер по указанному Base URL' : providerName;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onStart();
  }

  return (
    <>
      <section className="start-hero" aria-labelledby="start-title">
        <div className="start-hero-copy">
          <p className="start-hero-kicker">
            <AudioLines size={17} aria-hidden="true" />
            Тренажёр диалогов
          </p>
          <h1 className="start-hero-title" id="start-title">
            Сначала пауза.<br />
            <span>Потом — ответ.</span>
          </h1>
          <p className="start-hero-description">
            Потренируйтесь отвечать на раздражающие реплики. Заметьте первый импульс и выберите, что хотите сказать.
          </p>
          <a className="start-hero-link" href="#round-settings">
            К настройкам раунда <ArrowDown size={16} aria-hidden="true" />
          </a>
        </div>

        <article className="hero-scenario" aria-labelledby="example-title">
          <div className="hero-scenario-checker" aria-hidden="true" />
          <header className="hero-scenario-header">
            <span className="hero-scenario-icon"><Files size={24} aria-hidden="true" /></span>
            <div className="hero-scenario-meta">
              <p className="hero-scenario-eyebrow">Пример ситуации</p>
              <h2 className="hero-scenario-title" id="example-title">{recommended.title}</h2>
            </div>
          </header>
          <p className="hero-scenario-context">{recommended.context}</p>
          <blockquote className="hero-scenario-quote">
            <Quote className="hero-scenario-quote-icon" size={21} aria-hidden="true" />
            <p className="hero-scenario-quote-text">{recommended.opening}</p>
          </blockquote>
          <footer className="hero-scenario-footer">
            <span>{recommended.role}</span>
            <span className="hero-scenario-timer"><Pause size={15} aria-hidden="true" /> 10 секунд на паузу</span>
          </footer>
        </article>
      </section>

      <form className="setup-card" id="round-settings" aria-labelledby="settings-title" onSubmit={submit}>
        <header className="setup-heading">
          <div>
            <h2 id="settings-title">Настройте раунд</h2>
            <p>Выберите готовую ситуацию или опишите свой случай.</p>
          </div>
        </header>

        <div className="setup-grid">
          <div className="setup-section">
            <h3 className="setup-label" id="situation-label">Ситуация</h3>
            <div className="setup-segmented" role="group" aria-label="Тип ситуации">
              {categoryOptions.map(({ id, label, icon: Icon }) => (
                <button className="setup-segment" type="button" key={id} aria-pressed={category === id} onClick={() => onCategory(id)}>
                  <Icon size={16} aria-hidden="true" /> {label}
                </button>
              ))}
            </div>
            <div className="setup-scenarios" role="group" aria-labelledby="situation-label">
              {visibleScenarios.map((scenario) => {
                const Icon = triggerOptions[scenario.trigger].icon;
                return (
                  <button
                    className="setup-scenario"
                    type="button"
                    key={scenario.id}
                    aria-label={scenario.title}
                    aria-pressed={scenarioId === scenario.id}
                    onClick={() => onScenario(scenario.id)}
                  >
                    <span className="setup-scenario-icon"><Icon size={18} aria-hidden="true" /></span>
                    <span className="setup-scenario-copy">{scenario.title}</span>
                    <span className="setup-choice-indicator" aria-hidden="true" />
                  </button>
                );
              })}
              <button className="setup-scenario" type="button" aria-pressed={scenarioId === 'custom'} onClick={() => onScenario('custom')}>
                <span className="setup-scenario-icon"><PenLine size={17} aria-hidden="true" /></span>
                <span className="setup-scenario-copy">Свой случай</span>
                <span className="setup-choice-indicator" aria-hidden="true" />
              </button>
            </div>
            {scenarioId === 'custom' && (
              <div className="setup-custom">
                <label className="setup-custom-trigger">
                  <span className="setup-label">Что вас задело?</span>
                  <select value={customTrigger} onChange={(event) => onCustomTrigger(event.target.value as Trigger)}>
                    <option value="result">{triggerOptions.result.label}</option>
                    <option value="deadline">{triggerOptions.deadline.label}</option>
                    <option value="dismissal">{triggerOptions.dismissal.label}</option>
                  </select>
                </label>
                <label className="setup-custom-description">
                  <span className="setup-label">Опишите свой случай</span>
                  <textarea
                    placeholder="Кто ваш собеседник? Что произошло? Достаточно двух-трёх предложений."
                    value={customContext}
                    onChange={(event) => onCustomContext(event.target.value)}
                    rows={4}
                    maxLength={1200}
                    required
                  />
                </label>
              </div>
            )}
          </div>

          <div className="setup-section">
            <h3 className="setup-label" id="difficulty-label">Сложность</h3>
            <div className="setup-segmented" role="group" aria-labelledby="difficulty-label">
              {difficultyOptions.map((option) => (
                <button className="setup-segment" type="button" key={option} aria-pressed={difficulty === option} onClick={() => onDifficulty(option)}>
                  {DIFFICULTIES[option]}
                </button>
              ))}
            </div>

            <h3 className="setup-label" id="mode-label">Режим</h3>
            <div className="setup-mode-options" role="group" aria-labelledby="mode-label">
              {modeOptions.map(({ id, label, description, icon: Icon }) => (
                <button className="setup-mode" type="button" key={id} aria-label={label} aria-pressed={mode === id} onClick={() => onMode(id)}>
                  <span className="setup-scenario-icon"><Icon size={18} aria-hidden="true" /></span>
                  <span className="setup-mode-copy"><strong>{label}</strong><small>{description}</small></span>
                  <span className="setup-choice-indicator" aria-hidden="true" />
                </button>
              ))}
            </div>

            <div className="setup-engine">
              <h3 className="setup-label" id="engine-label">Собеседник</h3>
              <div className="setup-segmented" role="group" aria-labelledby="engine-label">
                <button className="setup-segment" type="button" aria-pressed={!live} onClick={() => onLive(false)}>Демо</button>
                <button className="setup-segment" type="button" aria-pressed={live} onClick={() => onLive(true)}>С моделью</button>
              </div>
              {live && (
                <button className="setup-settings-link" type="button" onClick={onSettings}>
                  <Settings2 size={16} aria-hidden="true" /> Настройки подключения
                </button>
              )}
            </div>
          </div>
        </div>

        {startError && (
          <p className="start-error" role="alert"><CircleAlert size={18} aria-hidden="true" /> {startError}</p>
        )}
        <footer className="setup-footer">
          <p className="setup-disclosure" aria-live="polite">
            <ShieldCheck size={18} aria-hidden="true" />
            <span>
              {live
                ? <>Описание случая и отправленные реплики получит {dataRecipient}. Первый импульс остаётся в этой вкладке.</>
                : 'Демо использует подготовленные реплики. Данные остаются в этой вкладке.'}
            </span>
          </p>
          <button className="setup-start" type="submit">Начать раунд <ArrowRight size={20} aria-hidden="true" /></button>
        </footer>
      </form>
    </>
  );
}
