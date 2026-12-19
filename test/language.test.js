// Языковой контроль (fail-closed, регресс #85/#372): en title + иноязычный
// токен в summary/analysis ловятся; непереведённое не публикуется.
import { describe, it } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import {
  hasForeignScript,
  isRussianText,
  primaryTitle,
  primarySummary,
  itemLanguageIssues,
  enforceRussianOnly,
  RUSSIAN_MIN_RATIO
} from "../scripts/update_news.mjs";
import {
  hasForeignScript as clientHasForeignScript,
  isRussianText as clientIsRussianText,
  isRussianCard,
  isRussianAnalysis
} from "../js/data.js";

// Точные строки из ишью #372 (регресс #85).
const EN_TITLE =
  "FAA whistleblower says AI rollout is leaving air traffic controllers ‘confused and frustrated’";
const EN_SUMMARY =
  "An air traffic controller with the Federal Aviation Administration said the “hasty integration” of an AI tool called the SMART system has left his colleagues “confused and frustrated.”";
const KO_TOKEN_ANALYSIS =
  "Поспешное внедрение системы SMART в управление воздушным движением вызвало недопонимание и недовольство среди диспетчеров FAA. … требовать пересмотра сроков 도입 новых технологий.";

function makeItem(overrides = {}) {
  return {
    id: "fain_test1",
    title: EN_TITLE,
    url: "https://example.com/1",
    source: "TechCrunch AI",
    summary: EN_SUMMARY,
    analysis: "",
    lang: "en",
    publishedAt: "2026-12-19T20:43:28.000Z",
    ...overrides
  };
}

describe("hasForeignScript", () => {
  it("находит иноязычные токены (корейский, иероглифы) в русском тексте", () => {
    assert.strictEqual(hasForeignScript(KO_TOKEN_ANALYSIS), true);
    assert.strictEqual(hasForeignScript("могут ослабить 경쟁ников и укрепить позиции"), true);
    assert.strictEqual(hasForeignScript("анализ про модель 模型 в Китае"), true);
  });

  it("латиница и кириллица — не иностранные", () => {
    assert.strictEqual(hasForeignScript("Обзор моделей GPT-5 и Claude от OpenAI"), false);
    assert.strictEqual(hasForeignScript(""), false);
    assert.strictEqual(hasForeignScript(null), false);
  });
});

describe("isRussianText", () => {
  it("английский заголовок из ишью — не русский", () => {
    assert.strictEqual(isRussianText(EN_TITLE), false);
    assert.strictEqual(isRussianText(EN_SUMMARY), false);
  });

  it("русский текст с латинскими названиями продуктов — русский", () => {
    assert.strictEqual(isRussianText("Сравнили Claude, GPT и Gemini на тестах"), true);
    assert.strictEqual(
      isRussianText("Информатор FAA: внедрение ИИ оставляет диспетчеров в растерянности"),
      true
    );
  });

  it("кириллица-меньшинство и чужой алфавит не проходят", () => {
    assert.strictEqual(isRussianText("ИИ Claude GPT Gemini Bard"), false);
    assert.strictEqual(isRussianText(KO_TOKEN_ANALYSIS), false);
    assert.strictEqual(isRussianText("42 / 100"), false);
    assert.strictEqual(isRussianText(""), false);
    assert.strictEqual(isRussianText(null), false);
  });

  it("порог доли кириллицы зашит константой и переопределяется", () => {
    assert.ok(RUSSIAN_MIN_RATIO > 0 && RUSSIAN_MIN_RATIO < 1);
    const text = "абв ABCDEFGH"; // 3 кириллических из 11 букв ≈ 0.27
    assert.strictEqual(isRussianText(text), false);
    assert.strictEqual(isRussianText(text, 0.2), true);
  });
});

describe("primaryTitle / primarySummary", () => {
  it("берут _ru-перевод, если он есть, иначе оригинал", () => {
    const item = makeItem({ title: "Original headline", title_ru: "Перевод", summary_ru: "" });
    assert.strictEqual(primaryTitle(item), "Перевод");
    assert.strictEqual(primarySummary(item), EN_SUMMARY); // пустой summary_ru → оригинал
    assert.strictEqual(primaryTitle(null), "");
    assert.strictEqual(primarySummary({}), "");
  });
});

describe("itemLanguageIssues — тест приёмки на смешанный язык", () => {
  it("ловит en title + ko-токен в analysis (кейс ишью #372)", () => {
    const item = makeItem({ analysis: KO_TOKEN_ANALYSIS });
    const issues = itemLanguageIssues(item);
    assert.ok(issues.includes("title_not_russian"), `ожидался title_not_russian, получено: ${issues}`);
    assert.ok(issues.includes("summary_not_russian"));
    assert.ok(issues.includes("analysis_not_russian"));
  });

  it("ловит ko-токен в summary_ru при русском заголовке", () => {
    const item = makeItem({
      title_ru: "Русский заголовок новости про ИИ",
      summary_ru: "Русское описание с токеном 도입 внутри"
    });
    assert.deepEqual(itemLanguageIssues(item), ["summary_not_russian"]);
  });

  it("переведённый item с русским analysis — без замечаний", () => {
    const item = makeItem({
      title_ru: "Информатор FAA: внедрение ИИ оставляет диспетчеров в растерянности",
      summary_ru: "Диспетчер ФАУ заявил, что «поспешная интеграция» ИИ-системы SMART расстроила коллег.",
      analysis: "Поспешное внедрение системы SMART вызвало недовольство диспетчеров FAA."
    });
    assert.deepEqual(itemLanguageIssues(item), []);
  });

  it("пустой analysis и отсутствующий item — не повод для замечаний", () => {
    assert.deepEqual(itemLanguageIssues(makeItem()), [
      "title_not_russian",
      "summary_not_russian"
    ]);
    assert.deepEqual(itemLanguageIssues(null), []);
  });
});

describe("enforceRussianOnly — fail-closed гейт", () => {
  it("непереведённый item не публикуется, причина — в отчёте", () => {
    const untranslated = makeItem({ id: "fain_en" });
    const result = enforceRussianOnly([untranslated]);
    assert.deepEqual(result.items, []);
    assert.strictEqual(result.drops.length, 1);
    assert.strictEqual(result.drops[0].id, "fain_en");
    assert.deepEqual(result.drops[0].reasons, ["title_not_russian", "summary_not_russian"]);
    assert.strictEqual(result.reasonCounts.title_not_russian, 1);
    assert.strictEqual(result.reasonCounts.summary_not_russian, 1);
  });

  it("переведённый item проходит, нерусский analysis стирается с логом причины", () => {
    const good = makeItem({
      id: "fain_good",
      title_ru: "Информатор FAA: внедрение ИИ оставляет диспетчеров в растерянности",
      summary_ru: "Диспетчер ФАУ заявил, что «поспешная интеграция» ИИ-системы SMART расстроила коллег.",
      analysis: KO_TOKEN_ANALYSIS
    });
    const result = enforceRussianOnly([good]);
    assert.strictEqual(result.items.length, 1);
    assert.strictEqual(result.drops.length, 0);
    assert.deepEqual(result.analysisResets, ["fain_good"]);
    assert.strictEqual(result.reasonCounts.analysis_not_russian, 1);
    assert.strictEqual(good.analysis, "");
  });

  it("полностью чистый item не мутируется", () => {
    const analysis = "Русский анализ новости про ИИ и модель.";
    const good = makeItem({
      title_ru: "Русский заголовок новости про ИИ",
      summary_ru: "Русское описание новости про ИИ.",
      analysis
    });
    const result = enforceRussianOnly([good]);
    assert.strictEqual(result.items.length, 1);
    assert.deepEqual(result.analysisResets, []);
    assert.strictEqual(good.analysis, analysis);
  });

  it("не-объекты и не-массивы не роняют гейт", () => {
    assert.deepEqual(enforceRussianOnly(null).items, []);
    assert.deepEqual(enforceRussianOnly([null, "мусор", makeItem({
      title_ru: "Русский заголовок",
      summary_ru: "Русское описание"
    })]).items.length, 1);
  });
});

describe("клиентский fail-closed (js/data.js)", () => {
  it("зеркалит канон: en title и ko-токен ловятся", () => {
    assert.strictEqual(clientHasForeignScript(KO_TOKEN_ANALYSIS), true);
    assert.strictEqual(clientIsRussianText(EN_TITLE), false);
    assert.strictEqual(clientIsRussianText("Русский заголовок с GPT-5 и Claude"), true);
  });

  it("isRussianCard скрывает непереведённую карточку и показывает переведённую", () => {
    assert.strictEqual(isRussianCard(makeItem()), false);
    assert.strictEqual(isRussianCard(null), false);
    assert.strictEqual(
      isRussianCard(makeItem({
        title_ru: "Русский заголовок новости про ИИ",
        summary_ru: "Русское описание новости про ИИ."
      })),
      true
    );
  });

  it("isRussianAnalysis: пустой допустим, токен 도입 — нет", () => {
    assert.strictEqual(isRussianAnalysis(""), true);
    assert.strictEqual(isRussianAnalysis(undefined), true);
    assert.strictEqual(isRussianAnalysis(KO_TOKEN_ANALYSIS), false);
    assert.strictEqual(isRussianAnalysis("Русский анализ с моделью GPT-6."), true);
  });
});

describe("data/news.json — живая лента проходит языковой контроль", () => {
  const news = JSON.parse(readFileSync(new URL("../data/news.json", import.meta.url), "utf8"));

  it("все опубликованные item на русском, без иноязычных токенов", () => {
    assert.ok(Array.isArray(news.items), "news.json: items must be a list");
    const bad = news.items
      .map(item => [item.id, itemLanguageIssues(item)])
      .filter(([, issues]) => issues.length > 0);
    assert.deepEqual(bad, []);
  });

  it("у каждой карточки есть русский заголовок", () => {
    for (const item of news.items) {
      assert.ok(
        isRussianText(primaryTitle(item)),
        `${item.id}: основной заголовок не русский`
      );
    }
  });
});
