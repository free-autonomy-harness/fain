import { describe, it } from "node:test";
import { strict as assert } from "node:assert";
import {
  fetchNvidia,
  enhanceWithNvidia,
  NVIDIA_DEFAULT_MODEL,
  NVIDIA_TIMEOUT_MS,
  MAX_NVIDIA_CALLS
} from "../scripts/update_news.mjs";

const KEY = "test-nvidia-key-abcdefghijklmnop";
const ENDPOINT = "https://integrate.api.nvidia.com/v1/chat/completions";
const SILENT_LOGGER = { warn: () => {} };

function responseWithText(text) {
  return {
    ok: true,
    status: 200,
    json: async () => ({ choices: [{ message: { content: text } }] })
  };
}

function makeItem(index, analysis = "") {
  return {
    id: `fain_${index}`,
    title: `News ${index}`,
    url: `https://example.com/${index}`,
    source: "Test Source",
    summary: `RSS summary ${index}`,
    analysis,
    publishedAt: new Date(Date.UTC(2026, 11, 1, index)).toISOString()
  };
}

describe("fetchNvidia", () => {
  it("отправляет OpenAI-compatible request с default моделью и одним Bearer-ключом", async () => {
    const previousModel = process.env.NVIDIA_MODEL;
    delete process.env.NVIDIA_MODEL;
    const calls = [];
    try {
      const text = await fetchNvidia(KEY, "Проанализируй новость", {
        fetchImpl: async (url, init) => {
          calls.push({ url, init });
          return responseWithText("  Краткий анализ  ");
        },
        logger: SILENT_LOGGER
      });

      assert.strictEqual(text, "Краткий анализ");
      assert.strictEqual(calls.length, 1);
      assert.strictEqual(calls[0].url, ENDPOINT);
      assert.strictEqual(calls[0].init.method, "POST");
      assert.strictEqual(calls[0].init.headers.Authorization, `Bearer ${KEY}`);
      assert.strictEqual(calls[0].init.headers["Content-Type"], "application/json");
      assert.ok(calls[0].init.signal instanceof AbortSignal);
      assert.deepEqual(JSON.parse(calls[0].init.body), {
        model: NVIDIA_DEFAULT_MODEL,
        messages: [{ role: "user", content: "Проанализируй новость" }]
      });
      assert.strictEqual(NVIDIA_DEFAULT_MODEL, "nvidia/nemotron-3.5-super-vl-120b-a12b");
      assert.strictEqual(NVIDIA_TIMEOUT_MS, 20000);
    } finally {
      if (previousModel === undefined) delete process.env.NVIDIA_MODEL;
      else process.env.NVIDIA_MODEL = previousModel;
    }
  });

  it("поддерживает override через env NVIDIA_MODEL", async () => {
    const previousModel = process.env.NVIDIA_MODEL;
    process.env.NVIDIA_MODEL = "custom/model";
    let body;
    try {
      await fetchNvidia(KEY, "prompt", {
        fetchImpl: async (_url, init) => {
          body = JSON.parse(init.body);
          return responseWithText("analysis");
        },
        logger: SILENT_LOGGER
      });
      assert.strictEqual(body.model, "custom/model");
    } finally {
      if (previousModel === undefined) delete process.env.NVIDIA_MODEL;
      else process.env.NVIDIA_MODEL = previousModel;
    }
  });

  it("HTTP-ошибки, включая недоступную модель, возвращают null без throw", async () => {
    const logs = [];
    for (const status of [401, 404, 503]) {
      const result = await fetchNvidia(KEY, "prompt", {
        fetchImpl: async () => ({
          ok: false,
          status,
          json: async () => { throw new Error("error body must not be required"); }
        }),
        logger: { warn: message => logs.push(String(message)) }
      });
      assert.strictEqual(result, null);
    }
    assert.strictEqual(logs.length, 3);
    assert.ok(logs.some(line => line.includes("404")));
    assert.ok(!logs.join("\n").includes(KEY));
  });

  it("сетевая ошибка и битый JSON — fail-soft, ключ не попадает в лог", async () => {
    const logs = [];
    const logger = { warn: message => logs.push(String(message)) };
    const network = await fetchNvidia(KEY, "prompt", {
      fetchImpl: async () => { throw new Error(`failed Authorization Bearer ${KEY}`); },
      logger
    });
    const malformed = await fetchNvidia(KEY, "prompt", {
      fetchImpl: async () => ({
        ok: true,
        status: 200,
        json: async () => { throw new Error(`bad JSON ${KEY}`); }
      }),
      logger
    });
    assert.strictEqual(network, null);
    assert.strictEqual(malformed, null);
    assert.strictEqual(logs.length, 2);
    assert.ok(!logs.join("\n").includes(KEY));
  });

  it("прерывает зависший запрос по timeout и не бросает ошибку", async () => {
    const logs = [];
    const result = await fetchNvidia(KEY, "prompt", {
      timeoutMs: 5,
      fetchImpl: async (_url, { signal }) => new Promise((_resolve, reject) => {
        signal.addEventListener("abort", () => {
          const error = new Error("aborted");
          error.name = "AbortError";
          reject(error);
        }, { once: true });
      }),
      logger: { warn: message => logs.push(String(message)) }
    });
    assert.strictEqual(result, null);
    assert.ok(logs.some(line => line.includes("таймаут")));
    assert.ok(!logs.join("\n").includes(KEY));
  });
});

describe("enhanceWithNvidia", () => {
  it("без NVIDIA_API_KEY не вызывает API и сохраняет RSS summary", async () => {
    const items = [makeItem(1)];
    let calls = 0;
    const result = await enhanceWithNvidia(items, {
      apiKey: "",
      fetchImpl: async () => {
        calls++;
        return responseWithText("should not be used");
      }
    });
    assert.strictEqual(result, items);
    assert.strictEqual(calls, 0);
    assert.strictEqual(items[0].summary, "RSS summary 1");
    assert.strictEqual(items[0].analysis, "");
  });

  it("заполняет analysis нового item и не перезаписывает существующий", async () => {
    const items = [makeItem(1, "Уже готовый анализ"), makeItem(2)];
    const prompts = [];
    await enhanceWithNvidia(items, {
      apiKey: KEY,
      fetchImpl: async (_url, init) => {
        prompts.push(JSON.parse(init.body).messages[0].content);
        return responseWithText("Новый анализ");
      },
      logger: SILENT_LOGGER
    });
    assert.strictEqual(prompts.length, 1);
    assert.ok(prompts[0].includes("Заголовок: News 2"));
    assert.ok(!prompts[0].includes("Заголовок: News 1"));
    assert.strictEqual(items[0].analysis, "Уже готовый анализ");
    assert.strictEqual(items[1].analysis, "Новый анализ");
  });

  it("вызывает ИИ только для 10 самых свежих item", async () => {
    const items = Array.from({ length: 12 }, (_, index) => makeItem(index));
    const titles = [];
    await enhanceWithNvidia(items, {
      apiKey: KEY,
      fetchImpl: async (_url, init) => {
        const prompt = JSON.parse(init.body).messages[0].content;
        const title = prompt.match(/^Заголовок: (.*)$/m)[1];
        titles.push(title);
        return responseWithText(`Analysis ${title}`);
      },
      logger: SILENT_LOGGER
    });

    assert.strictEqual(MAX_NVIDIA_CALLS, 10);
    assert.strictEqual(titles.length, 10);
    assert.deepEqual(titles, Array.from({ length: 10 }, (_, index) => `News ${11 - index}`));
    for (let index = 0; index < items.length; index++) {
      assert.strictEqual(
        items[index].analysis,
        index < 2 ? "" : `Analysis News ${index}`
      );
    }
  });

  it("ошибка API оставляет item без analysis и не валит прогон", async () => {
    const items = [makeItem(1)];
    await assert.doesNotReject(enhanceWithNvidia(items, {
      apiKey: KEY,
      fetchImpl: async () => ({ ok: false, status: 404, json: async () => ({}) }),
      logger: SILENT_LOGGER
    }));
    assert.strictEqual(items[0].analysis, "");
    assert.strictEqual(items[0].summary, "RSS summary 1");
  });
});
