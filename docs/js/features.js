// Extra views: mood picker, poster wall, TV mode, shared lists, watched, similar titles, fun stats.
import { store, loadStats, loadCollections, ensureIndex, loadPeople } from "./data.js";
import { filterAndSort, search, norm } from "./search.js";
import { t, getLang, gname } from "./i18n.js";
import { watched, isWatched, backend, idsFromKeys, myRating, rated } from "./collections.js";
import { card, grid, row, esc, RI } from "./ui.js";
import { CONFIG } from "./config.js";

const ar = () => getLang() === "ar";
const byId = (ids) => ids.map((i) => store.movies[i]).filter(Boolean);
const score = (m) => (m.r || 0) * Math.log10((m.v || 0) + 10);
const hrs = (mins) => Math.round(mins / 60).toLocaleString();

function shuffle(list, seed) {            // seeded, so "Shuffle" gives a new order and a shared URL gives the same one
  let s = Math.floor(+seed * 1e9) || 1;
  const rnd = () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296);
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

/* ---------- similar titles (scored, not just "same genre") ---------- */
export function similar(m, n = 12) {
  const G = new Set(m.g), A = new Set(m.a), D = new Set(m.d), isSeries = m.c.includes("series");
  const out = [];
  for (const x of store.movies) {
    if (x.id === m.id || x.c.includes("series") !== isSeries) continue;
    const g = x.g.filter((v) => G.has(v)).length;
    if (!g) continue;
    const s = g * 2 + x.d.filter((v) => D.has(v)).length * 4 + x.a.filter((v) => A.has(v)).length * 1.5
      + (x.y && m.y && Math.abs(x.y - m.y) < 10 ? 0.5 : 0) + (x.r || 0) / 10;
    out.push([s, x]);
  }
  return out.sort((a, b) => b[0] - a[0]).slice(0, n).map((p) => p[1]);
}

/* ---------- personal rating widget (10 stars, saved on this device) ---------- */
export function ratingWidget(id) {
  const cur = myRating(id);
  return `<div class="myrate" aria-label="${t("myRating")}"><small>${t("myRating")}</small>${Array.from({ length: 10 }, (_, i) =>
    `<button class="star ${i < cur ? "on" : ""}" data-rate="${id}:${i + 1}" aria-label="${i + 1}">&#9733;</button>`).join("")}${cur ? ` <b>${cur}/10</b>` : ""}</div>`;
}

/* ---------- mood picker ---------- */
const has = (m, ...g) => g.some((x) => m.g.includes(x));
// Family night only shows titles with a known child-suitable certificate. PG-13, R, TV-14, TV-MA, Not Rated and a missing certificate are all excluded.
const KIDS_OK = new Set(["G", "PG", "TV-Y", "TV-Y7", "TV-Y7-FV", "TV-G", "TV-PG"]);
const MOODS = [
  ["romantic", "💕", "Romantic", "رومانسي", (m) => has(m, "Romance")],
  ["action", "💥", "Action", "أكشن", (m) => has(m, "Action", "Adventure")],
  ["laugh", "😂", "Laugh", "ضحك", (m) => has(m, "Comedy")],
  ["cry", "😢", "Emotional", "مؤثر", (m) => has(m, "Drama") && !has(m, "Comedy") && (m.r || 0) >= 7.3],
  ["thrill", "🔍", "Thrilling", "تشويق", (m) => has(m, "Thriller", "Mystery", "Crime")],
  ["scared", "😱", "Scary", "رعب", (m) => has(m, "Horror")],
  ["mind", "🧠", "Mind-bending", "يلخبط العقل", (m) => has(m, "Sci-Fi", "Mystery") && (m.r || 0) >= 7],
  ["family", "👨‍👩‍👧", "Family night", "سهرة عائلية", (m) => has(m, "Family", "Animation", "Kids") && !has(m, "Horror") && KIDS_OK.has(m.rd)],
  ["epic", "⚔️", "Epic", "ملحمي", (m) => has(m, "War", "History", "Biography") && (m.r || 0) >= 7.2],
  ["feelgood", "☀️", "Feel-good", "يفرفش", (m) => has(m, "Musical", "Music") || (has(m, "Comedy") && has(m, "Romance"))],
  ["classic", "🎞️", "Classics", "كلاسيكيات", (m) => m.y && m.y < 1980 && (m.r || 0) >= 7.5],
];
export function mood(key, p) {
  const chipsHtml = MOODS.map(([k, e, en, a]) => `<a class="chip ${k === key ? "on" : ""}" href="#/mood/${k}">${e} ${ar() ? a : en}</a>`).join("");
  const M = MOODS.find((x) => x[0] === key);
  let body = `<p class="count">${t("moodAsk")}</p>`;
  if (M) {
    const showSeen = p.get("seen") === "1";
    const pool = store.movies.filter((m) => !m.c.includes("series") && m.c !== "play" && m.c !== "program" && M[4](m) && (m.v || 0) > 1000 && (showSeen || !isWatched(m.id)))
      .sort((a, b) => score(b) - score(a)).slice(0, 120);
    const pick = shuffle(pool, p.get("r") || Math.random()).slice(0, 18);
    body = `<p class="count">${pool.length} ${t("results")} · <a class="chip" href="#/mood/${key}?r=${Math.random()}${showSeen ? "&seen=1" : ""}">&#8635; ${t("shuffle")}</a>
      <a class="chip ${showSeen ? "on" : ""}" href="#/mood/${key}${showSeen ? "" : "?seen=1"}">${t("includeWatched")}</a></p>${pick.length ? grid(pick) : `<p class="empty">${t("none")}</p>`}`;
  }
  return `<h1 class="pt">${t("mood")}</h1><div class="chips">${chipsHtml}</div>${body}`;
}

/* ---------- poster wall ---------- */
const WALL_TYPES = { all: null, movies: ["movie", "arabic-movie"], series: ["series", "arabic-series"], arabic: ["arabic-movie", "arabic-series", "play", "program"] };
export function wall(p) {
  const type = WALL_TYPES[p.get("type")] ? p.get("type") : "all", genre = p.get("genre") || "", page = +p.get("page") || 1, seed = p.get("r") || "0.5";
  const list = shuffle(filterAndSort(store.movies, { type: WALL_TYPES[type], genre }).filter((m) => m.p), seed);
  const shown = list.slice(0, page * 400);
  const genres = [...new Set(store.movies.flatMap((m) => m.g))].sort();
  const sel = (name, label, opts, cur) => `<select data-p="${name}" aria-label="${esc(label)}"><option value="">${label}</option>${opts.map(([v, l]) => `<option value="${esc(v)}" ${v === cur ? "selected" : ""}>${esc(l)}</option>`).join("")}</select>`;
  return `<h1 class="pt">${t("wall")}</h1><div class="filters">${sel("type", t("all"), [["movies", t("movies")], ["series", t("series")], ["arabic", t("arabic")]], p.get("type") || "")}
    ${sel("genre", t("genre"), genres.map((g) => [g, gname(g)]), genre)}<a class="reset" href="#/wall?r=${Math.random()}">&#8635; ${t("shuffle")}</a></div>
    <div class="wall">${shown.map((m) => `<a href="#/title/${m.id}" title="${esc(m.t)} ${m.y ?? ""}"><img loading="lazy" src="${esc(m.p)}" alt="${esc(m.t)}" onerror="this.parentNode.remove()"></a>`).join("")}</div>
    ${shown.length < list.length ? `<button class="btn more" data-more="${page + 1}">${t("loadMore")}</button>` : ""}`;
}

/* ---------- TV mode: big UI, arrow keys + Enter (works with a remote or keyboard) ---------- */
export async function tv() {
  const C = await loadCollections().catch(() => null), mk = String(new Date().getMonth() + 1);
  const rowsDef = [];
  const month = C?.months[mk]; if (month) rowsDef.push([`${t("thisMonth")}: ${ar() && month.ar ? month.ar : month.n}`, byId(month.ids).slice(0, 24)]);
  const good = store.movies.filter((m) => (m.v || 0) > 2000);
  rowsDef.push([t("topRated"), good.slice().sort((a, b) => score(b) - score(a)).slice(0, 30)]);
  rowsDef.push([t("recent"), store.movies.slice(-30).reverse()]);
  rowsDef.push([t("randomArabic"), shuffle(store.movies.filter((m) => m.c.startsWith("arabic") && m.p), Math.random()).slice(0, 30)]);
  const un = good.filter((m) => !isWatched(m.id) && !m.c.includes("series")).sort((a, b) => score(b) - score(a)).slice(0, 30);
  rowsDef.push([t("unwatched"), un]);
  const gen = {}; for (const m of store.movies) for (const g of m.g) gen[g] = (gen[g] || 0) + 1;
  for (const [g] of Object.entries(gen).sort((a, b) => b[1] - a[1]).slice(0, 4)) rowsDef.push([g, shuffle(good.filter((m) => m.g.includes(g)), Math.random()).slice(0, 30)]);
  const tc = (m) => `<a class="tvc" href="#/title/${m.id}" data-tt="${esc(m.t)}" data-ty="${m.y ?? ""}" data-tg="${esc(m.g.slice(0, 3).join(" · "))}" data-tr="${m.r || ""}">
    ${m.p ? `<img loading="lazy" src="${esc(m.p)}" alt="" onerror="this.remove()">` : ""}<span>${esc(m.t)}</span></a>`;
  return `<div class="tv"><a class="tvexit" href="#/">&#10005; ${t("exitTv")}</a><div id="tvinfo" class="tvinfo"><h1></h1><p></p><small>${t("tvHelp")}</small></div>
    ${rowsDef.filter((r) => r[1].length).map(([h, l]) => `<section class="tvrow"><h2>${esc(h)}</h2><div class="tvscroll">${l.map(tc).join("")}</div></section>`).join("")}</div>`;
}
let tvBound = false;
export function tvInit() {
  const focusFirst = () => document.querySelector(".tvc")?.focus();
  if (tvBound) return focusFirst();
  tvBound = true;
  document.addEventListener("focusin", (e) => {
    const c = e.target.closest?.(".tvc"); if (!c) return;
    const i = document.getElementById("tvinfo"); if (!i) return;
    i.querySelector("h1").textContent = `${c.dataset.tt} ${c.dataset.ty}`;
    i.querySelector("p").textContent = `${c.dataset.tg}${c.dataset.tr ? " · \u2605 " + (+c.dataset.tr).toFixed(1) : ""}`;
    c.scrollIntoView({ block: "center", inline: "center", behavior: "smooth" });
  });
  document.addEventListener("keydown", (e) => {
    if (!document.body.classList.contains("tvmode")) return;
    if (e.key === "Escape" || e.key === "Backspace") { e.preventDefault(); location.hash = "#/"; return; }
    const dir = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }[e.key]; if (!dir) return;
    e.preventDefault();
    const rows = [...document.querySelectorAll(".tvscroll")].map((r) => [...r.querySelectorAll(".tvc")]);
    const cur = document.activeElement; let ri = rows.findIndex((r) => r.includes(cur));
    if (ri < 0) { rows[0]?.[0]?.focus(); return; }
    let ci = rows[ri].indexOf(cur);
    if (dir[0]) { ri = Math.max(0, Math.min(rows.length - 1, ri + dir[0])); ci = Math.min(ci, rows[ri].length - 1); }
    else ci = Math.max(0, Math.min(rows[ri].length - 1, ci + dir[1] * (document.dir === "rtl" ? -1 : 1)));
    rows[ri][ci].focus();
  });
  focusFirst();
}

/* ---------- watched, shared lists, hub ---------- */
export function watchedView() {
  const l = byId(watched()), mins = l.reduce((s, m) => s + (m.rt || 0), 0);
  const mine = rated(), avg = mine.length ? (mine.reduce((s, p) => s + p[1], 0) / mine.length).toFixed(1) : "";
  return `<h1 class="pt">${t("watched")}</h1><p class="count">${l.length} ${t("titles")}${mins ? ` · ${hrs(mins)} ${t("hours")}` : ""}${avg ? ` · ${t("avgMine")} ${avg}/10` : ""}</p>
    ${l.length ? grid(l) : `<p class="empty">${t("noWatched")}</p>`}`;
}
export function shared(p) {
  const keys = (p.get("k") || "").split("~~").filter(Boolean), ids = idsFromKeys(keys), name = p.get("n") || t("lists");
  return `<h1 class="pt">${esc(name)}</h1><p class="count">${t("sharedBy")} · ${ids.length} ${t("titles")}${ids.length < keys.length ? ` (${keys.length - ids.length} ${t("notInLibrary")})` : ""}
    <button class="chip" data-saveshared="${esc(name)}" data-keys="${esc(keys.join("~~"))}">+ ${t("saveList")}</button></p>${ids.length ? grid(byId(ids)) : `<p class="empty">${t("none")}</p>`}`;
}
export function shareLink(list) {
  const keys = list.keys || [];
  return `${location.origin}${location.pathname}#/shared?n=${encodeURIComponent(list.name)}&k=${encodeURIComponent(keys.join("~~"))}`;
}
export function hub() {
  const tile = (h, e, l, d) => `<a class="hubtile" href="${h}"><span>${e}</span><b>${l}</b><small>${d}</small></a>`;
  return `<div class="hub">${tile("#/mood", "🎭", t("mood"), t("moodDesc"))}${tile("#/wall", "🖼️", t("wall"), t("wallDesc"))}
    ${tile("#/tv", "📺", t("tvMode"), t("tvDesc"))}${tile("#/watched", "✅", t("watched"), t("watchedDesc"))}${tile("#/stats", "📊", t("stats"), t("statsDesc"))}</div>`;
}

/* ---------- fun stats ---------- */
export async function funStats() {
  const s = await loadStats();
  const films = store.movies.filter((m) => !m.c.includes("series") && m.rt);
  const total = films.reduce((a, m) => a + m.rt, 0);
  const dated = store.movies.filter((m) => m.y && m.y > 1880);
  const oldest = dated.reduce((a, m) => (m.y < a.y ? m : a), dated[0]), newest = dated.reduce((a, m) => (m.y > a.y ? m : a), dated[0]);
  const longest = films.reduce((a, m) => (m.rt > a.rt ? m : a), films[0]);
  const rs = store.movies.filter((m) => m.r), avg = rs.reduce((a, m) => a + m.r, 0) / (rs.length || 1);
  const seen = byId(watched()), seenMin = seen.reduce((a, m) => a + (m.rt || 0), 0);
  const k = (v, l, link) => `<${link ? `a href="${link}"` : "div"} class="fun"><b>${v}</b><small>${l}</small></${link ? "a" : "div"}>`;
  const [actor, n] = s.top_actors[0] || ["", 0];
  const lk = (m) => `${esc(m.t)} (${m.y})`;
  return `<div class="funs">${k(hrs(total), `${t("hoursOfFilms")} (${Math.round(total / 60 / 24)} ${t("days")})`)}
    ${actor ? k(esc(actor), `${t("topActor")} · ${n} ${t("titles")}`, `#/p/${encodeURIComponent(actor)}`) : ""}
    ${k(lk(oldest), t("oldest"), `#/title/${oldest.id}`)}${k(lk(newest), t("newest"), `#/title/${newest.id}`)}
    ${k(`${lk(longest)} · ${longest.rt} ${t("min")}`, t("longest"), `#/title/${longest.id}`)}${k(avg.toFixed(2), t("avgRating"))}
    ${seen.length ? k(`${seen.length} · ${hrs(seenMin)} ${t("hours")}`, t("youWatched"), "#/watched") : ""}</div>`;
}

/* ---------- advanced search (spec v1 approved by Kamel Oct 19) ---------- */
const ADV_TYPES = [["movie", "movies"], ["series", "series"], ["amovie", "arabic-movie-t"], ["aseries", "arabic-series-t"], ["play", "plays"], ["program", "programs"], ["ev", "evenings"], ["radio", "radio"], ["tvm", "tvMovies"], ["cartoon", "cartoons"], ["anime", "anime"]];
const ADV_TYPE_F = {
  movie: (m) => m.c === "movie", series: (m) => m.c === "series",
  amovie: (m) => m.c === "arabic-movie", aseries: (m) => m.c === "arabic-series",
  play: (m) => m.c === "play", program: (m) => m.c === "program",
  ev: (m) => m.sb === "ev", radio: (m) => m.c === "radio" || m.sb === "radio",
  tvm: (m) => m.sb === "tvm", cartoon: (m) => m.fl.includes("cartoon"), anime: (m) => m.fl.includes("anime"),
};
const ADV_QUALS = ["2160p", "1080p", "720p", "HD", "576p", "3D", "Remastered"];
const advCsv = (p, k) => (p.get(k) || "").split(",").filter(Boolean);
const advQMatch = (m, set) => set.some((x) =>
  (x === "3D" && m.fl.includes("3d")) || m.q === x || (m.q || "").split(" ").includes(x) || (m.sq && m.sq[x]));
const advNames = (arr, wanted) => wanted.every((w) => arr.some((a) => norm(a).includes(norm(w))));

export async function advanced(p) {
  const q = p.get("q") || "";
  if (q) await ensureIndex();
  const sel = {
    types: advCsv(p, "types"), qual: advCsv(p, "qual"), g: advCsv(p, "g"), co: advCsv(p, "co"), rd: advCsv(p, "rd"),
    cast: advCsv(p, "cast"), dir: advCsv(p, "dir"), wr: advCsv(p, "wr"),
    y1: +p.get("y1") || 0, y2: +p.get("y2") || 0, rt1: +p.get("rt1") || 0, rt2: +p.get("rt2") || 0,
    rmin: +p.get("rmin") || 0, vmin: +p.get("vmin") || 0, watch: p.get("watch") || "", rm: p.get("rm") || "",
    sort: p.get("sort") || "", page: +p.get("page") || 1,
  };
  const base = q ? search(q) : store.movies;
  const list = base.filter((m) => !m.hd && !m.ll &&
    (!sel.types.length || sel.types.some((k) => ADV_TYPE_F[k](m))) &&
    (!sel.y1 || (m.y && m.y >= sel.y1)) && (!sel.y2 || (m.y && m.y <= sel.y2)) &&
    (!sel.qual.length || advQMatch(m, sel.qual)) &&
    (!sel.g.length || sel.g.some((x) => m.g.includes(x))) &&
    (!sel.co.length || sel.co.some((x) => m.co.includes(x))) &&
    (!sel.rd.length || sel.rd.includes(m.rd)) &&
    (!sel.rm || (sel.rm === "1" ? !!(m.rm || m.rz) : String(m.rz || "") === sel.rm)) &&
    (!sel.cast.length || advNames(m.a, sel.cast)) &&
    (!sel.dir.length || advNames(m.d, sel.dir)) &&
    (!sel.wr.length || advNames(m.w, sel.wr)) &&
    (!sel.rt1 || (m.rt && m.rt >= sel.rt1)) && (!sel.rt2 || (m.rt && m.rt <= sel.rt2)) &&
    (!sel.rmin || (m.r || 0) >= sel.rmin) && (!sel.vmin || (m.v || 0) >= sel.vmin) &&
    (!sel.watch || (sel.watch === "seen") === isWatched(m.id)));
  const s = { rated: (a, b) => (b.r || 0) - (a.r || 0), votes: (a, b) => (b.v || 0) - (a.v || 0), new: (a, b) => (b.y || 0) - (a.y || 0), old: (a, b) => (a.y || 9999) - (b.y || 9999), az: (a, b) => a.t.localeCompare(b.t) }[sel.sort];
  const sorted = s ? list.slice().sort(s) : list;
  const shown = sorted.slice(0, sel.page * CONFIG.pageSize);

  const cnt = (fn) => { const c = new Map(); for (const m of store.movies) { if (m.hd || m.ll) continue; for (const x of fn(m)) c.set(x, (c.get(x) || 0) + 1); } return [...c].sort((a, b) => b[1] - a[1]); };
  const gList = cnt((m) => m.g), coList = cnt((m) => m.co), rdList = cnt((m) => (m.rd ? [m.rd] : []));
  const ramYears = [...new Set(store.movies.filter((m) => m.rz && !m.hd && !m.ll).map((m) => String(m.rz)))].sort((a, b) => b - a);

  const href = (mut) => { const q2 = new URLSearchParams(p); mut(q2); q2.delete("page"); const s2 = q2.toString(); return `#/search${s2 ? "?" + s2 : ""}`; };
  const tog = (k, v) => href((q2) => { const cur = advCsv(q2, k); const i = cur.indexOf(v); i >= 0 ? cur.splice(i, 1) : cur.push(v); cur.length ? q2.set(k, cur.join(",")) : q2.delete(k); });
  const tog1 = (k, v) => href((q2) => { q2.get(k) === v ? q2.delete(k) : q2.set(k, v); });
  const chipM = (k, v, label) => `<a class="chip ${sel[k].includes(v) ? "on" : ""}" href="${tog(k, v)}">${esc(label)}</a>`;
  const inp = (name, val, ph, type = "text", list = "") => `<input type="${type}" name="${name}" value="${esc(val)}" placeholder="${esc(ph)}"${list ? ` list="${list}"` : ""} autocomplete="off">`;

  const P = await loadPeople().catch(() => null);
  const dl = (id, obj) => `<datalist id="${id}">${obj ? Object.keys(obj).map((n2) => `<option value="${esc(n2)}">`).join("") : ""}</datalist>`;

  return `<h1 class="pt">${t("advSearch")}</h1><form class="adv" id="advForm">
    <input class="qbig" type="search" name="q" value="${esc(q)}" placeholder="${esc(t("search"))}" aria-label="${esc(t("aria_search"))}">
    <fieldset><legend>${t("mediaType")}</legend><div class="chips">${ADV_TYPES.map(([v, k]) => chipM("types", v, t(k))).join("")}</div></fieldset>
    <fieldset><legend>${t("year")}</legend><div class="nums">${inp("y1", p.get("y1") || "", t("advFrom"), "number")} ${inp("y2", p.get("y2") || "", t("advTo"), "number")}</div></fieldset>
    <fieldset><legend>${t("quality")}</legend><div class="chips">${ADV_QUALS.map((v) => chipM("qual", v, v)).join("")}</div></fieldset>
    <fieldset><legend>${t("genres")}</legend><div class="chips cscroll">${gList.map(([v, n]) => chipM("g", v, `${gname(v)} ${n}`)).join("")}</div></fieldset>
    <fieldset><legend>${t("country")}</legend><div class="chips cscroll">${coList.map(([v, n]) => chipM("co", v, `${v} ${n}`)).join("")}</div></fieldset>
    <fieldset><legend>${t("rated")}</legend><div class="chips cscroll">${rdList.map(([v, n]) => chipM("rd", v, `${v} ${n}`)).join("")}</div></fieldset>
    <fieldset><legend>${t("ramadan")}</legend><div class="chips"><a class="chip ${sel.rm === "1" ? "on" : ""}" href="${tog1("rm", "1")}">${t("advAny")}</a>${ramYears.map((y) => `<a class="chip ${sel.rm === y ? "on" : ""}" href="${tog1("rm", y)}">${RI} ${y}</a>`).join("")}</div></fieldset>
    <fieldset><legend>${t("cast")}</legend>${inp("cast", p.get("cast") || "", t("advNamesHint"), "text", "advA")}${dl("advA", P?.actors)}</fieldset>
    <fieldset><legend>${t("director")}</legend>${inp("dir", p.get("dir") || "", t("advNamesHint"), "text", "advD")}${dl("advD", P?.directors)}</fieldset>
    <fieldset><legend>${t("writer")}</legend>${inp("wr", p.get("wr") || "", t("advNamesHint"), "text", "advW")}${dl("advW", P?.writers)}</fieldset>
    <fieldset><legend>${t("runtime")}</legend><div class="nums">${inp("rt1", p.get("rt1") || "", t("advFrom"), "number")} ${inp("rt2", p.get("rt2") || "", t("advTo"), "number")}</div></fieldset>
    <fieldset><legend>${t("minRating")} / ${t("advVotes")}</legend><div class="nums"><select name="rmin"><option value="">${t("minRating")}</option>${[9, 8, 7, 6, 5].map((x) => `<option value="${x}" ${sel.rmin === x ? "selected" : ""}>${x}+</option>`).join("")}</select>${inp("vmin", p.get("vmin") || "", t("advVotes"), "number")}
    <select name="sort"><option value="">${t("sortSheet")}</option>${[["rated", t("sortRated")], ["votes", t("sortVotes")], ["new", t("sortNew")], ["old", t("sortOld")], ["az", t("sortAZ")]].map(([v, l]) => `<option value="${v}" ${sel.sort === v ? "selected" : ""}>${l}</option>`).join("")}</select>
    <select name="watch"><option value="">${t("watchState")}</option><option value="seen" ${sel.watch === "seen" ? "selected" : ""}>${t("watched")}</option><option value="unseen" ${sel.watch === "unseen" ? "selected" : ""}>${t("unwatched")}</option></select>
    <a class="reset" href="#/search">${t("reset")}</a></div></fieldset></form>
    <p class="count">${list.length.toLocaleString()} ${t("results")}</p>
    ${list.length ? grid(shown) : `<p class="empty">${t("none")}</p>`}
    ${shown.length < list.length ? `<button class="btn more" data-more="${sel.page + 1}">${t("loadMore")}</button>` : ""}`;
}

export function advInit() {
  const f = document.getElementById("advForm");
  if (!f) return;
  f.addEventListener("submit", (e) => e.preventDefault());
  let tm;
  const apply = (fast) => {
    clearTimeout(tm);
    tm = setTimeout(() => {
      const q2 = new URLSearchParams((location.hash.split("?")[1] || ""));
      for (const el of f.querySelectorAll("[name]")) { const v = el.value.trim(); v ? q2.set(el.name, v) : q2.delete(el.name); }
      q2.delete("page");
      const h = `#/search${q2.toString() ? "?" + q2 : ""}`;
      if (location.hash !== h) { sessionStorage.setItem("ks-adv-focus", document.activeElement?.name || ""); location.hash = h; }
    }, fast ? 60 : 400);
  };
  f.addEventListener("input", () => apply(false));
  f.addEventListener("change", () => apply(true));
  const n = sessionStorage.getItem("ks-adv-focus");
  if (n) {
    sessionStorage.removeItem("ks-adv-focus");
    const el = f.querySelector(`[name="${CSS.escape(n)}"]`);
    if (el) { el.focus(); if ((el.type === "text" || el.type === "search") && el.setSelectionRange) el.setSelectionRange(el.value.length, el.value.length); }
  }
}
