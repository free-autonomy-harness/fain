import { markNewsIdAsRead, t } from "./data.js";

const BUCKET_KEYS = ["today", "yesterday", "week", "month"];

export function renderFeed(allItems, readMap) {
  const feedEl = document.getElementById("news-feed");
  if (!feedEl) return;

  const dict = t();

  // Сохраняем ID карточек, у которых уже был открыт блок ИИ-анализа
  const openAnalysisIds = new Set();
  feedEl.querySelectorAll(".news-item").forEach(card => {
    const wrap = card.querySelector(".news-analysis-wrap");
    if (wrap && wrap.classList.contains("open") && card.dataset.id) {
      openAnalysisIds.add(card.dataset.id);
    }
  });

  const unreadItems = allItems.filter(item => !readMap[item.id]);

  if (unreadItems.length === 0) {
    feedEl.innerHTML = `<div class="status-line">${dict.allRead}</div>`;
    updateFeedCount(0, allItems.length);
    return;
  }

  const grouped = {
    today: [],
    yesterday: [],
    week: [],
    month: []
  };

  for (const item of unreadItems) {
    const bucket = getTimeBucketKey(item.publishedAt);
    grouped[bucket].push(item);
  }

  feedEl.innerHTML = "";

  for (const key of BUCKET_KEYS) {
    const itemsInBucket = grouped[key];
    if (!itemsInBucket || itemsInBucket.length === 0) continue;

    const groupSection = document.createElement("div");
    groupSection.className = "time-group";
    groupSection.dataset.bucket = key;

    const divider = document.createElement("div");
    divider.className = "time-divider";
    divider.textContent = dict.buckets[key] || dict.buckets.week || key;
    groupSection.appendChild(divider);

    for (const item of itemsInBucket) {
      const isOpen = openAnalysisIds.has(item.id);
      groupSection.appendChild(createNewsCard(item, dict, isOpen));
    }

    feedEl.appendChild(groupSection);
  }

  updateFeedCount(unreadItems.length, allItems.length);
}

export function showEmptyFeedStatus() {
  const feedEl = document.getElementById("news-feed");
  if (feedEl) {
    const dict = t();
    feedEl.innerHTML = `<div class="status-line">${dict.emptyFeed}</div>`;
    updateFeedCount(0, 0);
  }
}

let lastFeedTotal = 0;

// Чистая функция форматирования счётчика: «12 новостей» / «12 новостей из 20».
// visible — отрисованные карточки (после фильтров), total — всего в текущей выборке.
// ru — склонения через тот же plural, что и прочие тексты в feed.js;
// en/zh — простая форма из словаря dict. visible === 0 -> пустая строка.
export function formatNewsCount(visible, total, dict) {
  if (!visible) return "";

  const forms = dict && dict.newsCount;
  let text;
  if (Array.isArray(forms)) {
    text = `${visible} ${plural(visible, forms)}`;
  } else if (typeof forms === "string") {
    text = `${visible} ${forms}`;
  } else {
    text = String(visible);
  }

  if (total && total > visible) {
    const totalLabel = dict && dict.newsCountTotal;
    text += typeof totalLabel === "string"
      ? ` ${totalLabel.replace("%s", String(total))}`
      : ` ${total}`;
  }

  return text;
}

// Элемент счётчика создаётся лениво: уже существующий #feed-toolbar/#feed-count
// в разметке переиспользуется, а не перезаписывается. Счётчик — сосед
// #news-feed (не внутри aria-live зоны) с aria-hidden, чтобы не дублировать
// объявления ленты скринридеру.
function ensureFeedCountElement() {
  let toolbar = document.getElementById("feed-toolbar");
  if (!toolbar) {
    toolbar = document.createElement("div");
    toolbar.id = "feed-toolbar";
    toolbar.setAttribute("aria-hidden", "true");
    const feedEl = document.getElementById("news-feed");
    if (feedEl && feedEl.parentNode) {
      feedEl.parentNode.insertBefore(toolbar, feedEl);
    } else {
      document.body.appendChild(toolbar);
    }
  }
  let countEl = toolbar.querySelector("#feed-count");
  if (!countEl) {
    countEl = document.createElement("span");
    countEl.id = "feed-count";
    countEl.setAttribute("aria-hidden", "true");
    toolbar.appendChild(countEl);
  }
  return { toolbar, countEl };
}

export function updateFeedCount(visible, total) {
  lastFeedTotal = total;
  const text = formatNewsCount(visible, total, t());

  if (!text) {
    const toolbar = document.getElementById("feed-toolbar");
    if (toolbar) toolbar.hidden = true;
    return;
  }

  const { toolbar, countEl } = ensureFeedCountElement();
  countEl.textContent = text;
  toolbar.hidden = false;
}

export function updateFooterTimestamp(isoDate) {
  const el = document.getElementById("updated-date");
  if (!el || !isoDate) return;

  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return;

  const dict = t();
  el.textContent = getRelativeTime(isoDate, dict);
}

function plural(n, forms) {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 14) return forms[2];
  if (mod10 === 1) return forms[0];
  if (mod10 >= 2 && mod10 <= 4) return forms[1];
  return forms[2];
}

function getRelativeTime(isoDate, dict) {
  const d = new Date(isoDate);
  const now = new Date();
  const diffMs = now - d;
  const diffMin = Math.floor(diffMs / 60000);
  const diffHour = Math.floor(diffMin / 60);
  const diffDay = Math.floor(diffHour / 24);

  if (diffMin < 1) return dict.time.justNow;

  if (diffMin < 60) {
    if (dict.locale === "ru-RU") return `${diffMin} ${plural(diffMin, dict.time.minutes)}`;
    return `${diffMin} ${dict.time.minutes}`;
  }

  if (diffHour < 24) {
    if (dict.locale === "ru-RU") return `${diffHour} ${plural(diffHour, dict.time.hours)}`;
    return `${diffHour} ${dict.time.hours}`;
  }

  if (diffDay <= 30) {
    if (dict.locale === "ru-RU") return `${diffDay} ${plural(diffDay, dict.time.days)}`;
    return `${diffDay} ${dict.time.days}`;
  }

  return d.toLocaleString(dict.locale || "ru-RU", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  });
}

function getTimeBucketKey(publishedAtIso) {
  const itemDate = new Date(publishedAtIso);
  const now = new Date();

  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfYesterday = startOfToday - 24 * 60 * 60 * 1000;
  const startOfWeek = startOfToday - 7 * 24 * 60 * 60 * 1000;

  const ts = itemDate.getTime();

  if (ts >= startOfToday) return "today";
  if (ts >= startOfYesterday) return "yesterday";
  if (ts >= startOfWeek) return "week";
  return "month";
}

function createNewsCard(item, dict, isAnalysisOpen = false) {
  const article = document.createElement("article");
  article.className = "news-item";
  article.dataset.id = item.id;

  // 1. Тег выше заголовка (с переводом по словарю)
  if (item.tag && item.tag.trim() !== "") {
    const rawTag = item.tag.trim().toLowerCase();
    const localizedTag = dict.tags?.[rawTag] || item.tag.trim();
    const tagEl = document.createElement("span");
    tagEl.className = "news-tag";
    tagEl.textContent = localizedTag;
    article.appendChild(tagEl);
  }

  // 2. Заголовок-гиперссылка, раскрывающая ИИ-анализ.
  // Русская версия по умолчанию: title_ru/summary_ru с fallback на оригинал.
  const titleLink = document.createElement("a");
  titleLink.href = "#ai-analysis";
  titleLink.className = "news-title" + (isAnalysisOpen ? " active" : "");
  titleLink.textContent = item.title_ru || item.title;

  const analysisWrap = document.createElement("div");
  analysisWrap.className = "news-analysis-wrap" + (isAnalysisOpen ? " open" : "");

  const analysisBox = document.createElement("div");
  analysisBox.className = "news-analysis";

  const analysisLabel = document.createElement("span");
  analysisLabel.className = "analysis-label";
  analysisLabel.textContent = dict.aiAnalysis;

  const analysisText = document.createElement("p");
  analysisText.textContent = item.analysis || dict.analysisUnavailable;

  analysisBox.appendChild(analysisLabel);
  analysisBox.appendChild(analysisText);
  analysisWrap.appendChild(analysisBox);

  titleLink.addEventListener("click", e => {
    e.preventDefault();
    const isOpen = analysisWrap.classList.toggle("open");
    titleLink.classList.toggle("active", isOpen);
  });

  // 3. Описание (при клике — новость считается прочитанной и удаляется)
  const descEl = document.createElement("div");
  descEl.className = "news-description";
  descEl.title = dict.clickToMarkRead;
  descEl.textContent = item.summary_ru || item.summary;

  descEl.addEventListener("click", () => {
    markAsReadAndRemove(item.id, article);
  });

  // 4. Ссылка «источник» справа снизу
  const metaRow = document.createElement("div");
  metaRow.className = "news-meta";

  const sourceLink = document.createElement("a");
  sourceLink.className = "news-source";
  sourceLink.href = item.url;
  sourceLink.target = "_blank";
  sourceLink.rel = "noopener noreferrer";
  sourceLink.textContent = dict.source;

  metaRow.appendChild(sourceLink);

  article.appendChild(titleLink);
  article.appendChild(analysisWrap);
  article.appendChild(descEl);
  article.appendChild(metaRow);

  return article;
}

function markAsReadAndRemove(id, articleEl) {
  if (articleEl.classList.contains("terminal-collapse")) return;

  markNewsIdAsRead(id);
  articleEl.classList.add("terminal-collapse");

  setTimeout(() => {
    const parentGroup = articleEl.closest(".time-group");
    articleEl.remove();

    if (parentGroup && parentGroup.querySelectorAll(".news-item").length === 0) {
      parentGroup.remove();
    }

    const feedEl = document.getElementById("news-feed");
    if (feedEl && feedEl.querySelectorAll(".news-item").length === 0) {
      const dict = t();
      feedEl.innerHTML = `<div class="status-line">${dict.allRead}</div>`;
    }

    // Счётчик пересчитывается после скрытия карточки — без перезагрузки страницы.
    const remaining = feedEl ? feedEl.querySelectorAll(".news-item").length : 0;
    updateFeedCount(remaining, lastFeedTotal);
  }, 340);
}