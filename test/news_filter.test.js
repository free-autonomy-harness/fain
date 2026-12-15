import { describe, it } from "node:test";
import { strict as assert } from "node:assert";
import {
  isPromotionalNewsItem,
  isAiNewsItem,
  buildSelectionPrompt,
  parseSelectionResponse,
  selectAiNewsItems
} from "../scripts/update_news.mjs";

// Фикстуры: реальные шаблоны мусора, попавшего в ленту (#247), и нормальные ИИ-новости.

function makeItem(overrides = {}) {
  return {
    source: "Test",
    url: "https://example.com/news/1",
    rawTitle: "Test title",
    rawSnippet: "Test snippet",
    ...overrides
  };
}

// Точная новость из ишью #247: наушники Nothing за $109 на Amazon.
const NOTHING_HEADPHONES = makeItem({
  source: "9to5Google",
  url: "https://9to5google.com/2026/12/14/nothing-headphone-deal/",
  rawTitle: "Отличные Nothing Headphone (a) сейчас стоят всего $109",
  rawSnippet:
    "Если вы ищете отличные по звучанию и эффектные наушники для повседневного использования, " +
    "Nothing Headphone (a) сейчас стоят всего $109 на Amazon, что составляет почти 50% скидки " +
    "от рекомендованной розничной цены."
});

describe("рекламный фильтр isPromotionalNewsItem", () => {
  it("отсекает наушники Nothing из ишью #247", () => {
    assert.ok(isPromotionalNewsItem(NOTHING_HEADPHONES));
  });

  it("отсекает шаблоны товарных дилерских текстов", () => {
    const promos = [
      makeItem({ rawTitle: "Sony WH-1000XM6 deal: noise cancelling headphones drop to $278" }),
      makeItem({ rawTitle: "Monday’s Android app deals and freebies: Balatro, more" }),
      makeItem({ rawTitle: "This $90 robot vacuum is 45% off at Amazon" }),
      makeItem({ rawTitle: "Buy the Pixel 10 on Amazon before the discount ends" }),
      makeItem({ rawTitle: "Walmart has the lowest price yet on the iPad Pro" }),
      makeItem({ rawTitle: "Save $50 on the Echo Show with promo code SAVE50" }),
      makeItem({ rawTitle: "This post contains affiliate links" }),
      makeItem({ rawTitle: "Наушники Sony со скидкой 40% на распродаже" }),
      makeItem({ rawTitle: "Промокод на покупку робота-пылесоса" }),
      makeItem({ rawTitle: "Партнёрский материал: обзор мультиварки" })
    ];
    for (const item of promos) {
      assert.ok(isPromotionalNewsItem(item), `должен быть помечен как реклама: ${item.rawTitle}`);
    }
  });

  it("не считает рекламой обычную цену или упоминание Amazon в ИИ-контексте", () => {
    const legit = [
      makeItem({
        rawTitle: "Amazon announces Nova model updates at re:Invent",
        rawSnippet: "Amazon unveiled new Nova models with improved reasoning benchmarks."
      }),
      makeItem({
        rawTitle: "OpenAI cuts API prices for GPT-5 mini",
        rawSnippet: "The price per million tokens drops from $3 to $1.50 for developers."
      }),
      makeItem({
        rawTitle: "DeepSeek open-sources new inference engine",
        rawSnippet: "The engine doubles throughput on H100 clusters."
      })
    ];
    for (const item of legit) {
      assert.ok(!isPromotionalNewsItem(item), `не реклама: ${item.rawTitle}`);
    }
  });
});

describe("тематический фильтр isAiNewsItem", () => {
  it("пропускает новости строго про ИИ", () => {
    const aiNews = [
      makeItem({
        rawTitle: "OpenAI releases GPT-5.2 with stronger reasoning",
        rawSnippet: "The model sets new state of the art on SWE-bench and costs less per token."
      }),
      makeItem({
        rawTitle: "Google DeepMind presents AlphaProteo research",
        rawSnippet: "New protein design results were published in Nature."
      }),
      makeItem({
        rawTitle: "Anthropic обновила Claude для агентных сценариев",
        rawSnippet: "Модель лучше работает с инструментами и длинным контекстом."
      }),
      makeItem({
        rawTitle: "DeepSeek выпустила новую нейросеть",
        rawSnippet: "Открытые веса и низкая стоимость инференса."
      }),
      makeItem({
        rawTitle: "Hugging Face adds fine-tuning for small language models",
        rawSnippet: "The new recipe trains a 3B LLM on a single consumer GPU."
      }),
      makeItem({
        rawTitle: "Российские исследователи обучили модель искусственного интеллекта",
        rawSnippet: "Нейросеть для медицинской диагностики прошла первые испытания.",
        lang: "ru"
      })
    ];
    for (const item of aiNews) {
      assert.ok(isAiNewsItem(item), `должен пройти: ${item.rawTitle}`);
    }
  });

  it("отсекает потребительские и околотехнические новости без ИИ-темы", () => {
    const nonAi = [
      NOTHING_HEADPHONES,
      makeItem({
        rawTitle: "What’s new in Android’s December Google System Updates",
        rawSnippet: "The release notes primarily detail what’s new in Play services and Play Store."
      }),
      makeItem({
        rawTitle: "Refactoring tables in Datasette with extract columns",
        rawSnippet: "Today's demo is a feature that I just landed for SQLite table refactoring."
      }),
      makeItem({
        rawTitle: "Lumines Arise has absolutely entranced me on Quest",
        rawSnippet: "The Batman Arkham Shadow developer is back with a new puzzle game."
      }),
      makeItem({
        rawTitle: "This Android Find Hub wallet tracker disguises itself as a credit card",
        rawSnippet: "There are so many trackers for Android Find Hub and Apple Find My."
      }),
      makeItem({
        rawTitle: "Libernovo’s Omni Pro office chair adjusted to me way before I could",
        rawSnippet: "Don’t forget to charge your chair batteries."
      }),
      makeItem({ rawTitle: "Тестируем новые беспроводные наушники", rawSnippet: "Звук и автономность." })
    ];
    for (const item of nonAi) {
      assert.ok(!isAiNewsItem(item), `должен быть отсечён: ${item.rawTitle}`);
    }
  });

  it("реклама отсекается, даже если в ней упомянут ИИ", () => {
    const promoWithAi = makeItem({
      rawTitle: "Nothing Headphone (a) with AI noise cancellation now just $109 on Amazon",
      rawSnippet: "The deal is nearly 50% off the list price and ends tonight."
    });
    assert.ok(isPromotionalNewsItem(promoWithAi));
    assert.ok(!isAiNewsItem(promoWithAi));
  });

  it("пустые и неполные item не проходят", () => {
    assert.ok(!isAiNewsItem(null));
    assert.ok(!isAiNewsItem(undefined));
    assert.ok(!isAiNewsItem({}));
    assert.ok(!isAiNewsItem(makeItem({ rawTitle: "", rawSnippet: "" })));
    assert.ok(!isPromotionalNewsItem({}));
  });
});

describe("buildSelectionPrompt / parseSelectionResponse (LLM step1)", () => {
  it("промпт требует только ИИ-тему и запрещает рекламу", () => {
    const prompt = buildSelectionPrompt([NOTHING_HEADPHONES]);
    assert.match(prompt, /ИИ/);
    assert.match(prompt, /одного сюжета/i);
    assert.match(prompt, /реклам/i);
    assert.match(prompt, /Amazon/i);
    assert.match(prompt, /selectedIds/);
    assert.match(prompt, /Nothing Headphone/);
  });

  it("парсит валидный ответ с selectedIds", () => {
    assert.deepEqual(parseSelectionResponse('{"selectedIds": [0, 2]}', 3), [0, 2]);
    assert.deepEqual(parseSelectionResponse('мусор {"selectedIds": [1, 1, 2]} конец', 3), [1, 2]);
    assert.deepEqual(parseSelectionResponse('{"selectedIds": []}', 3), []);
  });

  it("некорректный ответ даёт null, а не пустой массив", () => {
    assert.equal(parseSelectionResponse("не JSON", 3), null);
    assert.equal(parseSelectionResponse('{"selectedIds": "0"}', 3), null);
    assert.equal(parseSelectionResponse('{"selectedIds": [-1, 5]}', 3), null);
    assert.equal(parseSelectionResponse('{"wrong": []}', 3), null);
    assert.equal(parseSelectionResponse(null, 3), null);
  });
});

describe("selectAiNewsItems", () => {
  const ai = makeItem({ url: "https://example.com/ai", rawTitle: "OpenAI releases GPT-5.2" });
  const ai2 = makeItem({ url: "https://example.com/ai2", rawTitle: "DeepMind new research on LLMs" });
  const ad = NOTHING_HEADPHONES;
  const nonAi = makeItem({ url: "https://example.com/chair", rawTitle: "New office chair review" });

  it("без ключа остаётся детерминированная эвристика: реклама и не-ИИ не проходят", async () => {
    const selected = await selectAiNewsItems([ai, ad, nonAi, ai2], { apiKey: "" });
    assert.deepEqual(selected.map(item => item.url), [ai.url, ai2.url]);
  });

  it("LLM не может протащить рекламу: она не попадает даже в запрос", async () => {
    const seen = [];
    const selected = await selectAiNewsItems([ai, ad, nonAi], {
      apiKey: "test-key",
      fetchImpl: async (url, init) => {
        seen.push(JSON.parse(init.body).messages[0].content);
        return {
          ok: true,
          json: async () => ({ choices: [{ message: { content: '{"selectedIds": [0, 1, 2]}' } }] })
        };
      }
    });
    assert.ok(!selected.some(item => item.url === ad.url), "реклама не должна пройти");
    assert.ok(selected.some(item => item.url === ai.url));
    assert.equal(seen.length, 1);
    assert.ok(!seen[0].includes("Nothing Headphone"), "реклама не должна даже отправляться модели");
  });

  it("выбранная LLM часть ограничена и валидна", async () => {
    const many = Array.from({ length: 20 }, (_, index) =>
      makeItem({ url: `https://example.com/ai/${index}`, rawTitle: `AI model release ${index}` })
    );
    const selected = await selectAiNewsItems(many, {
      apiKey: "test-key",
      fetchImpl: async () => ({
        ok: true,
        json: async () => ({
          choices: [{ message: { content: '{"selectedIds": ' + JSON.stringify([...many.keys()]) + "}" } }]
        })
      })
    });
    assert.equal(selected.length, 10);
  });

  it("при ошибке или мусорном ответе LLM включается эвристический fallback", async () => {
    const warns = [];
    const logger = { warn: message => warns.push(message) };
    const selected = await selectAiNewsItems([ai, ad], {
      apiKey: "test-key",
      fetchImpl: async () => ({ ok: true, json: async () => ({ choices: [] }) }),
      logger
    });
    assert.deepEqual(selected.map(item => item.url), [ai.url]);
    assert.ok(warns.length > 0);
  });

  it("сетевая ошибка LLM не роняет отбор", async () => {
    const selected = await selectAiNewsItems([ai, ad], {
      apiKey: "test-key",
      fetchImpl: async () => {
        throw new Error("network down");
      }
    });
    assert.deepEqual(selected.map(item => item.url), [ai.url]);
  });
});
