import { markNewsIdAsRead, t } from "./data.js";

const BUCKET_KEYS = ["today", "yesterday", "week", "month"];

export function plural(n, forms) {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 14) return forms[2];
  if (mod10 === 1) return forms[0];
  if (mod10 >= 2 && mod10 <= 4) return forms[1];
  return forms[2];
}

export function formatNewsCount(visible, total, dict) {
  if (visible === 0) return "";

  const locale = dict?.locale || "ru-RU";

  if (locale.startsWith("ru")) {
    const forms = dict?.newsCount?.forms || ["новость", "новости", "новостей"];
    const visibleStr = `${visible} ${plural(visible, forms)}`;
    if (total > visible) {
      return `${visibleStr} из ${total}`;
    }
    return visibleStr;
  }

  if (locale.startsWith("en")) {
    const singular = dict?.newsCount?.singular || "news item";
    const pluralForm = dict?.newsCount?.plural || "news items";
    const visibleStr = visible === 1 ? `1 ${singular}` : `${visible} ${pluralForm}`;
    if (total > visible) {
      return `${visibleStr} of ${total}`;
    }
    return visibleStr;
  }

  if (locale.startsWith("zh")) {
    const unit = dict?.newsCount?.unit || "条资讯";
    const visibleStr = `${visible}${unit}`;
    if (total > visible) {
      return `${visibleStr} / ${total}`;
    }
    return visibleStr;
  }

  return String(visible);
}

export function getRelativeTime(isoDate, dict, now = new Date()) {
  const d = new Date(isoDate);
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

export function sortItemsByDate(items, order = "newest") {
  if (!Array.isArray(items)) return [];

  const validItems = [];
  const invalidItems = [];

  for (const item of items) {
    const ts = item?.publishedAt ? new Date(item.publishedAt).getTime() : NaN;
    if (Number.isFinite(ts)) {
      validItems.push({ item, ts });
    } else {
      invalidItems.push(item);
    }
  }

  validItems.sort((a, b) => {
    const diff = a.ts - b.ts;
    return order === "oldest" ? diff : -diff;
  });

  return [...validItems.map(v => v.item), ...invalidItems];
}

export function renderFeed(allItems, readMap, sortOrder = "newest") {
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

  // Создаём/обновляем панель инструментов над лентой
  ensureFeedToolbar(sortOrder, (newOrder) => {
    renderFeed(allItems, readMap, newOrder);
  });

  const unreadItems = allItems.filter(item => !readMap[item.id]);
  const totalItems = allItems.length;
  const visibleItems = unreadItems.length;

  if (unreadItems.length === 0) {
    feedEl.innerHTML = `<div class="status-line">${dict.allRead}</div>`;
    updateFeedCount(0, totalItems);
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
    let itemsInBucket = grouped[key];
    if (!itemsInBucket || itemsInBucket.length === 0) continue;

    // Сортируем элементы внутри группы по дате
    itemsInBucket = sortItemsByDate(itemsInBucket, sortOrder);

    const groupSection = document.createElement("div");
    groupSection.className = "time-group";
    groupSection.dataset.bucket = key;

    const divider = document.createElement("div");
    divider.className = "time-divider";
    divider.textContent = dict.buckets[key] || dict.buckets.week || key;
    groupSection.appendChild(divider);

    for (const item of itemsInBucket) {
      const isOpen = openAnalysisIds.has(item.id);
      groupSection.appendChild(createNewsCard(item, dict, isOpen, totalItems));
    }

    feedEl.appendChild(groupSection);
  }

  updateFeedCount(visibleItems, totalItems);
}

export function showEmptyFeedStatus() {
  const feedEl = document.getElementById("news-feed");
  if (feedEl) {
    const dict = t();
    feedEl.innerHTML = `<div class="status-line">${dict.emptyFeed}</div>`;
    updateFeedCount(0, 0);
  }
}

export function updateFooterTimestamp(isoDate) {
  const el = document.getElementById("updated-date");
  if (!el || !isoDate) return;

  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return;

  const dict = t();
  el.textContent = getRelativeTime(isoDate, dict);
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

function createNewsCard(item, dict, isAnalysisOpen = false, totalCount = 0) {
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
    markAsReadAndRemove(item.id, article, totalCount);
  });

  // 4. Ссылка «источник» справа снизу + относительное время публикации
  const metaRow = document.createElement("div");
  metaRow.className = "news-meta";

  // Относительное время публикации
  if (item.publishedAt) {
    const timeEl = document.createElement("time");
    timeEl.className = "news-relative";
    timeEl.dateTime = item.publishedAt;
    timeEl.textContent = getRelativeTime(item.publishedAt, dict);
    // title — абсолютная дата/время в локали
    const d = new Date(item.publishedAt);
    if (!Number.isNaN(d.getTime())) {
      timeEl.title = d.toLocaleString(dict.locale || "ru-RU", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit"
      });
    }
    // Клик по времени не отмечает новость прочитанной
    timeEl.addEventListener("click", e => e.stopPropagation());
    metaRow.appendChild(timeEl);
  }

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

function markAsReadAndRemove(id, articleEl, totalCount = 0) {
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

    // Обновляем счётчик после удаления
    const visibleCount = feedEl?.querySelectorAll(".news-item").length || 0;
    updateFeedCount(visibleCount, totalCount);
  }, 340);
}

function ensureFeedToolbar(currentOrder, onChange) {
  let toolbar = document.getElementById("feed-toolbar");

  if (!toolbar) {
    toolbar = document.createElement("div");
    toolbar.id = "feed-toolbar";
    toolbar.className = "feed-toolbar";

    const feedEl = document.getElementById("news-feed");
    if (feedEl && feedEl.parentNode) {
      feedEl.parentNode.insertBefore(toolbar, feedEl);
    }
  }

  const dict = t();

  // Создаём/обновляем счётчик новостей
  let countEl = toolbar.querySelector("#feed-count");
  if (!countEl) {
    countEl = document.createElement("span");
    countEl.id = "feed-count";
    countEl.className = "feed-count";
    countEl.setAttribute("aria-hidden", "true");
    toolbar.insertBefore(countEl, toolbar.firstChild);
  }

  const labelId = "feed-sort-label";

  if (!toolbar.querySelector(`#${labelId}`)) {
    const label = document.createElement("label");
    label.id = labelId;
    label.className = "feed-toolbar-label";
    label.setAttribute("aria-label", dict.feedSortLabel || "Порядок сортировки новостей");
    label.htmlFor = "feed-sort-select";

    const select = document.createElement("select");
    select.id = "feed-sort-select";
    select.className = "feed-toolbar-select";
    select.setAttribute("aria-labelledby", labelId);

    const options = [
      { value: "newest", label: dict.feedSortNewest || "Сначала новые" },
      { value: "oldest", label: dict.feedSortOldest || "Сначала старые" }
    ];

    for (const opt of options) {
      const option = document.createElement("option");
      option.value = opt.value;
      option.textContent = opt.label;
      if (opt.value === currentOrder) option.selected = true;
      select.appendChild(option);
    }

    select.addEventListener("change", (e) => {
      onChange(e.target.value);
    });

    label.appendChild(select);
    toolbar.appendChild(label);
  } else {
    const select = toolbar.querySelector("#feed-sort-select");
    if (select) {
      select.value = currentOrder;
    }
  }
}

function updateFeedCount(visible, total) {
  const countEl = document.getElementById("feed-count");
  if (!countEl) return;

  const dict = t();
  const text = formatNewsCount(visible, total, dict);

  if (text === "") {
    countEl.style.display = "none";
  } else {
    countEl.style.display = "";
    countEl.textContent = text;
  }
}