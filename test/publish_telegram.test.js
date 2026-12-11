import { describe, it } from "node:test";
import { strict as assert } from "node:assert";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  formatPost,
  truncate,
  normalizeState,
  loadState,
  applySent,
  selectNewItems,
  sendMessage,
  runPublish
} from "../scripts/publish_telegram.mjs";

// ---------- Хелперы ----------

const TOKEN = "test-token-abcdefghijklmnop";
const CHAT_ID = "@test_channel";

function makeTempDir() {
  return mkdtempSync(join(tmpdir(), "fain-tg-test-"));
}

function writeJson(path, data) {
  writeFileSync(path, JSON.stringify(data, null, 2) + "\n", "utf8");
}

function readJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

function makeItem(id, publishedAt, extra = {}) {
  return {
    id,
    title: `Новость ${id}`,
    url: `https://example.com/${id}`,
    source: "Test Source",
    publishedAt,
    summary: `Описание новости ${id}`,
    analysis: "",
    lang: "ru",
    ...extra
  };
}

// Мок fetch, возвращающий успешный ответ Bot API; запоминает вызовы.
function mockFetchOk(calls = []) {
  return async (url, init) => {
    calls.push({ url, init });
    return {
      ok: true,
      status: 200,
      json: async () => ({ ok: true, result: { message_id: calls.length } })
    };
  };
}

const SILENT_LOGGER = { info: () => {}, warn: () => {}, error: () => {} };
const NO_SLEEP = async () => {};

// ---------- Форматирование ----------

describe("formatPost", () => {
  it("собирает заголовок, summary, ИИ-анализ, источник и полную ссылку", () => {
    const text = formatPost(makeItem("fain_1", "2026-12-07T10:00:00Z", {
      analysis: "Это важно для разработчиков."
    }));
    assert.strictEqual(
      text,
      "📰 Новость fain_1\n\n" +
      "Описание новости fain_1\n\n" +
      "🤖 Это важно для разработчиков.\n\n" +
      "Источник: Test Source\n" +
      "https://example.com/fain_1"
    );
  });

  it("без analysis оставляет остальные секции и не добавляет 🤖", () => {
    const text = formatPost(makeItem("fain_1", "2026-12-07T10:00:00Z"));
    assert.strictEqual(
      text,
      "📰 Новость fain_1\n\n" +
      "Описание новости fain_1\n\n" +
      "Источник: Test Source\n" +
      "https://example.com/fain_1"
    );
    assert.ok(!text.includes("🤖"));
  });

  it("без url — ссылка не добавляется, источник остаётся", () => {
    const text = formatPost(makeItem("fain_1", "2026-12-07T10:00:00Z", { url: "" }));
    assert.ok(!text.includes("https://"));
    assert.ok(text.endsWith("Источник: Test Source"));
  });

  it("без summary — заголовок, источник и ссылка", () => {
    const text = formatPost(makeItem("fain_1", "2026-12-07T10:00:00Z", { summary: "" }));
    assert.strictEqual(
      text,
      "📰 Новость fain_1\n\nИсточник: Test Source\nhttps://example.com/fain_1"
    );
  });

  it("обрезает длинный summary до лимита с многоточием", () => {
    const long = "а".repeat(1000);
    const text = formatPost(makeItem("fain_1", "2026-12-07T10:00:00Z", { summary: long }));
    const summaryLine = text.split("\n")[2];
    assert.ok(summaryLine.length <= 500);
    assert.ok(summaryLine.endsWith("…"));
  });

  it("сжимает переводы строк в summary и analysis", () => {
    const text = formatPost(makeItem("fain_1", "2026-12-07T10:00:00Z", {
      summary: "строка1\n\nстрока2   слова",
      analysis: "анализ1\nанализ2"
    }));
    const lines = text.split("\n");
    assert.strictEqual(lines[2], "строка1 строка2 слова");
    assert.strictEqual(lines[4], "🤖 анализ1 анализ2");
  });

  it("plain text сохраняет HTML-подобный RSS/LLM-текст без parse_mode", () => {
    const text = formatPost(makeItem("fain_1", "2026-12-07T10:00:00Z", {
      title: "<b>Заголовок</b> & текст",
      summary: "<i>Summary</i> & текст",
      analysis: "<u>Анализ</u> & текст"
    }));
    assert.ok(text.includes("📰 <b>Заголовок</b> & текст"));
    assert.ok(text.includes("<i>Summary</i> & текст"));
    assert.ok(text.includes("🤖 <u>Анализ</u> & текст"));
  });

  it("при лимите 4096 сначала урезает summary/analysis и не обрезает URL", () => {
    const url = `https://example.com/${"u".repeat(3000)}`;
    const title = "т".repeat(100);
    const text = formatPost({
      title,
      summary: "ы".repeat(5000),
      analysis: "а".repeat(5000),
      source: "Test Source",
      url
    });
    assert.ok(text.length <= 4096);
    assert.ok(text.endsWith(url));
    assert.ok(text.includes(`📰 ${title}`));
    assert.ok(!text.includes("ы".repeat(500)));
    assert.ok(!text.includes("а".repeat(1000)));
  });

  it("truncate обрезает с многоточием, короткие не трогает", () => {
    assert.strictEqual(truncate("короткий", 20), "короткий");
    assert.strictEqual(truncate("abcdef", 4), "abc…");
    assert.strictEqual(truncate("abcdef", 0), "");
    assert.strictEqual(truncate("", 5), "");
    assert.strictEqual(truncate(null, 5), "");
  });
});

// ---------- Состояние ----------

describe("normalizeState / loadState / applySent", () => {
  it("нормализует битое состояние к безопасному виду", () => {
    assert.deepEqual(normalizeState(null), {
      version: 1, initialized: false, last_sent_id: null, last_sent_at: null, sent_ids: []
    });
    assert.deepEqual(normalizeState({ sent_ids: "nope", initialized: "yes" }).sent_ids, []);
    assert.ok(normalizeState({ initialized: "yes" }).initialized === false);
  });

  it("loadState переживает битый JSON", () => {
    assert.strictEqual(loadState("{oops").initialized, false);
    assert.deepEqual(loadState('{"initialized":true,"sent_ids":["a"]}').sent_ids, ["a"]);
  });

  it("applySent дописывает id и обновляет last_sent_*", () => {
    const state = normalizeState({ sent_ids: ["a"] });
    const next = applySent(state, ["b", "c"], "2026-12-09T12:00:00.000Z");
    assert.deepEqual(next.sent_ids, ["a", "b", "c"]);
    assert.strictEqual(next.last_sent_id, "c");
    assert.strictEqual(next.last_sent_at, "2026-12-09T12:00:00.000Z");
    assert.strictEqual(next.initialized, true);
  });

  it("applySent ограничивает хвост sent_ids (cap 1000)", () => {
    const state = normalizeState({ sent_ids: Array.from({ length: 1000 }, (_, i) => `id${i}`) });
    const next = applySent(state, ["new1", "new2"], "2026-12-09T12:00:00.000Z");
    assert.strictEqual(next.sent_ids.length, 1000);
    assert.strictEqual(next.sent_ids[0], "id2");
    assert.strictEqual(next.sent_ids.at(-1), "new2");
  });
});

// ---------- Дедуп ----------

describe("selectNewItems", () => {
  it("отбирает только item, которых нет в sent_ids, в хронологическом порядке", () => {
    const items = [
      makeItem("fain_new1", "2026-12-07T10:00:00Z"),
      makeItem("fain_sent", "2026-12-07T09:00:00Z"),
      makeItem("fain_new2", "2026-12-07T08:00:00Z"),
      { title: "без id", url: "https://example.com/x" },
      makeItem("fain_notitle", "2026-12-07T07:00:00Z", { title: "" })
    ];
    const state = normalizeState({ sent_ids: ["fain_sent"] });
    const fresh = selectNewItems(items, state);
    assert.deepEqual(fresh.map(i => i.id), ["fain_new2", "fain_new1"]);
  });

  it("убирает дубли id внутри самой ленты", () => {
    const items = [
      makeItem("fain_dup", "2026-12-07T10:00:00Z"),
      makeItem("fain_dup", "2026-12-07T11:00:00Z")
    ];
    const fresh = selectNewItems(items, normalizeState({}));
    assert.strictEqual(fresh.length, 1);
  });

  it("пустая лента или невалидный вход — пустой результат", () => {
    assert.deepEqual(selectNewItems(null, normalizeState({})), []);
    assert.deepEqual(selectNewItems([], null), []);
  });
});

// ---------- sendMessage ----------

describe("sendMessage", () => {
  it("успешный ответ ok:true", async () => {
    const calls = [];
    const result = await sendMessage({
      token: TOKEN, chatId: CHAT_ID, text: "привет",
      fetchImpl: mockFetchOk(calls), sleep: NO_SLEEP, maxAttempts: 1
    });
    assert.ok(result.ok);
    assert.strictEqual(calls.length, 1);
    assert.ok(calls[0].url.includes("api.telegram.org"));
    assert.deepEqual(JSON.parse(calls[0].init.body), { chat_id: CHAT_ID, text: "привет", disable_web_page_preview: false });
  });

  it("429 с retry_after: один повтор, затем успех", async () => {
    const delays = [];
    let attempt = 0;
    const result = await sendMessage({
      token: TOKEN, chatId: CHAT_ID, text: "привет",
      fetchImpl: async () => {
        attempt++;
        if (attempt === 1) {
          return { ok: false, status: 429, json: async () => ({ ok: false, parameters: { retry_after: 2 } }) };
        }
        return { ok: true, status: 200, json: async () => ({ ok: true }) };
      },
      sleep: async ms => delays.push(ms),
      maxAttempts: 2
    });
    assert.ok(result.ok);
    assert.deepEqual(delays, [2000]);
  });

  it("ok:false — возвращает ошибку без throw", async () => {
    const result = await sendMessage({
      token: TOKEN, chatId: CHAT_ID, text: "привет",
      fetchImpl: async () => ({ ok: false, status: 400, json: async () => ({ ok: false, description: "Bad Request: chat not found" }) }),
      sleep: NO_SLEEP, maxAttempts: 1
    });
    assert.ok(!result.ok);
    assert.strictEqual(result.status, 400);
    assert.ok(result.description.includes("chat not found"));
  });

  it("сетевая ошибка — fail-soft, сообщение без токена", async () => {
    const result = await sendMessage({
      token: TOKEN, chatId: CHAT_ID, text: "привет",
      fetchImpl: async () => { throw new Error(`fetch failed for bot${TOKEN}`); },
      sleep: NO_SLEEP, maxAttempts: 1
    });
    assert.ok(!result.ok);
    assert.ok(!result.description.includes(TOKEN), "токен не должен попасть в текст ошибки");
  });
});

// ---------- runPublish (сквозные сценарии) ----------

describe("runPublish", () => {
  it("нет секретов — пропуск, ни одного запроса, exit-совместимый результат", async () => {
    const calls = [];
    const logs = [];
    const dir = makeTempDir();
    const result = await runPublish({
      newsPath: join(dir, "news.json"),
      statePath: join(dir, "tg_state.json"),
      token: "", chatId: "",
      fetchImpl: mockFetchOk(calls), sleep: NO_SLEEP,
      logger: { info: () => {}, warn: msg => logs.push(String(msg)), error: () => {} }
    });
    assert.strictEqual(result.status, "skipped");
    assert.strictEqual(result.reason, "missing_secrets");
    assert.strictEqual(calls.length, 0);
    rmSync(dir, { recursive: true, force: true });
  });

  it("секреты не попадают в лог при обычной отправке", async () => {
    const calls = [];
    const logs = [];
    const logger = {
      info: msg => logs.push(String(msg)),
      warn: msg => logs.push(String(msg)),
      error: msg => logs.push(String(msg))
    };
    const dir = makeTempDir();
    const newsPath = join(dir, "news.json");
    const statePath = join(dir, "tg_state.json");
    writeJson(newsPath, { updated_at: null, sources: [], items: [makeItem("fain_1", "2026-12-07T10:00:00Z")] });
    writeJson(statePath, { initialized: true, sent_ids: [] });

    await runPublish({
      newsPath, statePath,
      token: TOKEN, chatId: CHAT_ID,
      fetchImpl: mockFetchOk(calls), sleep: NO_SLEEP, logger
    });
    const all = logs.join("\n");
    assert.ok(!all.includes(TOKEN), "токен не должен быть в логе");
    assert.ok(!all.includes(CHAT_ID), "chat id не должен быть в логе");
    rmSync(dir, { recursive: true, force: true });
  });

  it("bootstrap при первом запуске: ничего не постит, все item помечены отправленными", async () => {
    const calls = [];
    const dir = makeTempDir();
    const newsPath = join(dir, "news.json");
    const statePath = join(dir, "tg_state.json");
    writeJson(newsPath, { updated_at: null, sources: [], items: [makeItem("fain_a", "2026-12-07T10:00:00Z"), makeItem("fain_b", "2026-12-07T11:00:00Z")] });

    const result = await runPublish({
      newsPath, statePath,
      token: TOKEN, chatId: CHAT_ID,
      fetchImpl: mockFetchOk(calls), sleep: NO_SLEEP, logger: SILENT_LOGGER
    });
    assert.strictEqual(result.status, "bootstrapped");
    assert.strictEqual(calls.length, 0);
    const state = readJson(statePath);
    assert.strictEqual(state.initialized, true);
    assert.deepEqual(state.sent_ids.sort(), ["fain_a", "fain_b"]);

    // Повторный запуск после bootstrap — тоже ноль отправок (нет нового).
    const calls2 = [];
    const result2 = await runPublish({
      newsPath, statePath,
      token: TOKEN, chatId: CHAT_ID,
      fetchImpl: mockFetchOk(calls2), sleep: NO_SLEEP, logger: SILENT_LOGGER
    });
    assert.strictEqual(result2.status, "ok");
    assert.strictEqual(result2.posted, 0);
    assert.strictEqual(calls2.length, 0);
    rmSync(dir, { recursive: true, force: true });
  });

  it("публикует только новые, пишет state; повторный запуск — ноль отправок (без дублей)", async () => {
    const dir = makeTempDir();
    const newsPath = join(dir, "news.json");
    const statePath = join(dir, "tg_state.json");
    writeJson(newsPath, {
      updated_at: null,
      sources: [],
      items: [
        makeItem("fain_old", "2026-12-07T09:00:00Z"),
        makeItem("fain_new", "2026-12-07T10:00:00Z")
      ]
    });
    writeJson(statePath, { initialized: true, sent_ids: ["fain_old"] });

    const calls = [];
    const first = await runPublish({
      newsPath, statePath,
      token: TOKEN, chatId: CHAT_ID,
      fetchImpl: mockFetchOk(calls), sleep: NO_SLEEP, logger: SILENT_LOGGER
    });
    assert.strictEqual(first.status, "ok");
    assert.strictEqual(first.posted, 1);
    assert.strictEqual(calls.length, 1);
    const state = readJson(statePath);
    assert.deepEqual(state.sent_ids, ["fain_old", "fain_new"]);
    assert.strictEqual(state.last_sent_id, "fain_new");

    // Повторный запуск с тем же state: дедуп — ни одного нового поста.
    const calls2 = [];
    const second = await runPublish({
      newsPath, statePath,
      token: TOKEN, chatId: CHAT_ID,
      fetchImpl: mockFetchOk(calls2), sleep: NO_SLEEP, logger: SILENT_LOGGER
    });
    assert.strictEqual(second.posted, 0);
    assert.strictEqual(calls2.length, 0);
    rmSync(dir, { recursive: true, force: true });
  });

  it("частичный успех: state пишется только за отправленные item", async () => {
    const dir = makeTempDir();
    const newsPath = join(dir, "news.json");
    const statePath = join(dir, "tg_state.json");
    writeJson(newsPath, {
      updated_at: null,
      sources: [],
      items: [makeItem("fain_1", "2026-12-07T09:00:00Z"), makeItem("fain_2", "2026-12-07T10:00:00Z")]
    });
    writeJson(statePath, { initialized: true, sent_ids: [] });

    let call = 0;
    const result = await runPublish({
      newsPath, statePath,
      token: TOKEN, chatId: CHAT_ID,
      fetchImpl: async () => {
        call++;
        if (call === 1) return { ok: true, status: 200, json: async () => ({ ok: true }) };
        return { ok: false, status: 500, json: async () => ({ ok: false, description: "internal" }) };
      },
      sleep: NO_SLEEP, logger: SILENT_LOGGER
    });
    assert.strictEqual(result.status, "partial");
    assert.strictEqual(result.posted, 1);
    assert.strictEqual(result.failed, 1);
    const state = readJson(statePath);
    assert.deepEqual(state.sent_ids, ["fain_1"]);
    assert.ok(!state.sent_ids.includes("fain_2"));
    rmSync(dir, { recursive: true, force: true });
  });

  it("429 и сеть: процесс не падает, состояние консистентно", async () => {
    const dir = makeTempDir();
    const newsPath = join(dir, "news.json");
    const statePath = join(dir, "tg_state.json");
    writeJson(newsPath, {
      updated_at: null,
      sources: [],
      items: [
        makeItem("fain_1", "2026-12-07T09:00:00Z"),
        makeItem("fain_2", "2026-12-07T10:00:00Z"),
        makeItem("fain_3", "2026-12-07T11:00:00Z")
      ]
    });
    writeJson(statePath, { initialized: true, sent_ids: [] });

    let call = 0;
    const result = await runPublish({
      newsPath, statePath,
      token: TOKEN, chatId: CHAT_ID,
      fetchImpl: async () => {
        call++;
        if (call === 1) return { ok: true, status: 200, json: async () => ({ ok: true }) };
        if (call === 2) return { ok: false, status: 429, json: async () => ({ ok: false, description: "Too Many Requests: retry after 3", parameters: { retry_after: 3 } }) };
        throw new Error("network down");
      },
      sleep: NO_SLEEP, logger: SILENT_LOGGER
    });
    assert.strictEqual(result.status, "partial");
    assert.strictEqual(result.posted, 1);
    assert.ok(result.failed >= 1);
    const state = readJson(statePath);
    assert.deepEqual(state.sent_ids, ["fain_1"]);
    rmSync(dir, { recursive: true, force: true });
  });

  it("недоступный news.json — пропуск без падения", async () => {
    const calls = [];
    const result = await runPublish({
      newsPath: "/nonexistent/fain/news.json",
      statePath: "/nonexistent/fain/tg_state.json",
      token: TOKEN, chatId: CHAT_ID,
      fetchImpl: mockFetchOk(calls), sleep: NO_SLEEP, logger: SILENT_LOGGER
    });
    assert.strictEqual(result.status, "skipped");
    assert.strictEqual(result.reason, "news_unavailable");
    assert.strictEqual(calls.length, 0);
  });

  it("TELEGRAM_BOOTSTRAP=send при первом запуске реально отправляет", async () => {
    const dir = makeTempDir();
    const newsPath = join(dir, "news.json");
    const statePath = join(dir, "tg_state.json");
    writeJson(newsPath, { updated_at: null, sources: [], items: [makeItem("fain_a", "2026-12-07T10:00:00Z")] });

    const calls = [];
    const result = await runPublish({
      newsPath, statePath,
      token: TOKEN, chatId: CHAT_ID, bootstrap: "send",
      fetchImpl: mockFetchOk(calls), sleep: NO_SLEEP, logger: SILENT_LOGGER
    });
    assert.strictEqual(result.status, "ok");
    assert.strictEqual(result.posted, 1);
    assert.strictEqual(calls.length, 1);
    assert.strictEqual(readJson(statePath).sent_ids[0], "fain_a");
    rmSync(dir, { recursive: true, force: true });
  });

  it("bootstrap=send после тихого bootstrap: 5 последних от старых к новым и без повторов", async () => {
    const dir = makeTempDir();
    const newsPath = join(dir, "news.json");
    const statePath = join(dir, "tg_state.json");
    const newest = Date.parse("2026-12-10T12:00:00Z");
    const items = Array.from({ length: 50 }, (_, index) =>
      makeItem(`fain_${index}`, new Date(newest - index * 60 * 60 * 1000).toISOString())
    );
    writeJson(newsPath, { updated_at: null, sources: [], items });
    // Точное состояние после проблемного живого запуска: весь архив помечен,
    // хотя ни один item фактически не публиковался.
    writeJson(statePath, {
      initialized: true,
      last_sent_id: "fain_0",
      last_sent_at: "2026-12-10T13:00:00.000Z",
      sent_ids: items.map(item => item.id).reverse()
    });

    const calls = [];
    const logs = [];
    const logger = {
      info: msg => logs.push(String(msg)),
      warn: msg => logs.push(String(msg)),
      error: msg => logs.push(String(msg))
    };
    const first = await runPublish({
      newsPath, statePath, maxPosts: 50,
      token: TOKEN, chatId: CHAT_ID, bootstrap: "send",
      fetchImpl: mockFetchOk(calls), sleep: NO_SLEEP, logger,
      now: () => new Date("2026-12-10T14:00:00.000Z")
    });

    assert.strictEqual(first.status, "ok");
    assert.strictEqual(first.posted, 5);
    assert.strictEqual(calls.length, 5);
    const postedIds = calls.map(call => {
      const text = JSON.parse(call.init.body).text;
      return text.split("\n")[0].replace("📰 Новость ", "");
    });
    assert.deepEqual(postedIds, ["fain_4", "fain_3", "fain_2", "fain_1", "fain_0"]);
    assert.ok(logs.some(line => line.includes("bootstrap=send: отправлено 5")));
    assert.ok(!logs.join("\n").includes(TOKEN));
    assert.ok(!logs.join("\n").includes(CHAT_ID));

    const state = readJson(statePath);
    assert.strictEqual(state.sent_ids.length, 50);
    assert.strictEqual(new Set(state.sent_ids).size, 50);
    assert.deepEqual(state.published_ids, postedIds);
    assert.strictEqual(state.last_sent_id, "fain_0");
    assert.strictEqual(state.last_sent_at, "2026-12-10T14:00:00.000Z");

    // Обычный повторный запуск не отправляет ни один старый item.
    const regularCalls = [];
    const second = await runPublish({
      newsPath, statePath,
      token: TOKEN, chatId: CHAT_ID,
      fetchImpl: mockFetchOk(regularCalls), sleep: NO_SLEEP, logger: SILENT_LOGGER
    });
    assert.strictEqual(second.posted, 0);
    assert.strictEqual(regularCalls.length, 0);

    // Даже ошибочно повторённый bootstrap не дублирует посты и не берёт следующие 5.
    const bootstrapCalls = [];
    const third = await runPublish({
      newsPath, statePath,
      token: TOKEN, chatId: CHAT_ID, bootstrap: "send",
      fetchImpl: mockFetchOk(bootstrapCalls), sleep: NO_SLEEP, logger: SILENT_LOGGER
    });
    assert.strictEqual(third.posted, 0);
    assert.strictEqual(bootstrapCalls.length, 0);
    assert.deepEqual(readJson(statePath).published_ids, postedIds);
    rmSync(dir, { recursive: true, force: true });
  });

  it("bootstrap=send на чистом state не оставляет старый архив для обычного запуска", async () => {
    const dir = makeTempDir();
    const newsPath = join(dir, "news.json");
    const statePath = join(dir, "tg_state.json");
    const newest = Date.parse("2026-12-10T12:00:00Z");
    const items = Array.from({ length: 8 }, (_, index) =>
      makeItem(`fain_${index}`, new Date(newest - index * 60 * 60 * 1000).toISOString())
    );
    writeJson(newsPath, { updated_at: null, sources: [], items });

    const calls = [];
    const first = await runPublish({
      newsPath, statePath,
      token: TOKEN, chatId: CHAT_ID, bootstrap: "send",
      fetchImpl: mockFetchOk(calls), sleep: NO_SLEEP, logger: SILENT_LOGGER
    });
    assert.strictEqual(first.posted, 5);
    assert.strictEqual(calls.length, 5);

    const state = readJson(statePath);
    assert.strictEqual(state.initialized, true);
    assert.strictEqual(state.sent_ids.length, items.length);
    assert.strictEqual(new Set(state.sent_ids).size, items.length);
    assert.deepEqual(state.published_ids, ["fain_4", "fain_3", "fain_2", "fain_1", "fain_0"]);

    const regularCalls = [];
    const second = await runPublish({
      newsPath, statePath,
      token: TOKEN, chatId: CHAT_ID,
      fetchImpl: mockFetchOk(regularCalls), sleep: NO_SLEEP, logger: SILENT_LOGGER
    });
    assert.strictEqual(second.posted, 0);
    assert.strictEqual(regularCalls.length, 0);
    rmSync(dir, { recursive: true, force: true });
  });

  it("maxPosts ограничивает число постов за запуск, остаток уходит на следующий", async () => {
    const dir = makeTempDir();
    const newsPath = join(dir, "news.json");
    const statePath = join(dir, "tg_state.json");
    writeJson(newsPath, {
      updated_at: null,
      sources: [],
      items: [
        makeItem("fain_1", "2026-12-07T09:00:00Z"),
        makeItem("fain_2", "2026-12-07T10:00:00Z"),
        makeItem("fain_3", "2026-12-07T11:00:00Z")
      ]
    });
    writeJson(statePath, { initialized: true, sent_ids: [] });

    const calls = [];
    const first = await runPublish({
      newsPath, statePath, maxPosts: 2,
      token: TOKEN, chatId: CHAT_ID,
      fetchImpl: mockFetchOk(calls), sleep: NO_SLEEP, logger: SILENT_LOGGER
    });
    assert.strictEqual(first.posted, 2);
    assert.strictEqual(calls.length, 2);
    assert.deepEqual(readJson(statePath).sent_ids, ["fain_1", "fain_2"]);

    const calls2 = [];
    const second = await runPublish({
      newsPath, statePath, maxPosts: 2,
      token: TOKEN, chatId: CHAT_ID,
      fetchImpl: mockFetchOk(calls2), sleep: NO_SLEEP, logger: SILENT_LOGGER
    });
    assert.strictEqual(second.posted, 1);
    assert.strictEqual(calls2.length, 1);
    rmSync(dir, { recursive: true, force: true });
  });
});
