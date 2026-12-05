export type Difficulty = "easy" | "medium" | "hard";
export type Mode = "training" | "check";
export type Category = "work" | "personal";
export type Trigger = "result" | "deadline" | "dismissal";
export type Provider = "openrouter" | "cheapai" | "routerhub" | "custom";

export type Connection = {
  provider: Provider;
  apiKey: string;
  model: string;
  baseURL?: string;
};

export type Message = {
  role: "assistant" | "user";
  content: string;
};

export type Analysis = {
  whatWorked: string;
  sharpQuote: string | null;
  whyItMatters: string;
  alternativeReply: string;
  nextFocus: string;
};

type ScenarioDetails = {
  id: string;
  title: string;
  role: string;
  context: string;
  trigger: Trigger;
  category: Category;
};

export type Scenario = ScenarioDetails & {
  difficulty: Difficulty;
  opening: string;
};

type ScenarioTemplate = ScenarioDetails & {
  openings: Record<Difficulty, string>;
  explanation: string;
  repair: string;
};

export const DIFFICULTIES: Record<Difficulty, string> = {
  easy: "Лёгкая",
  medium: "Средняя",
  hard: "Высокая",
};

const templates: readonly ScenarioTemplate[] = [
  {
    id: "separate-files",
    title: "Не тот результат",
    role: "Коллега",
    context: "Вы договорились об отдельных файлах. Коллега прислал общий коллаж.",
    trigger: "result",
    category: "work",
    openings: {
      easy: "Я собрал всё на одной картинке. Думал, так удобнее смотреть.",
      medium: "Там же всё видно. Зачем тебе отдельно?",
      hard: "В коллаже есть все картинки. Если нужны отдельные файлы, можно же их вырезать.",
    },
    explanation: "Собрал в коллаж, чтобы не отправлять несколько вложений.",
    repair: "Могу отправить исходники отдельными файлами.",
  },
  {
    id: "report-format",
    title: "Отчёт не по шаблону",
    role: "Коллега",
    context: "Вы попросили заполнить таблицу по шаблону. Коллега прислал отчёт в письме без таблицы.",
    trigger: "result",
    category: "work",
    openings: {
      easy: "Я подумал, что в письме будет быстрее прочитать. Таблица всё-таки нужна?",
      medium: "Я опять отправил цифры в письме. Шаблон отнимает больше времени, а данные те же.",
      hard: "Цифры есть в письме. Раз шаблон нужен тебе, может, ты сам перенесёшь?",
    },
    explanation: "Мне было быстрее вставить данные в письмо, чем искать последний шаблон.",
    repair: "Могу перенести данные в таблицу и прислать отчёт заново.",
  },
  {
    id: "missed-deadline",
    title: "Срыв срока",
    role: "Коллега",
    context: "Коллега обещал прислать расчёты к обеду и не предупредил о задержке. Срок прошёл.",
    trigger: "deadline",
    category: "work",
    openings: {
      easy: "Я перепутал сроки и думал, что расчёты нужны завтра. Сколько ещё есть времени?",
      medium: "Я снова не успел. Застрял на других задачах и думал, что быстро наверстаю.",
      hard: "Я не успел. Ты бы напомнил.",
    },
    explanation: "Я заканчиваю сверку и думал, что успею прислать всё одним сообщением.",
    repair: "Могу сейчас прислать готовую часть и указать срок для оставшихся расчётов.",
  },
  {
    id: "late-signoff",
    title: "Задержка согласования",
    role: "Коллега",
    context: "Коллега обещал утром согласовать макет. Печать уже пора запускать, а ответа всё ещё нет.",
    trigger: "deadline",
    category: "work",
    openings: {
      easy: "Я увидел макет только сейчас. У вас ещё есть время на согласование?",
      medium: "Согласование снова задержалось. У меня было несколько встреч подряд.",
      hard: "Утро только закончилось. Если сроки печати настолько жёсткие, стоило поставить звонок.",
    },
    explanation: "Я отложил проверку макета до конца встреч.",
    repair: "Могу сейчас открыть макет и сообщить, когда закончу проверку.",
  },
  {
    id: "plans-ahead",
    title: "Обесценивание просьбы",
    role: "Друг",
    context: "Вы предложили заранее договориться о планах на выходные, чтобы оставить для них время.",
    trigger: "dismissal",
    category: "personal",
    openings: {
      easy: "Я думал, мы решим всё ближе к выходным. Тебе уже нужно знать время?",
      medium: "Я помню, ты уже просил решить заранее. Но мне тогда тоже было проще выбрать в последний день.",
      hard: "Да ладно, ты опять всё усложняешь.",
    },
    explanation: "Я ещё не знаю, во сколько освобожусь, поэтому откладываю решение.",
    repair: "Можем выбрать время сегодня, а место решить ближе к выходным.",
  },
  {
    id: "call-before-visit",
    title: "Визит без предупреждения",
    role: "Родственник",
    context: "Вы попросили предупреждать перед визитом. Родственник приехал без звонка, когда вы были заняты.",
    trigger: "dismissal",
    category: "personal",
    openings: {
      easy: "Я был рядом и решил зайти. Не знал, что у тебя сейчас дела.",
      medium: "Я помню про звонок. Просто опять подумал, что заглянуть на пару минут можно и без него.",
      hard: "Мы же свои. Обязательно каждый раз созваниваться из-за короткого визита?",
    },
    explanation: "Я уже был рядом и решил, что можно зайти ненадолго.",
    repair: "В следующий раз напишу заранее и дождусь ответа.",
  },
];

export const SCENARIOS: readonly ScenarioDetails[] = templates.map(
  ({ id, title, role, context, trigger, category }) => ({ id, title, role, context, trigger, category }),
);

const customOpenings: Record<Trigger, Record<Difficulty, string>> = {
  result: {
    easy: "Кажется, я понял договорённость иначе. Что нужно изменить?",
    medium: "Да, опять вышло по-другому. Мне казалось, что так всё равно сойдёт.",
    hard: "Я не вижу, зачем всё переделывать. В чём конкретно проблема?",
  },
  deadline: {
    easy: "Я думал, что у меня ещё есть время. Когда это нужно?",
    medium: "Я снова задержался. Хотел успеть и потому не написал заранее.",
    hard: "Не получилось уложиться. Можно было ещё раз уточнить, что срок жёсткий.",
  },
  dismissal: {
    easy: "Я думал, это просто предложение. Тебе важно договориться сейчас?",
    medium: "Я помню, что ты уже об этом говорил. Мне всё ещё кажется, что можно решить потом.",
    hard: "Зачем возвращаться к этому прямо сейчас? По-моему, можно было не делать из этого проблему.",
  },
};

function guessTrigger(context: string, category: Category): Trigger {
  if (/срок|задерж|опозд|не успел|не предупредил/iu.test(context)) return "deadline";
  if (/обесцен|отмах|перебив|усложня|заранее/iu.test(context)) return "dismissal";
  return category === "work" ? "result" : "dismissal";
}

export function makeScenario(
  id: string,
  difficulty: Difficulty,
  customContext = "",
  category: Category = "work",
  customTrigger?: Trigger,
): Scenario {
  if (id === "custom" && customContext.trim()) {
    const context = customContext.trim();
    const trigger = customTrigger ?? guessTrigger(context, category);
    return {
      id,
      title: "Свой случай",
      role: category === "work" ? "Коллега" : "Собеседник",
      context,
      trigger,
      category,
      difficulty,
      opening: customOpenings[trigger][difficulty],
    };
  }

  const template = templates.find((item) => item.id === id)
    ?? templates.find((item) => item.category === category)
    ?? templates[0];
  return {
    id: template.id,
    title: template.title,
    role: template.role,
    trigger: template.trigger,
    category: template.category,
    difficulty,
    context: difficulty === "medium"
      ? `${template.context} Такое уже случалось.`
      : template.context,
    opening: template.openings[difficulty],
  };
}

export function makeAlternateScenario(current: Scenario): Scenario {
  const candidates = SCENARIOS.filter((item) => item.trigger === current.trigger && item.id !== current.id);
  const next = candidates.find((item) => item.category === current.category) ?? candidates[0];
  return makeScenario(next.id, current.difficulty);
}

export function demoReply(scenario: Scenario, messages: readonly Message[]): string {
  const replies = messages.filter((message) => message.role === "user");
  const latest = replies.at(-1)?.content.toLowerCase() ?? "";
  const template = templates.find((item) => item.id === scenario.id);
  const explanation = template?.explanation ?? "Я понял ситуацию по-другому.";
  const repair = template?.repair ?? "Давай уточним, что я могу сделать сейчас.";
  const previousReply = messages.findLast((message) => message.role === "assistant")?.content;

  if (/закончим|остановимся|продолжать не буду|не буду продолжать|разговор окончен|больше не хочу обсуждать/iu.test(latest)) {
    return "Хорошо. Остановимся здесь.";
  }

  if (/почему|зачем|из-за чего|что помешало|как так/iu.test(latest)) {
    return replies.length === 1 ? explanation : `${explanation} ${repair}`;
  }

  if (/напомни|присылай|пришли|отправь|переделай|исправь|предупред|давай|договоримся|жду|нужно|надо|до \d/iu.test(latest)) {
    if (replies.length === 1 && scenario.difficulty === "hard") {
      return "Я понял, какой результат тебе нужен. Что из этого важно сделать в первую очередь?";
    }
    return previousReply === repair ? "Хорошо, договорились." : repair;
  }

  if (/раздраж|злит|неприятно|недовол|неприемлемо|не соглас|(^|\s)нет([\s,.!?]|$)/iu.test(latest)) {
    if (replies.length === 1 && scenario.difficulty !== "easy") {
      return "Вижу, что тебя это задело. Скажи, что для тебя здесь самое важное.";
    }
    return `Понимаю. ${repair}`;
  }

  if (replies.length > 1 || scenario.difficulty === "easy") {
    return previousReply === repair ? "Договорились, тогда так и поступим." : repair;
  }
  if (scenario.difficulty === "medium") return `${explanation} Что нужно сделать теперь?`;
  return "Мне казалось, так можно. Какой вариант для тебя приемлем?";
}

export const DEMO_REVIEW_QUESTIONS = [
  "Ясно ли из твоих слов, что произошло и с чем ты не согласен?",
  "Есть ли в ответе личный выпад, сарказм или догадка о чужих мотивах?",
  "Если это важно, понятно ли, чего ты хочешь дальше или где проходит твоя граница?",
];
