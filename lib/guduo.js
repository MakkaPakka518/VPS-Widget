// lib/guduo.js — 骨朵热度榜（剧集/综艺/动漫/电影 4 分类）
const { getJson } = require("./http");
const { cleanGuduo, bjYesterday, bjStamp } = require("./util");
const tmdb = require("./tmdb");

// 骨朵新接口（2026-12 改版）：先 /api/days 取最新可用日期，再 /api/rank 取榜单。
// category：DRAMA / VARIETY / MOVIE / ANIME；sub 为子榜（电影只保留网络电影）。
const BASE = "https://d2.guduomedia.com";
const CATEGORIES = {
  "剧集": { cat: "DRAMA", sub: "ALL" },
  "综艺": { cat: "VARIETY", sub: "ALL" },
  "动漫": { cat: "ANIME", sub: "ALL" },
  "电影": { cat: "MOVIE", sub: "NETWORK_MOVIE" },
};
const MAX_TOP = 30; // 每分类取前 30
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

// 返回 { items, day }。day 用服务端「最新有数据的一天」，避免本地时区/日期对不上
async function fetchCategory(category, { cat, sub }) {
  const headers = { "User-Agent": UA };
  let day = null;

  try {
    const d = await getJson(`${BASE}/api/days?category=${cat}&sub=${sub}&type=DAILY`, headers);
    if (d.status !== 200 || !d.data || d.data.error) return { items: [], day };
    const days = d.data.days || [];
    day = d.data.max || days[days.length - 1] || null;
  } catch { return { items: [], day }; }
  if (!day) return { items: [], day };

  let r;
  try {
    r = await getJson(`${BASE}/api/rank?day=${day}&category=${cat}&sub=${sub}&type=DAILY&limit=${MAX_TOP}`, headers);
  } catch { return { items: [], day }; }
  if (r.status !== 200 || !r.data || r.data.error) return { items: [], day };

  const raw = r.data.rows || [];
  const items = raw.slice(0, MAX_TOP).map((item, i) => ({
    title: item.display_name || item.exact_name || "未知名称",
    rank: i + 1,
    heat: item.gdi || 0,
    category,
  }));
  return { items, day };
}

async function searchTv(query, apiKey) {
  const results = await tmdb.search(query, { apiKey });
  return results;
}

async function matchItem(item, apiKey) {
  const cleanT = cleanGuduo(item.title);
  const category = item.category;
  let best = null;
  let mediaType = "tv";

  if (category === "电影") {
    const res = await tmdb.search(cleanT, { apiKey, isMovie: true });
    best = res[0];
    mediaType = "movie";
  } else if (category === "剧集") {
    let res = await tmdb.search(cleanT, { apiKey });
    if (!res.length) { res = await tmdb.search(cleanT, { apiKey, isMovie: true }); mediaType = "movie"; }
    best = res[0];
  } else if (category === "综艺") {
    let res = await tmdb.search(cleanT, { apiKey });
    const variety = res.filter((r) => (r.genre_ids || []).some((g) => g === 10764 || g === 10767));
    best = (variety.length ? variety : res)[0];
  } else if (category === "动漫") {
    let res = await tmdb.search(cleanT, { apiKey });
    let anime = res.filter((r) => (r.genre_ids || []).includes(16));
    if (!anime.length) { res = await tmdb.search(cleanT, { apiKey, isMovie: true }); anime = res.filter((r) => (r.genre_ids || []).includes(16)); }
    best = anime[0];
  }

  if (!best) return null;
  const base = tmdb.buildInfo(best, { mediaType });
  return { ...item, ...base };
}

async function fetch(apiKey) {
  const categories = {};
  let usedDay = null;
  for (const [cat, conf] of Object.entries(CATEGORIES)) {
    const { items, day } = await fetchCategory(cat, conf);
    if (day && (!usedDay || day > usedDay)) usedDay = day;
    const matched = [];
    for (const item of items) {
      const info = await matchItem(item, apiKey);
      if (info) matched.push(info);
    }
    categories[cat] = matched;
  }
  return { source: "Guduo Media", billboard_date: usedDay || bjYesterday(), last_updated: bjStamp(), categories };
}

module.exports = { name: "guduo", title: "骨朵热度", fetch, fetchCategory };
