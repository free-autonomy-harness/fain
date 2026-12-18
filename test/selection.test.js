import { describe, it } from "node:test";
import { strict as assert } from "node:assert";
import {
  selectAiNewsItems,
  sortCandidatesForSelection,
  parseSelectionResponse,
  isRadarSource,
  isSimilarTitle
} from "../scripts/update_news.mjs";

const NOW = new Date("2026-12-16T12:00:00Z").getTime();

function hours(offset) {
  return new Date(NOW - offset * 60 * 60 * 1000).toISOString();
}

function makeItem({ id, title, source = "TechCrunch AI", summary = "AI summary text", publishedAtOffset = 0, url } = {}) {
  return {
    id: id || `fain_${String(title).slice(0, 8)}`,
    title,
    url: url || `https://example.com/news/${id || String(title)}`,
    source,
    summary,
    publishedAt: hours(publishedAtOffset)
  };
}

// Стаб сетевого вызова NVIDIA вместо fetch. Сеть и живой ключ не используются.
function llmStub({ mode = "json", ids = [], raw = null } = {}) {
  let calls = 0;
  let lastBody = null;
  async function stub(url, opts) {
    calls += 1;
    lastBody = opts && opts.body ? String(opts.body) : null;
    if (mode === "http-error") return new Response("bad gateway", { status: 502 });
    if (mode === "null") return new Response("", { status: 500 });
    if (mode === "empty") return new Response(JSON.stringify({ choices: [{ message: { content: "" } }] }), { status: 200 });
    // mode "raw": raw — это строка content ответа модели (обёрнута в валидный JSON fetchNvidia)
    if (mode === "raw") return new Response(JSON.stringify({ choices: [{ message: { content: raw } }] }), { status: 200 });
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ selectedIds: ids }) } }] }), { status: 200 });
  }
  function content() {
    const parsed = JSON.parse(lastBody || "{}");
    return parsed?.messages?.[0]?.content ?? "";
  }
  function payloads() {
    const prompt = content();
    const part = prompt.split("CANDIDATES:\n")[1];
    return JSON.parse(part);
  }
  function context() {
    const prompt = content();
    const part = prompt.split("ALREADY PUBLISHED (событие отсюда не выбирать):\n")[1];
    return JSON.parse(part.split("\nCANDIDATES:")[0]);
  }
  return { stub, calls: () => calls, body: () => lastBody, payloads, context };
}

describe("sortCandidatesForSelection", () => {
  it("сортирует кандидатов по publishedAt desc", () => {
    const items = [
      makeItem({ id: "a", title: "A", publishedAtOffset: 5 }),
      makeItem({ id: "b", title: "B", publishedAtOffset: 1 }),
      makeItem({ id: "c", title: "C", publishedAtOffset: 3 })
    ];
    const sorted = sortCandidatesForSelection(items);
    assert.deepStrictEqual(sorted.map(i => i.id), ["b", "c", "a"]);
  });

  it("тай-брейк при равных датах — normalizedUrl asc", () => {
    const items = [
      makeItem({ id: "b", title: "B", url: "https://b.example.com/news/", publishedAtOffset: 0 }),
      makeItem({ id: "a", title: "A", url: "https://a.example.com/news/", publishedAtOffset: 0 })
    ];
    const sorted = sortCandidatesForSelection(items);
    assert.deepStrictEqual(sorted.map(i => i.id), ["a", "b"]);
  });

  it("обрезает до 45 кандидатов", () => {
    const items = Array.from({ length: 60 }, (_, i) => makeItem({ id: `n${i}`, title: `Титул ${i}`, publishedAtOffset: i }));
    assert.strictEqual(sortCandidatesForSelection(items).length, 45);
    assert.strictEqual(sortCandidatesForSelection(items)[44].id, "n44");
  });

  it("пропускает не-объекты", () => {
    const sorted = sortCandidatesForSelection([null, makeItem({ id: "x", title: "X" }), undefined, 42]);
    assert.deepStrictEqual(sorted.map(i => i.id), ["x"]);
  });
});

describe("isRadarSource", () => {
  it("распознаёт два имени из RSS_SOURCES и суффикс /Radar\\s*$/i", () => {
    assert.ok(isRadarSource("Anthropic & Claude Radar"));
    assert.ok(isRadarSource("Gemini & Frontier Radar"));
    assert.ok(isRadarSource("The Verge AI Radar"));
    assert.ok(isRadarSource("Radar"));
    assert.ok(!isRadarSource("TechCrunch AI"));
    assert.ok(!isRadarSource("Google AI"));
    assert.ok(!isRadarSource(""));
  });
});

describe("parseSelectionResponse", () => {
  const sent = new Set(["fain_a", "fain_b"]);

  it("принимает валидный ответ", () => {
    const parsed = parseSelectionResponse('{"selectedIds":["fain_b","fain_a"]}', sent);
    assert.ok(parsed.ok);
    assert.deepStrictEqual(parsed.ids, ["fain_b", "fain_a"]);
  });

  it("отклоняет не-JSON, не-объект, не-массив selectedIds", () => {
    assert.ok(!parseSelectionResponse("not json", sent).ok);
    assert.ok(!parseSelectionResponse("[]", sent).ok);
    assert.ok(!parseSelectionResponse('"строка"', sent).ok);
    assert.ok(!parseSelectionResponse("{}", sent).ok);
    assert.ok(!parseSelectionResponse('{"selectedIds":"fain_a"}', sent).ok);
    assert.ok(!parseSelectionResponse(null, sent).ok);
  });

  it("отклоняет неизвестный id, дубли, не-строки", () => {
    assert.ok(!parseSelectionResponse('{"selectedIds":["fain_unknown"]}', sent).ok);
    assert.ok(!parseSelectionResponse('{"selectedIds":["fain_a","fain_a"]}', sent).ok);
    assert.ok(!parseSelectionResponse('{"selectedIds":["fain_a",1]}', sent).ok);
  });

  it("отклоняет более 10 id", () => {
    const ids = Array.from({ length: 11 }, (_, i) => `fain_${i}`);
    assert.ok(!parseSelectionResponse(JSON.stringify({ selectedIds: ids }), new Set(ids)).ok);
  });

  it("пустой selectedIds — llm-empty-selection, а не валидный ответ", () => {
    const parsed = parseSelectionResponse('{"selectedIds":[]}', sent);
    assert.ok(!parsed.ok);
    assert.ok(parsed.empty);
    assert.strictEqual(parsed.reason, "llm-empty-selection");
  });
});

describe("selectAiNewsItems", () => {
  const apiKey = "test-key";

  it("без кандидатов — no-candidates, 0 вызовов LLM", async () => {
    const { stub, calls } = llmStub();
    const res = await selectAiNewsItems([], [], { apiKey, fetchImpl: stub });
    assert.strictEqual(res.status, "no-candidates");
    assert.strictEqual(res.reason, "no-candidates");
    assert.strictEqual(res.sentToLlm, 0);
    assert.deepStrictEqual(res.selected, []);
    assert.strictEqual(calls(), 0);
  });

  it("без NVIDIA_API_KEY — fail-closed/no-api-key, 0 вызовов fetch", async () => {
    const { stub, calls } = llmStub({ ids: ["fain_x"] });
    const res = await selectAiNewsItems([makeItem({ id: "fain_x", title: "X", summary: "summary" })], [], { apiKey: "", fetchImpl: stub });
    assert.strictEqual(res.status, "fail-closed");
    assert.strictEqual(res.reason, "no-api-key");
    assert.deepStrictEqual(res.selected, []);
    assert.strictEqual(res.sentToLlm, 0);
    assert.strictEqual(calls(), 0);
  });

  it("валидный ИИ-кандидат выбран ровно он, порядок кандидатов сохраняется", async () => {
    const c1 = makeItem({ id: "fain_a", title: "Anthropic releases Claude 4", publishedAtOffset: 0 });
    const c2 = makeItem({ id: "fain_b", title: "Google ships Gemini 2", publishedAtOffset: 1 });
    const c3 = makeItem({ id: "fain_c", title: "OpenAI o3 research", publishedAtOffset: 2 });
    const { stub, calls, payloads } = llmStub({ ids: ["fain_c", "fain_a"] });

    const res = await selectAiNewsItems([c1, c2, c3], [], { apiKey, fetchImpl: stub });

    assert.strictEqual(res.status, "ok");
    assert.strictEqual(res.reason, null);
    assert.strictEqual(res.sentToLlm, 3);
    assert.strictEqual(calls(), 1);
    assert.deepStrictEqual(res.selected.map(i => i.id), ["fain_a", "fain_c"]); // порядок кандидатов, а не порядок LLM
    const p = payloads();
    assert.deepStrictEqual(p.map(i => i.id), ["fain_a", "fain_b", "fain_c"]);
    assert.deepStrictEqual(Object.keys(p[0]), ["id", "title", "snippet", "source", "publishedAt", "radar"]);
    assert.strictEqual(p[0].snippet, c1.summary.slice(0, 450));
    assert.ok(p[0].title.includes("Claude 4"));
  });

  it("фикстура #247 (Nothing Headphone $109, реклама) исключена рубрикой; кандидата видно в промпте", async () => {
    const ad = makeItem({
      id: "fain_ad",
      title: "Отличные Nothing Headphone (a) сейчас стоят всего $109",
      summary: "Скидка Amazon на наушники Nothing Headphone (a) — всего $109. Партнёрская ссылка, купите сейчас.",
      source: "9to5Google",
      publishedAtOffset: 0
    });
    const { stub, calls, payloads } = llmStub({ ids: [] });

    const res = await selectAiNewsItems([ad], [], { apiKey, fetchImpl: stub });

    assert.strictEqual(res.status, "fail-closed");
    assert.strictEqual(res.reason, "llm-empty-selection");
    assert.deepStrictEqual(res.selected, []);
    assert.strictEqual(calls(), 1);
    const p = payloads();
    assert.ok(p.some(i => i.id === "fain_ad" && i.title.includes("Nothing Headphone") && i.snippet.includes("$109")), "кандидат #247 должен быть в промпте с title+snippet");
  });

  it("перефразы одного события с isSimilarTitle < 0.5 — выбран один кандидат", async () => {
    const t1 = "Anthropic releases new Claude model with computer use";
    const t2 = "Claude 4 is now generally available via API";
    assert.ok(isSimilarTitle(t1, t2) < 0.5, "этап A таких перефраз не разделяет");

    const c1 = makeItem({ id: "fain_p1", title: t1, source: "Anthropic & Claude Radar", publishedAtOffset: 0 });
    const c2 = makeItem({ id: "fain_p2", title: t2, source: "Anthropic & Claude Radar", publishedAtOffset: 0 });
    const { stub } = llmStub({ ids: ["fain_p1"] });

    const res = await selectAiNewsItems([c1, c2], [], { apiKey, fetchImpl: stub });

    assert.strictEqual(res.status, "ok");
    assert.strictEqual(res.selected.length, 1);
    assert.strictEqual(res.selected[0].id, "fain_p1");
  });

  it("событие уже опубликовано за ≤7 дней — 0 новых, контекст есть в промпте", async () => {
    const existing = [makeItem({ id: "fain_old", title: "Google ships Gemini 2", summary: "старая запись", publishedAtOffset: 10, url: "https://example.com/old" })];
    const cand = makeItem({ id: "fain_new", title: "Google ships Gemini 2: подробности", publishedAtOffset: 0 }); // разница 10 часов ≤ 7 дней
    const { stub, calls, context } = llmStub({ ids: [] });

    const res = await selectAiNewsItems([cand], existing, { apiKey, fetchImpl: stub });

    assert.strictEqual(res.status, "fail-closed");
    assert.strictEqual(res.reason, "llm-empty-selection");
    assert.deepStrictEqual(res.selected, []);
    assert.strictEqual(calls(), 1);
    assert.strictEqual(context().length, 1);
    assert.strictEqual(context()[0].title, "Google ships Gemini 2");
    assert.ok(context()[0].source && context()[0].publishedAt);
  });

  it("сюжет старше 7 дней не считается уже опубликованным (контекста в промпте нет)", async () => {
    const existing = [makeItem({ id: "fain_old", title: "Google ships Gemini 2", summary: "старая запись", publishedAtOffset: 8 * 24, url: "https://example.com/old" })]; // 8 дней назад
    const cand = makeItem({ id: "fain_new", title: "Google ships Gemini 2: подробности", publishedAtOffset: 0 });
    const { stub, context } = llmStub({ ids: ["fain_new"] });

    const res = await selectAiNewsItems([cand], existing, { apiKey, fetchImpl: stub });

    assert.strictEqual(res.status, "ok");
    assert.deepStrictEqual(res.selected.map(i => i.id), ["fain_new"]);
    assert.strictEqual(context().length, 0, "событие старше 7 дней не попадает в already published");
  });

  it("direct + radar одного события: пост-фильтр выбрасывает radar, остаётся direct", async () => {
    const direct = makeItem({ id: "fain_d", title: "Google releases Gemini Decision 2 model", source: "TechCrunch AI", publishedAtOffset: 0 });
    const radar = makeItem({ id: "fain_r", title: "Google releases Gemini Decision 2 model — подробности", source: "Gemini & Frontier Radar", publishedAtOffset: 0 });
    assert.ok(isRadarSource(radar.source));
    assert.ok(!isRadarSource(direct.source));
    assert.ok(isSimilarTitle(direct.title, radar.title) >= 0.5);

    const { stub } = llmStub({ ids: ["fain_d", "fain_r"] });
    const res = await selectAiNewsItems([direct, radar], [], { apiKey, fetchImpl: stub });

    assert.strictEqual(res.status, "ok");
    assert.deepStrictEqual(res.selected.map(i => i.id), ["fain_d"]);
    assert.strictEqual(res.droppedRadarDup, 1);
  });

  it("более 45 кандидатов: в LLM уходит 45 по сортировке, выбрано ≤ 10", async () => {
    const candidates = Array.from({ length: 50 }, (_, i) => makeItem({ id: `fain_n${i}`, title: `AI release ${i}`, publishedAtOffset: i }));
    const top10 = candidates.slice(0, 10).map(i => i.id);
    const { stub, calls, payloads } = llmStub({ ids: top10 });

    const res = await selectAiNewsItems(candidates, [], { apiKey, fetchImpl: stub });

    assert.strictEqual(res.status, "ok");
    assert.strictEqual(res.sentToLlm, 45);
    assert.strictEqual(calls(), 1);
    assert.ok(res.selected.length <= 10);
    assert.deepStrictEqual(res.selected.map(i => i.id), top10);
    const p = payloads();
    assert.strictEqual(p.length, 45);
    assert.strictEqual(p[44].id, "fain_n44");
    assert.ok(!p.some(i => i.id === "fain_n49"), "самые старые 5 кандидатов не попали в LLM");
  });

  it("payload не содержит url и полного текста статьи", async () => {
    const cand = makeItem({ id: "fain_s", title: "Title", summary: "x".repeat(600), publishedAtOffset: 0 });
    const { stub, payloads } = llmStub({ ids: ["fain_s"] });
    await selectAiNewsItems([cand], [], { apiKey, fetchImpl: stub });
    const p = payloads()[0];
    assert.strictEqual(p.snippet.length, 450);
    assert.strictEqual(p.snippet, "x".repeat(450));
    assert.ok(!("url" in p));
  });

  const failClosed = [
    { name: "fetch вернул null (сеть/таймаут)", mode: "null", reason: "llm-unavailable" },
    { name: "HTTP-ошибка 502", mode: "http-error", reason: "llm-unavailable" },
    { name: "пустой ответ модели", mode: "empty", reason: "llm-unavailable" },
    { name: "ответ не JSON", mode: "raw", raw: "not json", reason: "llm-invalid-response" },
    { name: "битая схема {}", mode: "raw", raw: "{}", reason: "llm-invalid-response" },
    { name: "пустой selectedIds", mode: "json", ids: [], reason: "llm-empty-selection" },
    { name: "неизвестный id", mode: "json", ids: ["fain_unknown"], reason: "llm-invalid-response" },
    { name: "дубликаты id", mode: "json", ids: ["fain_x", "fain_x"], reason: "llm-invalid-response" }
  ];

  for (const caze of failClosed) {
    it(`fail-closed: ${caze.name} → selected пуст (${caze.reason})`, async () => {
      const cand = makeItem({ id: "fain_x", title: "Anthropic выпускает модель Claude", publishedAtOffset: 0 });
      const { stub, calls } = llmStub({ mode: caze.mode, ids: caze.ids, raw: caze.raw });
      const res = await selectAiNewsItems([cand], [], { apiKey, fetchImpl: stub });

      assert.strictEqual(res.status, "fail-closed");
      assert.strictEqual(res.reason, caze.reason);
      assert.deepStrictEqual(res.selected, []);
      assert.strictEqual(calls(), 1, "ровно один вызов fetch при наличии кандидатов");
    });
  }

  it("fail-closed: 11 id в ответе → битый ответ, selected пуст", async () => {
    const candidates = Array.from({ length: 12 }, (_, i) => makeItem({ id: `fain_m${i}`, title: `Item ${i}`, publishedAtOffset: i }));
    const { stub, calls } = llmStub({ ids: candidates.slice(0, 11).map(i => i.id) });
    const res = await selectAiNewsItems(candidates, [], { apiKey, fetchImpl: stub });

    assert.strictEqual(res.status, "fail-closed");
    assert.strictEqual(res.reason, "llm-invalid-response");
    assert.deepStrictEqual(res.selected, []);
    assert.strictEqual(calls(), 1);
  });

  it("fail-closed не добирается эвристикой: существующие item не подменяют выбор LLM", async () => {
    const existing = [makeItem({ id: "fain_existing", title: "Существующее в ленте", summary: "есть", publishedAtOffset: 0, url: "https://example.com/existing" })];
    const cand = makeItem({ id: "fain_new", title: "Новый ИИ-релиз", publishedAtOffset: 0 });
    const { stub } = llmStub({ ids: [] }); // LLM ничего не выбрала
    const res = await selectAiNewsItems([cand], existing, { apiKey, fetchImpl: stub });

    assert.strictEqual(res.status, "fail-closed");
    assert.strictEqual(res.reason, "llm-empty-selection");
    assert.deepStrictEqual(res.selected, []);
    assert.strictEqual(res.sentToLlm, 1);
  });
});
