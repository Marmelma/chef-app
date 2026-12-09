export type GeminiMode = "home" | "store";

export interface GeminiRecipe {
  id: string;
  title: string;
  tag: string;
  timeMinutes: number;
  difficulty: string;
  description: string;
  usedProducts: string[];
  urgentProducts: string[];
  buyList: string[];
  steps: string[];
  tip?: string;
}

export interface GeminiAnalyzeResult {
  detected: string[];
  summary: string;
  recipes: GeminiRecipe[];
}

interface GeminiParsed {
  detected?: unknown;
  summary?: unknown;
  recipes?: unknown;
}

export class GeminiRequestError extends Error {
  status?: number;
  googleStatus?: string;
  isGoogleError: boolean;

  constructor(message: string, options?: { status?: number; googleStatus?: string; isGoogleError?: boolean }) {
    super(message);
    this.name = "GeminiRequestError";
    this.status = options?.status;
    this.googleStatus = options?.googleStatus;
    this.isGoogleError = options?.isGoogleError ?? false;
  }
}

const PROXY_URL = "https://chef-api." + "marisabellfoxy.workers.dev";
const OVERLOAD_RETRY_DELAY_MS = 1500;

function sleep(ms: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, ms));
}

function isGeminiOverloadError(status: number | undefined, message: string) {
  return status === 503 || /high[\s_-]?demand|model is overloaded|service is currently unavailable|error code: 503/i.test(message);
}

const HOME_TAGS = ["Быстро", "Полезно", "Вкусно"];
const STORE_TAGS = ["Самый простой", "Быстрый ужин", "Поинтереснее"];

function norm(value: string) {
  return value.toLowerCase().trim();
}

function isExcludedByBasics(item: string, basics: string[]) {
  const it = norm(item);
  return basics.some((b) => {
    const bl = norm(b);
    return bl.length > 2 && (it.includes(bl) || bl.includes(it));
  });
}

function parseIngredients(text: string): string[] {
  if (!text.trim()) return [];
  const parts = text
    .split(/[,;+\n]/)
    .flatMap((chunk) => chunk.split(/\s+и\s+/i))
    .map((p) =>
      p
        .replace(/^(осталось|есть|у меня|в холодильнике|дома)\s+/i, "")
        .replace(/\.$/, "")
        .trim(),
    )
    .filter((p) => p.length > 1 && p.length < 60);
  return Array.from(new Set(parts)).slice(0, 10);
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((v) => String(v ?? "").trim()).filter(Boolean);
}

function normalizeRecipes(raw: unknown, mode: GeminiMode, basics: string[]): GeminiRecipe[] {
  const tags = mode === "home" ? HOME_TAGS : STORE_TAGS;
  const list = Array.isArray(raw) ? raw.slice(0, 3) : [];

  return list.map((entry, i) => {
    const r = (entry ?? {}) as Partial<GeminiRecipe>;
    const usedProducts = asStringArray(r.usedProducts);
    const urgentRaw = asStringArray(r.urgentProducts);
    const urgentProducts =
      mode === "home"
        ? urgentRaw
            .filter((u) => usedProducts.some((p) => norm(p).includes(norm(u)) || norm(u).includes(norm(p))))
            .slice(0, 2)
        : [];
    const buyList =
      mode === "store"
        ? asStringArray(r.buyList)
            .filter((b) => !isExcludedByBasics(b, basics))
            .slice(0, 5)
        : mode === "home" && i === 2
          ? asStringArray(r.buyList)
              .filter((b) => !isExcludedByBasics(b, basics))
              .slice(0, 2)
          : [];

    const ownProducts =
      mode === "home" && i === 2
        ? usedProducts.filter((product) => !buyList.some((item) => norm(product).includes(norm(item)) || norm(item).includes(norm(product))))
        : usedProducts;
    const visibleUrgentProducts = urgentProducts.filter((u) =>
      ownProducts.some((p) => norm(p).includes(norm(u)) || norm(u).includes(norm(p))),
    );

    return {
      id: typeof r.id === "string" && r.id ? r.id : `r${i + 1}`,
      title: String(r.title || `Блюдо ${i + 1}`).slice(0, 120),
      tag: tags[i] ?? String(r.tag || ""),
      timeMinutes:
        typeof r.timeMinutes === "number" && Number.isFinite(r.timeMinutes) && r.timeMinutes > 0
          ? Math.min(240, Math.round(r.timeMinutes))
          : 25,
      difficulty: String(r.difficulty || "Легко").slice(0, 30),
      description: String(r.description || "").slice(0, 500),
      usedProducts: ownProducts.slice(0, 12),
      urgentProducts: visibleUrgentProducts.length ? visibleUrgentProducts : mode === "home" ? ownProducts.slice(0, 1) : [],
      buyList,
      steps: asStringArray(r.steps).slice(0, 8),
      tip: r.tip ? String(r.tip).slice(0, 400) : undefined,
    };
  });
}

const HOME_EXTRA_RULES: Array<[RegExp, string[]]> = [
  [/творог|сырник|запекан|вареник/, ["Сметана", "Ягоды свежие"]],
  [/паст|спагетти|макарон|лапш/, ["Сыр твёрдый", "Сливки 10%"]],
  [/куриц|индейк|филе/, ["Сливки 10%", "Сыр твёрдый"]],
  [/фарш|котлет|мяс|говя|свинин/, ["Сыр твёрдый", "Помидоры"]],
  [/рыб|лосось|семг|сёмг|форел|треск/, ["Лимон", "Сливки 10%"]],
  [/картоф|пюре/, ["Сыр твёрдый", "Сливки 10%"]],
  [/рис|плов/, ["Сыр твёрдый", "Зелень свежая"]],
  [/яйц|омлет|фриттат|шакшук/, ["Бекон", "Сыр твёрдый"]],
  [/гриб/, ["Сливки 10%", "Сыр твёрдый"]],
  [/авокадо|гуакамоле/, ["Красная рыба", "Хлеб цельнозерновой"]],
];

const HOME_EXTRA_FALLBACK_POOL = ["Сыр твёрдый", "Сливки 10%", "Сметана", "Помидоры черри", "Зелень свежая", "Багет"];

function productAlreadyPresent(label: string, haystack: string, basics: string[]) {
  if (isExcludedByBasics(label, basics)) return true;
  const tokens = label
    .toLowerCase()
    .split(/[\s/-]+/)
    .map((token) => token.replace(/\d+%?/g, "").trim())
    .filter((token) => token.length > 3);
  return tokens.some((token) => haystack.includes(token));
}

function ensureHomeThirdExtras(recipes: GeminiRecipe[], text: string, basics: string[]): GeminiRecipe[] {
  const third = recipes[2];
  if (!third) return recipes;

  third.buyList = third.buyList.slice(0, 2);
  if (third.buyList.length >= 1) return recipes;

  const haystack = `${text} ${third.title} ${third.description} ${third.usedProducts.join(" ")}`.toLowerCase();
  const ruleCandidates = HOME_EXTRA_RULES.find(([re]) => re.test(haystack))?.[1] ?? [];
  const candidates = Array.from(new Set([...ruleCandidates, ...HOME_EXTRA_FALLBACK_POOL]));
  const extras = candidates.filter((item) => !productAlreadyPresent(item, haystack, basics)).slice(0, 2);

  third.buyList = extras.length ? extras : [HOME_EXTRA_FALLBACK_POOL[0]];
  return recipes;
}

function buildPrompt(mode: GeminiMode, text: string, basics: string[]) {
  const isHome = mode === "home";
  const basicsText = basics.length ? basics.join(", ") : "пользователь не отметил ни одного базового продукта";

  return `Ты анализируешь содержимое холодильника, фото упаковки/ценника и короткий текстовый запрос в мобильном кулинарном помощнике.
Верни ТОЛЬКО один валидный JSON-объект без markdown-блоков, комментариев и текста вокруг.

ФОРМАТ:
{
  "detected": ["конкретный продукт или наблюдение с фото/из текста"],
  "summary": "1–2 дружелюбных предложения по-русски: что понял и что предлагаешь",
  "recipes": [
    {
      "id": "r1",
      "title": "короткое аппетитное название",
      "tag": "строго нужный тег",
      "timeMinutes": 20,
      "difficulty": "Легко или Средне",
      "description": "1–2 предложения",
      "usedProducts": ["продукты из запроса/фото и только уместные базовые"],
      "urgentProducts": ["1–2 продукта, которые нужно съесть в первую очередь"],
      "buyList": ["для магазина — 3–5 докупок; для домашнего r3 — 1–2 обычных продукта; для домашних r1/r2 — []"],
      "steps": ["4–7 коротких конкретных шагов"],
      "tip": "один практический совет"
    }
  ]
}

В запросе ровно 3 рецепта.

РЕЖИМ: ${isHome ? "«Я дома» — готовим из того, что есть у пользователя." : "«Я в магазине» — у пользователя выбран/сфотографирован главный продукт, нужно докупить остальное."}
ТЕКСТ ПОЛЬЗОВАТЕЛЯ: ${text || "(текста нет, используй фото)"}
ОТМЕЧЕННЫЕ БАЗОВЫЕ ПРОДУКТЫ ДОМА: ${basicsText}

КРИТИЧЕСКИЕ ПРАВИЛА ПРО БАЗОВЫЕ ПРОДУКТЫ:
1. Отмеченные базовые продукты — это НЕ обязательный набор. Используй из них только те, которые логически подходят к конкретному блюду.
2. Никогда не добавляй чёрный перец, лук, чеснок, базовые специи, лавровый лист или соевый соус в сладкие блюда: сырники, творожную запеканку, сладкие вареники, десерты, сладкие каши, блины и оладьи с сахаром/ягодами — если пользователь явно не попросил солёный/острый вариант.
3. В сладких блюдах допустимы только уместные позиции: маленькая щепотка соли, растительное/сливочное масло для жарки или смазывания, сахар и мука — если они отмечены. Даже соль добавляй только если она реально нужна.
4. Если базовый продукт не подходит по смыслу, не добавляй его в usedProducts, steps и описание.

${
  isHome
    ? `ПРАВИЛА РЕЖИМА «Я ДОМА»:
- Сначала точно определи продукты из фото и текста. Если фото нечёткое, не выдумывай редкие продукты; опирайся на текст и укажи в summary, что фото можно переснять.
- r1 "Быстро" и r2 "Полезно" готовятся СТРОГО только из продуктов, которые пользователь указал в тексте/на фото, плюс отмеченные уместные базовые продукты дома. Никаких дополнительных покупок для r1 и r2: их buyList всегда [].
- r3 "Вкусно" — более интересное, ресторанное блюдо из тех же домашних продуктов, но для него можно добавить ровно 1–2 недостающих максимально обычных продукта из ближайшего магазина (например: сливки 10%, сыр твёрдый, сметана, бекон, креветки, помидоры, зелень, багет). Никакой редкой экзотики.
- Для r3 в buyList верни 1–2 короткие позиции этих недостающих продуктов. В usedProducts для r3 перечисли ТОЛЬКО продукты из фото/текста и уместные отмеченные базовые — то есть блок «Используем из вашего»; докупаемые позиции в usedProducts не дублируй.
- В шагах r3 явно используй позиции из buyList и объясни, как они превращают блюдо в ресторанную версию.
- В urgentProducts выдели 1–2 самых скоропортящихся продукта или явные остатки (например, «полпачки творога», «2 яйца», открытое молоко/рыбу/мясо/зелень). Если явных остатков нет, выбери самый скоропортящийся ингредиент блюда.`
    : `ПРАВИЛА РЕЖИМА «Я В МАГАЗИНЕ»:
- Определи главный продукт по фото ценника/упаковки или тексту. Если на ценнике видна цена/название — используй название продукта, а не цену.
- r1 тег "Самый простой": блюдо из максимально простых продуктов, которые есть в любом магазине у дома.
- r2 тег "Быстрый ужин": быстрый сбалансированный вариант.
- r3 тег "Поинтереснее": более интересное, но реалистичное для обычного супермаркета блюдо без редкой экзотики.
- Под каждым рецептом в buyList верни 3–5 позиций максимум: только то, что нужно докупить. НЕ включай главный выбранный продукт, который уже есть в тексте/на фото, и НЕ включай никакие отмеченные базовые продукты (соль, перец, масло, лук, чеснок, специи и т.д.).
- Позиции должны быть короткими и конкретными: "Сметана 20%", "Помидоры", "Сыр твёрдый".
- urgentProducts всегда [].`
}

Пиши по-русски, дружелюбно и конкретно. В шагах указывай время, температуру и порядок действий, где это важно.`;
}

interface AnalyzeDirectArgs {
  mode: GeminiMode;
  text: string;
  basics: string[];
  imageBase64: string | null;
  mimeType: string | null;
}

async function requestChefApiOnce(body: Record<string, unknown>): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 55_000);

  let response: Response;
  try {
    response = await fetch(PROXY_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      signal: controller.signal,
      body: JSON.stringify(body),
    });
  } catch (e) {
    clearTimeout(timer);
    if (e instanceof DOMException && e.name === "AbortError") {
      throw new GeminiRequestError("Запрос к кулинарному API занял больше 55 секунд и был прерван. Проверьте сеть и попробуйте ещё раз.");
    }
    throw new GeminiRequestError(
      `Браузер не смог обратиться к прокси ${PROXY_URL}. Проверьте интернет, VPN/регион, блокировщик рекламы или расширения, которые могут перехватывать запросы.`,
    );
  }
  clearTimeout(timer);

  if (!response.ok) {
    let proxyMessage = "";
    let upstreamStatus = "";
    const rawError = await response.text().catch(() => "");
    try {
      const errorJson = JSON.parse(rawError) as {
        error?: { message?: string; status?: string };
        message?: string;
      };
      proxyMessage = errorJson?.error?.message?.trim() || errorJson?.message?.trim() || "";
      upstreamStatus = errorJson?.error?.status?.trim() || "";
    } catch {
      proxyMessage = rawError.trim();
    }

    throw new GeminiRequestError(
      proxyMessage || `Прокси вернул ошибку HTTP ${response.status} ${response.statusText}`.trim(),
      {
        status: response.status,
        googleStatus: upstreamStatus,
        isGoogleError: true,
      },
    );
  }

  return response;
}

export async function analyzeRecipesDirect({
  mode,
  text,
  basics,
  imageBase64,
  mimeType,
}: AnalyzeDirectArgs): Promise<GeminiAnalyzeResult> {
  const parts: Record<string, unknown>[] = [{ text: buildPrompt(mode, text, basics) }];

  if (imageBase64) {
    parts.push({
      inlineData: {
        mimeType: mimeType || "image/jpeg",
        data: imageBase64,
      },
    });
  }

  const requestBody: Record<string, unknown> = {
    systemInstruction: {
      parts: [
        {
          text: `Ты — точный русскоязычный шеф-повар и нутрициолог. Ты строго возвращаешь только валидный JSON.
Главное правило по базовым продуктам: это не обязательный список. Используй из отмеченных пользователем базовых продуктов только те, которые подходят к блюду по смыслу и вкусу. Никогда не добавляй чёрный перец, лук, чеснок, специи или лавровый лист в сладкие блюда вроде сырников, творожной запеканки, сладких вареников, десертов и сладких каш, если пользователь явно не попросил острый/солёный вариант. В сладкие блюда добавляй лишь уместные сахар, муку, масло для жарки или маленькую щепотку соли, и только если эти позиции отмечены.`,
        },
      ],
    },
    contents: [{ role: "user", parts }],
    generationConfig: {
      temperature: 0.72,
      maxOutputTokens: 3000,
      responseMimeType: "application/json",
    },
  };

  let response: Response | null = null;
  let lastOverloadError: GeminiRequestError | null = null;

  // Прокси и Google могут кратковременно отвечать 503/high demand.
  // Ждём 1.5 секунды и делаем до двух повторных попыток.
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      response = await requestChefApiOnce(requestBody);
      break;
    } catch (e) {
      if (!(e instanceof GeminiRequestError)) throw e;

      const overloaded = isGeminiOverloadError(e.status, e.message);
      if (!overloaded) throw e;

      lastOverloadError = e;

      if (attempt < 2) {
        await sleep(OVERLOAD_RETRY_DELAY_MS);
        continue;
      }
    }
  }

  if (!response) {
    throw (
      lastOverloadError ??
      new GeminiRequestError("Кулинарный API временно перегружен. Попробуйте ещё раз через несколько секунд.", {
        status: 503,
        isGoogleError: true,
      })
    );
  }

  let data: {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string }> };
      finishReason?: string;
    }>;
    promptFeedback?: { blockReason?: string; blockReasonMessage?: string };
  };

  try {
    data = await response.json();
  } catch {
    throw new GeminiRequestError("Google Gemini вернул ответ в неожиданном формате. Попробуйте ещё раз.");
  }

  const raw = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("\n") || "";
  if (!raw.trim()) {
    const blockMessage = data?.promptFeedback?.blockReasonMessage || data?.promptFeedback?.blockReason;
    throw new GeminiRequestError(
      blockMessage ? `Google Gemini не вернул рецепт: ${blockMessage}` : "Google Gemini не вернул текст рецепта. Попробуйте изменить фото или уточнение.",
      { isGoogleError: Boolean(blockMessage) },
    );
  }

  let parsed: GeminiParsed;
  try {
    const cleaned = raw.replace(/^```(?:json)?/i, "").replace(/```$/i, "").trim();
    parsed = JSON.parse(cleaned) as GeminiParsed;
  } catch {
    throw new GeminiRequestError("Google Gemini вернул рецепт, который не получилось разобрать как JSON. Нажмите «Попробовать ещё раз».");
  }

  let recipes = normalizeRecipes(parsed.recipes, mode, basics);
  if (mode === "home") {
    recipes = ensureHomeThirdExtras(recipes, text, basics);
  }
  if (recipes.length !== 3 || recipes.some((r) => !r.title || r.steps.length === 0)) {
    throw new GeminiRequestError("Google Gemini вернул неполный набор рецептов. Попробуйте ещё раз или уточните список продуктов.");
  }

  const detected = asStringArray(parsed.detected).slice(0, 10);
  const summary =
    String(parsed.summary || "").slice(0, 700) ||
    (mode === "home" ? "Подобрал три блюда из доступных продуктов." : "Подобрал три варианта и списки покупок.");
  const finalDetected = detected.length ? detected : parseIngredients(text);

  return { detected: finalDetected, summary, recipes };
}
