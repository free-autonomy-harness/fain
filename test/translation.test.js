import { describe, it } from "node:test";
import { strict as assert } from "node:assert";
import {
  buildTranslationPrompt,
  parseTranslationResponse,
  applyTranslation,
  translateNewsItems,
  needsTranslation,
  capTranslationSource,
  MAX_TRANSLATION_CALLS,
  TRANSLATION_SOURCE_MAX_CHARS
} from "../scripts/update_news.mjs";
import { formatPost } from "../scripts/publish_telegram.mjs";

const KEY = "test-translation-key-abcdefghijkl";
const SILENT_LOGGER = { warn: () => {} };

function makeItem(index, overrides = {}) {
  return {
    id: `fain_${index}`,
    title: `News number ${index}`,
    url: `https://example.com/${index}`,
    source: "Test Source",
    summary: `RSS summary ${index}`,
    analysis: "",
    lang: "en",
    publishedAt: new Date(Date.UTC(2026, 11, 1, index)).toISOString(),
    ...overrides
  };
}

function ruResponse(title, summary) {
  return {
    ok: true,
    status: 200,
    json: async () => ({
      choices: [{ message: { content: JSON.stringify({ title, summary }) } }]
    })
  };
}

describe("capTranslationSource", () => {
  it("ограничивает суммарную длину текста, отправляемого модели", () => {
    const capped = capTranslationSource("З".repeat(100), "О".repeat(2000), 300);
    assert.strictEqual(capped.title.length, 100);
    assert.strictEqual(capped.summary.length, 200);

    const hugeTitle = capTranslationSource("X".repeat(1500), "Y".repeat(10), 300);
    assert.strictEqual(hugeTitle.title.length, 300);
    assert.strictEqual(hugeTitle.summary, "");
    assert.ok(TRANSLATION_SOURCE_MAX_CHARS >= 500);
  });

  it("использует дефолтный кап", () => {
    const capped = capTranslationSource(
      "a".repeat(50),
      "b".repeat(TRANSLATION_SOURCE_MAX_CHARS + 100)
    );
    assert.strictEqual(capped.title.length, 50);
    assert.strictEqual(capped.summary.length, TRANSLATION_SOURCE_MAX_CHARS - 50);
  });
});

describe("buildTranslationPrompt", () => {
  it("просит строгий JSON и передаёт ограниченный исходник", () => {
    const prompt = buildTranslationPrompt("OpenAI launches GPT-6", "Short summary");
    assert.ok(prompt.includes("ЗАГОЛОВОК: OpenAI launches GPT-6"));
    assert.ok(prompt.includes("ОПИСАНИЕ: Short summary"));
    assert.ok(prompt.includes('"title"'));
    assert.ok(prompt.includes("JSON"));
  });

  it("помечает отсутствие описания", () => {
    const prompt = buildTranslationPrompt("Only title", "");
    assert.ok(prompt.includes("ОПИСАНИЕ: (отсутствует)"));
  });
});

describe("parseTranslationResponse", () => {
  it("парсит чистый JSON и JSON в окружении текста", () => {
    assert.deepEqual(
      parseTranslationResponse('{"title":"Заголовок","summary":"Описание"}'),
      { title: "Заголовок", summary: "Описание" }
    );
    assert.deepEqual(
      parseTranslationResponse('Вот перевод:\n{"title":"Заголовок","summary":"Описание"}\nГотово.'),
      { title: "Заголовок", summary: "Описание" }
    );
  });

  it("возвращает null для мусора, не-строк и полностью пустых полей", () => {
    assert.strictEqual(parseTranslationResponse("перевод без json"), null);
    assert.strictEqual(parseTranslationResponse('{"title":"","summary":""}'), null);
    assert.strictEqual(parseTranslationResponse(null), null);
    assert.strictEqual(parseTranslationResponse(undefined), null);
  });

  it("нестроковые поля игнорируются, строковые остаются", () => {
    assert.deepEqual(parseTranslationResponse('{"title": 42, "summary": "О"}'), {
      title: "",
      summary: "О"
    });
  });
});

describe("applyTranslation", () => {
  it("записывает кириллический перевод в title_ru/summary_ru", () => {
    const item = makeItem(1);
    applyTranslation(item, { title: "Новость про ИИ", summary: "Краткое описание" });
    assert.strictEqual(item.title_ru, "Новость про ИИ");
    assert.strictEqual(item.summary_ru, "Краткое описание");
  });

  it("не принимает перевод без кириллицы", () => {
    const item = makeItem(1);
    applyTranslation(item, { title: "News about AI", summary: "Summary text" });
    assert.strictEqual(item.title_ru, undefined);
    assert.strictEqual(item.summary_ru, undefined);
  });

  it("не выдумывает summary_ru для item без описания", () => {
    const item = makeItem(1, { summary: "" });
    applyTranslation(item, { title: "Заголовок", summary: "Какое-то описание" });
    assert.strictEqual(item.title_ru, "Заголовок");
    assert.strictEqual(item.summary_ru, undefined);
  });

  it("ограничивает длину сохранённого перевода", () => {
    const item = makeItem(1);
    applyTranslation(item, { title: "З".repeat(2000), summary: "О".repeat(2000) }, 300);
    assert.strictEqual(item.title_ru.length, 300);
    assert.strictEqual(item.summary_ru.length, 300);
  });
});

describe("needsTranslation", () => {
  it("пропускает русскоязычный источник и уже переведённый item", () => {
    assert.strictEqual(needsTranslation(makeItem(1, { lang: "ru" })), false);
    assert.strictEqual(needsTranslation(makeItem(1, { title_ru: "Уже переведено" })), false);
    assert.strictEqual(needsTranslation(makeItem(1)), true);
    assert.strictEqual(needsTranslation(null), false);
    assert.strictEqual(needsTranslation({ title: "" }), false);
  });

  it("определяет русский язык по тексту, если lang не указан", () => {
    assert.strictEqual(
      needsTranslation({ title: "Новая модель от Яндекса", summary: "Полностью русская новость" }),
      false
    );
  });
});

describe("translateNewsItems", () => {
  it("без NVIDIA_API_KEY не вызывает API и не меняет item", async () => {
    const items = [makeItem(1)];
    let calls = 0;
    const result = await translateNewsItems(items, {
      apiKey: "",
      fetchImpl: async () => {
        calls += 1;
        return ruResponse("Не должно вызываться", "x");
      }
    });
    assert.strictEqual(result, items);
    assert.strictEqual(calls, 0);
    assert.strictEqual(items[0].title_ru, undefined);
  });

  it("переводит заголовок и описание, сохраняя id/url/publishedAt и оригинал", async () => {
    const item = makeItem(1);
    await translateNewsItems([item], {
      apiKey: KEY,
      fetchImpl: async (_url, init) => {
        const prompt = JSON.parse(init.body).messages[0].content;
        assert.ok(prompt.includes("ЗАГОЛОВОК: News number 1"));
        return ruResponse("Новости про ИИ один", "Краткое описание один");
      },
      logger: SILENT_LOGGER
    });
    assert.strictEqual(item.title_ru, "Новости про ИИ один");
    assert.strictEqual(item.summary_ru, "Краткое описание один");
    // Оригинал и дедуп-поля не тронуты.
    assert.strictEqual(item.title, "News number 1");
    assert.strictEqual(item.summary, "RSS summary 1");
    assert.strictEqual(item.id, "fain_1");
    assert.strictEqual(item.url, "https://example.com/1");
    assert.strictEqual(item.publishedAt, makeItem(1).publishedAt);
    assert.strictEqual(item.lang, "en");
  });

  it("русскоязычный источник не переводится повторно", async () => {
    const items = [makeItem(1, { lang: "ru" })];
    let calls = 0;
    await translateNewsItems(items, {
      apiKey: KEY,
      fetchImpl: async () => {
        calls += 1;
        return ruResponse("x", "y");
      },
      logger: SILENT_LOGGER
    });
    assert.strictEqual(calls, 0);
    assert.strictEqual(items[0].title_ru, undefined);
  });

  it("ошибка NVIDIA и мусорный ответ — fail-soft: item остаётся с оригиналом", async () => {
    const httpFail = [makeItem(1)];
    await assert.doesNotReject(translateNewsItems(httpFail, {
      apiKey: KEY,
      fetchImpl: async () => ({ ok: false, status: 503, json: async () => ({}) }),
      logger: SILENT_LOGGER
    }));
    assert.strictEqual(httpFail[0].title_ru, undefined);
    assert.strictEqual(httpFail[0].title, "News number 1");

    const networkFail = [makeItem(2)];
    await assert.doesNotReject(translateNewsItems(networkFail, {
      apiKey: KEY,
      fetchImpl: async () => {
        throw new Error(`boom ${KEY}`);
      },
      logger: SILENT_LOGGER
    }));
    assert.strictEqual(networkFail[0].title_ru, undefined);

    const garbage = [makeItem(3)];
    await translateNewsItems(garbage, {
      apiKey: KEY,
      fetchImpl: async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          choices: [{ message: { content: "перевод без JSON" } }]
        })
      }),
      logger: SILENT_LOGGER
    });
    assert.strictEqual(garbage[0].title_ru, undefined);
  });

  it("лимит вызовов на прогон: не больше maxCalls, первыми — самые свежие", async () => {
    const items = Array.from({ length: 5 }, (_, index) => makeItem(index));
    const calledTitles = [];
    await translateNewsItems(items, {
      apiKey: KEY,
      maxCalls: 2,
      fetchImpl: async (_url, init) => {
        const prompt = JSON.parse(init.body).messages[0].content;
        calledTitles.push(prompt.match(/^ЗАГОЛОВОК: (.*)$/m)[1]);
        return ruResponse(`Перевод ${calledTitles.length}`, "Описание");
      },
      logger: SILENT_LOGGER
    });
    assert.strictEqual(calledTitles.length, 2);
    assert.deepEqual(calledTitles, ["News number 4", "News number 3"]);
    assert.strictEqual(items[4].title_ru, "Перевод 1");
    assert.strictEqual(items[3].title_ru, "Перевод 2");
    assert.strictEqual(items[2].title_ru, undefined);
    assert.strictEqual(MAX_TRANSLATION_CALLS, 10);
  });

  it("уже переведённые и русские item не тратят бюджет вызовов", async () => {
    const items = [
      makeItem(1, { title_ru: "Уже есть" }),
      makeItem(2),
      makeItem(3, { lang: "ru" })
    ];
    let calls = 0;
    await translateNewsItems(items, {
      apiKey: KEY,
      fetchImpl: async () => {
        calls += 1;
        return ruResponse("Свежий перевод", "Описание");
      },
      logger: SILENT_LOGGER
    });
    assert.strictEqual(calls, 1);
    assert.strictEqual(items[1].title_ru, "Свежий перевод");
    assert.strictEqual(items[0].title_ru, "Уже есть");
  });
});

describe("formatPost — русская версия по умолчанию", () => {
  it("показывает title_ru/summary_ru, если они есть", () => {
    const post = formatPost({
      id: "fain_1",
      title: "Original headline",
      title_ru: "Русский заголовок",
      summary: "Original summary",
      summary_ru: "Русское описание",
      analysis: "Русский анализ",
      source: "OpenAI",
      url: "https://example.com/1",
      publishedAt: new Date().toISOString()
    });
    assert.ok(post.includes("📰 Русский заголовок"));
    assert.ok(post.includes("Русское описание"));
    assert.ok(post.includes("🤖 Русский анализ"));
    assert.ok(!post.includes("Original headline"));
    assert.ok(!post.includes("Original summary"));
    assert.ok(post.includes("Источник: OpenAI"));
    assert.ok(post.includes("https://example.com/1"));
  });

  it("без _ru полей используется оригинал (fallback)", () => {
    const post = formatPost({
      id: "fain_2",
      title: "English only",
      summary: "English summary",
      source: "TechCrunch",
      url: "https://example.com/2",
      publishedAt: new Date().toISOString()
    });
    assert.ok(post.includes("📰 English only"));
    assert.ok(post.includes("English summary"));
  });
});
