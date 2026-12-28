// Pamela frontend - vanilla JS, no build step.
// Views are routed by URL hash: #/ (today), #/day/YYYY-MM-DD, #/foods, #/meals, #/fridge, #/stock,
// #/carts, #/history, #/targets, #/settings (Global), #/help.
// Fridge, Stock and Carts are under the Food menu; Targets and Global under Settings.

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const MACROS = [
  { key: "protein_g", label: "Protein", short: "P", color: "var(--c-protein)" },
  { key: "carbs_g", label: "Carbs", short: "C", color: "var(--c-carbs)" },
  { key: "fat_g", label: "Fat", short: "F", color: "var(--c-fat)" },
  { key: "fiber_g", label: "Fiber", short: "Fib", color: "var(--c-fiber)" },
];
// Optional values on foods, carried by the entries and added up per day in History:
// empty = not known yet.
const MICROS = [
  { key: "b12_ug", label: "Vitamin B12", short: "B12", unit: "µg" },
  { key: "vit_d_ug", label: "Vitamin D", short: "D", unit: "µg" },
  { key: "caffeine_mg", label: "Caffeine", short: "Caf", unit: "mg" },
  { key: "sodium_mg", label: "Sodium", short: "Na", unit: "mg" },
];
// Of those, the ones whose target is a most-per-day.
const LIMIT_MICROS = new Set(["caffeine_mg", "sodium_mg"]);
const MOOD_EMOJI = { 1: "😣", 2: "🙁", 3: "😐", 4: "🙂", 5: "😄" };
const FEELING_GROUP_EMOJI = { Content: "😊", Driven: "⚡", Tense: "😬", Down: "🌧️", Drained: "🪫" };
const AILMENT_GROUP_EMOJI = { Food: "🤢", Activity: "🦵", Climate: "🌡️" };
// Meals named like the usual ones get an emoji (names come from info/config.toml).
const MEAL_EMOJI = { breakfast: "🌅", lunch: "☀️", dinner: "🌙", supper: "🌙", snack: "🍪", snacks: "🍪", brunch: "🥐" };
const TARGET_EMOJI = { kcal: "🔥", protein_g: "💪", carbs_g: "🍞", fat_g: "🥑", fiber_g: "🌾", steps: "👟", sleep_h: "😴", b12_ug: "💊", vit_d_ug: "☀️", caffeine_mg: "☕", sodium_mg: "🧂" };
const COPY = `<svg class="ico" viewBox="0 0 20 20" width="15" height="15" aria-hidden="true"><rect x="7" y="7" width="10" height="10" rx="2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M13 4.5V4a1.5 1.5 0 0 0-1.5-1.5h-7A1.5 1.5 0 0 0 3 4v7a1.5 1.5 0 0 0 1.5 1.5H5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>`;
const HEART = `<svg class="ico" viewBox="0 0 20 20" width="16" height="16" aria-hidden="true"><path d="M10 16.8s-6.6-4-6.6-8.7A3.7 3.7 0 0 1 10 5.9a3.7 3.7 0 0 1 6.6 2.2c0 4.7-6.6 8.7-6.6 8.7z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>`;
/** The heart that makes a food or a meal a favorite, and takes it off again. */
function favButton(kind, x) {
  const label = `${x.favorite ? "Remove" : "Add"} ${x.name} ${x.favorite ? "from" : "to"} favorites`;
  return `<button type="button" class="row-btn icon fav-btn" data-fav-${kind}="${x.id}" aria-pressed="${!!x.favorite}" title="${x.favorite ? "Favorite: press to take it off" : "Add to favorites"}" aria-label="${esc(label)}">${HEART}</button>`;
}
/** Favorites first, keeping the order the list came in otherwise. */
function favoritesFirst(list) {
  return list.map((x, i) => [x, i]).sort(([a, i], [b, j]) => (b.favorite - a.favorite) || i - j).map(([x]) => x);
}
const LIST_ICON = `<svg class="ico" viewBox="0 0 20 20" width="16" height="16" aria-hidden="true"><path d="M2.5 3.5h2l1.8 8.6a1.2 1.2 0 0 0 1.2.9h6.9a1.2 1.2 0 0 0 1.2-.9l1.3-5.6H5.3" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/><circle cx="8" cy="16.3" r="1.3" fill="currentColor"/><circle cx="14" cy="16.3" r="1.3" fill="currentColor"/></svg>`;
/** The shopping list's item for a food, if it's on it. */
function onList(foodId) {
  return state.shopping.find((it) => it.food_id === foodId);
}
/** Puts a food on the shopping list, or takes it off: an icon (Foods) or a word (Ran out). */
function listButton(foodId, name, asText = false) {
  const on = !!onList(foodId);
  const label = `${on ? "Take" : "Put"} ${name} ${on ? "off" : "on"} the shopping list`;
  const title = on ? "On the shopping list (in Carts): press to take it off" : "Add to the shopping list, in Carts";
  return asText
    ? `<button type="button" class="row-btn list-btn text" data-shop-toggle="${foodId}" aria-pressed="${on}" title="${title}" aria-label="${esc(label)}">${on ? "✓ On the list" : "+ List"}</button>`
    : `<button type="button" class="row-btn icon list-btn" data-shop-toggle="${foodId}" aria-pressed="${on}" title="${title}" aria-label="${esc(label)}">${LIST_ICON}</button>`;
}
const PENCIL = `<svg class="ico" viewBox="0 0 20 20" width="15" height="15" aria-hidden="true"><path d="M13.3 3.3a1.9 1.9 0 0 1 2.7 0l.7.7a1.9 1.9 0 0 1 0 2.7L7.4 16 3.5 16.9l.9-3.9z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M11.8 4.8l3.4 3.4" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>`;

const state = {
  config: null,
  shopping: [],         // the shopping list: { id, food_id, name, is_meta, note, options, ... }
  shopPicks: new Map(), // shopping list item id -> which of a meta food's foods goes in the cart
  vocab: null,          // diet tags, moods and feelings (labels come from the backend)
  activityTypes: [],
  savedMeals: [],
  stockedMeals: [],     // meals made and kept in stock, with servings left (GET /stocked-meals)
  profile: null,        // { gender, height_cm, last_weight, estimate_weight_kg }
  targets: [],          // per target: { key, label, unit, max, periods: [{ start, value }] }
  targetEdit: null,     // target being edited: { key, mode: "single" | "periods", periods }
  view: "day",
  day: todayISO(),
  dayData: null,
  foods: [],            // full catalog (Foods view)
  foodTagFilter: new Set(),
  foodSort: null, // { key, dir: 1 | -1 }; null = the API's order (most used first)
  foodSel: new Set(),   // ids of the foods ticked in Food items, to delete together
  foodSelAnchor: null,  // the last food ticked, where a Shift+click range starts
  hideTags: prefGet("pamela-hide-tags") === "1",
  weightUnit: ["bmi", "fat"].includes(prefGet("pamela-weight-unit")) ? prefGet("pamela-weight-unit") : "kg",
  vitamin: prefGet("pamela-vitamin") === "vit_d_ug" ? "vit_d_ug" : "b12_ug", // History's vitamins chart
  limitMicro: prefGet("pamela-limit-micro") === "sodium_mg" ? "sodium_mg" : "caffeine_mg", // ... and caffeine / sodium
  bodyRefs: null, // GET /body-references
  historyDays: null,
  editingFoodId: null,
  metaFill: null,       // what picking a meta food filled into the new food form
  offDraft: false,      // the new food form was filled from Open Food Facts (per serving)
  editingActivityId: null,
  selectedFood: null,   // food chosen in the entry form
  editing: null,        // what's logged being edited: { kind: "entry", entry } | { kind: "log", id, day } | { kind: "portion", id, day }
  draft: null,          // meal being prepared for logging (or for the stock): { id, name, items }
  eating: null,         // meal in stock being eaten: { sm, servings, avail }
  foldedLogs: new Set(), // meal logs (meals as logged) shown folded in the Day log
  logSel: new Set(), // Day: grips selected in the food log ("e:<entry id>", "l:<meal log id>")
  actSel: new Set(), // Day: grips selected in the activities ("a:<id>")
  selDay: null, // the day those selections are on
  smItems: [],          // items of the meal in the editor
  editingSavedMealId: null,
  editingTypeId: null,
  reminders: [],        // GET /reminders (Settings)
  editingReminderId: null,
  rmFood: null,         // food picked in the reminder form
  rmOptions: {},        // reminder id -> the foods of its meta food, offered in the Day tab
  historyRange: 30,
  groceries: null,      // GET /groceries: { items, carts, expired }
  trip: [],             // food items of the cart being entered or edited in Groceries
  tripExtras: [],       // its other items (not food)
  editingCartId: null,
  fridge: null,         // GET /fridge: { sectors, unsorted }
  focusFood: null,      // food whose In stock row Groceries shows once loaded
  focusRow: null,       // food (Foods) or meal (Meals) to scroll to once that tab is loaded
  editingSectorId: null,
  cartsShown: 8,        // carts listed before "Show more"
};

// --- helpers -----------------------------------------------------------------

function todayISO() {
  return toISO(new Date());
}
function toISO(d) {
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
function parseISO(s) {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
}
function addDays(iso, n) {
  const d = parseISO(iso);
  d.setDate(d.getDate() + n);
  return toISO(d);
}
// Dates are always shown as YYYY-MM-DD; weekday names follow the app's language.
const weekdayShort = new Intl.DateTimeFormat("en", { weekday: "short" });
const weekdayLong = new Intl.DateTimeFormat("en", { weekday: "long" });
function fmtDay(iso) {
  return iso;
}
/** "Tue 2026-11-10" */
function fmtDayWd(iso) {
  return `${weekdayShort.format(parseISO(iso))} ${iso}`;
}
function isISODate(s) {
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && toISO(parseISO(s)) === s;
}
function fmt(n, digits = 0) {
  if (n == null || Number.isNaN(n)) return "–";
  return Number(n).toLocaleString(undefined, { maximumFractionDigits: digits, minimumFractionDigits: 0 });
}
function fmtQty(n) {
  return fmt(n, n < 10 ? 2 : 1);
}
/** Text for searching: lowercase and without accents, so "mani" finds "Maní". */
const fold = (t) => String(t ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
/** The words of a filter box, folded. */
const searchWords = (input) => fold(input.value).split(/\s+/).filter(Boolean);
/** "1 food is" / "3 foods are". */
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
/** Minutes as "7:30". */
function fmtSleep(min) {
  if (min == null) return "–";
  const m = Math.round(min);
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;
}
/** "7:30", "7h30", "7h", "7.5" or "7,5" -> minutes; "" -> null; anything else -> NaN. */
function parseSleep(s) {
  s = s.trim().toLowerCase();
  if (!s) return null;
  const hm = s.match(/^(\d{1,2})\s*(?::|h)\s*(\d{1,2})?\s*m?$/);
  if (hm) {
    const min = Number(hm[1]) * 60 + Number(hm[2] || 0);
    return Number(hm[2] || 0) < 60 && min <= 1440 ? min : NaN;
  }
  const h = Number(s.replace(",", "."));
  return Number.isFinite(h) && h >= 0 && h <= 24 ? Math.round(h * 60) : NaN;
}
/** A meal's name with its emoji, when it has one ("🌅 Breakfast"). */
function mealLabel(name) {
  const e = MEAL_EMOJI[String(name).trim().toLowerCase()];
  return e ? `${e} ${name}` : name;
}
function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}
/** Per-browser preferences; storage can be missing or blocked, so never rely on it. */
function prefGet(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function prefSet(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // fine: the preference just isn't remembered
  }
}

function num(v) {
  if (v === "" || v == null) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}
function debounce(fn, ms) {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
}
/** Enter, unless it's confirming text being composed with an input method (accents
 * on some keyboards, Chinese, Japanese…): that Enter belongs to the composition.
 * keyCode 229 catches Safari, which ends the composition before the keydown. */
function isEnter(e) {
  return e.key === "Enter" && !e.isComposing && e.keyCode !== 229;
}

// closedby="any" (a click outside closes the dialog) for browsers without it (Safari). The press
// has to start outside too, so selecting text past the edge doesn't close it.
if (!("closedBy" in HTMLDialogElement.prototype)) {
  const outside = (event) => {
    const dialog = event.target;
    if (!(dialog instanceof HTMLDialogElement) || dialog.getAttribute("closedby") !== "any") return false;
    const box = dialog.getBoundingClientRect(); // a click on the backdrop targets the dialog too
    return event.clientX < box.left || event.clientX > box.right
      || event.clientY < box.top || event.clientY > box.bottom;
  };
  let pressedOutside = false;
  document.addEventListener("pointerdown", (event) => { pressedOutside = outside(event); });
  document.addEventListener("click", (event) => {
    if (pressedOutside && outside(event)) event.target.close();
  });
}

/** Looks like an EAN-8, UPC-A, EAN-13 or GTIN-14 barcode. */
function isBarcode(q) {
  return /^(\d{8}|\d{12,14})$/.test(q.replace(/[\s-]/g, ""));
}

// Requests still on their way; "Save & close" waits for them before stopping the server.
const inFlight = new Set();
// Set while the page is going away (pagehide): saves started then are sent with
// keepalive, so the browser finishes them instead of dropping them with the page.
let unloading = false;
// Set by "Save & close": leaving for the farewell page needs no "unsaved changes" prompt.
let exiting = false;

function api(method, path, body) {
  const p = request(method, path, body);
  inFlight.add(p);
  const done = () => inFlight.delete(p);
  p.then(done, done);
  return p;
}

async function request(method, path, body) {
  const opts = { method, headers: {}, keepalive: unloading };
  if (body !== undefined) {
    opts.headers["Content-Type"] = "application/json";
    opts.body = JSON.stringify(body);
  }
  const res = await fetch(`/api${path}`, opts);
  if (res.status === 204) return null;
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    let msg = `${res.status} ${res.statusText}`;
    if (data && typeof data.detail === "string") msg = data.detail;
    else if (data && Array.isArray(data.detail)) {
      msg = data.detail
        .map((e) => `${(e.loc || []).filter((l) => l !== "body").join(".")}: ${e.msg.replace(/^Value error, /, "")}`)
        .join("\n");
    }
    const err = new Error(msg);
    err.status = res.status;
    throw err;
  }
  return data;
}

let toastTimer;
function toast(msg, isError = false) {
  // The page behind a modal dialog is dimmed and inert: show its errors inside it instead.
  const slot = isError && $("dialog:modal .dialog-error");
  if (slot) {
    slot.textContent = msg;
    slot.hidden = false;
    return;
  }
  const el = $("#toast");
  $("#toast-msg").textContent = msg;
  el.classList.toggle("error", isError);
  if (!el.matches(":popover-open")) el.showPopover();
  announce(msg, isError);
  clearTimeout(toastTimer);
  // a note goes by itself; an error stays until its ✕ (or the next message)
  if (!isError) toastTimer = setTimeout(hideToast, 1800);
}
function hideToast() {
  const el = $("#toast");
  if (el.contains(document.activeElement)) return (toastTimer = setTimeout(hideToast, 1000));
  if (el.matches(":popover-open")) el.hidePopover();
}
/** Reads a message out to screen readers. */
function announce(msg, urgent = false) {
  if (document.ariaNotify) return document.ariaNotify(msg, { priority: urgent ? "high" : "normal" });
  const region = $(urgent ? "#announce-error" : "#announce");
  region.textContent = ""; // the same message twice is still read twice
  setTimeout(() => (region.textContent = msg), 50);
}
/** Dismissing an error with its ✕ puts the focus back where it was before. */
function wireToast() {
  const el = $("#toast");
  let before = null;
  el.addEventListener("focusin", (e) => {
    if (!el.contains(e.relatedTarget)) before = e.relatedTarget;
  });
  $(".toast-close", el).addEventListener("click", () => {
    setTimeout(() => before?.isConnected && before.focus());
  });
}
function showError(err) {
  console.error(err);
  toast(err.message || String(err), true);
}
function banner(msg) {
  const el = $("#banner");
  el.textContent = msg || "";
  el.hidden = !msg;
}

function formValues(form) {
  return Object.fromEntries(new FormData(form).entries());
}

/** Every tag: the ones set by hand, then the derived ones (like Calorie-free). */
function allTags() {
  return [...state.vocab.diet_tags, ...state.vocab.auto_tags];
}

/** Colored diet tag pills for a food (booleans) or a list of tag keys. */
function tagPills(src, cls = "") {
  const keys = Array.isArray(src) ? src : allTags().map((t) => t.key).filter((k) => src[k]);
  if (!keys.length) return "";
  const label = (k) => allTags().find((t) => t.key === k)?.label ?? k;
  return `<span class="tags ${cls}">${keys.map((k) => `<span class="tag tag-${k}">${esc(label(k))}</span>`).join("")}</span>`;
}

// --- config & shared data ------------------------------------------------------

async function loadConfig() {
  try {
    state.config = await api("GET", "/config");
    banner("");
  } catch (err) {
    // Typically a typo in info/config.toml - show it until it's fixed.
    banner(`Config problem: ${err.message}`);
    if (!state.config) throw err;
  }
}

async function loadActivityTypes() {
  state.activityTypes = await api("GET", "/activity-types");
  fillActivitySelect();
}

async function loadTargets() {
  state.targets = await api("GET", "/targets");
}

/** The value in force on ``iso``; periods are sorted with the open-ended one first. */
function targetOn(periods, iso) {
  let v = null;
  for (const p of periods) {
    if (p.start == null || p.start <= iso) v = p.value;
    else break;
  }
  return v;
}

/** The meals (Catalog › Meals) and the meals in stock: the Day tab's meal picker lists both. */
async function loadSavedMeals() {
  [state.savedMeals, state.stockedMeals] = await Promise.all([api("GET", "/saved-meals"), api("GET", "/stocked-meals")]);
  fillSavedPick();
}

function fillConfigControls() {
  const cfg = state.config;
  const mealSel = $("#entry-meal");
  const prevMeal = mealSel.value;
  mealSel.innerHTML = cfg.meals.names.map((m) => `<option value="${esc(m)}">${esc(mealLabel(m))}</option>`).join("");
  if (cfg.meals.names.includes(prevMeal)) mealSel.value = prevMeal;
  else mealSel.value = defaultMeal();

  const box = $("#sm-default-meals");
  const ticked = usualMealsTicked();
  for (const l of $$("label", box)) l.remove();
  box.insertAdjacentHTML(
    "beforeend",
    cfg.meals.names.map((m) => `<label class="tag-pick meal-pick"><input type="checkbox" name="default_meals" value="${esc(m)}"><span>${esc(mealLabel(m))}</span></label>`).join("")
  );
  setUsualMeals(ticked); // as properties: resetting the form unticks them all
  updateActivityForm();
  updateDraftCommit();
}

/** The meals ticked under "Usually for" in the Meals form, in the configured order. */
function usualMealsTicked() {
  return $$('#sm-default-meals input:checked').map((x) => x.value);
}
function setUsualMeals(names) {
  for (const x of $$("#sm-default-meals input")) x.checked = names.includes(x.value);
}
/** A meal's usual meals that still exist in the settings. */
function usualMeals(sm) {
  return sm.default_meals.filter((m) => state.config.meals.names.includes(m));
}

/** Guess the meal from the time of day, spreading configured meals over 06:00-22:00. */
function defaultMeal() {
  const names = state.config.meals.names;
  if (state.day !== todayISO()) return names[0];
  const h = new Date().getHours() + new Date().getMinutes() / 60;
  const frac = Math.min(Math.max((h - 6) / 16, 0), 0.999);
  return names[Math.floor(frac * names.length)];
}

/** Static controls built from the vocabulary: diet tag checkboxes and filters. */
function buildVocabControls() {
  const tags = state.vocab.diet_tags;
  $("#tag-picks").insertAdjacentHTML(
    "beforeend",
    tags.map((t) => `<label class="tag-pick tag-${t.key}"><input type="checkbox" name="${t.key}"><span>${esc(t.label)}</span></label>`).join("")
  );
  const groups = state.vocab.food_groups.map((g) => `<option value="${g.key}">${g.emoji} ${esc(g.label)}</option>`).join("");
  $("#food-group").insertAdjacentHTML("beforeend", groups);
  $("#group-filter").insertAdjacentHTML("beforeend", groups);
  buildWipeList();
  $("#unit-options").innerHTML = state.vocab.units.map((u) => `<option value="${esc(u)}">`).join("");
  $("#tag-filter").innerHTML = allTags()
    .map((t) => `<button type="button" class="chip tag-chip tag-${t.key}" data-tag="${t.key}" aria-pressed="false">${esc(t.label)}</button>`)
    .join("");
}

// --- routing -----------------------------------------------------------------

const VIEWS = ["day", "foods", "stock", "carts", "fridge", "meals", "history", "targets", "global", "help"];
// The hash of a view, where it isn't the view's own name.
const VIEW_HASH = { global: "settings" };
// #/groceries: Stock and Carts were one tab. Exercise types and reminders are in Targets.
const HASH_VIEW = { settings: "global", groceries: "stock", exercise: "targets", reminders: "targets" };
const GROCERY_VIEWS = ["stock", "carts"];
const SETTINGS_VIEWS = ["targets", "global"];
const VIEW_TITLE = { stock: "Stock", carts: "Carts", targets: "Targets", global: "Settings" };

/** Opens a tab (from code: links use the hash). */
function showView(view) {
  location.hash = `#/${VIEW_HASH[view] ?? view}`;
}

function route() {
  flushNote(); // the textarea still holds the previous day's note
  const parts = location.hash.replace(/^#\/?/, "").split("/");
  let view = HASH_VIEW[parts[0]] ?? (parts[0] || "day");
  if (!VIEWS.includes(view)) view = "day";
  state.view = view;
  // #/foods/<id> and #/meals/<id> open the tab at that row (the Day tab's 🔗 links)
  const rowId = Number(parts[1]);
  if ((view === "foods" || view === "meals") && Number.isInteger(rowId) && rowId > 0) {
    state.focusRow = rowId;
    history.replaceState(null, "", `#/${view}`); // once: later redraws stay where they are
  }
  if (view === "day") {
    const d = parts[1];
    if (d && isISODate(d) && d > todayISO()) {
      toast("Days in the future can't be opened yet", true);
      return location.replace("#/");
    }
    const day = d && isISODate(d) ? d : todayISO();
    if (day !== state.day) setEatenOut(false); // eating out is about one day, not the next
    state.day = day;
  }
  for (const v of VIEWS) $(`#view-${v}`).hidden = v !== view;
  for (const a of $$("[data-nav]")) {
    if (a.dataset.nav === view) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  }
  // a menu's button shows it holds the open tab
  for (const g of $$("[data-nav-group]")) g.classList.toggle("current", !!$(`[data-nav="${view}"]`, g));
  document.body.dataset.view = view; // the CSS hides the day navigation off the Day tab
  render();
}

function render() {
  if (!state.config || !state.vocab) return; // init() routes once both are in
  if (state.view === "day") return loadDay();
  if (state.view === "foods") return loadFoods();
  if (GROCERY_VIEWS.includes(state.view)) return loadGroceries();
  if (state.view === "fridge") return loadFridge();
  if (state.view === "meals") return loadMealsView();
  if (state.view === "history") return loadHistory();
  if (SETTINGS_VIEWS.includes(state.view)) return loadSettings();
  if (state.view === "help") {
    markHelpIndex();
    return Promise.all([loadTargets(), loadProfile()]).then(renderHelp, showError);
  }
}

/** The Catalog, Food and Settings menus: each button opens its menu (a popover) when
 * pressed, which Esc, a click elsewhere, picking a tab or tabbing away closes. With a
 * mouse, resting the pointer on one also shows its menu, until the pointer leaves;
 * clicking the button then keeps it open. */
function wireNavMenus() {
  const hover = matchMedia("(hover: hover)");
  const anchored = CSS.supports("position-area", "block-end");
  for (const group of $$("[data-nav-group]")) {
    const btn = $(".nav-trigger", group);
    const menu = $(".nav-menu", group);
    // an explicit anchor: a menu opened on hover has no button that opened it
    btn.style.anchorName = `--nav-${group.dataset.navGroup}`;
    menu.style.positionAnchor = btn.style.anchorName;
    let preview = false; // shown by the pointer resting on the button, not pressed
    menu.addEventListener("toggle", (e) => {
      const open = e.newState === "open";
      btn.setAttribute("aria-expanded", String(open));
      if (!open) preview = false;
      if (open && !anchored) placeUnder(menu, btn);
    });
    group.addEventListener("pointerenter", (e) => {
      if (!hover.matches || e.pointerType === "touch" || menu.matches(":popover-open")) return;
      menu.showPopover();
      preview = true;
    });
    group.addEventListener("pointerleave", () => {
      if (preview) menu.hidePopover();
    });
    btn.addEventListener("click", (e) => {
      if (!preview) return; // the button's popovertarget opens or closes it
      preview = false;
      e.preventDefault(); // shown on hover already: the click keeps it open
    });
    // tabbing (or clicking) somewhere else closes it
    group.addEventListener("focusout", (e) => {
      if (e.relatedTarget && !group.contains(e.relatedTarget) && menu.matches(":popover-open")) menu.hidePopover();
    });
    menu.addEventListener("click", (e) => {
      if (e.target.closest("a")) menu.hidePopover();
    });
  }
}

/** Without CSS anchor positioning: a menu under its button (above, if there's no room
 * below), kept inside the window. */
function placeUnder(menu, btn) {
  const b = btn.getBoundingClientRect();
  const m = menu.getBoundingClientRect();
  const top = b.bottom + 4 + m.height > innerHeight ? Math.max(0, b.top - 4 - m.height) : b.bottom + 4;
  const left = Math.min(Math.max(0, b.left), innerWidth - m.width);
  menu.style.top = `${top}px`;
  menu.style.left = `${left}px`;
}

/** The Day tab without a date in its URL (#/) shows today: once midnight has passed
 * (the page left open overnight), it moves on to the new day instead of logging to the
 * old one. A day opened by its date (#/day/…) stays where it is. */
function followToday() {
  if (state.view !== "day" || location.hash.replace(/^#\/?/, "") !== "") return;
  if (state.day !== todayISO()) route();
}

function goDay(iso) {
  if (iso > todayISO()) return; // the future can't be logged yet
  location.hash = iso === todayISO() ? "#/" : `#/day/${iso}`;
}

/** Top bar: weekday + date, and Today / next disabled when on today. */
function renderDayNav() {
  const today = todayISO();
  const isToday = state.day === today;
  $("#day-input").value = state.day;
  $("#day-input").max = today;
  $("#day-weekday").textContent = weekdayLong.format(parseISO(state.day));
  $("#day-label").textContent = state.day;
  $("#daypick").classList.toggle("is-today", isToday);
  $("#next-day").disabled = isToday;
  // on yesterday, the next arrow is the way back to today
  $("#next-day").classList.toggle("to-today", state.day === addDays(today, -1));
  $("#today-btn").disabled = isToday;
  $("#today-btn").title = isToday ? "You're on today" : "Go to today";
  $("#day-today").textContent = isToday ? "This is today" : "";
}

function openDayPicker() {
  const input = $("#day-input");
  try {
    input.showPicker();
  } catch {
    input.focus(); // older browsers: no showPicker()
  }
}

// --- food search combobox (shared) ------------------------------------------------

/**
 * Wires a search input + listbox to the food catalog.
 * onPick(food) is called on a choice; onCreate(query), if given, adds a last
 * "create / look up" option (createLabel(query) words it, as HTML). Enter never submits a form unless canSubmit() says so.
 */
function foodCombo({ input, list, onPick, onCreate, createLabel, onInput, canSubmit = () => false, showStock = () => true, kind = "foods", order = "uses" }) {
  // pending: a search is waiting (debounce or request). Enter meanwhile is held
  // and picks the first fresh result, so fast typing and barcode scanners
  // (digits + Enter in a few ms) never pick a stale suggestion.
  const c = { results: [], active: -1, seq: 0, pending: false, pickOnArrive: false };
  const idp = list.id;

  function close() {
    list.hidden = true;
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
    c.active = -1;
  }

  function render() {
    const q = input.value.trim();
    let html = c.results
      .map(
        (f, i) => `<li role="option" id="${idp}-${i}" data-i="${i}" aria-selected="${i === c.active}">
          <span class="s-name">${f.favorite ? `<span class="fav-mark" title="Favorite">♥</span> ` : ""}${esc(f.name)} ${f.is_meta ? `<span class="meta-pill" title="Any brand: you pick which one when you log the meal">🔀 any brand</span>` : f.brand ? `<span class="brand-tag">${esc(f.brand)}</span>` : ""}${tagPills(f, "mini")}</span>
          <span class="meta">${f.kcal == null ? `<span class="warn-kcal">⚠ no kcal</span>` : `${fmt(f.kcal)} kcal`} / ${fmtQty(f.basis_qty)} ${esc(f.unit)}${showStock() ? stockMeta(f) : ""}</span></li>`
      )
      .join("");
    if (q && onCreate) {
      const label = createLabel ? createLabel(q) : isBarcode(q) ? `+ Look up barcode ${esc(q)} in Food items` : `+ Create “${esc(q)}” in Food items`;
      html += `<li role="option" class="create" data-create="1" id="${idp}-create" aria-selected="${c.active === c.results.length}"><span>${label}</span></li>`;
    }
    if (q && !onCreate && !c.results.length) html = `<li class="none" aria-disabled="true"><span>No foods match</span></li>`;
    list.innerHTML = html;
    list.hidden = !html;
    input.setAttribute("aria-expanded", String(!!html));
    const active = c.active >= 0 ? $(`[aria-selected="true"]`, list) : null;
    if (active) {
      input.setAttribute("aria-activedescendant", active.id);
      active.scrollIntoView({ block: "nearest" });
    } else {
      input.removeAttribute("aria-activedescendant");
    }
  }

  const search = debounce(async () => {
    const q = input.value.trim();
    const seq = ++c.seq;
    try {
      const foods = await api("GET", `/foods?limit=12&kind=${kind}&order=${order}&q=${encodeURIComponent(q)}`);
      if (seq !== c.seq) return;
      c.pending = false;
      c.results = foods;
      c.active = foods.length ? 0 : -1;
      if (c.pickOnArrive) {
        c.pickOnArrive = false;
        if (foods.length) return pick(0);
      }
      if (document.activeElement === input) render();
    } catch (err) {
      c.pending = c.pickOnArrive = false;
      showError(err);
    }
  }, 120);

  function pick(i) {
    if (i < 0) return;
    if (i >= c.results.length) {
      if (!onCreate) return;
      const q = input.value.trim();
      close();
      onCreate(q);
      return;
    }
    const food = c.results[i];
    close();
    onPick(food);
  }

  const startSearch = () => {
    c.pending = true;
    c.pickOnArrive = false;
    search();
  };
  input.addEventListener("input", () => {
    onInput?.();
    startSearch();
  });
  input.addEventListener("focus", startSearch);
  input.addEventListener("blur", () => setTimeout(close, 150));
  input.addEventListener("keydown", (e) => {
    const n = c.results.length + (input.value.trim() && onCreate ? 1 : 0);
    if (e.key === "ArrowDown" && n) {
      e.preventDefault();
      c.active = (c.active + 1) % n;
      render();
    } else if (e.key === "ArrowUp" && n) {
      e.preventDefault();
      c.active = (c.active - 1 + n) % n;
      render();
    } else if (isEnter(e)) {
      if (c.pending && input.value.trim()) {
        e.preventDefault();
        c.pickOnArrive = true;
      } else if (!list.hidden && c.active >= 0) {
        e.preventDefault();
        pick(c.active);
      } else if (!canSubmit()) {
        e.preventDefault();
      }
    } else if (e.key === "Escape") {
      close();
    }
  });
  // mousedown (not click) so it fires before the input's blur closes the list
  list.addEventListener("mousedown", (e) => {
    const li = e.target.closest("li[role=option]");
    e.preventDefault();
    if (li) pick(li.dataset.create ? c.results.length : Number(li.dataset.i));
  });
  return { close };
}

/** "· 🛒 350 g" in a search suggestion, for foods bought in Groceries. */
function stockMeta(f) {
  if (f.in_stock == null) return "";
  return f.in_stock > 1e-6
    ? `<span class="stock-meta" title="Left in stock"> · 🛒 ${fmtQty(f.in_stock)} ${esc(f.unit)}</span>`
    : `<span class="stock-meta none" title="None left in stock"> · 🛒 none</span>`;
}

// --- editable item tables (meal draft and editor) ---------------------------

/** A food's macros per 1 unit (a missing kcal counts as 0). */
function perUnit(f) {
  const per = { kcal: (f.kcal ?? 0) / f.basis_qty };
  for (const m of MACROS) per[m.key] = f[m.key] / f.basis_qty;
  return per;
}
/** A food as an item: macros are kept per 1 unit so any amount can be recomputed. */
function itemFromFood(f, quantity) {
  return { food_id: f.id, name: f.name, brand: f.brand, unit: f.unit, is_meta: !!f.is_meta, per: perUnit(f), quantity: quantity ?? f.serving_qty ?? f.basis_qty, stock: f.in_stock ?? null };
}
/** A meal item (macros already scaled to its quantity) as an item. */
function itemFromSaved(it) {
  const per = { kcal: it.kcal / it.quantity };
  for (const m of MACROS) per[m.key] = it[m.key] / it.quantity;
  return { food_id: it.food_id, name: it.name, brand: it.brand, unit: it.unit, is_meta: !!it.is_meta, per, quantity: it.quantity, stock: it.stocked ? it.in_stock : null };
}
/** A meal item about to be logged. A meta food needs one of its foods picked
 * first (``pick``): until then it has no food_id and shows its typical values. */
function itemToLog(it) {
  const item = itemFromSaved(it);
  if (!it.is_meta) return item;
  item.pick = { id: it.food_id, name: it.name, options: it.options, typical: item.per };
  item.food_id = null;
  item.brand = "";
  item.stock = null;
  if (it.options.length === 1) pickOption(item, it.options[0]);
  return item;
}
/** Logs ``f`` in place of the item's meta food (they share the unit). */
function pickOption(item, f) {
  if (!f) {
    Object.assign(item, { food_id: null, name: item.pick.name, brand: "", per: item.pick.typical, stock: null });
    return;
  }
  Object.assign(item, { food_id: f.id, name: f.name, brand: f.brand, per: perUnit(f), stock: f.in_stock ?? null });
}
/** The name cell of an item: a picker for a meta food being logged. */
function itemNameCell(it, i) {
  const p = it.pick;
  if (!p) {
    const meta = it.is_meta ? ` <span class="meta-pill" title="Any brand: you pick which one when you log the meal">🔀 any brand</span>` : "";
    return `${esc(it.name)}${it.brand ? ` <span class="brand-tag">${esc(it.brand)}</span>` : ""}${meta}`;
  }
  if (!p.options.length) {
    return `🔀 ${esc(p.name)} <span class="meta-none">No food is one of it yet: <a href="#/foods">link one in Food items</a>, or remove it</span>`;
  }
  const opts = p.options
    .map((f) => {
      const stock = f.in_stock > 1e-6 && !draftOut() ?` · 🛒 ${fmtQty(f.in_stock)} ${f.unit}` : "";
      return `<option value="${f.id}"${f.id === it.food_id ? " selected" : ""}>${esc(f.name)}${f.brand ? ` (${esc(f.brand)})` : ""}${stock}</option>`;
    })
    .join("");
  return `<select class="meta-pick${it.food_id ? "" : " unpicked"}" data-pick-i="${i}" aria-label="Which ${esc(p.name)}?">
      <option value="">🔀 Which ${esc(p.name)}?</option>${opts}</select>`;
}
function itemMacros(it) {
  const q = it.quantity > 0 ? it.quantity : 0;
  const o = { kcal: it.per.kcal * q };
  for (const m of MACROS) o[m.key] = it.per[m.key] * q;
  return o;
}
function itemsTotals(items) {
  const t = { kcal: 0 };
  for (const m of MACROS) t[m.key] = 0;
  for (const it of items) {
    const o = itemMacros(it);
    for (const k in t) t[k] += o[k];
  }
  return t;
}

/** ``qtyExtra(it, i)``, if given, adds HTML under an item's amount (e.g. a button). */
function itemsTable({ tbody, tfoot, getItems, fiber, empty, onChange, qtyExtra }) {
  const keys = ["kcal", ...MACROS.filter((m) => fiber || m.key !== "fiber_g").map((m) => m.key)];
  const cells = (o) => keys.map((k) => `<td class="n" data-k="${k}">${fmt(o[k], k === "kcal" ? 0 : 1)}</td>`).join("");
  const cols = keys.length + 3;

  function foot() {
    const items = getItems();
    tfoot.innerHTML = items.length ? `<tr><td>Total</td><td></td>${cells(itemsTotals(items))}<td></td></tr>` : "";
  }
  function render() {
    const items = getItems();
    tbody.innerHTML = items.length
      ? items
          .map(
            (it, i) => `<tr data-i="${i}"${it.pick && !it.food_id ? ` class="unpicked" title="Typical values, until you pick which ${esc(it.pick.name)}"` : ""}>
          <td>${itemNameCell(it, i)}</td>
          <td class="n"><span class="with-unit qty-cell"><input class="qty-input" type="number" min="0" step="any" value="${it.quantity}" data-qty-i="${i}" aria-label="Amount of ${esc(it.name)}"><span class="unit">${esc(it.unit)}</span></span>${qtyExtra?.(it, i) ?? ""}</td>
          ${cells(itemMacros(it))}
          <td class="act"><button type="button" class="row-btn del" data-del-i="${i}" title="Remove" aria-label="Remove ${esc(it.name)}">✕</button></td>
        </tr>`
          )
          .join("")
      : `<tr class="empty"><td colspan="${cols}">${empty}</td></tr>`;
    foot();
  }
  tbody.addEventListener("input", (e) => {
    const input = e.target.closest("[data-qty-i]");
    if (!input) return;
    const i = Number(input.dataset.qtyI);
    const it = getItems()[i];
    it.quantity = num(input.value) ?? 0;
    const o = itemMacros(it);
    for (const td of $$(`tr[data-i="${i}"] td[data-k]`, tbody)) td.textContent = fmt(o[td.dataset.k], td.dataset.k === "kcal" ? 0 : 1);
    foot();
    onChange?.();
  });
  tbody.addEventListener("change", (e) => {
    const sel = e.target.closest("[data-pick-i]");
    if (!sel) return;
    const i = Number(sel.dataset.pickI);
    const it = getItems()[i];
    pickOption(it, it.pick.options.find((f) => String(f.id) === sel.value));
    render();
    onChange?.();
    $(`[data-pick-i="${i}"]`, tbody)?.focus();
  });
  tbody.addEventListener("keydown", (e) => {
    if (isEnter(e) && e.target.closest("[data-qty-i]")) e.preventDefault();
  });
  tbody.addEventListener("click", (e) => {
    const del = e.target.closest("[data-del-i]");
    if (!del) return;
    getItems().splice(Number(del.dataset.delI), 1);
    render();
    onChange?.();
  });
  return { render };
}

// --- sorting by hand: grips ----------------------------------------------------

const GRIP = `<svg viewBox="0 0 10 16" width="8" height="13" aria-hidden="true" fill="currentColor"><circle cx="2.5" cy="3" r="1.4"/><circle cx="7.5" cy="3" r="1.4"/><circle cx="2.5" cy="8" r="1.4"/><circle cx="7.5" cy="8" r="1.4"/><circle cx="2.5" cy="13" r="1.4"/><circle cx="7.5" cy="13" r="1.4"/></svg>`;

/** The grip at the left of a sortable row. */
function gripHtml(key, sel, label) {
  const on = sel.has(key);
  // a span, not a button: Firefox doesn't drag buttons
  return `<span class="grip" role="button" tabindex="0" draggable="true" data-grip="${key}" aria-pressed="${on}" title="Drag to move it · click to select (again to deselect) · Ctrl/Alt-click: one more · Shift-click: a range · Alt+↑/↓: move" aria-label="Select or move ${esc(label)}">${GRIP}</span>`;
}

/** Drops from a selection what's no longer there. */
function pruneSel(sel, keys) {
  const have = new Set(keys);
  for (const k of [...sel]) if (!have.has(k)) sel.delete(k);
}

/**
 * Rows sorted by hand with the grips on their left. Click a grip to select its row (click
 * it again to deselect it), Ctrl/Alt-click to add or take out one more, Shift-click to
 * add the range from the last one clicked. Dragging a grip moves its row, or every
 * selected row when its row is selected, to where it's dropped: next to another row, or
 * at the top of a bucket (a meal) by dropping it on the bucket's header. Alt+↑/↓ on a
 * focused grip does the same one place at a time; Esc clears the selection.
 *
 * Every element of an item has data-item="<key>" (a logged meal and its foods share one);
 * a bucket's header (or its "Nothing logged" row) has data-bucket="<name>".
 * layout() gives [{ bucket, keys }] as shown; save(layout) stores a new one and redraws.
 */
function sortable({ root, sel, layout, save }) {
  let anchor = null;
  let moving = null;
  let target = null;
  const flat = () => layout().flatMap((b) => b.keys);
  const paint = () => {
    for (const el of $$("[data-item]", root)) el.classList.toggle("selected", sel.has(el.dataset.item));
    for (const g of $$(".grip", root)) g.setAttribute("aria-pressed", sel.has(g.dataset.grip));
  };
  const rowsOf = (key) => $$(`[data-item="${key}"]`, root);
  const clearMarks = () => $$(".drop-before, .drop-after", root).forEach((el) => el.classList.remove("drop-before", "drop-after"));
  /** What moves when ``key``'s grip is dragged: the selection in the order shown, or just it. */
  const what = (key) => (sel.has(key) ? flat().filter((k) => sel.has(k)) : [key]);
  /** The layout with ``keys`` moved to ``to``: { bucket, key: null (its top) | key, after }. */
  const moved = (keys, to) => {
    const lay = layout().map((b) => ({ bucket: b.bucket, keys: b.keys.filter((k) => !keys.includes(k)) }));
    const b = lay.find((x) => x.bucket === to.bucket);
    b.keys.splice(to.key == null ? 0 : b.keys.indexOf(to.key) + (to.after ? 1 : 0), 0, ...keys);
    return lay;
  };
  const commit = async (keys, to) => {
    const before = JSON.stringify(layout());
    const lay = moved(keys, to);
    if (JSON.stringify(lay) === before) return;
    try {
      await save(lay);
      $(`.grip[data-grip="${keys[0]}"]`, root)?.focus();
    } catch (err) {
      showError(err);
    }
  };
  const bucketOf = (key) => layout().find((b) => b.keys.includes(key))?.bucket;

  const pick = (g, e) => {
    const key = g.dataset.grip;
    if (e.shiftKey && anchor && anchor !== key) {
      const keys = flat();
      const [a, b] = [keys.indexOf(anchor), keys.indexOf(key)].sort((x, y) => x - y);
      if (a >= 0) for (const k of keys.slice(a, b + 1)) sel.add(k);
    } else if (e.ctrlKey || e.metaKey || e.altKey) {
      if (!sel.delete(key)) sel.add(key);
      anchor = key;
    } else if (sel.has(key)) {
      sel.delete(key); // selected again: deselected
    } else {
      sel.clear();
      sel.add(key);
      anchor = key;
    }
    paint();
  };
  root.addEventListener("click", (e) => {
    const g = e.target.closest(".grip");
    if (g) pick(g, e);
  });

  root.addEventListener("keydown", (e) => {
    const g = e.target.closest(".grip");
    if (!g) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      return pick(g, e);
    }
    if (e.key === "Escape" && sel.size) {
      sel.clear();
      paint();
      return e.preventDefault();
    }
    if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
    e.preventDefault();
    const keys = what(g.dataset.grip);
    // every place it can go, in order: each bucket's top, then after each of its other rows
    const lay = layout();
    const slots = lay.flatMap((b) => [
      { bucket: b.bucket, key: null },
      ...b.keys.filter((k) => !keys.includes(k)).map((k) => ({ bucket: b.bucket, key: k, after: true })),
    ]);
    // where it is now: after the nearest row above it that isn't moving, or its bucket's top
    const b = lay.find((x) => x.keys.includes(keys[0]));
    const prevKey = b.keys.slice(0, b.keys.indexOf(keys[0])).findLast((k) => !keys.includes(k)) ?? null;
    let at = slots.findIndex((x) => x.bucket === b.bucket && x.key === prevKey);
    at += e.key === "ArrowUp" ? -1 : 1;
    // the first bucket's top is as high as it goes
    if (at < 0 || at >= slots.length) return;
    commit(keys, slots[at]);
  });

  root.addEventListener("dragstart", (e) => {
    const g = e.target.closest?.(".grip");
    if (!g) return;
    moving = what(g.dataset.grip);
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", moving.join(" ")); // Firefox starts no drag without data
    const row = g.closest("[data-item]");
    const r = row.getBoundingClientRect();
    e.dataTransfer.setDragImage(row, e.clientX - r.left, e.clientY - r.top);
    for (const k of moving) rowsOf(k).forEach((el) => el.classList.add("dragging"));
  });
  root.addEventListener("dragover", (e) => {
    if (!moving) return;
    const el = e.target.closest?.("[data-item], [data-bucket]");
    clearMarks();
    target = null;
    if (!el || !root.contains(el)) return;
    if (el.dataset.bucket != null) {
      target = { bucket: el.dataset.bucket, key: null };
      el.classList.add("drop-after");
    } else {
      const key = el.dataset.item;
      if (moving.includes(key)) return;
      const rows = rowsOf(key);
      const top = rows[0].getBoundingClientRect().top, bottom = rows.at(-1).getBoundingClientRect().bottom;
      const after = e.clientY > (top + bottom) / 2;
      target = { bucket: bucketOf(key), key, after };
      (after ? rows.at(-1) : rows[0]).classList.add(after ? "drop-after" : "drop-before");
    }
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
  });
  root.addEventListener("drop", (e) => {
    if (!moving || !target) return;
    e.preventDefault();
    const keys = moving, to = target;
    commit(keys, to);
  });
  root.addEventListener("dragend", () => {
    moving = target = null;
    clearMarks();
    $$(".dragging", root).forEach((el) => el.classList.remove("dragging"));
  });
}

// --- day view ----------------------------------------------------------------

async function loadDay() {
  renderDayNav();
  document.title = `${fmtDayWd(state.day)} · Pamela`;
  const day = state.day;
  try {
    const data = await api("GET", `/days/${day}`);
    if (day !== state.day) return; // user navigated meanwhile
    state.dayData = data;
    if (state.selDay !== day) {
      state.logSel.clear();
      state.actSel.clear();
      state.selDay = day;
    }
    // an activity being edited on another day: drop the edit
    if (state.editingActivityId && !data.activities.some((a) => a.id === state.editingActivityId)) resetActivityForm();
    // what's logged being edited: gone (deleted, or another day), drop the edit
    const ed = state.editing;
    if (ed && !data.entries.some((e) => (ed.kind === "entry" ? e.id === ed.entry.id : e.meal_log_id === ed.id))) cancelEdit();
    renderSummary();
    renderLog();
    renderCheckin();
    renderNote();
    renderActivities();
    renderDraft();
    renderEat();
    renderDayReminders();
    renderExpiryWarnings();
  } catch (err) {
    showError(err);
  }
}

function meterPct(value, target) {
  if (!target) return 0;
  return Math.min(100, (value / target) * 100);
}

function renderSummary() {
  const { totals, burned_kcal, active_min, steps_burn: sb } = state.dayData;
  const t = state.dayData.targets;
  const left = t.kcal - totals.kcal;
  const sub = t.kcal
    ? left >= 0
      ? `${fmt(left)} kcal left of ${fmt(t.kcal)}`
      : `<span class="over">${fmt(-left)} kcal over</span> target of ${fmt(t.kcal)}`
    : "no kcal target set";

  const macroRows = MACROS.map((m) => {
    const v = totals[m.key];
    const target = t[m.key];
    const over = target && v > target;
    return `
      <div class="macro-row" style="--c:${m.color}">
        <div class="lbl"><b>${m.label}</b>
          <span class="val">${fmt(v)}${target ? ` / ${fmt(target)} g` : " g"}${over ? ` <span class="over">+${fmt(v - target)}</span>` : ""}</span></div>
        <div class="meter" role="meter" aria-label="${m.label}" aria-valuemin="0" aria-valuemax="${target}" aria-valuenow="${Math.round(v)}"><span style="width:${meterPct(v, target)}%"></span></div>
      </div>`;
  }).join("");

  $("#summary").innerHTML = `
    <div class="sum-kcal" style="--c:var(--c-kcal)">
      <div class="big">${fmt(totals.kcal)} <small>kcal eaten</small></div>
      <div class="sub">${sub}</div>
      <div class="meter" role="meter" aria-label="Calories" aria-valuemin="0" aria-valuemax="${t.kcal}" aria-valuenow="${Math.round(totals.kcal)}"><span style="width:${meterPct(totals.kcal, t.kcal)}%"></span></div>
    </div>
    <div class="sum-macros">${macroRows}</div>
    <div class="sum-act">
      <div class="stat"><div class="k">Burned</div><div class="v">${fmt(burned_kcal)}</div></div>
      <div class="stat"><div class="k">Net kcal</div><div class="v">${fmt(totals.kcal - burned_kcal)}</div></div>
      <div class="stat"><div class="k">Active</div><div class="v">${fmt(active_min)}<small> min</small></div></div>
      ${stepsLine(sb)}
    </div>
    ${countedToggle()}`;
}

/** The switch that leaves the day out of the statistics (History), and what that means. */
function countedToggle() {
  const { day, excluded } = state.dayData;
  const future = day > todayISO();
  const tip = "Off: History's averages, counts, latest weight and body fat leave this day out. Its food still counts as eaten, and as taken from your stock";
  return `<div class="sum-counted${excluded ? " off" : ""}">
      <label class="chip-check" title="${esc(tip)}"><input type="checkbox" id="day-counted"${excluded ? "" : " checked"}${future ? " disabled" : ""}><span>📊 Count this day in statistics</span></label>
      ${excluded ? `<small>Left out of History's averages and counts. Its food still counts as eaten.</small>` : ""}
    </div>`;
}

async function setDayCounted(counted) {
  const day = state.day;
  try {
    const r = await api("PUT", `/days/${day}/excluded`, { excluded: !counted });
    if (day !== state.day || !state.dayData) return;
    state.dayData.excluded = r.excluded;
    renderSummary();
    $("#day-counted")?.focus();
    toast(r.excluded ? `${fmtDayWd(day)} is left out of the statistics` : `${fmtDayWd(day)} counts in the statistics again`);
  } catch (err) {
    showError(err);
    renderSummary();
  }
}

/** Under Burned / Active: what the day's steps add to them. */
function stepsLine(sb) {
  const steps = state.dayData.metrics.steps;
  if (!steps) return "";
  const title = "Steps your logged walks and runs don't already cover, counted as easy walking (about 100 steps a minute)";
  if (sb.steps < 0.5) return `<div class="sum-steps" title="${title}">👟 Your steps are all part of the activities you logged</div>`;
  const part = sb.steps < steps - 0.5 ? ` of ${fmt(steps)}` : "";
  return `<div class="sum-steps" title="${title}">👟 Includes ${fmt(sb.steps)}${part} steps: ${fmt(sb.kcal)} kcal · ${fmt(sb.min)} min</div>`;
}

function macroCells(o, kcalCell = `<td class="n">${fmt(o.kcal)}</td>`) {
  return kcalCell + MACROS.map((m) => `<td class="n">${fmt(o[m.key], 1)}</td>`).join("");
}

/** 🔗 to where an entry comes from: its meal in Meals, else its food in Food items. Quick adds have none.
 * Inside a logged meal's group, the group's header links the meal, so its rows link their food. */
function entryLink(e, inGroup = false) {
  if (e.saved_meal_id != null && !inGroup) {
    const t = `Logged from “${e.saved_meal_name}”: open it in Meals`;
    return ` <a class="entry-link" href="#/meals/${e.saved_meal_id}" title="${esc(t)}" aria-label="${esc(t)}">🔗</a>`;
  }
  if (e.food_id == null) return "";
  const t = `Open “${e.name}” in Food items`;
  return ` <a class="entry-link" href="#/foods/${e.food_id}" title="${esc(t)}" aria-label="${esc(t)}">🔗</a>`;
}

function renderLog() {
  const { entries, totals } = state.dayData;
  const meals = [...state.config.meals.names];
  // Entries logged under a meal that was since removed from the config still show up.
  for (const e of entries) if (!meals.includes(e.meal)) meals.push(e.meal);

  let html = "";
  for (const meal of meals) {
    const rows = entries.filter((e) => e.meal === meal);
    const sub = { kcal: 0 };
    for (const m of MACROS) sub[m.key] = 0;
    for (const e of rows) {
      sub.kcal += e.kcal;
      for (const m of MACROS) sub[m.key] += e[m.key];
    }
    const canAdd = state.config.meals.names.includes(meal);
    const canSave = rows.some((e) => e.food_id != null);
    const canAgain = canAdd && state.day < todayISO() && rows.some(copiable);
    const btns =
      (canAdd ? `<button type="button" class="row-btn add-to" data-add-meal="${esc(meal)}">+ add</button>` : "") +
      (canAgain ? `<button type="button" class="row-btn add-to" data-again-meal="${esc(meal)}" title="Log these foods again today, at the same amounts">↻ today</button>` : "") +
      (canSave ? `<button type="button" class="row-btn add-to" data-save-meal="${esc(meal)}" title="Keep these foods as a meal, in Catalog › Meals">☆ save</button>` : "");
    html += `<tr class="meal-head" data-bucket="${esc(meal)}"><td>${esc(mealLabel(meal))}</td><td class="n head-btns">${btns}</td>${
      rows.length ? macroCells(sub) : '<td colspan="5"></td>'
    }<td></td></tr>`;
    if (!rows.length) {
      html += `<tr class="empty" data-bucket="${esc(meal)}"><td colspan="8">Nothing logged</td></tr>`;
      continue;
    }
    const entryRow = (e, inGroup) => {
      let amount = e.quantity != null ? `${fmtQty(e.quantity)} ${esc(e.unit)}` : "";
      if (e.from_stock > 1e-6) {
        const all = e.from_stock >= e.quantity - 1e-6;
        const t = all ? "Taken from your stock" : `${fmtQty(e.from_stock)} ${e.unit} of it taken from your stock`;
        amount = `<span class="from-stock${all ? "" : " part"}" title="${esc(t)}" aria-label="${esc(t)}">🛒</span> ${amount}`;
      }
      // a food eaten from a meal in stock changes with its servings (the meal's pencil)
      const qtyAttrs = e.food_id != null && !e.from_stocked_meal ? ` class="n qty" data-edit-qty="${e.id}" title="Click to change amount"` : ' class="n"';
      const key = `e:${e.id}`;
      const item = inGroup ? ` data-item="l:${e.meal_log_id}"` : ` data-item="${key}"`;
      const editing = state.editing?.kind === "entry" ? state.editing.entry.id === e.id : inGroup && isEditingLog(e.meal_log_id);
      const cls = [inGroup ? "in-group" : "", state.logSel.has(inGroup ? `l:${e.meal_log_id}` : key) ? "selected" : "", editing ? "editing" : ""].filter(Boolean).join(" ");
      // a food in a logged meal is edited with the meal (its pencil, on the meal's row)
      const edit = inGroup ? "" : `<button type="button" class="row-btn icon" data-edit-entry="${e.id}" title="Edit" aria-label="Edit ${esc(e.name)}">${PENCIL}</button>`;
      return `<tr data-entry="${e.id}"${item}${cls ? ` class="${cls}"` : ""}>
        <td>${inGroup ? "" : gripHtml(key, state.logSel, e.name)}${groupEmoji(e.food_group)}${esc(e.name)}${entryLink(e, inGroup)}${e.eaten_out ? OUT_TAG : ""}${e.food_id == null ? '<span class="quick-tag">quick</span>' : ""}</td>
        <td${qtyAttrs}>${amount}</td>
        ${macroCells(e)}
        <td class="act">${edit}<button type="button" class="row-btn del" data-del-entry="${e.id}" title="Delete" aria-label="Delete ${esc(e.name)}">✕</button></td>
      </tr>`;
    };
    // a meal as logged shows as one group, where its first food was logged
    const shown = new Set();
    for (const e of rows) {
      if (e.meal_log_id == null) {
        html += entryRow(e, false);
        continue;
      }
      if (shown.has(e.meal_log_id)) continue;
      shown.add(e.meal_log_id);
      const group = rows.filter((x) => x.meal_log_id === e.meal_log_id);
      html += mealLogRow(e, group);
      if (!state.foldedLogs.has(e.meal_log_id)) for (const x of group) html += entryRow(x, true);
    }
  }
  $("#log-body").innerHTML = html;
  pruneSel(state.logSel, logLayout().flatMap((b) => b.keys));

  let foot = $("#log-table tfoot");
  if (!foot) {
    foot = document.createElement("tfoot");
    $("#log-table").append(foot);
  }
  foot.innerHTML = `<tr><td>Total</td><td></td>${macroCells(totals)}<td></td></tr>`;
}

/** The food log as sortable items: per meal, the foods logged on their own ("e:<id>")
 * and the meals logged ("l:<meal log id>"), in the order shown. */
function logLayout() {
  const { entries } = state.dayData;
  const meals = [...state.config.meals.names];
  for (const e of entries) if (!meals.includes(e.meal)) meals.push(e.meal);
  return meals.map((meal) => {
    const keys = [];
    for (const e of entries) {
      if (e.meal !== meal) continue;
      const k = e.meal_log_id == null ? `e:${e.id}` : `l:${e.meal_log_id}`;
      if (!keys.includes(k)) keys.push(k);
    }
    return { bucket: meal, keys };
  });
}

async function saveLogOrder(layout) {
  const items = layout.flatMap((b) =>
    b.keys.map((k) => ({ [k[0] === "e" ? "entry_id" : "meal_log_id"]: Number(k.slice(2)), meal: b.bucket }))
  );
  if (!items.length) return;
  await api("PUT", `/days/${state.day}/food-order`, { items });
  await loadDay();
}

async function saveActivityOrder(layout) {
  const ids = layout[0].keys.map((k) => Number(k.slice(2)));
  if (!ids.length) return;
  await api("PUT", `/days/${state.day}/activity-order`, { ids });
  await loadDay();
}

const OUT_TAG = '<span class="out-tag" title="Eaten out: not taken from your stock">🍽️ out</span>';

/** A logged meal's food group: that of the food giving most of its kcal. */
function mealGroup(group) {
  const kcal = new Map();
  for (const e of group) if (e.food_group) kcal.set(e.food_group, (kcal.get(e.food_group) ?? 0) + e.kcal);
  return [...kcal].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";
}

/** "½ serving", "1 serving", "2½ servings". */
function servingsText(n) {
  const whole = Math.floor(n + 1e-9);
  const rest = n - whole;
  const frac = [[0.25, "¼"], [1 / 3, "⅓"], [0.5, "½"], [2 / 3, "⅔"], [0.75, "¾"]].find(([f]) => Math.abs(f - rest) < 1e-6);
  const amount = rest < 1e-6 ? String(whole) : frac ? `${whole || ""}${frac[1]}` : fmtQty(n);
  return `${amount} ${n > 1 + 1e-9 ? "servings" : "serving"}`;
}

/** The header of a logged meal: its name, how many foods, their totals, and ✕ for all of it.
 * Eaten from a meal in stock, it says how many servings; its pencil changes those. */
function mealLogRow(first, group) {
  const id = first.meal_log_id;
  const name = first.meal_log_name ?? "Meal";
  const portion = first.log_servings != null;
  const folded = state.foldedLogs.has(id);
  const sub = { kcal: 0 };
  for (const m of MACROS) sub[m.key] = 0;
  for (const e of group) {
    sub.kcal += e.kcal;
    for (const m of MACROS) sub[m.key] += e[m.key];
  }
  // the meal itself, while it's still in Meals
  const sm = first.saved_meal_id != null && state.savedMeals.some((x) => x.id === first.saved_meal_id);
  const t = `Open “${name}” in Meals`;
  const link = sm ? ` <a class="entry-link" href="#/meals/${first.saved_meal_id}" title="${esc(t)}" aria-label="${esc(t)}">🔗</a>` : "";
  const n = group.length;
  const key = `l:${id}`;
  return `<tr class="log-group${state.logSel.has(key) ? " selected" : ""}${isEditingLog(id) ? " editing" : ""}" data-meal-log="${id}" data-item="${key}">
    <td>${gripHtml(key, state.logSel, name)}<button type="button" class="row-btn fold" data-fold-log="${id}" aria-expanded="${!folded}" title="${folded ? "Show" : "Hide"} its foods" aria-label="${folded ? "Show" : "Hide"} the foods of ${esc(name)}">${folded ? "▸" : "▾"}</button>
      <span class="log-name">${groupEmoji(mealGroup(group))}${esc(name)}</span>${link}${first.eaten_out ? OUT_TAG : ""}${portion ? `<span class="stock-tag" title="Eaten from a meal in your stock: nothing more was taken from your stock">🍱 ${servingsText(first.log_servings)}</span>` : ""}</td>
    <td class="n count">${n} ${n === 1 ? "food" : "foods"}</td>
    ${macroCells(sub)}
    <td class="act">${!portion ? `<button type="button" class="row-btn icon" data-edit-log="${id}" title="Edit" aria-label="Edit ${esc(name)}">${PENCIL}</button>` : first.stocked_meal_id != null ? `<button type="button" class="row-btn icon" data-edit-portion="${id}" title="Change how many servings" aria-label="Edit ${esc(name)}">${PENCIL}</button>` : ""}<button type="button" class="row-btn del" data-del-log="${id}" title="Delete this meal and its foods" aria-label="Delete ${esc(name)} and its ${n} ${n === 1 ? "food" : "foods"}">✕</button></td>
  </tr>`;
}

async function deleteMealLog(id) {
  const group = state.dayData.entries.filter((e) => e.meal_log_id === id);
  if (!group.length) return;
  const name = group[0].meal_log_name ?? "this meal";
  const ok = await confirmDialog({
    title: `Delete “${name}”?`,
    body: `<p>This deletes it from ${esc(mealLabel(group[0].meal))} on ${esc(fmtDay(state.day))}, with its ${group.length} ${group.length === 1 ? "food" : "foods"}:</p>
      <ul>${group.map((e) => `<li>${esc(e.name)}${e.quantity != null ? ` · ${fmtQty(e.quantity)} ${esc(e.unit)}` : ""}</li>`).join("")}</ul>
      <p>${group[0].log_servings != null ? `Its ${servingsText(group[0].log_servings)} go back to the meal in your stock.` : "What they took from your stock goes back there. The meal itself stays."}</p>`,
  });
  if (!ok) return;
  try {
    await api("DELETE", `/meal-logs/${id}`);
    state.foldedLogs.delete(id);
    toast(`Deleted “${name}”`);
    await Promise.all([loadDay(), loadSavedMeals()]); // what's left of their foods changed
  } catch (err) {
    showError(err);
  }
}

/** Logged again by ↻ today: anything but what was eaten from a meal in stock (that
 * batch was eaten). */
const copiable = (e) => e.stocked_meal_id == null && !e.from_stocked_meal;

/** ↻ today: a past day's meal logged again today, the same foods at the same amounts. */
async function logAgainToday(meal) {
  const rows = state.dayData.entries.filter((e) => e.meal === meal);
  const n = rows.filter(copiable).length;
  const leftOut = [...new Set(rows.filter((e) => !copiable(e)).map((e) => e.meal_log_name || e.name))];
  const ok = await confirmDialog({
    title: `↻ ${mealLabel(meal)} again, today?`,
    body:
      `<p>The ${plural(n, "food", "foods")} of ${esc(meal)} on <b>${esc(fmtDayWd(state.day))}</b> are logged to today's ${esc(meal)}, at the same amounts. What's in stock is taken from it, as when you log it yourself.</p>` +
      (leftOut.length ? `<p>Left out, since it was eaten from a meal in stock: ${leftOut.map((x) => `<b>${esc(x)}</b>`).join(", ")}.</p>` : ""),
    ok: "Log again",
    danger: false,
  });
  if (!ok) return;
  try {
    const res = await api("POST", "/entries/copy", { from_day: state.day, meal });
    toast(`Logged ${plural(res.entries.length, "food", "foods")} of ${meal} again, today`);
    goDay(todayISO());
  } catch (err) {
    showError(err);
  }
}

let savingMeal = null; // a meal of the Day log being saved as a meal: { meal, rows }

/** ☆ save: asks for the new meal's name (its meal's name to start with) in a dialog. */
function saveMealAsSaved(meal) {
  const rows = state.dayData.entries.filter((e) => e.meal === meal && e.food_id != null);
  const skipped = state.dayData.entries.filter((e) => e.meal === meal && e.food_id == null).length;
  savingMeal = { meal, rows };
  $("#save-meal-what").textContent =
    `A meal with the ${plural(rows.length, "food", "foods")} of ${meal}, at the amounts logged` +
    (skipped ? `; ${plural(skipped, "quick-add entry is", "quick-add entries are")} left out.` : ".");
  const input = $("#save-meal-form").elements.name;
  input.value = meal;
  $("#save-meal-dialog").showModal();
  input.select();
}

async function submitSaveMeal(e) {
  e.preventDefault();
  const input = e.target.elements.name;
  const name = input.value.trim();
  if (!name) {
    input.focus();
    return toast("Give the meal a name", true);
  }
  const { meal, rows } = savingMeal;
  try {
    await api("POST", "/saved-meals", {
      name,
      default_meals: [meal],
      items: rows.map((e) => ({ food_id: e.food_id, quantity: e.quantity })),
      // eaten out like these foods were; logged either way, it can be both
      place: rows.every((e) => e.eaten_out) ? "out" : rows.some((e) => e.eaten_out) ? "both" : "home",
    });
  } catch (err) {
    return showError(err); // shown in the dialog, which stays open
  }
  $("#save-meal-dialog").close();
  await loadSavedMeals().catch(showError);
  toast(`Saved “${name}”`);
}

/** A logged activity's type, if it still exists (matched by name, as the server does). */
function activityTypeOf(name) {
  return state.activityTypes.find((x) => x.name.toLowerCase() === name.toLowerCase());
}

/** The emoji of a logged activity's type, if that type still exists. */
function activityIcon(name) {
  const t = activityTypeOf(name);
  return t ? `<span class="act-emoji" aria-hidden="true">${t.icon}</span>` : "";
}

/** "🌡️ 18 °C · 💧 60 % · 💨 12 km/h · ★★★★☆", or "" when none are set. */
function activityConditions(a) {
  const bits = [];
  if (a.temp_c != null) bits.push(`<span title="Temperature">🌡️ ${fmt(a.temp_c, 1)} °C</span>`);
  if (a.humidity_pct != null) bits.push(`<span title="Humidity">💧 ${fmt(a.humidity_pct)} %</span>`);
  if (a.wind_kmh != null) bits.push(`<span title="Wind">💨 ${fmt(a.wind_kmh, 1)} km/h</span>`);
  if (a.comfort != null) {
    bits.push(`<span class="stars-ro" title="Felt ${a.comfort} of 5" aria-label="Felt ${a.comfort} of 5 stars">${"★".repeat(a.comfort)}<span class="off">${"★".repeat(5 - a.comfort)}</span></span>`);
  }
  return bits.join(" · ");
}

const ACT_EXTRA = ["start_time", "temp_c", "humidity_pct", "wind_kmh", "comfort"];

/** The 1-5 comfort stars in the form; picking the current value again clears it. */
function renderComfortStars() {
  const v = num($("#activity-form").elements.comfort.value);
  $("#comfort-stars").innerHTML = [1, 2, 3, 4, 5]
    .map(
      (n) => `<button type="button" class="star${v != null && n <= v ? " on" : ""}" role="radio" aria-checked="${v === n}" data-star="${n}" title="${n} of 5" aria-label="${n} star${n > 1 ? "s" : ""}">★</button>`
    )
    .join("");
}

function resetActivityForm() {
  const form = $("#activity-form");
  for (const k of ["duration_min", "distance_km", "kcal", "notes", ...ACT_EXTRA]) form.elements[k].value = "";
  state.editingActivityId = null;
  $("#act-submit").textContent = "Add";
  $("#act-cancel").hidden = true;
  $("#act-more").open = false;
  renderComfortStars();
  updateActivityForm();
  if (state.dayData) renderActivities();
}

function editActivity(id) {
  const a = state.dayData.activities.find((x) => x.id === id);
  if (!a) return;
  const form = $("#activity-form");
  const sel = $("#act-type");
  // a type deleted since: keep it selectable for this activity
  if (![...sel.options].some((o) => o.value === a.type)) sel.insertAdjacentHTML("beforeend", `<option>${esc(a.type)}</option>`);
  sel.value = a.type;
  form.elements.duration_min.value = a.duration_min;
  form.elements.distance_km.value = a.distance_km ?? "";
  form.elements.kcal.value = a.kcal_estimated ? "" : a.kcal; // empty: estimate again
  form.elements.notes.value = a.notes;
  for (const k of ACT_EXTRA) form.elements[k].value = a[k] ?? "";
  $("#act-more").open = ACT_EXTRA.some((k) => a[k] != null);
  state.editingActivityId = id;
  $("#act-submit").textContent = "Update";
  $("#act-cancel").hidden = false;
  renderComfortStars();
  updateActivityForm();
  renderActivities();
  form.elements.duration_min.focus();
}

/** From 9 PM to midnight on today: a nudge to log the day's steps. */
function updateStepsReminder() {
  const el = $("#steps-reminder");
  if (!el || !state.dayData) return;
  const late = new Date().getHours() >= 21;
  el.hidden = !(late && state.day === todayISO());
  if (el.hidden) return;
  el.textContent = state.dayData.metrics.steps
    ? "🌙 Day's almost done: update your steps with the final count before bed."
    : "🌙 Day's almost done: don't forget to log today's steps!";
}

function renderActivities() {
  const { activities } = state.dayData;
  pruneSel(state.actSel, activities.map((a) => `a:${a.id}`));
  if (!activities.length) {
    $("#act-list").innerHTML = '<li class="empty">No activity logged</li>';
    return;
  }
  $("#act-list").innerHTML = activities
    .map((a) => {
      const bits = [`${fmt(a.duration_min)} min`];
      if (a.distance_km != null) bits.push(`${fmt(a.distance_km, 2)} km`);
      if (a.distance_km && a.duration_min) {
        const pace = a.duration_min / a.distance_km;
        bits.push(`${Math.floor(pace)}:${String(Math.round((pace % 1) * 60)).padStart(2, "0")} /km`);
      }
      // done on foot: the steps it takes, as the day's steps count them
      const spm = activityTypeOf(a.type)?.steps_per_min;
      if (spm && a.duration_min) bits.push(`<span title="Estimated: ${fmtQty(spm)} steps a minute">~${fmt(a.duration_min * spm)} steps</span>`);
      const cond = activityConditions(a);
      const key = `a:${a.id}`;
      const cls = [a.id === state.editingActivityId ? "editing" : "", state.actSel.has(key) ? "selected" : ""].filter(Boolean).join(" ");
      return `<li class="${cls}" data-item="${key}">
        ${gripHtml(key, state.actSel, a.type)}
        <div>${a.start_time ? `<span class="tm">${esc(a.start_time)}</span> ` : ""}<span class="t">${activityIcon(a.type)}${esc(a.type)}</span> <span class="d">${bits.join(" · ")}</span></div>
        <span class="kc">${fmt(a.kcal)} <small>kcal${a.kcal_estimated ? " (est.)" : ""}</small></span>
        <span class="act-btns"><button type="button" class="row-btn icon" data-edit-activity="${a.id}" title="Edit" aria-label="Edit ${esc(a.type)}">${PENCIL}</button><button type="button" class="row-btn del" data-del-activity="${a.id}" title="Delete" aria-label="Delete ${esc(a.type)}">✕</button></span>
        ${cond ? `<div class="cond">${cond}</div>` : ""}
        ${a.notes ? `<div class="notes">${esc(a.notes)}</div>` : ""}
      </li>`;
    })
    .join("");
}

// check-in: steps, sleep, mood ---------------------------------------------------------

function renderCheckin() {
  const m = state.dayData.metrics;
  const t = state.dayData.targets;
  const steps = $("#steps-input"), sleep = $("#sleep-input");
  const weight = $("#weight-input"), fat = $("#bodyfat-input");
  // don't clobber what the user is typing
  // when the on-foot activities take more steps than logged, the box shows their estimate
  // greyed out, and "+" adds onto it
  const sbNow = state.dayData.steps_burn;
  if (document.activeElement !== steps) steps.value = sbNow.estimated ? "" : m.steps ?? "";
  steps.placeholder = sbNow.estimated ? `~${sbNow.total}` : "–";
  if (document.activeElement !== sleep) sleep.value = m.sleep_min != null ? fmtSleep(m.sleep_min) : "";
  if (document.activeElement !== weight) weight.value = m.weight_kg ?? "";
  if (document.activeElement !== fat) fat.value = m.body_fat_pct ?? "";
  for (const el of [sleep, weight, fat]) el.classList.remove("invalid");
  updateStepsReminder();
  renderBodySub();

  // on-foot activities count too: when they take more steps than logged, theirs (an estimate)
  const sb = state.dayData.steps_burn;
  const stepsNow = sb.total ?? 0;
  $("#steps-bar").style.width = `${meterPct(stepsNow, t.steps)}%`;
  const est = sb.estimated ? "~" : "";
  $("#steps-sub").textContent = t.steps ? `${est}${fmt(stepsNow)} of ${fmt(t.steps)}` : sb.estimated ? `~${fmt(stepsNow)}` : "";
  $("#steps-sub").title = sb.estimated ? "Estimated from your logged walks and runs (they take more steps than you logged)" : "";
  const sleepTarget = t.sleep_h * 60;
  $("#sleep-bar").style.width = `${meterPct(m.sleep_min ?? 0, sleepTarget)}%`;
  $("#sleep-sub").textContent = sleepTarget ? `${fmtSleep(m.sleep_min ?? 0)} of ${fmtSleep(sleepTarget)} h` : "";

  $("#mood-scale").innerHTML = state.vocab.moods
    .map((md) => {
      const on = m.mood === Number(md.key);
      return `<button type="button" class="mood mood-${md.key}" role="radio" aria-checked="${on}" data-mood="${md.key}" title="${esc(md.label)}">
        <span class="emoji" aria-hidden="true">${MOOD_EMOJI[md.key] ?? ""}</span><span class="lbl">${esc(md.label)}</span></button>`;
    })
    .join("");
  $("#feelings").innerHTML = chipRows(state.vocab.feelings, m.feelings, "feeling", FEELING_GROUP_EMOJI);
  $("#ailments").innerHTML = chipRows(state.vocab.ailments, m.ailments, "ailment", AILMENT_GROUP_EMOJI);
}

/** Toggle chips (feelings, ailments), one row per group. */
function chipRows(choices, picked, attr, groupEmoji) {
  const groups = new Map();
  for (const c of choices) {
    if (!groups.has(c.group)) groups.set(c.group, []);
    groups.get(c.group).push(c);
  }
  return [...groups]
    .map(
      ([group, list]) => `<div class="feel-row" role="group" aria-label="${esc(group)}">
        <span class="feel-group"><span aria-hidden="true">${groupEmoji[group] ?? ""}</span> ${esc(group)}</span>
        <div class="chips">${list
          .map((c) => `<button type="button" class="chip" data-${attr}="${c.key}" aria-pressed="${picked.includes(c.key)}">${esc(c.label)}</button>`)
          .join("")}</div>
      </div>`
    )
    .join("");
}

/** Under weight / body fat: change since the previous weigh-in, or the last one; and BMI. */
function renderBodySub() {
  const { metrics: m, previous_weight: prev } = state.dayData;
  const bits = [];
  if (m.weight_kg != null && prev) {
    const d = m.weight_kg - prev.weight_kg;
    const sign = d > 0 ? "+" : d < 0 ? "−" : "±";
    bits.push(`${sign}${fmt(Math.abs(d), 1)} kg since ${fmtDay(prev.day)}`);
  } else if (m.weight_kg == null && prev) {
    bits.push(`Last: ${fmt(prev.weight_kg, 1)} kg on ${fmtDay(prev.day)}`);
  }
  const w = m.weight_kg ?? prev?.weight_kg;
  const h = state.profile?.height_cm;
  if (w && h) bits.push(`BMI ${fmt(w / (h / 100) ** 2, 1)}`);
  $("#body-sub").textContent = bits.join(" · ");
}

/** A decimal input within (lo, hi]; "" -> null; anything else -> NaN. */
function parseDecimal(raw, lo, hi) {
  raw = raw.trim().replace(",", ".");
  if (!raw) return null;
  const n = Number(raw);
  return Number.isFinite(n) && n > lo && n <= hi ? Math.round(n * 10) / 10 : NaN;
}

function commitBody(input, key, lo, hi, msg) {
  const v = parseDecimal(input.value, lo, hi);
  if (Number.isNaN(v)) {
    input.classList.add("invalid");
    return toast(msg, true);
  }
  input.classList.remove("invalid");
  if (v !== state.dayData.metrics[key]) saveCheckin({ [key]: v });
}

let checkinStatusTimer;
async function saveCheckin(patch) {
  const day = state.day;
  const body = { ...state.dayData.metrics, ...patch };
  const status = $("#checkin-status");
  try {
    const saved = await api("PUT", `/days/${day}/metrics`, body);
    if (day !== state.day) return;
    state.dayData.metrics = saved;
    if ("weight_kg" in patch || "steps" in patch) {
      // steps count towards burned kcal and active time, at the weight used for
      // calorie estimates, which may have changed too
      const fresh = await api("GET", `/days/${day}`);
      if (day !== state.day) return;
      for (const k of ["estimate_weight_kg", "burned_kcal", "active_min", "steps_burn"]) state.dayData[k] = fresh[k];
      updateActivityForm();
      renderSummary();
    }
    renderCheckin();
    status.textContent = "Saved";
    clearTimeout(checkinStatusTimer);
    checkinStatusTimer = setTimeout(() => (status.textContent = ""), 1500);
  } catch (err) {
    showError(err);
  }
}

function commitSteps() {
  const raw = $("#steps-input").value.trim();
  const steps = raw === "" ? null : Math.round(num(raw) ?? -1);
  if (steps != null && steps < 0) return toast("Steps must be a positive number", true);
  if (steps == null && state.dayData.steps_burn.estimated) return; // the box was showing the estimate
  if (steps !== state.dayData.metrics.steps) saveCheckin({ steps });
}

/** "+" next to steps / sleep: add what's typed to the day's total instead of replacing it. */
function addToMetric(which) {
  const m = state.dayData.metrics;
  const input = $(`#${which}-input`);
  const steps = which === "steps";
  // steps: onto the day's count, which may be the on-foot activities' estimate
  const est = steps && state.dayData.steps_burn.estimated;
  const saved = steps ? (est ? state.dayData.steps_burn.total : m.steps) : m.sleep_min;
  const shown = saved == null || est ? "" : steps ? String(saved) : fmtSleep(saved);
  if (input.value.trim() === shown) {
    input.focus();
    input.select();
    return toast(steps ? "Type the steps to add, then press +" : "Type the time to add (like 0:45), then press +");
  }
  const amount = steps ? (input.value.trim() === "" ? NaN : Number(input.value)) : parseSleep(input.value);
  if (!Number.isFinite(amount) || amount <= 0 || (steps && !Number.isInteger(amount))) {
    input.classList.add("invalid");
    return toast(steps ? "Steps to add must be a whole number above 0" : "Sleep to add: type hours like 0:45, 1.5 or 1h30", true);
  }
  const total = (saved ?? 0) + amount;
  if (steps ? total > 200000 : total > 1440) {
    input.classList.add("invalid");
    return toast(steps ? "That would make more than 200,000 steps in a day" : "That would make more than 24 h of sleep in a day", true);
  }
  input.classList.remove("invalid");
  // Show the new total right away: leaving the field later then saves that same value.
  input.value = steps ? String(total) : fmtSleep(total);
  saveCheckin(steps ? { steps: total } : { sleep_min: total });
  toast(steps ? `Added ${fmt(amount)} steps: ${fmt(total)} in total` : `Added ${fmtSleep(amount)} h: ${fmtSleep(total)} h in total`);
}

/** Leaving the field saves what's typed as the new total, unless focus went to its "+". */
function commitUnlessAdding(which, commit) {
  if (unloading) return commit(); // the page is going: a timeout would never run
  setTimeout(() => {
    if (document.activeElement?.dataset?.add !== which) commit();
  });
}

function commitSleep() {
  const input = $("#sleep-input");
  const min = parseSleep(input.value);
  if (Number.isNaN(min)) {
    input.classList.add("invalid");
    return toast("Sleep: type hours like 7:30, 7.5 or 7h30", true);
  }
  input.classList.remove("invalid");
  if (min !== state.dayData.metrics.sleep_min) saveCheckin({ sleep_min: min });
  else if (min != null) input.value = fmtSleep(min);
}

// notes ----------------------------------------------------------------------------

let noteShownDay = null; // the day whose note is in the textarea

function renderNote() {
  const input = $("#notes-input");
  // keep what's being typed, unless the textarea still shows another day's note
  if (document.activeElement !== input || noteShownDay !== state.day) input.value = state.dayData.note;
  noteShownDay = state.day;
  updateNoteCount();
}

function updateNoteCount() {
  const n = $("#notes-input").value.length;
  $("#notes-count").textContent = n ? `${n} / 2000` : "";
}

let notesStatusTimer, noteTimer;
let notePending = null; // day with unsaved typing in the textarea

function noteTyped() {
  notePending = noteShownDay;
  updateNoteCount();
  clearTimeout(noteTimer);
  noteTimer = setTimeout(flushNote, 1500);
}

/** Saves unsaved typing now; called on blur and before showing another day. */
function flushNote() {
  clearTimeout(noteTimer);
  if (!notePending) return;
  const day = notePending;
  notePending = null;
  saveNote(day, $("#notes-input").value.trim());
}

async function saveNote(day, text) {
  if (state.dayData?.day === day && text === state.dayData.note) return;
  const status = $("#notes-status");
  try {
    const saved = await api("PUT", `/days/${day}/note`, { text });
    if (day !== state.day) return;
    state.dayData.note = saved.text;
    status.textContent = "Saved";
    clearTimeout(notesStatusTimer);
    notesStatusTimer = setTimeout(() => (status.textContent = ""), 1500);
  } catch (err) {
    showError(err);
  }
}

// entry form -------------------------------------------------------------------

function entryMode() {
  return $('input[name="entry-mode"]:checked').value;
}

function setEntryMode(mode) {
  // a logged meal is edited in its draft (or what was eaten of a meal in stock, in its
  // servings); a food logged on its own, as a food or a quick add
  const ed = state.editing;
  if (ed && (ed.kind !== "entry") !== (mode === "saved")) cancelEdit();
  $(`input[name="entry-mode"][value="${mode}"]`).checked = true;
  $("#entry-form").dataset.mode = mode;
  if (mode === "saved") fillSavedPick();
}

/** Is the food being logged eaten out? Then it isn't compared with, nor taken from,
 * Groceries. Only for a food from the catalog: quick adds never are, and a meal's
 * draft says so itself (draftOut). */
function eatenOut() {
  return $("#entry-out").checked && entryMode() === "catalog";
}

function setEatenOut(on) {
  $("#entry-out").checked = on;
  onEatenOutChange();
}

function onEatenOutChange() {
  updatePreview();
  if (state.draft) draftTable.render();
  updateDraftCommit();
}

/** Where a meal is eaten, as shown in Meals, the meal picker and its draft. */
const PLACES = {
  home: { emoji: "🏠", label: "Homemade", title: "Homemade: never logged as eaten out" },
  out: { emoji: "🍽️", label: "Eaten out", title: "Eaten out: always logged as eaten out" },
  both: { emoji: "🏠/🍽️", label: "Both", title: "Homemade or eaten out: you choose each time" },
};

/** Is the meal being drafted eaten out? Set by the meal (in Catalog › Meals), or
 * chosen in the draft for a meal that can be both: null until then. */
function draftOut() {
  const d = state.draft;
  if (!d) return false;
  return d.place === "both" ? d.out : d.place === "out";
}

/** The draft's Homemade / Eaten out row: just what it is for a meal that's always one of
 * them, a choice to make for one that can be both. */
/** How many servings of the meal the draft can be scaled to (the meal is one). */
const SERVINGS = [[0.25, "¼"], [1 / 3, "⅓"], [0.5, "½"], [0.75, "¾"], [1, "1"], [1.5, "1½"], [2, "2"], [3, "3"]];

/** An item's amount at ``f`` servings: the meal's own amount for one, else rounded so it
 * reads well but stays close (30.94 g, 0.0833 whole). */
function servingQty(it, f) {
  const q = it.base * f;
  if (Math.abs(f - 1) < 1e-9) return Number(q.toPrecision(12));
  return q >= 1 ? Math.round(q * 100) / 100 : Number(q.toPrecision(3));
}
/** Is the item at exactly the draft's servings (not changed by hand since)? */
const atServings = (it, d) => it.base != null && Math.abs(servingQty(it, d.servings) - it.quantity) < 1e-9;

/** Every draft item's amount for one serving (``base``), as the draft stands: an item
 * added or changed by hand since the last scaling counts at the draft's servings. */
function draftBases() {
  const d = state.draft;
  for (const it of d.items) {
    if (!atServings(it, d)) {
      it.base = it.quantity / d.servings;
    }
  }
}

/** The servings chips: pressed when the draft is exactly that many servings. */
function renderDraftServings() {
  const d = state.draft;
  const box = $("#draft-servings");
  const times = $("#draft-times");
  if (!d || !d.items.length) {
    times.value = "";
    return box.replaceChildren();
  }
  const exact = d.items.every((it) => atServings(it, d));
  // the box says how many times the meal the draft is; blank once a food's changed by hand
  // (the mix is then another), until it's scaled again. Not rewritten while typed in.
  if (document.activeElement !== times) times.value = exact ? Number(d.servings.toPrecision(4)) : "";
  times.placeholder = exact ? "" : "mixed";
  const base = (it) => (exact ? it.base : it.quantity / d.servings);
  box.innerHTML = SERVINGS.map(([f, label]) => {
    const kcal = d.items.reduce((a, it) => a + (it.per?.kcal ?? 0) * base(it) * f, 0);
    const name = f < 1 || f === 1 ? `${label} serving` : `${label} servings`;
    return `<button type="button" class="chip" data-servings="${f}" aria-pressed="${exact && Math.abs(d.servings - f) < 1e-9}">${name} <small>${fmt(kcal)} kcal</small></button>`;
  }).join("");
}

/** "½ serving", "2 servings": the draft's servings when it's exactly that many and not
 * one, else "". */
function draftServingsLabel() {
  const d = state.draft;
  if (!d || Math.abs(d.servings - 1) < 1e-9 || !d.items.every((it) => atServings(it, d))) return "";
  return servingsText(d.servings);
}

/** Scales the whole draft to ``f`` servings of the meal. */
function scaleDraft(f) {
  const d = state.draft;
  if (!d) return;
  draftBases();
  d.servings = f;
  for (const it of d.items) it.quantity = servingQty(it, f);
  draftTable.render();
  updateDraftCommit();
}

function renderDraftPlace() {
  const d = state.draft;
  if (!d) return;
  const both = d.place === "both";
  $("#draft-place").hidden = !both;
  for (const r of $$("#draft-place input")) r.checked = d.out != null && r.value === (d.out ? "out" : "home");
  $(".draft-place").classList.toggle("undecided", both && d.out == null);
  $("#draft-place-note").textContent = both
    ? d.out == null ? "Homemade or eaten out? Choose before logging it." : ""
    : `${PLACES[d.place].emoji} ${PLACES[d.place].label} meal${d.place === "out" ? ": not taken from your stock" : ""} (set in Catalog › Meals)`;
}

function portionOptions(f) {
  if (f.food_group === ALCOHOLIC) {
    // usual glasses that fit in the package, then the whole of it
    const o = state.vocab.glasses
      .filter((g) => !f.package_qty || g.ml < f.package_qty - 1e-6)
      .map((g) => [`${g.emoji} ${esc(g.label)}`, g.ml]);
    if (f.package_qty) o.push(["Whole pack", f.package_qty]);
    return o;
  }
  const o = [];
  if (f.serving_qty) o.push(["1 serving", f.serving_qty], ["2 servings", f.serving_qty * 2]);
  if (f.package_qty) {
    for (const [label, d] of [["⅙ pack", 6], ["¼ pack", 4], ["⅓ pack", 3], ["½ pack", 2], ["Whole pack", 1]]) {
      o.push([label, f.package_qty / d]);
    }
  }
  // rounded like a picked amount, so the chip stays highlighted for ⅙ and ⅓ too
  return o.map(([label, q]) => [label, Math.round(q * 100) / 100]);
}

/** The amount's other boxes: servings and packs, for a food with those sizes. Each says
 * the same amount another way; ``typed`` (the one being typed in) is left as it is. */
function syncEntryAlts(typed) {
  const f = state.selectedFood;
  const qty = num($("#entry-qty").value);
  for (const [key, size, label] of [["servings", f?.serving_qty, "serving"], ["packs", f?.package_qty, "pack"]]) {
    const box = $(`#entry-${key}`);
    box.closest(".qty-alt").hidden = !(size > 0);
    if (!(size > 0)) {
      box.value = "";
      continue;
    }
    $(`#entry-${key}-size`).textContent = `of ${fmtQty(size)} ${f.unit}`;
    box.title = `1 ${label} is ${fmtQty(size)} ${f.unit}`;
    if (typed !== key) box.value = qty == null ? "" : Math.round((qty / size) * 100) / 100;
  }
}

/** Typing servings or packs: the amount in the food's unit follows (and the other box). */
function onEntryAlt(key) {
  const f = state.selectedFood;
  const size = key === "servings" ? f?.serving_qty : f?.package_qty;
  if (!(size > 0)) return;
  const v = num($(`#entry-${key}`).value);
  $("#entry-qty").value = v == null ? "" : Math.round(v * size * 100) / 100;
  updatePreview(key);
}

function updatePreview(typed) {
  const f = state.selectedFood;
  const qty = num($("#entry-qty").value);
  $("#entry-unit").textContent = f ? f.unit : "g";
  syncEntryAlts(typed);
  const chips = $("#portion-chips");
  if (!f) {
    $("#entry-preview").textContent = "";
    chips.replaceChildren();
    return;
  }
  const left = stockLeft(f);
  const chip = (label, q, data) =>
    `<button type="button" class="chip" ${data}="${q}" aria-pressed="${qty != null && Math.abs(qty - q) < 1e-6}">${label} <small>${fmtQty(q)} ${esc(f.unit)}</small></button>`;
  chips.innerHTML =
    portionOptions(f).map(([label, q]) => chip(label, q, "data-portion")).join("") +
    (left > 1e-6 ? chip("🛒 All that's left", left, "data-portion-all") : "");
  // what's left in stock (only for foods bought in Groceries)
  let stock = "";
  if (eatenOut()) stock = " · 🍽️ eaten out: not taken from your stock";
  else if (left != null) {
    if (qty && qty > left + 1e-6) stock = ` · <span class="stock-warn">⚠️ ${left <= 1e-6 ? "none left in stock" : `only ${fmtQty(left)} ${esc(f.unit)} left in stock`}: ${fmtQty(qty - left)} ${esc(f.unit)} more than you have</span>`;
    else if (left <= 1e-6) stock = " · 🛒 none left in stock";
    else stock = ` · 🛒 ${fmtQty(left)} ${esc(f.unit)} in stock`;
  }
  if (!qty) {
    $("#entry-preview").innerHTML =
      esc(f.kcal == null
        ? `${f.name}: no kcal entered yet (counted as 0), per ${fmtQty(f.basis_qty)} ${f.unit}`
        : `${f.name}: ${fmt(f.kcal)} kcal per ${fmtQty(f.basis_qty)} ${f.unit}`) + stock;
    return;
  }
  const k = qty / f.basis_qty;
  $("#entry-preview").innerHTML =
    (f.kcal == null ? "kcal unknown (counted as 0) · " : `≈ ${fmt(f.kcal * k)} kcal · `) + MACROS.map((m) => `${m.short} ${fmt(f[m.key] * k, 1)}`).join(" · ") + stock;
}

/** What's left in stock of a food, or null when it was never bought (nothing to track). */
function stockLeft(f) {
  return f.in_stock == null ? null : Math.max(f.in_stock, 0);
}

/** The foods that ``items`` ({food_id, name, unit, quantity, stock}) eat more of than is
 * left in stock, added up per food (a food listed twice shares what's left). Nothing for
 * food eaten out, nor for foods never bought. */
function stockShortfalls(items, out = eatenOut()) {
  if (out) return [];
  const byFood = new Map();
  for (const it of items) {
    if (it.food_id == null || it.stock == null || !(it.quantity > 0)) continue;
    const s = byFood.get(it.food_id) ?? { name: it.name, brand: it.brand, unit: it.unit, have: Math.max(it.stock, 0), need: 0 };
    s.need += it.quantity;
    byFood.set(it.food_id, s);
  }
  return [...byFood.values()].filter((s) => s.need > s.have + 1e-6);
}

/** What's left in stock for draft item ``i``: the food's stock minus what the draft's other
 * rows of it use. Null when not tracked (never bought, eaten out, a meta food not picked). */
function draftLeft(i) {
  const items = state.draft?.items ?? [];
  const it = items[i];
  if (!it || draftOut() || it.food_id == null || it.stock == null) return null;
  const others = items.reduce((a, x, j) => a + (j !== i && x.food_id === it.food_id && x.quantity > 0 ? x.quantity : 0), 0);
  return Math.max(it.stock - others, 0);
}

/** "Garbanzos (Check): 260 g, but only 130 g left" lines, as HTML. */
function shortfallList(short) {
  return `<ul class="short-list">${short
    .map((s) => `<li><b>${esc(s.name)}</b>${s.brand ? ` <small>${esc(s.brand)}</small>` : ""}: ${fmtQty(s.need)} ${esc(s.unit)}, but ${s.have <= 1e-6 ? "none is left" : `only ${fmtQty(s.have)} ${esc(s.unit)} ${s.have === 1 ? "is" : "are"} left`}</li>`)
    .join("")}</ul>`;
}

/** Asks before logging more than is left in stock. It's allowed (stock isn't always up to
 * date), but it's likely a typo, a missing cart or something that ought to be eaten out. */
function confirmShortfalls(short) {
  if (!short.length) return Promise.resolve(true);
  return confirmDialog({
    title: "🛒 More than you have in stock?",
    body: `<p>This logs more than is left in your stock:</p>${shortfallList(short)}
      <p>Pamela takes what's there and doesn't count the rest anywhere. If you bought more, add the
      cart in <b>Carts</b> first; if you ate somewhere else, tick <b>🍽️ Eaten out</b>.</p>`,
    ok: "Log anyway",
    danger: false,
  });
}

function selectFood(food) {
  food = withOwnStock(food);
  state.selectedFood = food;
  $("#food-search").value = food.brand ? `${food.name} (${food.brand})` : food.name;
  $("#entry-qty").value = food.serving_qty ?? food.basis_qty;
  updatePreview();
  $("#entry-qty").focus();
  $("#entry-qty").select();
}

/** From the Day search: open Foods with the name or barcode filled in. */
function createFoodFrom(q) {
  location.hash = "#/foods";
  resetFoodForm();
  const el = $("#food-form").elements;
  if (isBarcode(q)) {
    el.ean.value = q.replace(/[\s-]/g, "");
    lookupBarcode();
  } else {
    el.name.value = q;
    el.basis_qty.focus();
  }
}

async function submitEntry(ev) {
  ev.preventDefault();
  const form = ev.currentTarget;
  const v = formValues(form);
  let body = { day: state.day, meal: v.meal };
  const mode = entryMode();
  if (mode === "saved") return state.eating ? commitEat() : commitDraft();
  if (mode === "catalog") {
    if (!state.selectedFood) {
      toast("Pick a food from the list first", true);
      $("#food-search").focus();
      return;
    }
    const qty = num(v.quantity);
    if (!qty || qty <= 0) {
      toast("Enter an amount", true);
      $("#entry-qty").focus();
      return;
    }
    const f = state.selectedFood;
    if (!(await confirmShortfalls(stockShortfalls([{ food_id: f.id, name: f.name, brand: f.brand, unit: f.unit, quantity: qty, stock: f.in_stock ?? null }])))) {
      $("#entry-qty").focus();
      return;
    }
    body = { ...body, food_id: f.id, quantity: qty, eaten_out: eatenOut() };
    // the same food keeps the name it was logged with
    const ed = state.editing;
    if (ed?.kind === "entry" && ed.entry.food_id === f.id) body.name = ed.entry.name;
  } else {
    if (!v.name.trim()) {
      toast("Give the entry a name", true);
      $("#quick-name").focus();
      return;
    }
    body = { ...body, name: v.name.trim(), kcal: num(v.kcal) ?? 0 };
    for (const m of MACROS) body[m.key] = num(v[m.key]) ?? 0;
  }
  try {
    const ed = state.editing;
    if (ed?.kind === "entry") {
      await api("PUT", `/entries/${ed.entry.id}`, { ...body, day: ed.entry.day }); // it stays on its day
      toast(`Updated “${body.name ?? state.selectedFood?.name}”`);
      cancelEdit();
      await Promise.all([loadDay(), loadSavedMeals()]); // what's left of its food changed
      return;
    }
    await api("POST", "/entries", body);
    if (mode === "catalog") {
      state.selectedFood = null;
      $("#food-search").value = "";
      $("#entry-qty").value = "";
      updatePreview();
      $("#food-search").focus();
    } else {
      for (const k of ["name", "kcal", ...MACROS.map((m) => m.key)]) form.elements[k].value = "";
      $("#quick-name").focus();
    }
    await loadDay();
  } catch (err) {
    showError(err);
  }
}

function startQtyEdit(td) {
  if (td.querySelector("input")) return;
  const id = Number(td.dataset.editQty);
  const entry = state.dayData.entries.find((e) => e.id === id);
  if (!entry) return;
  td.innerHTML = `<input class="qty-input" type="number" min="0" step="any" value="${entry.quantity}" aria-label="Amount"> ${esc(entry.unit)}`;
  const input = td.querySelector("input");
  input.focus();
  input.select();
  let done = false;
  const finish = async (save) => {
    if (done) return;
    done = true;
    const qty = num(input.value);
    if (save && qty && qty > 0 && qty !== entry.quantity) {
      try {
        await api("PUT", `/entries/${id}`, { day: entry.day, meal: entry.meal, food_id: entry.food_id, quantity: qty, name: entry.name, eaten_out: entry.eaten_out });
      } catch (err) {
        showError(err);
      }
    }
    loadDay();
  };
  input.addEventListener("keydown", (e) => {
    if (isEnter(e)) finish(true);
    if (e.key === "Escape") finish(false);
  });
  input.addEventListener("blur", () => finish(true));
}

// editing what's logged ----------------------------------------------------------------

const isEditingLog = (id) => (state.editing?.kind === "log" || state.editing?.kind === "portion") && state.editing.id === id;

/** A food as offered while editing: what the entry (or meal log) being edited took of it
 * from your stock counts as left, since it goes back there when the edit is saved. */
function withOwnStock(f) {
  const ed = state.editing;
  if (!ed || f.in_stock == null) return f;
  const took = state.dayData.entries
    .filter((e) => (ed.kind === "entry" ? e.id === ed.entry.id : e.meal_log_id === ed.id) && e.food_id === f.id)
    .reduce((a, e) => a + e.from_stock, 0);
  return took > 1e-9 ? { ...f, in_stock: f.in_stock + took } : f;
}

/** The meal select, with ``meal`` in it even when it's gone from Settings since. */
function setEntryMeal(meal) {
  const sel = $("#entry-meal");
  if (![...sel.options].some((o) => o.value === meal)) sel.insertAdjacentHTML("beforeend", `<option value="${esc(meal)}" data-gone>${esc(mealLabel(meal))}</option>`);
  sel.value = meal;
}

function showEditing(what) {
  $("#editing-bar").hidden = false;
  $("#editing-text").innerHTML = `${PENCIL} Editing ${what}. Nothing changes until you press <b>Update</b>.`;
  $("#entry-submit").textContent = "Update";
  renderLog();
}

/** Leaves the entry form (and the draft) as they were before the edit: nothing is saved. */
function cancelEdit() {
  const ed = state.editing;
  if (!ed) return;
  state.editing = null;
  $("#editing-bar").hidden = true;
  $("#entry-submit").textContent = "Add";
  for (const o of $$("#entry-meal option[data-gone]")) o.remove();
  if (!$("#entry-meal").value) $("#entry-meal").value = defaultMeal();
  if (ed.kind === "log" || ed.kind === "portion") {
    state.draft = null;
    state.eating = null;
    $("#saved-pick").value = "";
    renderDraft();
    renderEat();
  } else {
    const form = $("#entry-form");
    state.selectedFood = null;
    $("#food-search").value = "";
    $("#entry-qty").value = "";
    for (const k of ["name", "kcal", ...MACROS.map((m) => m.key)]) form.elements[k].value = "";
    setEatenOut(false);
  }
  if (state.dayData) renderLog();
}

/** ✏️ on a food logged on its own: back in the entry form as it was logged. */
async function editEntry(id) {
  const e = state.dayData.entries.find((x) => x.id === id);
  if (!e) return;
  cancelEdit();
  if (state.draft) discardDraft();
  if (state.eating) discardEat();
  let food = null;
  try {
    if (e.food_id != null) food = await api("GET", `/foods/${e.food_id}`);
  } catch (err) {
    return showError(err);
  }
  setEntryMode(e.food_id != null ? "catalog" : "quick");
  state.editing = { kind: "entry", entry: e };
  setEntryMeal(e.meal);
  const form = $("#entry-form");
  if (food) {
    $("#entry-out").checked = !!e.eaten_out;
    selectFood(food);
    $("#entry-qty").value = e.quantity;
    updatePreview();
  } else {
    form.elements.name.value = e.name;
    form.elements.kcal.value = e.kcal;
    for (const m of MACROS) form.elements[m.key].value = e[m.key];
  }
  showEditing(`“${esc(e.name)}” in ${esc(mealLabel(e.meal))} · ${esc(fmtDay(e.day))}`);
  $("#entry-form").scrollIntoView({ block: "nearest", behavior: "smooth" });
  (food ? $("#entry-qty") : $("#quick-name")).focus();
  (food ? $("#entry-qty") : $("#quick-name")).select();
}

/** ✏️ on a logged meal: back in its draft, with its foods as they were logged.
 * A food logged for a meta food ("any brand") can be swapped for another of its foods. */
async function editMealLog(id) {
  const group = state.dayData.entries.filter((e) => e.meal_log_id === id);
  if (!group.length) return;
  cancelEdit();
  const first = group[0];
  let foods, sm;
  try {
    foods = await Promise.all(group.map((e) => api("GET", `/foods/${e.food_id}`)));
    sm = first.saved_meal_id != null && state.savedMeals.some((x) => x.id === first.saved_meal_id)
      ? await api("GET", `/saved-meals/${first.saved_meal_id}`)
      : null;
  } catch (err) {
    return showError(err);
  }
  state.editing = { kind: "log", id, day: first.day };
  const items = group.map((e, i) => {
    const f = withOwnStock(foods[i]);
    const it = itemFromFood(f, e.quantity);
    // logged for one of the meal's "any brand" foods: offer its other foods too
    const meta = f.meta_id != null && sm?.items.find((x) => x.is_meta && x.food_id === f.meta_id);
    if (meta) {
      const options = meta.options.map((o) => withOwnStock(o.id === f.id ? f : o));
      if (!options.some((o) => o.id === f.id)) options.push(f);
      it.pick = { id: meta.food_id, name: meta.name, options, typical: itemFromSaved(meta).per };
    }
    return it;
  });
  // logged at a number of servings of the meal as it is: the chips and the box show it
  let servings = 1;
  const same = sm && sm.items.length === items.length && sm.items.every((x, i) => x.food_id === items[i].food_id || x.food_id === items[i].pick?.id);
  const ratio = same ? items[0].quantity / sm.items[0].quantity : null;
  const r = same && ratio > 0 ? SERVINGS.find(([f]) => Math.abs(f - ratio) < 1e-6)?.[0] ?? Number(ratio.toPrecision(4)) : null;
  if (r && items.every((it, i) => Math.abs(it.quantity - servingQty({ base: sm.items[i].quantity }, r)) < 1e-6)) {
    servings = r;
    items.forEach((it, i) => (it.base = sm.items[i].quantity));
  } else {
    for (const it of items) it.base = it.quantity;
  }
  setEntryMode("saved");
  $("#saved-pick").value = sm ? String(sm.id) : "";
  state.eating = null;
  renderEat();
  const name = first.meal_log_name ?? sm?.name ?? "Meal";
  // a meal that can be both, or one deleted since: as it was logged, changeable
  const place = sm?.place ?? "both";
  state.draft = { id: sm?.id ?? null, name, items, place, out: !!first.eaten_out, servings };
  setEntryMeal(first.meal);
  showEditing(`“${esc(name)}” in ${esc(mealLabel(first.meal))} · ${esc(fmtDay(first.day))}`);
  renderDraft();
  $("#draft").scrollIntoView({ block: "nearest", behavior: "smooth" });
  $("#draft-commit").focus();
}

// meal draft -------------------------------------------------------------------------

let draftTable;

/** The meal picker: the meals in stock first (eaten a serving at a time), then the meals
 * to make (favorites first). Meals in stock have "stock:<id>" as their value. */
function fillSavedPick() {
  const sel = $("#saved-pick");
  const prev = sel.value;
  const opt = (sm) => `<option value="${sm.id}">${sm.favorite ? "♥ " : ""}${esc(sm.name)} · ${PLACES[sm.place].emoji} · ${fmt(sm.totals.kcal)} kcal${sm.default_meals.length ? ` · ${esc(sm.default_meals.join(" / "))}` : ""}</option>`;
  const stockOpt = (m) => {
    const exp = expiryClass(m.expires_on);
    return `<option value="stock:${m.id}">🍱 ${esc(m.name)} · ${servingsText(m.left)} left · ${fmt(m.per_serving.kcal)} kcal each${exp === "past" ? " · ⚠️ past its date" : exp === "soon" ? " · expires soon" : ""}</option>`;
  };
  const stocked = state.stockedMeals;
  const favs = state.savedMeals.filter((sm) => sm.favorite);
  const rest = state.savedMeals.filter((sm) => !sm.favorite);
  const any = stocked.length || state.savedMeals.length;
  sel.innerHTML =
    `<option value="">${any ? "Choose a meal…" : "No meals yet"}</option>` +
    (stocked.length ? `<optgroup label="🍱 In stock: ready to eat">${stocked.map(stockOpt).join("")}</optgroup>` : "") +
    (favs.length
      ? `<optgroup label="♥ Favorites">${favs.map(opt).join("")}</optgroup>` + (rest.length ? `<optgroup label="Other meals">${rest.map(opt).join("")}</optgroup>` : "")
      : stocked.length && rest.length ? `<optgroup label="Meals to make">${rest.map(opt).join("")}</optgroup>` : rest.map(opt).join(""));
  sel.value = [...sel.options].some((o) => o.value === prev) ? prev : "";
  $("#saved-hint").innerHTML = any
    ? "Picking a meal fills in a draft below: nothing is logged until you press <b>Log</b>, or keep it for later with <b>🍱 Keep in stock</b>. A 🍱 meal in stock is eaten a serving at a time."
    : 'Create one in <a href="#/meals">Meals</a>, or press <b>☆ save</b> on a meal in the log below.';
}

function startDraft(sm) {
  const items = sm.items.map((it) => ({ ...itemToLog(it), base: it.quantity }));
  state.eating = null;
  renderEat();
  state.draft = { id: sm.id, name: sm.name, items, place: sm.place, out: null, servings: 1 };
  const usual = usualMeals(sm);
  if (usual.length && !usual.includes($("#entry-meal").value)) $("#entry-meal").value = usual[0];
  renderDraft();
  $("#draft-commit").focus();
}

function renderDraft() {
  const d = state.draft;
  $("#draft").hidden = !d;
  if (!d) return;
  $("#draft-h").textContent = `${state.editing?.kind === "log" ? "Editing" : "Draft"}: ${d.name}`;
  $("#draft-discard").textContent = state.editing?.kind === "log" ? "Cancel edit" : "Discard";
  $("#draft-keep").hidden = state.editing?.kind === "log"; // what was logged stays logged
  renderDraftPlace();
  draftTable.render();
  updateDraftCommit();
}

function updateDraftCommit() {
  if (!state.draft) return;
  const n = state.draft.items.length;
  const btn = $("#draft-commit");
  renderDraftServings(); // amounts may have changed: by hand, or a food added or removed
  const sv = draftServingsLabel();
  const ed = state.editing?.kind === "log" ? state.editing : null;
  btn.textContent = `${ed ? "Update" : "Log"} ${n} ${n === 1 ? "food" : "foods"}${sv ? ` (${sv})` : ""} ${ed ? "in" : "to"} ${$("#entry-meal").value} · ${fmtDay(ed?.day ?? state.day)}${draftOut() ? " · 🍽️ eaten out" : ""}`;
  btn.disabled = !n;
  const short = stockShortfalls(state.draft.items, draftOut());
  const warn = $("#draft-warn");
  warn.hidden = !short.length;
  warn.innerHTML = short.length ? `⚠️ More than you have in stock:${shortfallList(short)}` : "";
}

function discardDraft() {
  if (state.editing?.kind === "log") return cancelEdit();
  state.draft = null;
  $("#saved-pick").value = "";
  renderDraft();
}

/** Can the draft be logged (or kept in stock)? Every food has an amount and is picked, and
 * where it was made is set; else it says what's missing, and focuses it. */
function draftReady() {
  const d = state.draft;
  if (!d) {
    toast("Pick a meal first", true);
    $("#saved-pick").focus();
    return false;
  }
  const bad = d.items.findIndex((it) => !(it.quantity > 0));
  if (bad >= 0) {
    toast(`Enter an amount for ${d.items[bad].name}`, true);
    $(`#draft-body [data-qty-i="${bad}"]`)?.focus();
    return false;
  }
  const unpicked = d.items.findIndex((it) => it.pick && !it.food_id);
  if (unpicked >= 0) {
    const p = d.items[unpicked].pick;
    toast(p.options.length ? `Pick which ${p.name} you used` : `No food is one of ${p.name} yet: link one in Food items, or remove it`, true);
    $(`#draft-body [data-pick-i="${unpicked}"]`)?.focus();
    return false;
  }
  if (d.place === "both" && d.out == null) {
    toast(`Was “${d.name}” homemade or eaten out? Choose above its foods`, true);
    $("#draft-place input")?.focus();
    return false;
  }
  return true;
}

async function commitDraft() {
  const d = state.draft;
  if (!draftReady()) return;
  if (!(await confirmShortfalls(stockShortfalls(d.items, draftOut())))) return;
  const meal = $("#entry-meal").value;
  const ed = state.editing?.kind === "log" ? state.editing : null;
  try {
    const body = {
      day: ed?.day ?? state.day, // edited, it stays on its day
      meal,
      items: d.items.map((it) => ({ food_id: it.food_id, quantity: it.quantity })),
      saved_meal_id: state.savedMeals.some((sm) => sm.id === d.id) ? d.id : null,
      eaten_out: draftOut(),
    };
    if (ed) await api("PUT", `/meal-logs/${ed.id}`, body);
    else await api("POST", "/entries/batch", body);
    const sv = draftServingsLabel();
    toast(`${ed ? "Updated" : "Logged"} ${sv ? `${sv} of ` : ""}“${d.name}” ${ed ? "in" : "to"} ${meal}`);
    if (ed) cancelEdit();
    else discardDraft();
    await Promise.all([loadDay(), loadSavedMeals()]); // what's left of their foods changed
  } catch (err) {
    showError(err);
  }
}

// eating a meal in stock ---------------------------------------------------------------

/** A meal in stock picked in the Day tab: how many servings of it to log, out of ``avail``
 * (what's left of it; while editing what was eaten of it, that too). */
function startEating(sm, servings = Math.min(1, sm.left), avail = sm.left) {
  state.draft = null;
  renderDraft();
  state.eating = { sm, servings: Number(Number(servings).toPrecision(12)), avail };
  renderEat();
  $("#eat-commit").focus();
}

/** The share of the whole meal in stock that the servings being eaten are. */
const eatShare = () => (state.eating ? (state.eating.servings || 0) / state.eating.sm.servings : 0);
const scaleMacros = (o, k) => Object.fromEntries(["kcal", ...MACROS.map((m) => m.key)].map((x) => [x, (o[x] ?? 0) * k]));

function renderEat() {
  const e = state.eating;
  $("#eat-panel").hidden = !e;
  if (!e) return;
  const { sm } = e;
  const editing = state.editing?.kind === "portion";
  $("#eat-h").textContent = `${editing ? "Editing" : "From your stock"}: 🍱 ${sm.name}`;
  const where = sm.sector_name ? ` · 📍 ${sm.sector_emoji ? `${sm.sector_emoji} ` : ""}${sm.sector_name}` : "";
  $("#eat-note").textContent = `Made ${fmtDayWd(sm.made_on)} · ${servingsText(e.avail)} left of ${fmtQty(sm.servings)}${where}${sm.expires_on ? ` · expires ${sm.expires_on}` : ""}. ` +
    (sm.homemade ? "Its foods left your stock when it was made: eating it takes nothing more." : "Not homemade: it takes nothing from your stock.");
  $("#eat-discard").textContent = editing ? "Cancel edit" : "Discard";
  $("#eat-servings").value = e.servings > 0 ? Number(e.servings.toPrecision(6)) : "";
  renderEatAmounts();
}

/** Chips, foods and totals for the servings being eaten, and the Log button. */
function renderEatAmounts() {
  const e = state.eating;
  if (!e) return;
  const per = e.sm.per_serving.kcal;
  const chip = (f, label) => `<button type="button" class="chip" data-eat="${f}" aria-pressed="${Math.abs(e.servings - f) < 1e-9}">${label} <small>${fmt(per * f)} kcal</small></button>`;
  const fits = SERVINGS.filter(([f]) => f <= e.avail + 1e-9);
  $("#eat-chips").innerHTML =
    fits.map(([f, label]) => chip(f, `${label} ${f > 1 ? "servings" : "serving"}`)).join("") +
    (fits.some(([f]) => Math.abs(f - e.avail) < 1e-9) ? "" : chip(e.avail, `🍱 All that's left (${servingsText(e.avail)})`));
  const k = eatShare();
  $("#eat-body").innerHTML = e.sm.items
    .map((it) => `<tr><td>${groupEmoji(it.food_group)}${esc(it.name)}${it.brand ? ` <span class="brand-tag">${esc(it.brand)}</span>` : ""}</td><td class="n">${fmtQty(it.quantity * k)} ${esc(it.unit)}</td>${macroCells(scaleMacros(it, k))}</tr>`)
    .join("");
  const t = scaleMacros(e.sm.totals, k);
  $("#eat-foot").innerHTML = `<tr><td>Total</td><td></td>${macroCells(t)}</tr>`;
  updateEatCommit();
}

function updateEatCommit() {
  const e = state.eating;
  if (!e) return;
  const ed = state.editing?.kind === "portion" ? state.editing : null;
  const day = ed?.day ?? state.day;
  const early = day < e.sm.made_on;
  const tooMuch = e.servings > e.avail + 1e-9;
  const btn = $("#eat-commit");
  btn.disabled = !(e.servings > 0) || tooMuch || early;
  btn.textContent = `${ed ? "Update" : "Log"} ${e.servings > 0 ? servingsText(e.servings) : "servings"} ${ed ? "in" : "to"} ${$("#entry-meal").value} · ${fmtDay(day)}`;
  const t = scaleMacros(e.sm.totals, eatShare());
  $("#eat-preview").innerHTML = early
    ? `<span class="stock-warn">⚠️ It was made on ${esc(e.sm.made_on)}: it can't be eaten on a day before that</span>`
    : !(e.servings > 0)
    ? "Enter how many servings you eat."
    : tooMuch
    ? `<span class="stock-warn">⚠️ Only ${servingsText(e.avail)} of it ${e.avail > 1 ? "are" : "is"} left</span>`
    : `≈ ${fmt(t.kcal)} kcal · ${MACROS.map((m) => `${m.short} ${fmt(t[m.key], 1)}`).join(" · ")}`;
}

function discardEat() {
  if (state.editing?.kind === "portion") return cancelEdit();
  state.eating = null;
  $("#saved-pick").value = "";
  renderEat();
}

async function commitEat() {
  const e = state.eating;
  if (!e) return;
  if (!(e.servings > 0)) {
    toast("Enter how many servings you eat", true);
    $("#eat-servings").focus();
    return;
  }
  const meal = $("#entry-meal").value;
  const ed = state.editing?.kind === "portion" ? state.editing : null;
  const body = { day: ed?.day ?? state.day, meal, servings: e.servings }; // edited, it stays on its day
  try {
    if (ed) await api("PUT", `/meal-logs/${ed.id}/portion`, body);
    else await api("POST", `/stocked-meals/${e.sm.id}/portions`, body);
    toast(`${ed ? "Updated" : "Logged"} ${servingsText(e.servings)} of “${e.sm.name}” ${ed ? "in" : "to"} ${meal}`);
    if (ed) cancelEdit();
    else discardEat();
    await Promise.all([loadDay(), loadSavedMeals()]); // what's left of it changed
  } catch (err) {
    showError(err);
  }
}

/** ✏️ on what was eaten of a meal in stock: back in its panel, at the servings eaten. */
async function editPortion(id) {
  const group = state.dayData.entries.filter((e) => e.meal_log_id === id);
  if (!group.length) return;
  cancelEdit();
  if (state.draft) discardDraft();
  const first = group[0];
  let sm;
  try {
    sm = await api("GET", `/stocked-meals/${first.stocked_meal_id}`);
  } catch (err) {
    return showError(err);
  }
  state.editing = { kind: "portion", id, day: first.day };
  setEntryMode("saved");
  setEntryMeal(first.meal);
  const value = `stock:${sm.id}`;
  $("#saved-pick").value = [...$("#saved-pick").options].some((o) => o.value === value) ? value : "";
  startEating(sm, first.log_servings, sm.left + first.log_servings);
  showEditing(`“${esc(sm.name)}” in ${esc(mealLabel(first.meal))} · ${esc(fmtDay(first.day))}`);
  $("#eat-panel").scrollIntoView({ block: "nearest", behavior: "smooth" });
}

/** Opens the Day tab (today) with a meal in stock picked, to eat some of it. */
function eatStockedToday(id) {
  const sm = state.stockedMeals.find((x) => x.id === id) ?? state.groceries?.stocked_meals.find((x) => x.id === id);
  if (!sm) return;
  cancelEdit();
  setEntryMode("saved");
  $("#saved-pick").value = `stock:${id}`;
  goDay(todayISO());
  startEating(sm);
}

// keeping a meal in stock: made now, eaten later ------------------------------------------

let keeping = null; // { kind: "new" } (the Day draft) or { kind: "edit", sm } (Stock)

function fillKeepSectors(selected) {
  const secs = state.fridge?.sectors ?? [];
  $("#keep-sector").innerHTML = `<option value="">📥 Not in a sector</option>` + secs.map((x) => `<option value="${x.id}">${esc(sectorName(x))}</option>`).join("");
  $("#keep-sector").value = selected == null ? "" : String(selected);
}

/** 🍱 Keep in stock, from the draft: the meal was made (on the Day tab's day) to eat later. */
async function openKeep() {
  const d = state.draft;
  if (!draftReady()) return;
  const homemade = !draftOut();
  if (homemade && !(await confirmShortfalls(stockShortfalls(d.items, false)))) return;
  try {
    state.fridge = await api("GET", "/fridge"); // its sectors, as they are now
  } catch (err) {
    return showError(err);
  }
  keeping = { kind: "new" };
  const el = $("#keep-form").elements;
  el.name.value = d.name;
  el.servings.value = Number(d.servings.toPrecision(3));
  el.eat.value = "";
  el.expires_on.value = "";
  el.expires_on.min = state.day;
  fillKeepSectors(null);
  $(".keep-eat").hidden = false;
  $("#keep-h").textContent = "🍱 Keep in stock";
  $("#keep-submit").textContent = "Keep in stock";
  const sv = draftServingsLabel();
  $("#keep-what").innerHTML = `<b>${esc(d.name)}</b>, made ${state.day === todayISO() ? "today" : `on ${esc(fmtDayWd(state.day))}`} with ${plural(d.items.length, "food", "foods")} at the amounts in the draft${sv ? ` (${esc(sv)} of the meal)` : ""}. You eat it later, a serving at a time.`;
  $("#keep-hint").textContent = homemade
    ? "🏠 Homemade: its foods are taken from your stock now, not when you eat it."
    : "🍽️ Not homemade (bought ready, or brought back from eating out): nothing is taken from your stock.";
  $("#keep-dialog").showModal();
  el.servings.select();
}

/** ✏️ on a meal in stock (Stock tab): its name, servings, sector and expiry date. */
async function openEditStocked(id) {
  const sm = state.groceries?.stocked_meals.find((x) => x.id === id);
  if (!sm) return;
  try {
    state.fridge = await api("GET", "/fridge");
  } catch (err) {
    return showError(err);
  }
  keeping = { kind: "edit", sm };
  const el = $("#keep-form").elements;
  el.name.value = sm.name;
  el.servings.value = sm.servings;
  el.eat.value = "";
  el.expires_on.value = sm.expires_on ?? "";
  el.expires_on.min = sm.made_on;
  fillKeepSectors(sm.sector_id);
  $(".keep-eat").hidden = true;
  $("#keep-h").textContent = "✏️ Meal in stock";
  $("#keep-submit").textContent = "Update";
  $("#keep-what").innerHTML = `Made ${esc(fmtDayWd(sm.made_on))}, ${sm.homemade ? "🏠 homemade" : "not homemade"}: ${sm.eaten ? `${servingsText(sm.eaten)} eaten, ` : ""}${servingsText(sm.left)} left.`;
  $("#keep-hint").textContent = sm.eaten
    ? "With other servings, each serving is another share of it: what you already ate of it changes to match."
    : "";
  $("#keep-dialog").showModal();
  el.name.select();
}

async function submitKeep(ev) {
  ev.preventDefault();
  const el = ev.currentTarget.elements;
  const name = el.name.value.trim();
  const servings = num(el.servings.value);
  const sector_id = el.sector.value ? Number(el.sector.value) : null;
  const expires_on = el.expires_on.value || null;
  if (!name) return toast("Give it a name", true);
  if (!(servings > 0)) return toast("Enter how many servings it makes", true);
  if (keeping?.kind === "edit") {
    const { sm } = keeping;
    if (servings < sm.eaten + sm.thrown_out - 1e-9) return toast(`${servingsText(sm.eaten)} of it ${sm.eaten > 1 ? "were" : "was"} eaten already: it makes at least that`, true);
    try {
      await api("PUT", `/stocked-meals/${sm.id}`, { name, servings, expires_on, sector_id });
      $("#keep-dialog").close();
      toast(`Updated “${name}”`);
      await Promise.all([loadGroceries(), loadSavedMeals()]);
    } catch (err) {
      showError(err);
    }
    return;
  }
  const d = state.draft;
  if (!d) return $("#keep-dialog").close();
  const eat = num(el.eat.value) ?? 0;
  if (eat < 0 || eat > servings + 1e-9) return toast(`You can eat at most the ${servingsText(servings)} it makes`, true);
  const meal = $("#entry-meal").value;
  try {
    const sm = await api("POST", "/stocked-meals", {
      name,
      saved_meal_id: state.savedMeals.some((x) => x.id === d.id) ? d.id : null,
      made_on: state.day,
      servings,
      homemade: !draftOut(),
      expires_on,
      sector_id,
      items: d.items.map((it) => ({ food_id: it.food_id, quantity: it.quantity })),
    });
    if (eat > 0) await api("POST", `/stocked-meals/${sm.id}/portions`, { day: state.day, meal, servings: eat });
    $("#keep-dialog").close();
    toast(eat > 0
      ? `Logged ${servingsText(eat)} of “${name}” to ${meal}; ${servingsText(servings - eat)} kept in stock`
      : `“${name}” is in your stock: ${servingsText(servings)}`);
    discardDraft();
    await Promise.all([loadDay(), loadSavedMeals()]);
  } catch (err) {
    showError(err);
  }
}

// activity form ---------------------------------------------------------------

function fillActivitySelect() {
  const sel = $("#act-type");
  const prev = sel.value;
  const types = state.activityTypes;
  const recent = types.filter((t) => t.uses > 0).sort((a, b) => b.uses - a.uses).slice(0, 5);
  const opt = (t) => `<option value="${esc(t.name)}">${t.icon} ${esc(t.name)}</option>`;
  const groups = new Map();
  for (const t of types) {
    if (!groups.has(t.category)) groups.set(t.category, []);
    groups.get(t.category).push(t);
  }
  let html = recent.length ? `<optgroup label="Recently used">${recent.map(opt).join("")}</optgroup>` : "";
  for (const [cat, list] of groups) html += `<optgroup label="${list[0].category_icon} ${esc(cat)}">${list.map(opt).join("")}</optgroup>`;
  sel.innerHTML = html;
  if (types.some((t) => t.name === prev)) sel.value = prev;
  updateActivityForm();
}

function currentActivityType() {
  const name = $("#act-type").value;
  return state.activityTypes.find((t) => t.name === name);
}

function updateActivityForm() {
  if (!state.config) return;
  const t = currentActivityType();
  $("#act-distance").hidden = !(t && t.distance);
  const mins = num($("#activity-form").elements.duration_min.value);
  const kcal = $("#act-kcal");
  const w = state.dayData?.estimate_weight_kg ?? estimateWeight();
  if (t && mins) kcal.placeholder = `≈ ${fmt((t.met * w * mins) / 60)}`;
  else kcal.placeholder = "auto";
}

async function submitActivity(ev) {
  ev.preventDefault();
  const form = ev.currentTarget;
  const v = formValues(form);
  const t = currentActivityType();
  const body = {
    day: state.day,
    type: v.type,
    duration_min: num(v.duration_min),
    distance_km: t && t.distance ? num(v.distance_km) : null,
    kcal: num(v.kcal),
    notes: (v.notes || "").trim(),
    start_time: v.start_time || null,
    temp_c: num(v.temp_c),
    humidity_pct: num(v.humidity_pct),
    wind_kmh: num(v.wind_kmh),
    comfort: num(v.comfort),
  };
  try {
    const editing = state.editingActivityId;
    if (editing) {
      // keep the day it was logged on
      body.day = state.dayData.activities.find((a) => a.id === editing)?.day ?? state.day;
      await api("PUT", `/activities/${editing}`, body);
      toast("Activity updated");
    } else {
      await api("POST", "/activities", body);
    }
    resetActivityForm();
    await loadDay();
    loadActivityTypes().catch(showError); // refresh "Recently used"
  } catch (err) {
    showError(err);
  }
}

// --- foods view --------------------------------------------------------------

const FOOD_FIELDS = ["name", "brand", "ean", "basis_qty", "unit", "kcal", ...MACROS.map((m) => m.key), ...MICROS.map((m) => m.key), "serving_qty", "package_qty", "food_group", "abv_pct", "meta_id"];

// Alcoholic drinks are entered by their alcohol content and package size alone: the
// backend keeps them per 100 ml, with kcal from the ethanol (0.789 g/ml, 7 kcal/g).
const ALCOHOLIC = "alcoholic";
const alcoholKcal = (abv, ml = 100) => (ml * abv * 0.789 * 7) / 100;

// Shown in place of the kcal of a food that has none entered yet.
const NO_KCAL_CELL = `<td class="n"><span class="warn-kcal" title="No kcal entered yet: counted as 0 until you add it. Enter 0 if it really has none.">⚠ ?<span class="sr"> No kcal entered yet, counted as 0</span></span></td>`;

async function loadFoods() {
  document.title = "Food items · Pamela";
  try {
    const [foods, brands] = await Promise.all([api("GET", "/foods?limit=1000"), api("GET", "/brands"), loadShopping()]);
    state.foods = foods;
    fillMetaSelect();
    updateMetaLock(); // the meta food picked in the form may have a new group
    $("#brand-options").innerHTML = brands.map((b) => `<option value="${esc(b)}">`).join("");
    renderFoods();
    renderMetaMembers();
    if (state.focusRow != null) goToFood(state.focusRow);
    state.focusRow = null;
  } catch (err) {
    showError(err);
  }
}

/** A food as the catalog shows it: values per 100 g / 100 ml whatever basis it was
 * saved with. Foods in any other unit (u, whole, ...) keep their own basis. */
function per100(f) {
  if (!["g", "ml"].includes(f.unit.toLowerCase()) || !(f.basis_qty > 0) || f.basis_qty === 100) return f;
  const k = 100 / f.basis_qty;
  const out = { ...f, basis_qty: 100, kcal: f.kcal == null ? null : f.kcal * k };
  for (const m of MACROS) out[m.key] = f[m.key] == null ? null : f[m.key] * k;
  for (const m of MICROS) out[m.key] = f[m.key] == null ? null : f[m.key] * k;
  return out;
}

function renderFoods() {
  const words = searchWords($("#foods-filter"));
  const tags = [...state.foodTagFilter];
  const group = $("#group-filter").value;
  const meta = $("#meta-filter").value;
  const metaOk = (f) => !meta || (meta === "meta" ? f.is_meta : meta === "plain" ? !f.is_meta : f.id === +meta || f.meta_id === +meta);
  const rows = state.foods.filter((f) => {
    if (!metaOk(f)) return false;
    const hay = fold(`${f.name} ${f.brand} ${f.ean ?? ""} ${f.meta_name ?? ""}`);
    return words.every((w) => hay.includes(w)) && tags.every((t) => f[t]) && (!group || f.food_group === group);
  }).map(per100);
  const missing = state.foods.filter((f) => f.kcal == null).length;
  $("#foods-count").textContent =
    (rows.length === state.foods.length ? `(${rows.length})` : `(${rows.length} of ${state.foods.length})`) +
    (missing ? ` · ⚠ ${missing} without kcal` : "");
  const row = (f) => `<tr id="food-row-${f.id}" class="${f.id === state.editingFoodId ? "editing" : ""}${state.foodSel.has(f.id) ? " selected" : ""}">
      <td class="sel"><input type="checkbox" data-sel-food="${f.id}"${state.foodSel.has(f.id) ? " checked" : ""} aria-label="Select ${esc(f.name)}"></td>
      <td>${esc(f.name)}${f.abv_pct != null ? ` <small class="abv">${fmt(f.abv_pct, 1)}% V/V</small>` : ""}${metaNote(f)}${tagPills(f)}</td>
      <td>${f.is_meta ? `<span class="muted">any brand</span>` : esc(f.brand)}${f.ean ? `<span class="ean" title="Barcode">${esc(f.ean)}</span>` : ""}</td>
      <td class="n">${fmtQty(f.basis_qty)} ${esc(f.unit)}</td>
      ${f.kcal == null ? macroCells(f, NO_KCAL_CELL) : macroCells(f)}
      <td class="n">${f.protein_per_100kcal == null ? `<span class="muted" title="${f.kcal == null ? "No kcal entered yet" : "Calorie-free"}">–</span>` : fmt(f.protein_per_100kcal, 1)}</td>
      ${MICROS.map((m) => `<td class="n">${f[m.key] == null ? `<span class="muted" title="Not entered yet">–</span>` : fmt(f[m.key], f[m.key] < 10 ? 2 : 1)}</td>`).join("")}
      <td class="n">${f.uses}</td>
      <td class="act">${favButton("food", f)}${listButton(f.id, f.name)}<button type="button" class="row-btn icon" data-edit-food="${f.id}" title="Edit" aria-label="Edit ${esc(f.name)}">${PENCIL}</button></td>
    </tr>`;
  const box = $("#foods-groups");
  if (!rows.length) {
    box.innerHTML = `<p class="empty-note">${state.foods.length ? "No matches" : "No foods yet - add your first one with the form."}</p>`;
    syncFoodSelection();
    return;
  }
  if (state.foodSort) {
    const { key, dir } = state.foodSort;
    const col = FOOD_SORT[key];
    rows.sort((a, b) => {
      const va = col.get(a), vb = col.get(b);
      if (va == null || vb == null) return (va == null) - (vb == null); // empty last, either way
      return dir * (col.text ? collator.compare(va, vb) : va - vb) || collator.compare(a.name, b.name);
    });
  }
  box.classList.toggle("hide-tags", state.hideTags);
  const th = (key, label, cls = "", title = "") => {
    const sorted = state.foodSort?.key === key ? state.foodSort.dir : 0;
    const aria = sorted ? ` aria-sort="${sorted > 0 ? "ascending" : "descending"}"` : "";
    const arrow = sorted ? (sorted > 0 ? " ▲" : " ▼") : "";
    return `<th class="${cls}"${aria}${title ? ` title="${title}"` : ""}><button type="button" class="sort-btn" data-sort="${key}">${label}<span class="sort-arrow" aria-hidden="true">${arrow}</span></button></th>`;
  };
  const head = (g) => `<tr><th class="sel"><input type="checkbox" data-sel-group="${g.key}" aria-label="Select every food shown in ${esc(g.label)}"></th>${th("name", "Name")}${th("brand", "Brand")}${th("per", "Per", "n")}${th("kcal", "kcal", "n")}${th("protein_g", "P", "n")}${th("carbs_g", "C", "n")}${th("fat_g", "F", "n")}${th("fiber_g", "Fib", "n")}${th("protein_per_100kcal", "P/100", "n", "Protein (g) per 100 kcal")}${MICROS.map((m) => th(m.key, m.short, "n", `${m.label} (${m.unit})`)).join("")}${th("uses", "Uses", "n", "Times logged in the last 90 days")}<th class="act"><span class="sr">Actions</span></th></tr>`;
  // One table per group, in the vocabulary's order; foods without a group last.
  box.innerHTML = byFoodGroup(rows)
    .map(
      ([g, list]) => `<section class="food-group" aria-labelledby="fg-${g.key || "none"}">
      ${groupHeading(g, list.length, `fg-${g.key || "none"}`)}
      <div class="table-wrap">
        <table class="foods-table">
          <colgroup><col class="c-sel"><col class="c-name"><col class="c-brand"><col class="c-per">${'<col class="c-n">'.repeat(7 + MICROS.length)}<col class="c-act"></colgroup>
          <thead>${head(g)}</thead>
          <tbody>${list.map(row).join("")}</tbody>
        </table>
      </div>
    </section>`
    )
    .join("");
  syncFoodSelection();
}

/** The ticks, rows, group boxes and Delete button of Food items, as the selection is
 * now; foods that left the catalog leave the selection. */
function syncFoodSelection() {
  const known = new Set(state.foods.map((f) => f.id));
  for (const id of state.foodSel) if (!known.has(id)) state.foodSel.delete(id);
  const box = $("#foods-groups");
  for (const cb of box.querySelectorAll("[data-sel-food]")) {
    const on = state.foodSel.has(Number(cb.dataset.selFood));
    cb.checked = on;
    cb.closest("tr").classList.toggle("selected", on);
  }
  for (const all of box.querySelectorAll("[data-sel-group]")) {
    const boxes = [...all.closest("table").querySelectorAll("tbody [data-sel-food]")];
    const n = boxes.filter((cb) => cb.checked).length;
    all.checked = n > 0 && n === boxes.length;
    all.indeterminate = n > 0 && n < boxes.length;
  }
  const n = state.foodSel.size;
  const btn = $("#foods-delete");
  btn.disabled = !n;
  btn.textContent = n ? `🗑️ Delete ${n}` : "🗑️ Delete";
  btn.title = n ? `Delete the ${n} selected food${n === 1 ? "" : "s"}` : "Tick foods in the list to delete them";
  $("#foods-clear-sel").hidden = !n;
}

/** A food's tick clicked: Shift+click ticks (or unticks) every food shown from the last
 * one ticked to this one, as in a file manager. */
function tickFood(cb, shift) {
  const id = Number(cb.dataset.selFood);
  const on = cb.checked;
  let ids = [id];
  if (shift && state.foodSelAnchor != null) {
    const shown = [...$("#foods-groups").querySelectorAll("[data-sel-food]")].map((x) => Number(x.dataset.selFood));
    const a = shown.indexOf(state.foodSelAnchor), b = shown.indexOf(id);
    if (a >= 0 && b >= 0) ids = shown.slice(Math.min(a, b), Math.max(a, b) + 1);
  }
  for (const x of ids) on ? state.foodSel.add(x) : state.foodSel.delete(x);
  state.foodSelAnchor = id;
  syncFoodSelection();
}

/** A group's box: ticks every food shown in that group, or unticks them all. */
function tickFoodGroup(all) {
  const ids = [...all.closest("table").querySelectorAll("tbody [data-sel-food]")].map((x) => Number(x.dataset.selFood));
  for (const x of ids) all.checked ? state.foodSel.add(x) : state.foodSel.delete(x);
  state.foodSelAnchor = null;
  syncFoodSelection();
}

/** "logged 12 times · in Porridge, Pizza · in Groceries · ..." for a food that's used
 * somewhere; "" for one that isn't. */
function foodUsesText(u) {
  const times = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  return [
    u.entries && `logged ${times(u.entries, "time", "times")}`,
    u.saved_meals.length && `in ${u.saved_meals.length === 1 ? "the meal" : "the meals"} ${u.saved_meals.map((m) => `“${esc(m)}”`).join(", ")}`,
    u.stocked_meals?.length && `in ${u.stocked_meals.length === 1 ? "the meal" : "the meals"} ${u.stocked_meals.map((m) => `“${esc(m)}”`).join(", ")} in stock`,
    u.lots && `bought in Carts (${times(u.lots, "lot", "lots")})`,
    u.fridge && "in the Fridge",
    u.shopping && "on the shopping list",
    u.reminders && times(u.reminders, "reminder", "reminders"),
    u.variants && `${times(u.variants, "food is", "foods are")} one of it`,
  ].filter(Boolean).join(" · ");
}

async function deleteSelectedFoods() {
  const foods = state.foods.filter((f) => state.foodSel.has(f.id)).toSorted((a, b) => collator.compare(a.name, b.name) || collator.compare(a.brand, b.brand));
  if (!foods.length) return;
  let uses;
  try {
    const q = foods.map((f) => `ids=${f.id}`).join("&");
    uses = new Map((await api("GET", `/foods/uses?${q}`)).map((u) => [u.food_id, u]));
  } catch (err) {
    return showError(err);
  }
  const n = foods.length;
  const used = foods.filter((f) => uses.has(f.id) && foodUsesText(uses.get(f.id)));
  const items = foods.map((f) => {
    const note = uses.has(f.id) ? foodUsesText(uses.get(f.id)) : "";
    return `<li${note ? ` class="used"` : ""}>${note ? `<span class="del-warn" aria-hidden="true">⚠</span> ` : ""}<b>${esc(f.name)}</b>${f.is_meta ? ` <span class="brand-tag">any brand</span>` : f.brand ? ` <span class="brand-tag">${esc(f.brand)}</span>` : ""}${note ? `<small><span class="sr">Used: </span>${note}</small>` : ""}</li>`;
  }).join("");
  const ok = await confirmDialog({
    title: `🗑️ Delete ${n === 1 ? "this food" : `these ${n} foods`}?`,
    body: `<p>${n === 1 ? "It leaves" : "They leave"} your Food items.${used.length ? ` <b class="exit-warn">⚠ ${used.length === n ? (n === 1 ? "It's" : "All of them are") : `${used.length} of them ${used.length === 1 ? "is" : "are"}`} used in your data</b>, as highlighted.` : " None of them is used anywhere yet."}</p>
      <ul class="del-list">${items}</ul>
      ${used.length ? `<p>Days already logged keep their values. ${n === 1 ? "It's" : "They're"} also removed from meals (in Catalog and in stock), Carts, the Fridge, the shopping list and reminders; foods that are one of a meta food stay, just unlinked.</p>` : ""}
      <p>This can't be undone.</p>`,
    ok: n === 1 ? "Delete food" : `Delete ${n} foods`,
  });
  if (!ok) return;
  try {
    await api("POST", "/foods/delete", { ids: foods.map((f) => f.id) });
    if (foods.some((f) => f.id === state.editingFoodId)) resetFoodForm();
    state.foodSel.clear();
    state.foodSelAnchor = null;
    toast(n === 1 ? `${foods[0].name} deleted` : `${n} foods deleted`);
    await loadFoods();
    loadSavedMeals().catch(showError);
  } catch (err) {
    showError(err);
  }
}

const collator = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });

/** ``rows`` split by food group, in the vocabulary's order, foods without a group last;
 * empty groups are left out. Each row needs a ``food_group``. */
function byFoodGroup(rows) {
  return [...state.vocab.food_groups, { key: "", label: "No group", emoji: "📦" }]
    .map((g) => [g, rows.filter((r) => (r.food_group || "") === g.key)])
    .filter(([, list]) => list.length);
}
/** A food group's emoji, as a decoration before a food's name ("" without a group). */
function groupEmoji(key) {
  const g = key && state.vocab.food_groups.find((x) => x.key === key);
  return g ? `<span class="group-emoji" aria-hidden="true" title="${esc(g.label)}">${g.emoji}</span> ` : "";
}
/** A group's heading, as in the Food items tab. */
function groupHeading(g, n, id) {
  return `<h3${id ? ` id="${id}"` : ""}><span aria-hidden="true">${g.emoji}</span> ${esc(g.label)} <span class="count">(${n})</span></h3>`;
}
/** Next to a food's name: "🔀 Meta food · 2 foods", or "↳ one of Mozzarella cheese". */
function metaNote(f) {
  if (f.is_meta) {
    const n = f.variants;
    return ` <span class="meta-pill" title="A kind of food, any brand: values are typical ones">🔀 Meta food · ${n ? `${n} food${n === 1 ? "" : "s"}` : "no foods yet"}</span>`;
  }
  return f.meta_name ? ` <small class="meta-of" title="It's one of this meta food">↳ one of ${esc(f.meta_name)}</small>` : "";
}

/** The "One of" choices: every meta food but the one being edited. */
function fillMetaSelect() {
  const sel = $("#food-meta");
  const prev = sel.value;
  const metas = state.foods.filter((f) => f.is_meta && f.id !== state.editingFoodId).sort((a, b) => collator.compare(a.name, b.name));
  sel.innerHTML = `<option value="">${metas.length ? "None" : "None (no meta foods yet)"}</option>` +
    metas.map((f) => `<option value="${f.id}">🔀 ${esc(f.name)} (${esc(f.unit)})</option>`).join("");
  sel.value = metas.some((f) => String(f.id) === prev) ? prev : "";
  fillMetaFilter();
}

/** The catalog's meta filter: only meta foods, only the others, or one meta food and its foods. */
function fillMetaFilter() {
  const sel = $("#meta-filter");
  const prev = sel.value;
  const metas = state.foods.filter((f) => f.is_meta).sort((a, b) => collator.compare(a.name, b.name));
  sel.innerHTML = `<option value="">Meta or not</option><option value="meta">🔀 Only meta foods</option><option value="plain">Not meta foods</option>` +
    (metas.length ? `<optgroup label="A meta food and its foods">${metas.map((f) => `<option value="${f.id}">🔀 ${esc(f.name)} (${f.variants})</option>`).join("")}</optgroup>` : "");
  sel.value = [...sel.options].some((o) => o.value === prev) ? prev : "";
}

// What a new food takes from the meta food picked under "One of". The user can still
// change these; the group and unit always follow the meta food.
const META_FILL = ["basis_qty", "unit", "kcal", ...MACROS.map((m) => m.key), ...MICROS.map((m) => m.key), "serving_qty", "abv_pct"];

/** The meta food picked under "One of", if the form is for a food (not a meta food). */
function pickedMeta() {
  const el = $("#food-form").elements;
  if (el.is_meta.checked || !el.meta_id.value) return null;
  return state.foods.find((f) => String(f.id) === el.meta_id.value) ?? null;
}

/** A food that is one of a meta food is in its group and unit: they're shown, locked,
 * and change only with the meta food's. */
function updateMetaLock() {
  const el = $("#food-form").elements;
  const m = pickedMeta();
  el.food_group.disabled = !!m;
  el.unit.readOnly = !!m;
  if (m) {
    el.food_group.value = m.food_group ?? "";
    el.unit.value = m.unit;
  }
  $("#food-meta-hint").innerHTML = m
    ? `Group and unit come from 🔀 <b>${esc(m.name)}</b>: to change them, edit it.`
    : "";
  updateFoodFormKind();
}

/** Picking a meta food for a new food fills in the meta food's values (and diet), so
 * only what differs needs typing. A field already typed in is left alone, unless it
 * still holds what the previous meta food filled in. */
function fillFromMeta() {
  const el = $("#food-form").elements;
  const m = pickedMeta();
  const prev = state.metaFill ?? {};
  state.metaFill = null;
  if (m && !state.editingFoodId) {
    const fill = {};
    for (const k of META_FILL) {
      const cur = el[k].value;
      if (cur !== "" && cur !== el[k].defaultValue && cur !== prev[k]) continue;
      el[k].value = fill[k] = m[k] == null ? "" : String(m[k]);
    }
    for (const t of state.vocab.diet_tags) {
      if (el[t.key].checked !== (prev[t.key] ?? el[t.key].defaultChecked)) continue;
      el[t.key].checked = fill[t.key] = !!m[t.key];
    }
    // how long it lasts: the number and its unit go together
    const life = `${el.shelf_life_qty.value} ${el.shelf_life_unit.value}`;
    if (!el.shelf_life_qty.value || life === prev.shelf_life) {
      setShelfLife(m);
      fill.shelf_life = `${el.shelf_life_qty.value} ${el.shelf_life_unit.value}`;
    }
    state.metaFill = fill;
  }
  updateMetaLock();
  updateKcalHint();
  updateAbvHint();
}

// Sortable catalog columns: the value to sort by, and whether it's text. The first
// click sorts text A→Z and numbers high→low.
const FOOD_SORT = {
  name: { get: (f) => f.name, text: true },
  brand: { get: (f) => f.brand || null, text: true },
  per: { get: (f) => `${f.unit} ${String(f.basis_qty).padStart(10, "0")}`, text: true },
  kcal: { get: (f) => f.kcal },
  protein_g: { get: (f) => f.protein_g },
  carbs_g: { get: (f) => f.carbs_g },
  fat_g: { get: (f) => f.fat_g },
  fiber_g: { get: (f) => f.fiber_g },
  protein_per_100kcal: { get: (f) => f.protein_per_100kcal },
  ...Object.fromEntries(MICROS.map((m) => [m.key, { get: (f) => f[m.key] }])),
  uses: { get: (f) => f.uses },
};

/** First click: natural order; second: reversed; third: back to most used first. */
function sortFoodsBy(key) {
  const first = FOOD_SORT[key].text ? 1 : -1;
  const cur = state.foodSort;
  if (cur?.key !== key) state.foodSort = { key, dir: first };
  else if (cur.dir === first) state.foodSort = { key, dir: -first };
  else state.foodSort = null;
  renderFoods();
  // keep focus on the header that was clicked (the tables were redrawn)
  $(`#foods-groups [data-sort="${key}"]`)?.focus();
}

/** Scrolls to a food's catalog row and flashes it, clearing filters that hide it. */
function goToFood(id) {
  if (!document.getElementById(`food-row-${id}`)) {
    $("#foods-filter").value = "";
    $("#group-filter").value = "";
    $("#meta-filter").value = "";
    state.foodTagFilter.clear();
    for (const chip of $$("#tag-filter [data-tag]")) chip.setAttribute("aria-pressed", "false");
    renderFoods();
  }
  const tr = document.getElementById(`food-row-${id}`);
  if (!tr) return;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  tr.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "center" });
  tr.classList.remove("flash");
  void tr.offsetWidth; // restart the animation
  tr.classList.add("flash");
}

/** "✓ Added <name>" next to the form title, linking to the food's row. */
function setFoodSaved(food, verb) {
  $("#food-saved").innerHTML = food
    ? `✓ ${verb} <button type="button" class="link-btn" data-goto-food="${food.id}">${esc(food.name)}</button>`
    : "";
}

function setEanStatus(html, kind = "") {
  const el = $("#ean-status");
  el.innerHTML = html;
  el.className = `hint span2 ean-status ${kind}`;
}

function updateFormUnit() {
  const el = $("#food-form").elements;
  const unit = el.food_group.value === ALCOHOLIC ? "ml" : el.unit.value.trim() || "g";
  for (const u of $$(".form-unit")) u.textContent = unit;
}

/** Alcoholic drinks only ask for the alcohol content and the package size. */
function updateFoodFormKind() {
  const el = $("#food-form").elements;
  const alc = el.food_group.value === ALCOHOLIC;
  const meta = el.is_meta.checked;
  // A meta food has no brand, barcode, package or meta food of its own.
  for (const x of $$("#food-form .not-alc, #food-form .only-alc, #food-form .not-meta, #food-form .only-meta")) {
    const c = x.classList;
    x.hidden = (alc && c.contains("not-alc")) || (!alc && c.contains("only-alc")) || (meta && c.contains("not-meta")) || (!meta && c.contains("only-meta"));
  }
  el.basis_qty.required = el.unit.required = !alc;
  el.abv_pct.required = el.package_qty.required = alc;
  updateFormUnit();
  updateAbvHint();
}

function updateAbvHint() {
  const el = $("#food-form").elements;
  const abv = num(el.abv_pct.value), pack = num(el.package_qty.value);
  let txt = "";
  if (abv != null) {
    txt = `≈ ${fmt(alcoholKcal(abv))} kcal per 100 ml`;
    if (pack) txt += `, ${fmt(alcoholKcal(abv, pack))} kcal the whole package`;
    txt += ", from the alcohol alone.";
  }
  $("#food-abv-hint").textContent = txt;
}

function resetFoodForm() {
  const form = $("#food-form");
  form.reset();
  state.editingFoodId = null;
  state.metaFill = null;
  state.offDraft = false;
  fillMetaSelect();
  updateMetaLock();
  $("#food-form-h").textContent = "New food item";
  $("#food-submit").textContent = "Save food";
  $("#food-cancel").hidden = true;
  setEanStatus("");
  renderMetaMembers();
  updateKcalHint();
  updateFoodFormKind();
  renderFoods();
}

function setShelfLife(f) {
  const el = $("#food-form").elements;
  el.shelf_life_qty.value = f.shelf_life_qty ?? "";
  el.shelf_life_unit.value = f.shelf_life_unit ?? "days";
}

/** Puts a food (or a barcode lookup draft) into the form. */
function fillFoodForm(f) {
  const el = $("#food-form").elements;
  fillMetaSelect();
  for (const k of FOOD_FIELDS) el[k].value = f[k] ?? "";
  setShelfLife(f);
  el.is_meta.checked = !!f.is_meta;
  for (const t of state.vocab.diet_tags) el[t.key].checked = !!f[t.key];
  state.metaFill = null;
  updateMetaLock();
  updateKcalHint();
}

function editFood(id) {
  const f = state.foods.find((x) => x.id === id);
  if (!f) return;
  state.editingFoodId = id;
  state.offDraft = false;
  fillFoodForm(f);
  $("#food-form-h").textContent = f.is_meta ? "Edit meta food" : "Edit food";
  setFoodSaved(null);
  $("#food-submit").textContent = "Update food";
  $("#food-cancel").hidden = false;
  setEanStatus("");
  renderFoods();
  renderMetaMembers();
  $("#food-form").elements.name.focus();
}

/** In a meta food's edit form: the foods that are one of it, and a button to unlink them all. */
function renderMetaMembers() {
  const box = $("#meta-members");
  const id = state.editingFoodId;
  const m = id != null && state.foods.find((x) => x.id === id);
  const members = m?.is_meta ? state.foods.filter((f) => f.meta_id === id) : [];
  box.hidden = !members.length;
  box.innerHTML = members.length
    ? `<p class="hint">🔗 ${plural(members.length, "food is", "foods are")} one of it:
        ${members.map((f) => esc(f.brand ? `${f.name} (${f.brand})` : f.name)).join(", ")}.</p>
       <button type="button" class="btn danger-outline" id="meta-unlink">Unlink all</button>`
    : "";
}

async function unlinkMetaMembers() {
  const id = state.editingFoodId;
  const m = state.foods.find((x) => x.id === id);
  const members = state.foods.filter((f) => f.meta_id === id);
  if (!m || !members.length) return;
  const ok = await confirmDialog({
    title: `Unlink every food from “${m.name}”?`,
    body: `<p>${plural(members.length, "food stops", "foods stop")} being one of 🔀 <b>${esc(m.name)}</b>:</p>
      <ul>${members.map((f) => `<li>${esc(f.name)}${f.brand ? ` <small>(${esc(f.brand)})</small>` : ""}</li>`).join("")}</ul>
      <p>They stay in the catalog as they are. Meals that list ${esc(m.name)} keep it, but until a
        food is one of it again there's nothing to pick when you log them.</p>`,
    ok: "Unlink all",
  });
  if (!ok) return;
  try {
    await api("POST", `/foods/${id}/unlink`);
    toast(`${plural(members.length, "food", "foods")} unlinked from ${m.name}`);
    await loadFoods();
  } catch (err) {
    showError(err);
  }
}

/** Compares entered kcal with 4/4/9 kcal per gram of protein/carbs/fat. */
function updateKcalHint() {
  const el = $("#food-form").elements;
  const p = num(el.protein_g.value) ?? 0, c = num(el.carbs_g.value) ?? 0, f = num(el.fat_g.value) ?? 0;
  const est = p * 4 + c * 4 + f * 9;
  const kcal = num(el.kcal.value);
  const parts = [];
  if (est) parts.push(`Macros add up to ≈ ${fmt(est)} kcal.`);
  if (kcal == null) parts.push("No kcal: it counts as 0 until you fill it in (enter 0 if it really has none).");
  else if (kcal === 0) parts.push("0 kcal: tagged Calorie-free.");
  $("#food-kcal-hint").textContent = parts.join(" ");
}

async function lookupBarcode() {
  const input = $("#food-form").elements.ean;
  const raw = input.value.trim();
  if (!raw) {
    setEanStatus("Type or scan a barcode first.", "error");
    input.focus();
    return;
  }
  setEanStatus("Looking up…");
  try {
    const r = await api("GET", `/barcode/${encodeURIComponent(raw)}`);
    input.value = r.ean;
    if (r.source === "catalog") {
      if (state.editingFoodId === r.food.id) return setEanStatus("That's the food you're editing.");
      if (!state.foods.some((f) => f.id === r.food.id)) state.foods.push(r.food);
      // Don't open it: when loading many products, the next scan should just work.
      const brand = r.food.brand ? ` (${esc(r.food.brand)})` : "";
      setEanStatus(
        `Already in your catalog: <b>${esc(r.food.name)}</b>${brand}. <button type="button" class="link-btn" data-edit-food="${r.food.id}">Edit</button>`,
        "ok"
      );
      input.select(); // the next barcode replaces this one
    } else if (r.source === "openfoodfacts") {
      if (
        state.editingFoodId &&
        !(await confirmDialog({
          title: "🔎 Replace the form's values?",
          body: `<p>Open Food Facts has values for this barcode. Replace the ones in the form with them? You can still check them before saving.</p>`,
          ok: "Replace",
          danger: false,
        }))
      ) {
        return setEanStatus("Kept your values.");
      }
      const keepName = $("#food-form").elements.name.value.trim();
      fillFoodForm({ ...r.draft, name: r.draft.name || keepName });
      state.offDraft = true;
      const link = `https://world.openfoodfacts.org/product/${encodeURIComponent(r.ean)}`;
      const d = r.draft;
      const per = d.basis_qty !== 100 && !state.editingFoodId
        ? ` They're per serving (${fmtQty(d.basis_qty)} ${esc(d.unit)}), as on the label: saving converts them to per 100 ${esc(d.unit)}.`
        : "";
      setEanStatus(
        `Found on <a href="${link}" target="_blank" rel="noopener">Open Food Facts</a>. Check the values against the label (they can be incomplete), then save.${per}`,
        "ok"
      );
      $("#food-form").elements.name.focus();
    } else {
      setEanStatus("Not on Open Food Facts. Enter the values from the label: the food is saved with this barcode, so typing or scanning it later finds it.");
      $("#food-form").elements.name.focus();
    }
  } catch (err) {
    if (err.status === 502) setEanStatus(`${esc(err.message)}. You can still enter the values by hand.`, "error");
    else setEanStatus(esc(err.message), "error");
  }
}

/** A new food from Open Food Facts is shown per serving, as on the label, and saved
 * per 100 g / 100 ml like the rest of the catalog. */
function toPer100(body) {
  const b = body.basis_qty;
  if (!["g", "ml"].includes(body.unit.toLowerCase()) || !(b > 0) || b === 100) return;
  const k = 100 / b;
  const scale = (v) => (v == null ? v : Math.round(v * k * 100) / 100);
  body.basis_qty = 100;
  body.kcal = scale(body.kcal);
  for (const m of MICROS) body[m.key] = scale(body[m.key]);
  for (const m of MACROS) body[m.key] = scale(body[m.key]);
}

async function submitFood(ev) {
  ev.preventDefault();
  const form = ev.currentTarget;
  const v = formValues(form);
  const body = {
    name: v.name.trim(),
    brand: v.brand.trim(),
    ean: v.ean.trim() || null,
    basis_qty: num(v.basis_qty),
    unit: v.unit.trim(),
    kcal: num(v.kcal), // empty = not known yet, unlike 0
    serving_qty: num(v.serving_qty) || null,
    package_qty: num(v.package_qty) || null,
    shelf_life_qty: num(v.shelf_life_qty) || null,
    shelf_life_unit: num(v.shelf_life_qty) ? v.shelf_life_unit : null,
    food_group: form.elements.food_group.value,
    is_meta: form.elements.is_meta.checked,
    meta_id: num(v.meta_id) || null,
  };
  if (body.is_meta) Object.assign(body, { brand: "", ean: null, package_qty: null, meta_id: null });
  for (const m of MACROS) body[m.key] = num(v[m.key]) ?? 0;
  for (const m of MICROS) body[m.key] = num(v[m.key]); // empty = not known yet, unlike 0
  for (const t of state.vocab.diet_tags) body[t.key] = form.elements[t.key].checked;
  if (body.food_group === ALCOHOLIC) {
    // the rest comes from the alcohol content (the backend works it out)
    Object.assign(body, { basis_qty: 100, unit: "ml", kcal: null, serving_qty: null, abv_pct: num(v.abv_pct) });
    for (const m of MACROS) body[m.key] = 0;
    for (const m of MICROS) body[m.key] = null;
  } else if (state.offDraft && !state.editingFoodId) {
    toPer100(body);
  }
  try {
    const editing = state.editingFoodId;
    const saved = editing ? await api("PUT", `/foods/${editing}`, body) : await api("POST", "/foods", body);
    toast(editing ? "Food updated" : "Food added");
    resetFoodForm();
    setFoodSaved(saved, editing ? "Updated" : "Added");
    await loadFoods();
    form.elements.ean.focus();
  } catch (err) {
    showError(err);
  }
}

async function toggleFavoriteFood(id) {
  const f = state.foods.find((x) => x.id === id);
  if (!f) return;
  try {
    const saved = await api("PUT", `/foods/${id}/favorite`, { favorite: !f.favorite });
    f.favorite = saved.favorite;
    state.foods = favoritesFirst(state.foods.toSorted((a, b) => b.uses - a.uses || collator.compare(a.name, b.name)));
    renderFoods();
    $(`#food-row-${id} [data-fav-food]`)?.focus();
    toast(f.favorite ? `♥ ${f.name} is a favorite` : `${f.name} is no longer a favorite`);
  } catch (err) {
    showError(err);
  }
}

// --- groceries view ----------------------------------------------------------------

const SOON_DAYS = 3; // expiry dates turn amber this many days before

function daysBetween(a, b) {
  return Math.round((parseISO(b) - parseISO(a)) / 86_400_000);
}
/** "$1,234.50": always dollars, comma for thousands, point and two decimals for cents. */
function fmtMoney(n) {
  if (n == null) return "–";
  const s = Math.abs(Number(n)).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${n < 0 ? "−" : ""}$${s}`;
}
/** "500 g", plus "· 2 packs" when the food has a package size. With ``total`` (part of
 * the stock is elsewhere), each says what it is a part of: "500 of 800 g · 2 of 3.2 packs". */
function fmtStock(qty, f, total = null) {
  const of = (x) => (total == null ? "" : ` <span class="ff-of">of ${x}</span>`);
  let s = `${fmtQty(qty)}${of(fmtQty(total))} ${esc(f.unit)}`;
  if (f.package_qty && qty > 0) {
    const p = qty / f.package_qty;
    const all = total == null ? p : total / f.package_qty;
    // a small part of a pack would round to "0 packs"
    const n = p < 0.05 ? "&lt; 0.1" : fmt(p, 1);
    s += ` <small>· ${n}${of(fmt(all, 1))} pack${Math.abs(all - 1) < 0.05 || (total == null && p < 0.05) ? "" : "s"}</small>`;
  }
  return s;
}
/** "past", "soon" or "" for an expiry date. */
function expiryClass(iso) {
  if (!iso) return "";
  const d = daysBetween(todayISO(), iso);
  return d < 0 ? "past" : d <= SOON_DAYS ? "soon" : "";
}
function expiryBadge(iso) {
  if (!iso) return `<span class="muted">–</span>`;
  const d = daysBetween(todayISO(), iso);
  const rel = d < 0 ? `${-d} d ago` : d === 0 ? "today" : d === 1 ? "tomorrow" : `in ${d} d`;
  return `<span class="exp ${expiryClass(iso)}" title="${d < 0 ? "Expired" : "Expires"} ${iso}">${iso} <small>${rel}</small></span>`;
}
function foodLabel(f) {
  return `${esc(f.name)}${f.brand ? ` <span class="brand-tag">${esc(f.brand)}</span>` : ""}`;
}

async function loadGroceries() {
  document.title = `${VIEW_TITLE[state.view] ?? "Stock"} · Pamela`;
  const day = $("#trip-day");
  day.max = todayISO();
  if (!day.value || (!state.editingCartId && day.value > todayISO())) day.value = todayISO();
  renderTrip();
  try {
    [state.groceries] = await Promise.all([api("GET", "/groceries"), loadShopping()]);
    // the cart being edited was deleted meanwhile (e.g. its foods were)
    if (state.editingCartId && !state.groceries.carts.some((c) => c.id === state.editingCartId)) resetCartForm();
    renderGroceries();
    focusStockRow();
  } catch (err) {
    showError(err);
  }
}

/** Where a food is in Fridge: "📍 🚪 Door 300 ml · 🧀 Shelf 700 ml". */
function stockWhere(it) {
  const places = it.places || [];
  const inSectors = places.reduce((a, pl) => a + pl.quantity, 0);
  const rest = it.in_stock - inSectors;
  const name = (pl) => `${pl.emoji ? `${pl.emoji} ` : ""}${esc(pl.name)}`;
  let parts;
  if (!places.length) parts = [`<span class="none">not in a Fridge sector</span>`];
  else if (places.length === 1 && rest <= 1e-6) parts = [name(places[0])];
  else {
    parts = places.map((pl) => `${name(pl)} <small>${fmtQty(pl.quantity)} ${esc(it.unit)}</small>`);
    if (rest > 1e-6) parts.push(`<span class="none">${fmtQty(rest)} ${esc(it.unit)} in no sector</span>`);
  }
  return `<a class="stock-where" href="#/fridge" title="Where it is, in the Fridge tab">📍 ${parts.join(" · ")}</a>`;
}

function renderGroceries() {
  const g = state.groceries;
  if (!g) return;
  const inStock = g.items.filter((it) => it.lots.length);
  const ranOut = g.items.filter((it) => !it.lots.length).sort((a, b) => b.last_bought.localeCompare(a.last_bought));
  const lots = inStock.flatMap((it) => it.lots);
  const soon = lots.filter((l) => expiryClass(l.expires_on) === "soon").length;
  const past = lots.filter((l) => expiryClass(l.expires_on) === "past").length;
  const since = addDays(todayISO(), -29);
  const recent = g.carts.filter((c) => c.bought_on >= since && c.total_price != null && !c.gift);
  const tile = (k, v, cls = "", title = "") => `<div class="tile ${cls}"${title ? ` title="${title}"` : ""}><div class="k">${k}</div><div class="v">${v}</div></div>`;
  $("#groc-tiles").innerHTML =
    tile("Foods in stock", fmt(inStock.length)) +
    tile(`Expiring within ${SOON_DAYS} days`, fmt(soon), soon ? "warn" : "", "Items whose expiry date is today or in the next days") +
    tile("Past their date", fmt(past), past ? "bad" : "", "Items still in stock whose expiry date has passed") +
    tile("Spent, 30 days", recent.length ? fmtMoney(recent.reduce((a, c) => a + c.total_price, 0)) : "–", "", "What carts of the last 30 days cost (items with a price)") +
    tile("Thrown out, 30 days", fmt(g.expired.filter((h) => h.kind !== "others").length), "", "Times something expired in the last 30 days");

  const stores = new Set(g.carts.map((c) => c.store).filter(Boolean));
  $("#store-options").innerHTML = [...stores].map((s) => `<option value="${esc(s)}">`).join("");

  renderExpiredAlert(
    $("#groc-alert"),
    inStock.filter((it) => expiryClass(it.next_expiry) === "past").map((it) => ({ food_id: it.food_id, name: it.name, brand: it.brand, expires_on: it.next_expiry }))
  );
  renderStockedMeals();
  renderStock(inStock);
  renderStockBalance(g.nutrition);
  renderCarts();
  renderShopping();

  $("#ranout-count").textContent = ranOut.length ? `(${ranOut.length})` : "";
  $("#ranout-list").innerHTML = ranOut.length
    ? groupedList(
        ranOut,
        (it) => `<li><span>${foodLabel(it)} <small>last bought ${fmtDay(it.last_bought)}</small></span>
          <span class="ranout-btns">${listButton(it.food_id, it.name, true)}<button type="button" class="row-btn add-to" data-buy-again="${it.food_id}">+ Buy again</button></span></li>`
      )
    : `<li class="empty">Nothing yet. Foods you finish show up here.</li>`;

  const thrown = g.thrown_meals ?? [];
  $("#groc-expired").innerHTML = g.expired.length || thrown.length
    ? (thrown.length
        ? `<li class="group-head">${groupHeading({ emoji: "🍱", label: "Meals" }, thrown.length)}</li>` +
          thrown
            .map((m) => `<li><span class="hday">${fmtDay(m.thrown_on)}</span><span>🗑️ <b>${servingsText(m.thrown_out)}</b> ${esc(m.name)}</span>
              <button type="button" class="row-btn" data-undo-throw="${m.id}" title="Put it back in stock">Undo</button></li>`)
            .join("")
        : "") +
      groupedList(
        g.expired,
        (h) => `<li><span class="hday">${fmtDay(h.day)}</span><span>${TAKEN_OUT[h.kind]?.emoji ?? "🗑️"} <b>${fmtQty(h.quantity)} ${esc(h.unit)}</b> ${foodLabel(h)}${h.kind === "others" ? ` <small>eaten by someone else</small>` : ""}</span>
            <button type="button" class="row-btn" data-undo-expired="${h.id}" title="Put it back in stock">Undo</button></li>`
      )
    : `<li class="empty">Nothing expired or eaten by others in the last 30 days.</li>`;
}

/** Meals in stock: made and kept for later, eaten a serving at a time. */
function renderStockedMeals() {
  const list = state.groceries.stocked_meals ?? [];
  $("#stocked-count").textContent = list.length ? `(${list.length})` : "";
  if (!list.length) {
    $("#stocked-body").innerHTML = `<tr class="empty"><td colspan="6">None yet. To keep a meal you made for later, pick it in the Day tab (<b>Meal</b>) and press <b>🍱 Keep in stock</b> under its foods.</td></tr>`;
    return;
  }
  $("#stocked-body").innerHTML = list
    .map((m) => {
      const where = m.sector_name ? `${m.sector_emoji ? `${esc(m.sector_emoji)} ` : ""}${esc(m.sector_name)}` : "not in a Fridge sector";
      const made = m.homemade ? `<span class="sm-place" title="Its foods were taken from your stock when it was made">🏠 homemade</span>` : `<span class="sm-place" title="Nothing was taken from your stock for it">🛍️ not homemade</span>`;
      const del = m.portions
        ? ""
        : `<button type="button" class="row-btn del" data-del-stocked="${m.id}" title="Made by mistake: delete it, and its foods go back to your stock" aria-label="Delete ${esc(m.name)}">✕</button>`;
      return `<tr data-stocked="${m.id}">
        <td>${expiryClass(m.expires_on) === "past" ? `<span class="exp-flag" title="Past its date">⚠️</span> ` : ""}🍱 <b>${esc(m.name)}</b> ${made}<a class="stocked-where" href="#/fridge" title="Where it is, in the Fridge tab">📍 ${where}</a></td>
        <td class="n">${servingsText(m.left)}${m.left < m.servings - 1e-9 ? ` <small>of ${fmtQty(m.servings)}</small>` : ""}</td>
        <td class="n">${fmt(m.per_serving.kcal)}</td>
        <td>${esc(fmtDay(m.made_on))}</td>
        <td>${expiryBadge(m.expires_on)}</td>
        <td class="act"><button type="button" class="row-btn add-to" data-eat-stocked="${m.id}" title="Eat some of it today, in the Day tab">🍽️ Eat</button><button type="button" class="row-btn icon" data-edit-stocked="${m.id}" title="Edit" aria-label="Edit ${esc(m.name)}">${PENCIL}</button><button type="button" class="row-btn expire-btn" data-throw-stocked="${m.id}" title="What's left of it went off, or was thrown out">🗑️ Throw out</button>${del}</td>
      </tr>`;
    })
    .join("");
}

async function undoThrowOut(id) {
  try {
    await api("DELETE", `/stocked-meals/${id}/throw-out`);
    toast("Back in your stock");
    await Promise.all([loadGroceries(), loadSavedMeals()]);
  } catch (err) {
    showError(err);
  }
}

async function deleteStocked(id) {
  const m = state.groceries.stocked_meals.find((x) => x.id === id);
  if (!m) return;
  const ok = await confirmDialog({
    title: `Delete “${m.name}”?`,
    body: `<p>Made by mistake? It leaves your stock${m.homemade ? ", and its foods go back there (and to the Fridge sectors they came from)" : ""}.</p>`,
  });
  if (!ok) return;
  try {
    await api("DELETE", `/stocked-meals/${id}`);
    toast(`Deleted “${m.name}”`);
    await Promise.all([loadGroceries(), loadSavedMeals()]);
  } catch (err) {
    showError(err);
  }
}

/** List items under a heading per food group (rows keep their order within a group). */
function groupedList(rows, li) {
  return byFoodGroup(rows)
    .map(([grp, list]) => `<li class="group-head">${groupHeading(grp, list.length)}</li>${list.map(li).join("")}`)
    .join("");
}

/** "Thu 2026-11-12 · Corner shop" */
function cartName(c) {
  return `${fmtDayWd(c.bought_on)}${c.store ? ` · ${c.store}` : ""}`;
}

function renderStock(items) {
  const words = searchWords($("#stock-filter"));
  const rows = items.filter((it) => words.every((w) => fold(`${it.name} ${it.brand}`).includes(w)));
  const byExpiry = $('input[name="stock-sort"]:checked').value === "expiry";
  rows.sort(
    (a, b) =>
      (byExpiry ? (a.next_expiry == null) - (b.next_expiry == null) || (a.next_expiry ?? "").localeCompare(b.next_expiry ?? "") : 0) ||
      collator.compare(a.name, b.name) ||
      collator.compare(a.brand, b.brand)
  );
  $("#stock-count").textContent = rows.length === items.length ? `(${items.length})` : `(${rows.length} of ${items.length})`;
  const box = $("#stock-groups");
  if (!rows.length) {
    box.innerHTML = `<p class="empty-note">${items.length ? "No matches" : "Nothing in stock yet. Add a cart with what you bought."}</p>`;
    return;
  }
  const row = (it) => {
      const head = `<tr class="stock-food" data-stock-food="${it.food_id}">
        <td>${expiryClass(it.next_expiry) === "past" ? `<span class="exp-flag" title="Past its date">⚠️</span> ` : ""}${foodLabel(it)}${stockWhere(it)}</td>
        <td class="n">${fmtStock(it.in_stock, it)}</td>
        <td>${expiryBadge(it.next_expiry)}</td>
        <td></td>
        <td class="act"><button type="button" class="row-btn add-to" data-buy-again="${it.food_id}" title="Add it to the cart in Carts">+ Buy</button></td>
      </tr>`;
      const lots = it.lots
        .map(
          (l) => `<tr class="stock-lot">
        <td><button type="button" class="link-btn lot-cart" data-edit-cart="${l.cart_id}" title="Open this cart">🛒 ${esc(cartName(l))}</button></td>
        <td class="n">${l.remaining < l.quantity ? `${fmtQty(l.remaining)} <small>of ${fmtQty(l.quantity)}</small>` : fmtQty(l.quantity)} <small>${esc(it.unit)}</small></td>
        <td>${expiryBadge(l.expires_on)}</td>
        <td class="n">${l.gift ? `<span class="gift-tag" title="A gift">🎁</span>` : fmtMoney(l.price)}</td>
        <td class="act"><button type="button" class="row-btn expire-btn" data-expire-lot="${l.id}" title="It expired or went off, or someone else ate it">➖ Take out</button></td>
      </tr>`
        )
        .join("");
      return head + lots;
  };
  // One table per food group, as in Food items; fixed columns keep them lined up.
  box.innerHTML = byFoodGroup(rows)
    .map(
      ([g, list]) => `<section class="food-group" aria-labelledby="sg-${g.key || "none"}">
      ${groupHeading(g, list.length, `sg-${g.key || "none"}`)}
      <div class="table-wrap">
        <table class="stock-table">
          <colgroup><col><col class="c-left"><col class="c-exp"><col class="c-price"><col class="c-act"></colgroup>
          <thead><tr><th>Food <small>/ cart</small></th><th class="n">Left</th><th>Expires</th><th class="n">Price</th><th class="act"><span class="sr">Actions</span></th></tr></thead>
          <tbody>${list.map(row).join("")}</tbody>
        </table>
      </div>
    </section>`
    )
    .join("");
}

// kcal per gram of each energy macro, for how the stock's calories split between them
const ENERGY = [
  { key: "protein_g", kcal: 4 },
  { key: "carbs_g", kcal: 4 },
  { key: "fat_g", kcal: 9 },
];

/** Shares of energy from protein, carbs and fat in ``o`` (null when there's none). */
function energySplit(o) {
  const e = ENERGY.map((m) => (o[m.key] || 0) * m.kcal);
  const sum = e.reduce((a, b) => a + b, 0);
  return sum > 0 ? e.map((x) => x / sum) : null;
}

/** Days a total lasts at a daily target ("–" without one). */
const fmtDays = (d) => (d == null ? "–" : d >= 100 ? fmt(d) : fmt(d, 1));

/** The whole stock as one gauge, like Day's summary: its calories and days of food,
 * the protein / carbs / fat energy split against the targets', and each macro's days
 * of food against the calories' (short, balanced, plenty). */
function renderStockBalance(n) {
  const box = $("#stock-balance");
  if (!n.kcal && !ENERGY.some((m) => n[m.key]) && !n.fiber_g) {
    box.innerHTML = `<p class="empty-note">Nothing in stock yet.</p>`;
    return;
  }
  const today = todayISO();
  const t = Object.fromEntries((state.targets ?? []).map((x) => [x.key, targetOn(x.periods, today)]));
  const days = (key) => (t[key] ? n[key] / t[key] : null);
  const kcalDays = n.kcal > 0 ? days("kcal") : null;

  const split = energySplit(n);
  const goal = energySplit(t);
  let splitHtml = "";
  if (split) {
    const macros = ENERGY.map((e) => MACROS.find((m) => m.key === e.key));
    const segs = split.map((p, i) => `<span style="width:${p * 100}%;background:${macros[i].color}"></span>`).join("");
    let ticks = "";
    if (goal) {
      let at = 0;
      for (const p of goal.slice(0, -1)) {
        at += p;
        ticks += `<i style="left:${at * 100}%"></i>`;
      }
    }
    const pct = (p) => `${Math.round(p * 100)}%`;
    const legend = macros
      .map((m, i) => `<span style="--c:${m.color}"><b>${m.label}</b> ${pct(split[i])}${goal ? ` <small>of ${pct(goal[i])}</small>` : ""}</span>`)
      .join("");
    splitHtml = `<div class="split">
      <div class="mini-label">Energy from${goal ? ` <small>(ticks: your targets)</small>` : ""}</div>
      <div class="split-bar" role="img" aria-label="Energy: ${macros.map((m, i) => `${m.label} ${pct(split[i])}`).join(", ")}">${segs}${ticks}</div>
      <div class="split-legend">${legend}</div>
    </div>`;
  }

  const rows = MACROS.map((m) => {
    const d = days(m.key);
    let gauge = "";
    let word = "";
    if (d != null && kcalDays) {
      const ratio = d / kcalDays;
      const pos = Math.max(-1, Math.min(1, Math.log2(ratio))); // half … double the calories' days
      const bal = ratio < 0.8 ? "short" : ratio > 1.25 ? "plenty" : "balanced";
      word = ` · <span class="bal-word ${bal}">${bal}</span>`;
      const from = 50 + Math.min(0, pos) * 50;
      gauge = `<div class="bal-meter ${bal}" role="meter" aria-label="${m.label} against calories" aria-valuemin="0.5" aria-valuemax="2" aria-valuenow="${ratio.toFixed(2)}"
        title="${fmtDays(d)} days of ${m.label.toLowerCase()} for ${fmtDays(kcalDays)} days of calories"><span style="left:${from}%;width:${Math.abs(pos) * 50}%"></span></div>`;
    }
    return `
      <div class="macro-row" style="--c:${m.color}">
        <div class="lbl"><b>${m.label}</b>
          <span class="val">${fmt(n[m.key])} g${d != null ? ` · ${fmtDays(d)} days` : ""}${word}</span></div>
        ${gauge}
      </div>`;
  }).join("");

  const sub = kcalDays != null ? `≈ ${fmtDays(kcalDays)} days at ${fmt(t.kcal)} kcal a day` : "no kcal target set";
  const missing = n.kcal_missing
    ? `<p class="hint"><span class="warn-kcal">⚠</span> ${n.kcal_missing === 1 ? "1 food has" : `${n.kcal_missing} foods have`} no kcal entered: counted as 0</p>`
    : "";
  box.innerHTML = `
    <div class="sum-kcal">
      <div class="big">${fmt(n.kcal)} <small>kcal in stock</small></div>
      <div class="sub">${sub}</div>
    </div>
    ${missing}
    ${splitHtml}
    <div class="sum-macros">${rows}</div>
    ${kcalDays ? `<p class="hint bal-key"><span>◀ runs out first</span><span>balanced</span><span>left over ▶</span></p>` : ""}`;
}

const CARTS_PAGE = 8;

/** The carts the Carts search keeps: every word is in the store, the day, a food or another item. */
function filteredCarts() {
  const carts = state.groceries.carts;
  const words = searchWords($("#carts-filter"));
  if (!words.length) return carts;
  return carts.filter((c) => {
    const text = fold(
      [c.store, c.bought_on, fmtDayWd(c.bought_on), ...c.items.map((it) => `${it.name} ${it.brand ?? ""}`), ...c.extras.map((x) => x.name)].join(" ")
    );
    return words.every((w) => text.includes(w));
  });
}

function renderCarts() {
  const all = state.groceries.carts;
  const carts = filteredCarts();
  $("#carts-count").textContent = !all.length ? "" : carts.length === all.length ? `(${all.length})` : `(${carts.length} of ${all.length})`;
  if (!all.length) {
    $("#cart-list").innerHTML = `<p class="empty-note">No carts yet. Back from the shops? Add one with the form.</p>`;
    return;
  }
  if (!carts.length) {
    $("#cart-list").innerHTML = `<p class="empty-note">No cart matches “${esc($("#carts-filter").value.trim())}”.</p>`;
    return;
  }
  const shown = carts.slice(0, state.cartsShown);
  const more = carts.length - shown.length;
  $("#cart-list").innerHTML =
    shown
      .map((c) => {
        const items =
          c.items
            .map((it) => {
              const left = it.remaining <= 1e-6 ? `<small class="muted">used up</small>` : it.remaining < it.quantity - 1e-6 ? `<small>${fmtQty(it.remaining)} left</small>` : "";
              return `<li><span>${groupEmoji(it.food_group)}${foodLabel(it)}</span><span class="n">${fmtQty(it.quantity)} ${esc(it.unit)} ${left}</span></li>`;
            })
            .join("") +
          c.extras
            .map((x) => `<li class="extra" title="Not food: only counts towards the total"><span>${esc(x.name)}</span><span class="n">${fmtQty(x.quantity)} ${esc(x.unit)}</span></li>`)
            .join("");
        return `<article class="cart${c.id === state.editingCartId ? " editing" : ""}" id="cart-${c.id}">
          <div class="cart-top">
            <div class="cart-title"><b>${esc(fmtDayWd(c.bought_on))}</b>${c.store ? ` <span class="cart-store">${esc(c.store)}</span>` : ""}</div>
            <span class="cart-btns"><button type="button" class="row-btn icon" data-copy-cart="${c.id}" title="Copy cart" aria-label="Copy the cart of ${esc(cartName(c))} into a new cart">${COPY}</button><button type="button" class="row-btn icon" data-edit-cart="${c.id}" title="Edit cart" aria-label="Edit the cart of ${esc(cartName(c))}">${PENCIL}</button><button type="button" class="row-btn del" data-del-cart="${c.id}" title="Delete cart" aria-label="Delete the cart of ${esc(cartName(c))}">✕</button></span>
          </div>
          <ul class="cart-items">${items}</ul>
          <div class="cart-sum">${cartCounts(c.items.length, c.extras.length)}${cartMoney(c)}</div>
        </article>`;
      })
      .join("") +
    (more > 0 ? `<button type="button" class="btn ghost carts-more" data-more-carts>Show ${Math.min(more, CARTS_PAGE)} more (${more} older)</button>` : "");
}

/** "3 foods · 2 other items" */
function cartCounts(foods, extras) {
  const bits = [];
  if (foods) bits.push(`${foods} ${foods === 1 ? "food" : "foods"}`);
  if (extras) bits.push(`${extras} other ${extras === 1 ? "item" : "items"}`);
  return bits.join(" · ");
}
/** " · 17.63 (−1.96 discount, +2.00 delivery)" for a saved cart. */
function cartMoney(c) {
  if (c.gift) return ` · <span class="gift-tag">🎁 Gift</span>`;
  if (c.total_price == null) return "";
  const bits = [];
  if (c.discount_amount) bits.push(`−${fmtMoney(c.discount_amount)}${c.discount_pct != null ? `, ${fmt(c.discount_pct, 2)}%` : ""} discount`);
  if (c.delivery_fee != null) bits.push(`+${fmtMoney(c.delivery_fee)} delivery`);
  const title = c.subtotal != null ? ` title="Subtotal ${fmtMoney(c.subtotal)}"` : "";
  return ` · <b>${fmtMoney(c.total_price)}</b>${bits.length ? ` <small${title}>(${bits.join(", ")})</small>` : ""}`;
}

/** The lot with this id, and the stock item it belongs to. */
function findLot(id) {
  for (const it of state.groceries?.items ?? []) {
    const lot = it.lots.find((l) => l.id === id);
    if (lot) return { it, lot };
  }
  return {};
}

// the cart being entered or edited ---------------------------------------------------------

/** Cart item: { id (null if new), food: { id, name, brand, unit, package_qty }, quantity,
 * used (already eaten, by you or others, or thrown out), expires_on, price }. */
function addTripItem(food, quantity) {
  const q = quantity ?? food.package_qty ?? (["g", "ml"].includes(food.unit) ? food.basis_qty : 1) ?? 1;
  state.trip.push({ id: null, food, quantity: Math.round(q * 100) / 100, used: 0, expires_on: "", price: "" });
  renderTrip();
  const i = state.trip.length - 1;
  const first = $(`#trip-body tr[data-i="${i}"] input`);
  first?.focus();
  first?.select();
}

function renderTrip() {
  const items = state.trip;
  const min = $("#trip-day").value;
  $("#trip-body").innerHTML = items.length
    ? items
        .map((it, i) => {
          const f = it.food;
          const packs = f.package_qty
            ? `<input class="qty-input packs" type="number" min="0" step="any" value="${Math.round((it.quantity / f.package_qty) * 100) / 100}" data-trip-packs="${i}" aria-label="Packs of ${esc(f.name)}" title="Packs of ${fmtQty(f.package_qty)} ${esc(f.unit)}"><span class="unit">pack</span>`
            : "";
          const used = it.used > 1e-6 ? `<small class="trip-used" title="Already eaten or thrown out: the amount can't be less">${fmtQty(it.used)} ${esc(f.unit)} used</small>` : "";
          return `<tr data-i="${i}">
          <td>${foodLabel(f)}${used}</td>
          <td class="n"><span class="with-unit qty-cell">${packs}<input class="qty-input" type="number" min="${it.used || 0}" step="any" value="${it.quantity}" data-trip-qty="${i}" aria-label="Amount of ${esc(f.name)}"><span class="unit">${esc(f.unit)}</span></span></td>
          <td><input type="date" value="${it.expires_on}" min="${min}" data-trip-exp="${i}" aria-label="Expiry date of ${esc(f.name)}"></td>
          <td class="n"><input class="price-input" type="number" min="0" step="any" value="${it.price}" data-trip-price="${i}" aria-label="Price of ${esc(f.name)}" placeholder="–"></td>
          <td class="act"><button type="button" class="row-btn del" data-trip-del="${i}" title="Remove from the cart" aria-label="Remove ${esc(f.name)}">✕</button></td>
        </tr>`;
        })
        .join("")
    : `<tr class="empty"><td colspan="5">Add the foods you bought with the search below.</td></tr>`;
  const what = cartCounts(items.length, state.tripExtras.length);
  $("#trip-submit").textContent = state.editingCartId ? "Save cart" : what ? `Add cart (${what})` : "Add cart";
  renderExtras();
  renderTripTotal();
  if (!$("#shop-list").contains(document.activeElement)) renderShopping();
}

/** The cart's other items (not food): { name, quantity, unit, price }. */
function renderExtras() {
  const xs = state.tripExtras;
  $("#extras-wrap").hidden = !xs.length;
  $("#extra-body").innerHTML = xs
    .map(
      (x, i) => `<tr data-i="${i}">
        <td><input type="text" class="extra-name" maxlength="200" value="${esc(x.name)}" data-extra-name="${i}" placeholder="e.g. Dish soap" aria-label="Item name"></td>
        <td class="n"><span class="with-unit qty-cell"><input class="qty-input" type="number" min="0" step="any" value="${x.quantity}" data-extra-qty="${i}" aria-label="Amount of ${esc(x.name || "item")}"><input class="unit-input" type="text" maxlength="20" value="${esc(x.unit)}" list="unit-options" data-extra-unit="${i}" aria-label="Unit"></span></td>
        <td class="n"><input class="price-input" type="number" min="0" step="any" value="${x.price}" data-extra-price="${i}" placeholder="–" aria-label="Price of ${esc(x.name || "item")}"></td>
        <td class="act"><button type="button" class="row-btn del" data-extra-del="${i}" title="Remove" aria-label="Remove ${esc(x.name || "item")}">✕</button></td>
      </tr>`
    )
    .join("");
}

function addExtra() {
  state.tripExtras.push({ name: "", quantity: 1, unit: "u", price: "" });
  renderTrip();
  $(`#extra-body [data-extra-name="${state.tripExtras.length - 1}"]`)?.focus();
}

function extraInput(e) {
  const t = e.target;
  const d = t.dataset;
  const x = state.tripExtras[Number(d.extraName ?? d.extraQty ?? d.extraUnit ?? d.extraPrice)];
  if (!x) return;
  if ("extraName" in d) x.name = t.value;
  else if ("extraQty" in d) x.quantity = num(t.value) ?? 0;
  else if ("extraUnit" in d) x.unit = t.value;
  else x.price = t.value;
  renderTripTotal();
  $("#trip-submit").textContent = state.editingCartId ? "Save cart" : `Add cart (${cartCounts(state.trip.length, state.tripExtras.length)})`;
}

/** "2.50" -> { discount: 2.5 }, "10%" -> { discount_pct: 10 }, "" -> {}; NaN fields if invalid. */
function parseDiscount(raw) {
  raw = raw.replace(/[\s$,]/g, ""); // "$1,000.50": commas only separate thousands
  if (!raw) return {};
  const pct = raw.endsWith("%");
  const n = Number(pct ? raw.slice(0, -1) : raw);
  if (!Number.isFinite(n) || n <= 0 || (pct && n > 100)) return { invalid: true };
  return pct ? { discount_pct: n } : { discount: Math.round(n * 100) / 100 };
}

function tripInput(e) {
  const t = e.target;
  const i = Number(t.dataset.tripQty ?? t.dataset.tripPacks ?? t.dataset.tripExp ?? t.dataset.tripPrice);
  const it = state.trip[i];
  if (!it) return;
  const row = t.closest("tr");
  if ("tripQty" in t.dataset) {
    it.quantity = num(t.value) ?? 0;
    const packs = $("[data-trip-packs]", row);
    if (packs) packs.value = it.quantity ? Math.round((it.quantity / it.food.package_qty) * 100) / 100 : "";
  } else if ("tripPacks" in t.dataset) {
    it.quantity = Math.round((num(t.value) ?? 0) * it.food.package_qty * 100) / 100;
    $("[data-trip-qty]", row).value = it.quantity || "";
  } else if ("tripExp" in t.dataset) {
    it.expires_on = t.value;
  } else {
    it.price = t.value;
    renderTripTotal();
  }
}
/** Subtotal, discount and total of the cart in the form. */
function tripMoney() {
  if (tripGift()) return { gift: true, priced: false, subtotal: 0, d: {}, off: 0, fee: null, total: 0 };
  const prices = [...state.trip, ...state.tripExtras].map((it) => num(it.price)).filter((p) => p != null);
  const subtotal = prices.reduce((a, p) => a + p, 0);
  const d = parseDiscount($("#trip-discount").value);
  const off = d.discount ?? (d.discount_pct != null ? Math.round(subtotal * d.discount_pct) / 100 : 0);
  const fee = num($("#trip-fee").value);
  return { priced: prices.length > 0, subtotal, d, off, fee, total: subtotal - off + (fee ?? 0) };
}

/** Is the cart in the form a gift? Its prices stay in the form, hidden, in case it's unticked. */
function tripGift() {
  return $("#trip-gift").checked;
}

function renderTripTotal() {
  const gift = tripGift();
  $("#trip-form").classList.toggle("gift", gift);
  $("#trip-gift-note").hidden = !gift;
  $("#trip-total").textContent = cartCounts(state.trip.length, state.tripExtras.length);
  const m = tripMoney();
  const input = $("#trip-discount");
  input.classList.toggle("invalid", !!m.d.invalid || m.off > m.subtotal + 1e-9);
  $("#trip-fee").classList.toggle("invalid", m.fee != null && m.fee < 0);
  if (!m.priced && !m.off && m.fee == null) {
    $("#trip-sum").replaceChildren();
    return;
  }
  let html = `<dt>Subtotal</dt><dd>${fmtMoney(m.subtotal)}</dd>`;
  if (m.d.invalid) html += `<dt>Discount</dt><dd class="bad">type an amount (2.50) or a % (10%)</dd>`;
  else if (m.off) {
    const pct = m.d.discount_pct != null ? ` <small>(${fmt(m.d.discount_pct, 2)}%)</small>` : "";
    html += `<dt>Discount${pct}</dt><dd class="${m.off > m.subtotal + 1e-9 ? "bad" : ""}">−${fmtMoney(m.off)}</dd>`;
  }
  if (m.fee != null) html += `<dt>Delivery fee</dt><dd>+${fmtMoney(m.fee)}</dd>`;
  html += `<dt class="tot">Total</dt><dd class="tot">${fmtMoney(Math.max(m.total, 0))}</dd>`;
  $("#trip-sum").innerHTML = html;
}

async function submitTrip(ev) {
  ev.preventDefault();
  const form = ev.currentTarget; // null once an await has run
  const v = formValues(form);
  if (!v.bought_on || v.bought_on > todayISO()) {
    toast("Pick the day you bought them (today or before)", true);
    return $("#trip-day").focus();
  }
  if (!state.trip.length && !state.tripExtras.length) {
    toast(state.editingCartId ? "A cart needs at least one item. To remove it all, delete the cart" : "Add what you bought first", true);
    return $("#trip-search").focus();
  }
  const noName = state.tripExtras.findIndex((x) => !x.name.trim());
  if (noName >= 0) {
    toast("Give each other item a name (or remove it)", true);
    return $(`#extra-body [data-extra-name="${noName}"]`)?.focus();
  }
  const noQty = state.tripExtras.findIndex((x) => !(x.quantity > 0) || !x.unit.trim());
  if (noQty >= 0) {
    toast(`${state.tripExtras[noQty].name}: enter an amount and a unit`, true);
    return $(`#extra-body [data-extra-qty="${noQty}"]`)?.focus();
  }
  const money = tripMoney();
  if (money.d.invalid) {
    toast("Discount: type an amount ($2.50) or a percentage (10%)", true);
    return $("#trip-discount").focus();
  }
  if (money.fee != null && money.fee < 0) {
    toast("The delivery fee can't be negative", true);
    return $("#trip-fee").focus();
  }
  if (money.off > money.subtotal + 1e-9) {
    toast(`The discount (${fmtMoney(money.off)}) is more than the subtotal (${fmtMoney(money.subtotal)})`, true);
    return $("#trip-discount").focus();
  }
  const bad = state.trip.findIndex((it) => !(it.quantity > 0));
  if (bad >= 0) {
    toast(`Enter how much ${state.trip[bad].food.name} you bought`, true);
    return $(`#trip-body [data-trip-qty="${bad}"]`)?.focus();
  }
  const low = state.trip.findIndex((it) => it.quantity < it.used - 1e-6);
  if (low >= 0) {
    const it = state.trip[low];
    toast(`${it.food.name}: ${fmtQty(it.used)} ${it.food.unit} of it is already used, so you bought at least that`, true);
    return $(`#trip-body [data-trip-qty="${low}"]`)?.focus();
  }
  const early = state.trip.findIndex((it) => it.expires_on && it.expires_on < v.bought_on);
  if (early >= 0) {
    toast(`${state.trip[early].food.name}: the expiry date is before the day you bought it`, true);
    return $(`#trip-body [data-trip-exp="${early}"]`)?.focus();
  }
  const body = {
    bought_on: v.bought_on,
    store: v.store.trim(),
    items: state.trip.map((it) => ({ id: it.id, food_id: it.food.id, quantity: it.quantity, expires_on: it.expires_on || null, price: money.gift ? null : num(it.price) })),
    extras: state.tripExtras.map((x) => ({ name: x.name.trim(), quantity: x.quantity, unit: x.unit.trim(), price: money.gift ? null : num(x.price) })),
    discount: money.d.discount ?? null,
    discount_pct: money.d.discount_pct ?? null,
    delivery_fee: money.fee,
    gift: !!money.gift,
  };
  const editing = state.editingCartId;
  try {
    const cart = editing ? await api("PUT", `/groceries/carts/${editing}`, body) : await api("POST", "/groceries/carts", body);
    toast(editing ? "Cart updated" : `Added the cart of ${cartName(cart)}`);
    resetCartForm();
    await loadGroceries();
    flashCart(cart.id);
  } catch (err) {
    showError(err);
  }
}

/** Back to an empty "New cart" form. */
function resetCartForm() {
  state.editingCartId = null;
  state.trip = [];
  state.tripExtras = [];
  const form = $("#trip-form");
  form.elements.store.value = "";
  $("#trip-discount").value = "";
  $("#trip-fee").value = "";
  $("#trip-gift").checked = false;
  $("#trip-day").value = todayISO();
  $("#trip-h").textContent = "🛒 New cart";
  $("#cart-cancel").hidden = true;
  $("#cart-delete").hidden = true;
  renderTrip();
  if (state.groceries) renderCarts();
}

async function editCart(id) {
  const c = state.groceries?.carts.find((x) => x.id === id);
  if (!c) return;
  const filling = state.trip.length || state.tripExtras.length;
  if (
    filling &&
    !state.editingCartId &&
    !(await confirmDialog({
      title: "🛒 Drop the new cart?",
      body: `<p>You were filling in a new cart (${esc(cartCounts(state.trip.length, state.tripExtras.length))}). Drop it to edit the cart of <b>${esc(cartName(c))}</b>?</p>`,
      ok: "Drop it and edit",
    }))
  )
    return;
  state.editingCartId = id;
  state.trip = c.items.map((it) => ({
    id: it.id,
    food: { id: it.food_id, name: it.name, brand: it.brand, unit: it.unit, package_qty: it.package_qty },
    quantity: it.quantity,
    used: it.eaten + it.expired + (it.others ?? 0),
    expires_on: it.expires_on ?? "",
    price: it.price ?? "",
  }));
  state.tripExtras = c.extras.map((x) => ({ name: x.name, quantity: x.quantity, unit: x.unit, price: x.price ?? "" }));
  const form = $("#trip-form");
  form.elements.store.value = c.store;
  $("#trip-discount").value = c.discount_pct != null ? `${c.discount_pct}%` : c.discount ?? "";
  $("#trip-fee").value = c.delivery_fee ?? "";
  $("#trip-gift").checked = !!c.gift;
  $("#trip-day").value = c.bought_on;
  $("#trip-h").textContent = `✏️ Edit cart · ${fmtDayWd(c.bought_on)}`;
  $("#cart-cancel").hidden = false;
  $("#cart-delete").hidden = false;
  renderTrip();
  renderCarts();
  openCartForm();
  $("#trip-day").focus();
}

/** A new cart with the same date, store, items, prices, discount and fee as cart ``id``;
 * edit it afterwards like any other. */
async function copyCart(id) {
  const c = state.groceries?.carts.find((x) => x.id === id);
  if (!c) return;
  const body = {
    bought_on: c.bought_on,
    store: c.store,
    items: c.items.map((it) => ({ food_id: it.food_id, quantity: it.quantity, expires_on: it.expires_on ?? null, price: it.price ?? null })),
    extras: c.extras.map((x) => ({ name: x.name, quantity: x.quantity, unit: x.unit, price: x.price ?? null })),
    discount: c.discount ?? null,
    discount_pct: c.discount_pct ?? null,
    delivery_fee: c.delivery_fee ?? null,
    gift: !!c.gift,
  };
  try {
    const cart = await api("POST", "/groceries/carts", body);
    toast(`Copied the cart of ${cartName(c)}: edit the copy with ✏️`);
    await loadGroceries();
    flashCart(cart.id);
  } catch (err) {
    showError(err);
  }
}

async function deleteCart(id) {
  const c = state.groceries?.carts.find((x) => x.id === id);
  if (!c) return;
  const ok = await confirmDialog({
    title: "🗑️ Delete this cart?",
    body: `<p>The cart of <b>${esc(cartName(c))}</b> (${esc(cartCounts(c.items.length, c.extras.length))}).
      What's left of it leaves your stock. Logged days stay as they are.</p>
      <p>This can't be undone.</p>`,
    ok: "Delete cart",
  });
  if (!ok) return;
  try {
    await api("DELETE", `/groceries/carts/${id}`);
    if (state.editingCartId === id) resetCartForm();
    toast("Cart deleted");
    await loadGroceries();
  } catch (err) {
    showError(err);
  }
}

/** Scrolls to a cart in the list and flashes it. */
function flashCart(id) {
  let rerender = false;
  if ($("#carts-filter").value && !filteredCarts().some((c) => c.id === id)) {
    $("#carts-filter").value = ""; // the search hides it
    rerender = true;
  }
  const idx = filteredCarts().findIndex((c) => c.id === id);
  if (idx >= state.cartsShown) {
    state.cartsShown = idx + 1;
    rerender = true;
  }
  if (rerender) renderCarts();
  const el = document.getElementById(`cart-${id}`);
  if (!el) return;
  el.classList.remove("flash");
  void el.offsetWidth; // restart the animation
  el.classList.add("flash");
}

function buyAgain(foodId) {
  const it = state.groceries.items.find((x) => x.food_id === foodId);
  if (!it) return;
  addTripItem({ id: it.food_id, name: it.name, brand: it.brand, unit: it.unit, package_qty: it.package_qty }, it.last_quantity);
  toast(`${it.name} added to the cart in Carts`);
  openCartForm();
}

/** Shows the cart form: it's in the Carts tab, while Stock links to it too. */
function openCartForm() {
  if (state.view !== "carts") showView("carts");
  requestAnimationFrame(() => $(".trip-card").scrollIntoView({ block: "nearest" }));
}

// shopping list ------------------------------------------------------------------------------

async function loadShopping() {
  state.shopping = await api("GET", "/shopping-list");
}

/** The foods in the cart being filled in that are new to it (saving it crosses those off). */
function tripNewFoods() {
  return new Set(state.trip.filter((it) => it.id == null).map((it) => it.food.id));
}
/** The other items (not food) in the cart being filled in that are new to it, by name. */
function tripNewExtras() {
  const cart = state.editingCartId && state.groceries?.carts.find((c) => c.id === state.editingCartId);
  const had = new Set((cart?.extras ?? []).map((x) => fold(x.name.trim())));
  return new Set(state.tripExtras.map((x) => fold(x.name.trim())).filter((n) => n && !had.has(n)));
}
/** It's in the cart being filled in: the food, one of a meta food's foods, or (not
 * food) an other item of the same name. */
function inTrip(it, ids = tripNewFoods(), extras = tripNewExtras()) {
  if (it.food_id == null) return extras.has(fold(it.name));
  return ids.has(it.food_id) || it.options.some((o) => ids.has(o.id));
}
/** The food that goes in the cart for it: itself, or the meta food's picked food. */
function shopPick(it) {
  if (it.food_id == null) return null;
  if (!it.is_meta) return { id: it.food_id, name: it.name, brand: it.brand, unit: it.unit, basis_qty: it.basis_qty, package_qty: it.package_qty, last_quantity: it.last_quantity };
  if (!it.options.length) return null;
  const chosen = Number($(`[data-shop-pick="${it.id}"]`)?.value) || state.shopPicks.get(it.id);
  return it.options.find((o) => o.id === chosen) ?? it.options.find((o) => o.last_quantity != null) ?? it.options[0];
}

function renderShopping() {
  const items = state.shopping;
  if (!$("#shop-list")) return;
  const ids = tripNewFoods();
  const extras = tripNewExtras();
  const todo = items.filter((it) => !inTrip(it, ids, extras) && (!it.is_meta || it.options.length));
  $("#shop-count").textContent = items.length ? `(${items.length})` : "";
  $("#shop-clear").hidden = !items.length;
  $("#shop-all").hidden = todo.length < 2;
  const row = (it) => {
    const home = it.in_stock > 1e-6 ? `<span class="shop-home" title="What's left at home">${fmtStock(it.in_stock, it)} at home</span>` : "";
    const pill = it.is_meta ? ` <span class="meta-pill" title="Any brand: pick which one goes in the cart">🔀 any brand</span>` : "";
    let pick = "";
    if (it.is_meta && it.options.length > 1) {
      const sel = shopPick(it).id;
      pick = `<select class="shop-pick" data-shop-pick="${it.id}" aria-label="Which ${esc(it.name)} to buy">${it.options
        .map((o) => `<option value="${o.id}"${o.id === sel ? " selected" : ""}>${esc(o.name)}${o.brand ? ` · ${esc(o.brand)}` : ""}</option>`)
        .join("")}</select>`;
    } else if (it.is_meta && it.options.length === 1) {
      pick = `<small class="shop-one">${esc(it.options[0].brand || it.options[0].name)}</small>`;
    }
    const cartBtn = inTrip(it, ids, extras)
      ? `<span class="shop-in" title="It's in the cart you're filling in: saving the cart takes it off the list">✓ In the cart</span>`
      : it.is_meta && !it.options.length
        ? `<span class="meta-none" title="Make a food one of it, in Food items, to buy it">No foods of it yet</span>`
        : `<button type="button" class="row-btn add-to" data-shop-cart="${it.id}" title="${it.food_id == null ? "Add it to the cart you're filling in, under Other items" : "Add it to the cart you're filling in"}">+ Cart</button>`;
    return `<li data-shop-item="${it.id}">
        <span class="shop-what">${foodLabel(it)}${pill}${home}</span>
        <span class="shop-btns">${pick}<input type="text" class="shop-note" maxlength="100" value="${esc(it.note)}" data-shop-note="${it.id}" placeholder="Note" aria-label="Note for ${esc(it.name)}" title="e.g. 2 packs, the big one">${cartBtn}<button type="button" class="row-btn del" data-shop-del="${it.id}" title="Take it off the list" aria-label="Take ${esc(it.name)} off the list">✕</button></span>
      </li>`;
  };
  const foods = items.filter((it) => it.food_id != null);
  const others = items.filter((it) => it.food_id == null);
  $("#shop-list").innerHTML = items.length
    ? (foods.length ? groupedList(foods, row) : "") +
      (others.length ? `<li class="group-head">${groupHeading({ emoji: "🧴", label: "Not food" }, others.length)}</li>${others.map(row).join("")}` : "")
    : `<li class="empty">Nothing to buy yet. Add foods (or anything else) here, foods from Food items too, or from what ran out in Stock and Fridge.</li>`;
}

/** Re-draws whatever shows the list in the open tab. */
function renderListButtons() {
  if (state.view === "foods") renderFoods();
  else if (GROCERY_VIEWS.includes(state.view)) renderGroceries();
  else if (state.view === "fridge") renderFridge();
}

/** Puts a food on the list (by id), or something that isn't food (by name). */
async function addShopping(foodId, name = "") {
  try {
    const it = await api("POST", "/shopping-list", foodId == null ? { name } : { food_id: foodId });
    await loadShopping();
    renderListButtons();
    toast(`📝 ${it.name} is on the shopping list`);
  } catch (err) {
    showError(err);
  }
}

async function toggleShopping(foodId) {
  const it = onList(foodId);
  try {
    if (it) await api("DELETE", `/shopping-list/${it.id}`);
    else await api("POST", "/shopping-list", { food_id: foodId });
    await loadShopping();
    renderListButtons();
    $(`#view-${state.view} [data-shop-toggle="${foodId}"]`)?.focus();
    const name = it?.name ?? onList(foodId)?.name ?? "It";
    toast(it ? `${name} is off the shopping list` : `📝 ${name} is on the shopping list, in Carts`);
  } catch (err) {
    showError(err);
  }
}

async function removeShopping(id) {
  const it = state.shopping.find((x) => x.id === id);
  if (!it) return;
  try {
    await api("DELETE", `/shopping-list/${id}`);
    await loadShopping();
    renderShopping();
    toast(`${it.name} is off the shopping list`);
  } catch (err) {
    showError(err);
  }
}

async function saveShoppingNote(id, note) {
  const it = state.shopping.find((x) => x.id === id);
  if (!it || it.note === note.trim()) return;
  const was = it.note;
  it.note = note.trim(); // a redraw meanwhile keeps what was typed
  try {
    const saved = await api("PUT", `/shopping-list/${id}`, { note });
    it.note = saved.note;
  } catch (err) {
    it.note = was;
    showError(err);
  }
}

async function clearShopping() {
  const n = state.shopping.length;
  const ok = await confirmDialog({
    title: "🧹 Clear the shopping list?",
    body: `<p>All ${n} item${n === 1 ? "" : "s"} leave the list. Your foods and carts stay as they are.</p>`,
    ok: "Clear list",
  });
  if (!ok) return;
  try {
    await api("DELETE", "/shopping-list");
    await loadShopping();
    renderShopping();
    toast("Shopping list cleared");
  } catch (err) {
    showError(err);
  }
}

/** Puts a shopping list item in the cart being filled in. */
function shopToCart(id, quiet = false) {
  const it = state.shopping.find((x) => x.id === id);
  if (it && it.food_id == null) {
    // not food: one of the cart's other items, priced at the shops
    state.tripExtras.push({ name: it.name, quantity: 1, unit: "u", price: "" });
    renderTrip();
    renderShopping();
    if (!quiet) toast(`${it.name} added to the cart, under Other items`);
    return true;
  }
  const f = it && shopPick(it);
  if (!f) return false;
  addTripItem(f, f.last_quantity ?? undefined);
  renderShopping(); // focus left the list for the new row, so mark it "in the cart"
  if (!quiet) toast(`${f.name} added to the cart`);
  return true;
}

function shopAllToCart() {
  const ids = tripNewFoods();
  const extras = tripNewExtras();
  const todo = state.shopping.filter((it) => !inTrip(it, ids, extras));
  const n = todo.filter((it) => shopToCart(it.id, true)).length;
  if (n) toast(`${n} item${n === 1 ? "" : "s"} added to the cart`);
}

// taking out: expired, or eaten by someone else ------------------------------------------

// How food leaves the stock without being logged, so without counting toward your macros.
const TAKEN_OUT = {
  expired: { emoji: "🗑️", what: "expired", toast: "Thrown out: taken out of your stock" },
  others: { emoji: "👥", what: "someone else ate", toast: "Eaten by someone else: taken out of your stock" },
};

// What the Take out dialog is for: a cart's item in Stock ({ lot }), some of a food in a
// Fridge sector or in none ({ f, sectorId }: from the carts used first), or servings of a
// meal in stock ({ meal }: only thrown out).
let takingOut = null;

/** Opens the Take out dialog: ``what`` says what it is, ``left`` how much is there. */
function showTakeOut(target, { what, unit, left, since, meal = false }) {
  takingOut = { ...target, left };
  const el = $("#expire-form").elements;
  $("#expire-what").innerHTML = what;
  $("#expire-unit").textContent = unit;
  el.quantity.value = Math.round(left * 100) / 100;
  el.quantity.max = left;
  el.day.value = todayISO();
  el.day.min = since ?? "";
  el.day.max = todayISO();
  el.kind.value = "expired";
  $(".take-out-kind").hidden = meal; // a meal in stock is only ever thrown out
  $("#expire-h").textContent = meal ? "🗑️ Throw out" : "➖ Take out of stock";
  $("#expire-form button[type=submit]").textContent = meal ? "Throw out" : "Take out of stock";
  $("#expire-dialog").showModal();
  el.quantity.select();
}

function openExpire(id) {
  const { it, lot } = findLot(id);
  if (!lot) return;
  showTakeOut({ lot }, {
    what: `${foodLabel(it)}, from the cart of ${esc(cartName(lot))}: ${fmtQty(lot.remaining)} ${esc(it.unit)} left.`,
    unit: it.unit,
    left: lot.remaining,
    since: lot.bought_on,
  });
}

/** 🗑️ on a food in the Fridge: some of what's in that sector (or in none). */
function openTakeOutOfSector(foodId, sectorId) {
  const spot = fridgeSpots(foodId).find((x) => (x.sec ? x.sec.id : null) === sectorId);
  if (!spot || !hasStock(spot.f)) return;
  const { f, sec } = spot;
  showTakeOut({ f, sectorId }, {
    what: `${foodLabel(f)}: ${fmtQty(f.quantity)} ${esc(f.unit)} ${sec ? `in ${esc(sectorName(sec))}` : "not in a sector"}. It comes out of there, and from the carts used first (the soonest to expire, then the oldest).`,
    unit: f.unit,
    left: f.quantity,
  });
}

/** 🗑️ on a meal in stock (Stock or Fridge): some of its servings, or all that's left. */
function openThrowOutMeal(id) {
  const m = (state.view === "fridge" ? state.fridge?.stocked_meals : state.groceries?.stocked_meals)?.find((x) => x.id === id);
  if (!m) return;
  showTakeOut({ meal: m }, {
    what: `🍱 <b>${esc(m.name)}</b>, made ${esc(fmtDay(m.made_on))}: ${servingsText(m.left)} left.`,
    unit: "servings",
    left: m.left,
    since: m.made_on,
    meal: true,
  });
}

async function submitExpire(ev) {
  ev.preventDefault();
  const target = takingOut;
  if (!target) return;
  const el = ev.currentTarget.elements;
  const qty = num(el.quantity.value);
  const kind = target.meal ? "expired" : el.kind.value || "expired";
  const t = TAKEN_OUT[kind];
  if (!qty || qty <= 0) return toast(`Enter how much ${t.what}`, true);
  if (qty > target.left + 0.005) return toast(`There's only ${fmtQty(target.left)} of it`, true);
  if (!el.day.value || el.day.value > todayISO()) return toast("Pick when (today or before)", true);
  // all that's left: let the server take the exact amount (no rounding leftovers)
  const all = qty >= target.left - 0.005;
  const day = el.day.value;
  try {
    if (target.meal) {
      await api("POST", `/stocked-meals/${target.meal.id}/throw-out`, { day, servings: all ? null : qty });
    } else if (target.lot) {
      await api("POST", `/groceries/lots/${target.lot.id}/expired`, { day, quantity: all ? null : qty, kind });
    } else {
      state.fridge = await api("POST", "/fridge/take-out", { food_id: target.f.food_id, sector_id: target.sectorId, quantity: all ? null : qty, day, kind });
    }
    $("#expire-dialog").close();
    toast(target.meal ? `Threw out ${servingsText(all ? target.left : qty)} of “${target.meal.name}”` : t.toast);
    if (state.view === "fridge") await loadFridge();
    else await loadGroceries();
    if (target.meal) await loadSavedMeals();
  } catch (err) {
    showError(err);
  }
}

async function undoExpired(id) {
  try {
    await api("DELETE", `/groceries/expired/${id}`);
    toast("Back in your stock");
    await loadGroceries();
  } catch (err) {
    showError(err);
  }
}

// --- fridge view -------------------------------------------------------------------

// Foods ticked while checking the sectors against the real fridge, as "food:sector" ->
// the amount that was there when ticked: kept in this browser only, until "Start a new
// check". A tick goes once the amount there changes (eaten, thrown out, moved...), since
// what was checked isn't what's there any more.
const fridgeChecks = new Map();
try {
  const saved = JSON.parse(prefGet("pamela-fridge-checks") || "{}");
  // an older list of keys, without amounts: they take the amount there now
  const pairs = Array.isArray(saved) ? saved.map((k) => [k, null]) : Object.entries(saved);
  for (const [key, q] of pairs) if (typeof key === "string" && (q === null || typeof q === "number")) fridgeChecks.set(key, q);
} catch {
  // a broken value: start with no ticks
}
function saveFridgeChecks() {
  prefSet("pamela-fridge-checks", JSON.stringify(Object.fromEntries(fridgeChecks)));
}
/** Drops the ticks of foods whose amount in that sector changed, or that left it. */
function pruneFridgeChecks() {
  if (!fridgeChecks.size) return;
  const now = new Map();
  for (const sec of state.fridge.sectors) for (const f of sec.foods) if (hasStock(f)) now.set(checkKey(f, sec), f.quantity);
  let changed = false;
  for (const [key, q] of fridgeChecks) {
    const there = now.get(key);
    if (there === undefined || (q !== null && Math.abs(there - q) > 1e-6)) fridgeChecks.delete(key);
    else if (q === null) fridgeChecks.set(key, there);
    else continue;
    changed = true;
  }
  if (changed) saveFridgeChecks();
}
const checkKey = (f, sec) => `${f.food_id}:${sec.id}`;

async function loadFridge() {
  document.title = "Fridge · Pamela";
  try {
    [state.fridge] = await Promise.all([api("GET", "/fridge"), loadShopping()]);
    if (state.editingSectorId && !state.fridge.sectors.some((x) => x.id === state.editingSectorId)) resetSectorForm();
    renderFridge();
  } catch (err) {
    showError(err);
  }
}

function sectorName(sec) {
  return `${sec.emoji ? `${sec.emoji} ` : ""}${sec.name}`;
}
const hasStock = (f) => f.quantity > 1e-6;

/** Where a food is, by sector id ("" = not in a sector): { sec, f } */
function fridgeSpots(foodId) {
  const out = [];
  for (const sec of state.fridge.sectors) for (const f of sec.foods) if (f.food_id === foodId) out.push({ sec, f });
  for (const f of state.fridge.unsorted) if (f.food_id === foodId) out.push({ sec: null, f });
  return out;
}

function fridgeRow(f, sector) {
  const has = hasStock(f);
  const ticked = sector && has && fridgeChecks.has(checkKey(f, sector));
  const tick = sector && has
    ? `<input type="checkbox" data-check="${checkKey(f, sector)}"${ticked ? " checked" : ""} title="Tick it once you've seen it there" aria-label="${esc(f.name)} is there">`
    : "";
  const from = sector ? sector.id : "";
  const canMove = has && state.fridge.sectors.some((x) => !sector || x.id !== sector.id);
  const moveBtn = canMove
    ? `<button type="button" class="row-btn add-to" data-move="${f.food_id}" data-from="${from}" title="Move all or part of it to another sector">${sector ? "Move…" : "Put in…"}</button>`
    : "";
  const out = sector ? `<button type="button" class="row-btn del" data-unplace="${f.food_id}" data-from="${from}" title="Take it out of this sector: to Not in a sector" aria-label="Take ${esc(f.name)} out of ${esc(sector.name)}">✕</button>` : "";
  const toss = has
    ? `<button type="button" class="row-btn icon toss-btn" data-toss="${f.food_id}" data-from="${from}" title="Throw out some of it (or someone else ate it)" aria-label="Throw out some ${esc(f.name)}${sector ? ` from ${esc(sector.name)}` : ""}">🗑️</button>`
    : "";
  const split = f.places > 1 || (sector && f.quantity < f.in_stock - 1e-6);
  const left = has
    ? fmtStock(f.quantity, f, split ? f.in_stock : null)
    : "none left";
  const expired = has && expiryClass(f.next_expiry) === "past";
  return `<li class="${has ? "" : "out"}${ticked ? " ticked" : ""}"${has ? "" : ` title="None left in stock: it comes back here when you buy it again"`}>
    <span class="ff-tick">${tick}</span>
    <span class="ff-name">${expired ? `<button type="button" class="link-btn exp-flag" data-goto-stock="${f.food_id}" title="Past its date: open it in Stock">⚠️</button> ` : ""}${groupEmoji(f.food_group)}${foodLabel(f)}</span>
    <span class="ff-left">${left}</span>
    <span class="ff-meta"><span>${has && f.next_expiry ? expiryBadge(f.next_expiry) : ""}</span><span class="ff-btns">${moveBtn}${toss}${out}</span></span></li>`;
}

/** The foods (or meals in stock) of a list that match the Fridge search (all of them when
 * it's empty). */
function fridgeMatches(foods) {
  const words = searchWords($("#fridge-filter"));
  return words.length ? foods.filter((f) => words.every((w) => fold(`${f.name} ${f.brand ?? ""}`).includes(w))) : foods;
}

/** The meals in stock kept in a sector (null: in none), matching the Fridge search. */
const fridgeMeals = (sectorId) => fridgeMatches((state.fridge.stocked_meals ?? []).filter((m) => m.sector_id === sectorId));

/** A meal in stock, in its sector's list: it moves whole. */
function fridgeMealRow(m, sector) {
  const canMove = state.fridge.sectors.some((x) => !sector || x.id !== sector.id);
  const move = canMove
    ? `<button type="button" class="row-btn add-to" data-move-meal="${m.id}" title="Move it to another sector">${sector ? "Move…" : "Put in…"}</button>`
    : "";
  const out = sector ? `<button type="button" class="row-btn del" data-unplace-meal="${m.id}" title="Take it out of this sector: to Not in a sector" aria-label="Take ${esc(m.name)} out of ${esc(sector.name)}">✕</button>` : "";
  const expired = expiryClass(m.expires_on) === "past";
  return `<li class="ff-meal"${expired ? ' title="Past its date"' : ""}>
    <span class="ff-tick"></span>
    <span class="ff-name">${expired ? "⚠️ " : ""}🍱 <a href="#/stock" title="A meal you made, in Stock">${esc(m.name)}</a></span>
    <span class="ff-left">${servingsText(m.left)}</span>
    <span class="ff-meta"><span>${m.expires_on ? expiryBadge(m.expires_on) : ""}</span><span class="ff-btns">${move}<button type="button" class="row-btn icon toss-btn" data-toss-meal="${m.id}" title="Throw out some of it" aria-label="Throw out some of ${esc(m.name)}">🗑️</button>${out}</span></span></li>`;
}
const ofCount = (shown, all) => (shown === all ? `(${all})` : `(${shown} of ${all})`);

function renderFridge() {
  const fr = state.fridge;
  if (!fr) return;
  pruneFridgeChecks();
  const { sectors, unsorted } = fr;
  renderExpiredAlert($("#fridge-alert"), fridgeExpired());
  const unsortedShown = fridgeMatches(unsorted);
  const unsortedMeals = fridgeMeals(null);
  const allUnsortedMeals = (fr.stocked_meals ?? []).filter((m) => m.sector_id == null);
  const searching = !!$("#fridge-filter").value.trim();
  // "Not in a sector" is the first card of the grid, like a sector but without its
  // buttons: it isn't one (it can't be renamed, moved or deleted, and it's always used last).
  const unsortedList = unsortedShown.length || unsortedMeals.length
    ? (sectors.length ? "" : `<li class="empty">Add a sector (at the bottom of the page) to put these in.</li>`) + unsortedMeals.map((m) => fridgeMealRow(m, null)).join("") + unsortedShown.map((f) => fridgeRow(f, null)).join("")
    : unsorted.length || allUnsortedMeals.length
    ? `<li class="empty">No matches</li>`
    : `<li class="empty">${sectors.some((x) => x.foods.some(hasStock)) || fr.stocked_meals?.length ? "Everything in stock has its sector." : "Nothing in stock. Add a cart in Carts, under the Food menu."}</li>`;
  const unsortedCard = searching && !unsortedShown.length && !unsortedMeals.length // hidden like sectors with no match
    ? ""
    : `<section class="card sector-card unsorted-card" aria-label="Not in a sector">
        <div class="sector-top"><h3>📥 Not in a sector <span class="count">${ofCount(unsortedShown.length + unsortedMeals.length, unsorted.length + allUnsortedMeals.length)}</span></h3></div>
        <ul class="fridge-foods">${unsortedList}</ul>
      </section>`;

  $("#sectors-count").textContent = sectors.length ? `(${sectors.length})` : "";
  const placed = sectors.flatMap((x) => x.foods.filter(hasStock).map((f) => checkKey(f, x)));
  const ticked = placed.filter((k) => fridgeChecks.has(k)).length;
  const prog = $("#fridge-progress");
  prog.textContent = placed.length ? (ticked === placed.length ? `✅ All ${placed.length} checked` : `✓ ${ticked} of ${placed.length} checked`) : "";
  prog.classList.toggle("done", placed.length > 0 && ticked === placed.length);
  $("#fridge-reset-checks").hidden = !ticked;

  renderRecentlyOut(fr.recently_out || [], searching);

  if (!sectors.length) {
    $("#sector-list").innerHTML = unsortedCard + `<p class="empty-note">No sectors yet. Add one for each shelf, drawer or cupboard where you keep food, with the form at the bottom of the page.</p>`;
    return;
  }
  const html = sectors
    .map((sec, i) => {
      const here = sec.foods.filter(hasStock);
      const shown = fridgeMatches(sec.foods);
      const meals = fridgeMeals(sec.id);
      const allMeals = (fr.stocked_meals ?? []).filter((m) => m.sector_id === sec.id);
      if (searching && !shown.length && !meals.length) return ""; // the search hides sectors with no match
      const done = here.length && here.every((f) => fridgeChecks.has(checkKey(f, sec)));
      const addable = [
        ["Not in a sector", "", unsorted],
        ...sectors.filter((x) => x.id !== sec.id).map((x) => [sectorName(x), x.id, x.foods.filter(hasStock)]),
      ].filter(([, , list]) => list.length);
      const otherMeals = (fr.stocked_meals ?? []).filter((m) => m.sector_id !== sec.id);
      const add = addable.length || otherMeals.length
        ? `<label class="sector-add"><span class="sr">Add a food to ${esc(sec.name)}</span><select data-add-to="${sec.id}">
            <option value="">+ Add a food from your stock…</option>
            ${otherMeals.length ? `<optgroup label="🍱 Meals in stock">${otherMeals.map((m) => `<option value="meal:${m.id}">${esc(m.name)} · ${servingsText(m.left)}</option>`).join("")}</optgroup>` : ""}
            ${addable.map(([label, from, list]) => `<optgroup label="${esc(label)}">${list.map((f) => `<option value="${f.food_id}:${from}">${esc(f.name)}${f.brand ? ` (${esc(f.brand)})` : ""} · ${fmtQty(f.quantity)} ${esc(f.unit)}</option>`).join("")}</optgroup>`).join("")}
          </select></label>`
        : "";
      return `<section class="card sector-card${sec.id === state.editingSectorId ? " editing" : ""}${done ? " checked" : ""}" aria-label="${esc(sec.name)}">
        <div class="sector-top">
          <h3>${esc(sectorName(sec))} <span class="count">${ofCount(fridgeMatches(here).length + meals.length, here.length + allMeals.length)}</span></h3>
          <button type="button" class="row-btn" data-sector-move="${sec.id}" data-dir="-1" title="Move up" aria-label="Move ${esc(sec.name)} up"${i === 0 ? " disabled" : ""}>↑</button>
          <button type="button" class="row-btn" data-sector-move="${sec.id}" data-dir="1" title="Move down" aria-label="Move ${esc(sec.name)} down"${i === sectors.length - 1 ? " disabled" : ""}>↓</button>
          <button type="button" class="row-btn icon" data-edit-sector="${sec.id}" title="Rename" aria-label="Rename ${esc(sec.name)}">${PENCIL}</button>
          <button type="button" class="row-btn del" data-del-sector="${sec.id}" title="Delete" aria-label="Delete ${esc(sec.name)}">✕</button>
        </div>
        <ul class="fridge-foods">${shown.length || meals.length ? meals.map((m) => fridgeMealRow(m, sec)).join("") + shown.map((f) => fridgeRow(f, sec)).join("") : `<li class="empty">Empty</li>`}</ul>
        ${add}
      </section>`;
    })
    .join("");
  $("#sector-list").innerHTML = unsortedCard + (html || `<p class="empty-note">No sector has a match.</p>`);
  if (searching) $("#sectors-count").textContent = ofCount(sectors.filter((x) => fridgeMatches(x.foods).length || fridgeMeals(x.id).length).length, sectors.length);
}

/** Foods that ran out in the last 30 days, newest first; the search filters them too. */
function renderRecentlyOut(all, searching) {
  const rows = fridgeMatches(all);
  const card = $(".recent-out-card");
  card.hidden = searching && !rows.length;
  $("#recent-out-count").textContent = all.length ? ofCount(rows.length, all.length) : "";
  $("#recent-out-list").innerHTML = rows.length
    ? rows
        .map((it) => {
          const d = daysBetween(it.ran_out_on, todayISO());
          const when = d === 0 ? "today" : d === 1 ? "yesterday" : `${d} d ago`;
          const where = it.sector ? ` · last eaten from ${it.emoji ? `${esc(it.emoji)} ` : ""}${esc(it.sector)}` : "";
          return `<li><span>${groupEmoji(it.food_group)}${foodLabel(it)}</span>
            <span class="ranout-btns"><small title="${fmtDay(it.ran_out_on)}">ran out ${when}${where}</small>${listButton(it.food_id, it.name, true)}</span></li>`;
        })
        .join("")
    : `<li class="empty">Nothing ran out in the last 30 days.</li>`;
}

/** Foods in the Fridge whose earliest date is past, once each. */
function fridgeExpired() {
  const seen = new Map();
  for (const f of [...state.fridge.sectors.flatMap((x) => x.foods), ...state.fridge.unsorted]) {
    if (f.in_stock > 1e-6 && expiryClass(f.next_expiry) === "past" && !seen.has(f.food_id)) seen.set(f.food_id, f);
  }
  return [...seen.values()].map((f) => ({ food_id: f.food_id, name: f.name, brand: f.brand, expires_on: f.next_expiry }));
}

function resetSectorForm() {
  $("#sector-form").reset();
  state.editingSectorId = null;
  $("#sector-form-h").textContent = "🧊 New sector";
  $("#sector-submit").textContent = "Add sector";
  $("#sector-cancel").hidden = true;
  renderFridge();
}

function editSector(id) {
  const sec = state.fridge.sectors.find((x) => x.id === id);
  if (!sec) return;
  state.editingSectorId = id;
  const el = $("#sector-form").elements;
  el.name.value = sec.name;
  el.emoji.value = sec.emoji;
  $("#sector-form-h").textContent = "🧊 Rename sector";
  $("#sector-submit").textContent = "Update sector";
  $("#sector-cancel").hidden = false;
  renderFridge();
  $(".sector-form-card").scrollIntoView({ block: "nearest", behavior: "smooth" });
  el.name.focus({ preventScroll: true });
}

async function submitSector(ev) {
  ev.preventDefault();
  const v = formValues(ev.currentTarget);
  const body = { name: v.name.trim(), emoji: (v.emoji || "").trim() };
  if (!body.name) return;
  try {
    if (state.editingSectorId) await api("PUT", `/fridge/sectors/${state.editingSectorId}`, body);
    else await api("POST", "/fridge/sectors", body);
    state.fridge = await api("GET", "/fridge");
    resetSectorForm();
    $("#sector-form").elements.name.focus();
  } catch (err) {
    showError(err);
  }
}

async function deleteSector(id) {
  const sec = state.fridge.sectors.find((x) => x.id === id);
  if (!sec) return;
  const ok = await confirmDialog({
    title: "🗑️ Delete this sector?",
    body: `<p><b>${esc(sectorName(sec))}</b> leaves the Fridge tab. ${sec.foods.length ? "What's in it goes to <i>Not in a sector</i>; " : ""}nothing leaves Food items or your stock.</p>`,
    ok: "Delete sector",
  });
  if (!ok) return;
  try {
    await api("DELETE", `/fridge/sectors/${id}`);
    if (state.editingSectorId === id) state.editingSectorId = null;
    await loadFridge();
    if (!state.editingSectorId) resetSectorForm();
  } catch (err) {
    showError(err);
  }
}

async function moveSector(id, dir) {
  const ids = state.fridge.sectors.map((x) => x.id);
  const i = ids.indexOf(id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= ids.length) return;
  [ids[i], ids[j]] = [ids[j], ids[i]];
  try {
    state.fridge = await api("PUT", "/fridge/order", { ids });
    renderFridge();
    $(`[data-sector-move="${id}"][data-dir="${dir}"]`)?.focus();
  } catch (err) {
    showError(err);
  }
}

async function moveFood(foodId, from, to, quantity = null) {
  try {
    state.fridge = await api("POST", "/fridge/move", { food_id: foodId, from_sector_id: from, to_sector_id: to, quantity });
    renderFridge();
    return true;
  } catch (err) {
    showError(err);
    return false;
  }
}

// moving --------------------------------------------------------------------------------

let moving = null; // { f, from } (a food) or { meal } (a meal in stock) while the dialog is open
let moveInPacks = false; // the last choice of the move dialog's units/packs toggle, for foods with a package

/** Whether the move dialog counts in packs (only for a food with a package size). */
const movePacks = () => !!(moving?.f?.package_qty && $("#move-form").elements.mode.value === "pack");
const round2 = (x) => Math.round(x * 100) / 100;

/** What the move dialog's amount means, in the food's unit: { q, all }; q is null if empty. */
function moveAmount() {
  const { f } = moving;
  const v = num($("#move-form").elements.quantity.value);
  if (v == null) return { q: null, all: false };
  // in packs the box shows 2 decimals, so "all" is judged in packs
  if (movePacks()) return { q: v * f.package_qty, all: v >= f.quantity / f.package_qty - 0.005 };
  return { q: v, all: v >= f.quantity - 0.005 };
}

/** Puts ``q`` (in the food's unit) in the amount box, in the units or packs shown. */
function setMoveAmount(q) {
  const { f } = moving;
  const el = $("#move-form").elements;
  el.quantity.value = q == null ? "" : round2(movePacks() ? q / f.package_qty : q);
  el.quantity.max = round2(movePacks() ? f.quantity / f.package_qty : f.quantity);
}

/** The quick amounts, labelled in the units or packs shown. */
function renderMoveChips() {
  const { f } = moving;
  const packs = movePacks();
  const chips = [["All", f.quantity], ["Half", f.quantity / 2]];
  if (f.package_qty && f.package_qty < f.quantity - 1e-6) {
    if (packs) chips.push(["½ pack", f.package_qty / 2]);
    chips.push(["1 pack", f.package_qty]);
  }
  const small = (q) => (packs ? `${fmt(q / f.package_qty, 2)} pack${Math.abs(q / f.package_qty - 1) < 0.005 ? "" : "s"}` : `${fmtQty(q)} ${esc(f.unit)}`);
  $("#move-chips").innerHTML = chips
    .map(([label, q]) => `<button type="button" class="chip" data-move-q="${q}">${label} <small>${small(q)}</small></button>`)
    .join("");
}

/** Puts a meal in stock in a sector (null: in none): it moves whole. */
async function moveMeal(id, to) {
  const m = state.fridge.stocked_meals.find((x) => x.id === id);
  if (!m) return false;
  try {
    await api("PUT", `/stocked-meals/${id}`, { name: m.name, servings: m.servings, expires_on: m.expires_on, sector_id: to });
    state.fridge = await api("GET", "/fridge");
    renderFridge();
    loadSavedMeals().catch(showError); // the Day tab's meal picker shows where it is
    return true;
  } catch (err) {
    showError(err);
    return false;
  }
}

/** Opens the move dialog for a meal in stock: no amount, it moves whole. */
function openMoveMeal(id) {
  const m = state.fridge.stocked_meals.find((x) => x.id === id);
  if (!m) return;
  moving = { meal: m };
  $("#move-dialog").classList.add("move-dialog-meal");
  $("#move-to").innerHTML = state.fridge.sectors.filter((x) => x.id !== m.sector_id).map((x) => `<option value="${x.id}">${esc(sectorName(x))}</option>`).join("");
  $("#move-h").textContent = m.sector_id == null ? "📥 Put in a sector" : "↔️ Move to another sector";
  $("#move-what").innerHTML = `🍱 ${esc(m.name)}: ${servingsText(m.left)} ${m.sector_name ? `in ${esc(m.sector_emoji ? `${m.sector_emoji} ${m.sector_name}` : m.sector_name)}` : "not in a sector"}.`;
  $("#move-hint").textContent = "All of it goes there.";
  $("#move-dialog").showModal();
  $("#move-to").focus();
}

/** Opens the move dialog for what's of a food in ``from`` (null = not in a sector). */
function openMove(foodId, from, to = null) {
  const spot = fridgeSpots(foodId).find((x) => (x.sec ? x.sec.id : null) === from);
  if (!spot || !hasStock(spot.f)) return;
  const f = spot.f;
  moving = { f, from };
  $("#move-dialog").classList.remove("move-dialog-meal");
  const el = $("#move-form").elements;
  const targets = state.fridge.sectors.filter((x) => x.id !== from);
  $("#move-to").innerHTML = targets.map((x) => `<option value="${x.id}">${esc(sectorName(x))}</option>`).join("");
  if (to != null) $("#move-to").value = String(to);
  $("#move-h").textContent = from == null ? "📥 Put in a sector" : "↔️ Move to another sector";
  $("#move-what").innerHTML = `${foodLabel(f)}: ${fmtQty(f.quantity)} ${esc(f.unit)} ${spot.sec ? `in ${esc(sectorName(spot.sec))}` : "not in a sector"}.`;
  $("#move-unit").textContent = f.unit;
  // a food with a package size can be counted in packs too
  const hasPack = !!f.package_qty;
  $("#move-unit").hidden = hasPack;
  $("#move-mode").hidden = !hasPack;
  $(".move-qty", $("#move-form")).classList.toggle("span2", hasPack);
  $("#move-mode-unit").textContent = f.unit;
  el.mode.value = hasPack && moveInPacks ? "pack" : "unit";
  setMoveAmount(f.quantity);
  renderMoveChips();
  updateMoveHint();
  $("#move-dialog").showModal();
  el.quantity.select();
}

function updateMoveHint() {
  if (!moving || moving.meal) return;
  const { f, from } = moving;
  const { q, all } = moveAmount();
  let hint;
  if (from == null) hint = all ? "It all goes there." : "That amount goes there; the rest stays out of any sector.";
  else hint = all ? "All of it moves there." : "That amount moves there; the rest stays here.";
  // in packs, say how much that is in the food's unit
  if (movePacks() && q != null && q > 0) hint = `${fmtQty(all ? f.quantity : q)} ${f.unit}. ${hint}`;
  $("#move-hint").textContent = hint;
}

async function submitMove(ev) {
  ev.preventDefault();
  if (!moving) return;
  const el = ev.currentTarget.elements;
  if (moving.meal) {
    const to = num(el.to.value);
    if (to == null) return toast("Pick a sector", true);
    if (await moveMeal(moving.meal.id, to)) {
      $("#move-dialog").close();
      moving = null;
    }
    return;
  }
  const { f, from } = moving;
  const { q, all } = moveAmount(); // all of it: let the server take the exact amount
  const to = num(el.to.value);
  if (!q || q <= 0) return toast("Enter how much to move", true);
  if (!all && q > f.quantity + 0.005) {
    const there = movePacks() ? `${fmt(f.quantity / f.package_qty, 2)} packs (${fmtQty(f.quantity)} ${f.unit})` : `${fmtQty(f.quantity)} ${f.unit}`;
    return toast(`There are only ${there} there`, true);
  }
  if (to == null) return toast("Pick a sector", true);
  if (await moveFood(f.food_id, from, to, all ? null : round2(q))) {
    $("#move-dialog").close();
    moving = null;
  }
}

// expired -------------------------------------------------------------------------------

/** The red warning on top of Stock and Fridge: foods in stock past their date, each
 * a link to its row in In stock. */
function renderExpiredAlert(el, foods) {
  el.hidden = !foods.length;
  if (!foods.length) return (el.innerHTML = "");
  foods.sort((a, b) => a.expires_on.localeCompare(b.expires_on) || collator.compare(a.name, b.name));
  const n = foods.length;
  el.innerHTML = `⚠️ <b>${n === 1 ? "1 food is" : `${n} foods are`} past ${n === 1 ? "its" : "their"} date:</b> ` +
    foods
      .map((f) => {
        const d = daysBetween(f.expires_on, todayISO());
        return `<button type="button" class="link-btn" data-goto-stock="${f.food_id}" title="Open it in Stock, In stock">${esc(f.name)}</button> <small>(${d === 0 ? "today" : `${d} d ago`})</small>`;
      })
      .join(", ") +
    `. <small>Click one to see it in Stock: take out what went off with <b>Take out</b>, or fix the date in its cart.</small>`;
}

/** The Day tab's two warnings, today only: foods in stock close to the expiry date
 * entered for them (red), and those probably close to it, going by how long they
 * usually last (orange). Each names all its foods. */
function renderExpiryWarnings() {
  const w = state.dayData?.expiry_warnings ?? {};
  const when = (iso) => {
    const d = daysBetween(todayISO(), iso);
    return d < 0 ? `${-d} d ago` : d === 0 ? "today" : d === 1 ? "tomorrow" : `in ${d} d`;
  };
  for (const kind of ["known", "expected"]) {
    const foods = w[kind] ?? [];
    const el = $(`#day-expiry-${kind}`);
    el.hidden = !foods.length;
    if (!foods.length) {
      el.innerHTML = "";
      continue;
    }
    const n = foods.length;
    const known = kind === "known";
    const past = foods.filter((f) => f.expires_on < todayISO()).length;
    const its = n === 1 ? "its expiry date" : "their expiry dates";
    const close = past === n ? "past" : past ? "close to or past" : "close to";
    const title = known
      ? `${n === 1 ? "1 food is" : `${n} foods are`} ${close} ${its}:`
      : `${n === 1 ? "1 food is" : `${n} foods are`} probably ${close} ${its}:`;
    const names = foods.map((f) =>
      `<button type="button" class="link-btn" data-goto-stock="${f.food_id}" title="${known ? "Expires" : "Expected to expire"} ${f.expires_on}. Open it in Stock">${esc(f.name)}</button>${f.brand ? ` <span class="brand-tag">${esc(f.brand)}</span>` : ""} <small>(${known ? "" : "≈ "}${when(f.expires_on)})</small>`
    );
    el.innerHTML = `<p>${known ? "⚠️" : "⏳"} <b>${title}</b> ${names.join(", ")}.${known ? "" : ` <small>No date was entered: this goes by how long ${n === 1 ? "it usually lasts" : "they usually last"}.</small>`}</p>
      <button type="button" class="btn" data-ignore-expiry="${kind}" title="Hide it until tomorrow">Ignore for today</button>`;
  }
}

async function ignoreExpiryWarning(kind) {
  const foods = state.dayData?.expiry_warnings?.[kind] ?? [];
  if (!foods.length) return;
  try {
    await api("POST", "/expiry-warnings/ignore", { kind, lot_ids: foods.flatMap((f) => f.lot_ids) });
    toast("Ignored until tomorrow");
    await loadDay();
  } catch (err) {
    showError(err);
  }
}

/** Shows a food's row in In stock, opening the Stock tab first when needed. */
function gotoStock(foodId) {
  state.focusFood = foodId;
  if (state.view !== "stock") showView("stock");
  else focusStockRow();
}
function focusStockRow() {
  const id = state.focusFood;
  if (id == null) return;
  let row = $(`tr[data-stock-food="${id}"]`);
  if (!row && $("#stock-filter").value) {
    $("#stock-filter").value = ""; // the filter hides it
    renderGroceries();
    row = $(`tr[data-stock-food="${id}"]`);
  }
  state.focusFood = null;
  if (!row) return;
  row.scrollIntoView({ block: "center", behavior: "smooth" });
  const rows = [row, ...siblingLots(row)]; // the food and what's left of each cart
  for (const tr of rows) tr.classList.remove("flash");
  void row.offsetWidth; // restart the animation
  for (const tr of rows) tr.classList.add("flash");
}
function siblingLots(row) {
  const out = [];
  for (let r = row.nextElementSibling; r && r.classList.contains("stock-lot"); r = r.nextElementSibling) out.push(r);
  return out;
}

function wireFridge() {
  $("#sector-form").addEventListener("submit", submitSector);
  $("#sector-cancel").addEventListener("click", resetSectorForm);
  $("#fridge-filter").addEventListener("input", renderFridge);
  $("#fridge-reset-checks").addEventListener("click", () => {
    fridgeChecks.clear();
    saveFridgeChecks();
    renderFridge();
  });
  const fromOf = (t) => (t.dataset.from === "" ? null : Number(t.dataset.from));
  $("#view-fridge").addEventListener("click", (e) => {
    const t = e.target.closest("[data-sector-move], [data-edit-sector], [data-del-sector], [data-unplace], [data-move], [data-move-meal], [data-unplace-meal], [data-toss], [data-toss-meal]");
    if (!t) return;
    if (t.dataset.toss) return openTakeOutOfSector(Number(t.dataset.toss), fromOf(t));
    if (t.dataset.tossMeal) return openThrowOutMeal(Number(t.dataset.tossMeal));
    if (t.dataset.moveMeal) return openMoveMeal(Number(t.dataset.moveMeal));
    if (t.dataset.unplaceMeal) return moveMeal(Number(t.dataset.unplaceMeal), null);
    if (t.dataset.sectorMove) return moveSector(Number(t.dataset.sectorMove), Number(t.dataset.dir));
    if (t.dataset.editSector) return editSector(Number(t.dataset.editSector));
    if (t.dataset.delSector) return deleteSector(Number(t.dataset.delSector));
    if (t.dataset.unplace) return moveFood(Number(t.dataset.unplace), fromOf(t), null);
    if (t.dataset.move) return openMove(Number(t.dataset.move), fromOf(t));
  });
  $("#view-fridge").addEventListener("change", (e) => {
    const t = e.target;
    if (t.dataset.check) {
      if (t.checked) {
        const [food, sec] = t.dataset.check.split(":").map(Number);
        const f = state.fridge.sectors.find((x) => x.id === sec)?.foods.find((x) => x.food_id === food);
        fridgeChecks.set(t.dataset.check, f ? f.quantity : null);
      } else fridgeChecks.delete(t.dataset.check);
      saveFridgeChecks();
      renderFridge();
      $(`[data-check="${t.dataset.check}"]`)?.focus();
      return;
    }
    if (t.dataset.addTo && t.value.startsWith("meal:")) {
      const id = Number(t.value.slice(5));
      t.value = "";
      return moveMeal(id, Number(t.dataset.addTo));
    }
    if (t.dataset.addTo && t.value) {
      const [food, from] = t.value.split(":");
      t.value = "";
      openMove(Number(food), from === "" ? null : Number(from), Number(t.dataset.addTo));
    }
  });
  // the red warnings, in both tabs
  document.addEventListener("click", (e) => {
    const t = e.target.closest("[data-goto-stock]");
    if (t) gotoStock(Number(t.dataset.gotoStock));
  });
  $("#view-day").addEventListener("click", (e) => {
    const t = e.target.closest("[data-ignore-expiry]");
    if (t) ignoreExpiryWarning(t.dataset.ignoreExpiry);
  });

  $("#move-form").addEventListener("submit", submitMove);
  $("#move-form").addEventListener("input", (e) => {
    if (e.target.name !== "mode" || !moving?.f) return updateMoveHint();
    // switching units ⇄ packs keeps the amount, shown the other way
    const { f } = moving;
    const v = num(e.target.form.elements.quantity.value);
    const wasPacks = e.target.value === "unit";
    let q = v == null ? null : wasPacks ? v * f.package_qty : v;
    if (q != null && q >= f.quantity - 0.005 * (wasPacks ? f.package_qty : 1)) q = f.quantity; // "all" stays all
    moveInPacks = !wasPacks;
    setMoveAmount(q);
    renderMoveChips();
    updateMoveHint();
  });
  $("#move-dialog").addEventListener("close", () => (moving = null));
  $("#move-chips").addEventListener("click", (e) => {
    const c = e.target.closest("[data-move-q]");
    if (!c) return;
    const input = $("#move-form").elements.quantity;
    setMoveAmount(Number(c.dataset.moveQ));
    updateMoveHint();
    input.focus();
  });
}

// --- meals view ------------------------------------------------------------------

let smTable;

async function loadMealsView() {
  document.title = "Meals · Pamela";
  try {
    await loadSavedMeals();
    renderSavedMeals();
    smTable.render();
    if (state.focusRow != null) goToMeal(state.focusRow);
    state.focusRow = null;
  } catch (err) {
    showError(err);
  }
}

/** "🍱 3 servings in stock": what's left of this meal, made and kept for later. */
function stockedOf(sm) {
  const left = state.stockedMeals.filter((m) => m.saved_meal_id === sm.id).reduce((a, m) => a + m.left, 0);
  return left > 1e-9 ? ` <a class="sm-stocked" href="#/stock" title="Made and kept in your stock: eat it from the Day tab (Meal)">🍱 ${servingsText(left)} in stock</a>` : "";
}

/** "120 g rice" for what a meal still needs. */
function missingText(it) {
  return `${fmtQty(it.missing)} ${it.unit} ${it.name}`;
}

/** Whether Groceries hold enough for a meal, and what's short. */
function availability(sm) {
  const short = sm.items.filter((it) => it.missing > 0);
  if (!short.length) return `<p class="sm-avail ok">✅ You have everything to make it</p>`;
  const what = short.map((it) => esc(missingText(it))).join(", ");
  return `<p class="sm-avail short">🛒 Missing: ${what}</p>`;
}

function renderSavedMeals() {
  const all = state.savedMeals;
  const onlyReady = $("#sm-only-ready").checked;
  const words = searchWords($("#sm-filter"));
  const tagLabel = (k) => allTags().find((t) => t.key === k)?.label ?? k;
  const hay = (sm) => fold([
    sm.name, sm.recipe ?? "", ...(sm.tags ?? []).map(tagLabel),
    ...sm.items.flatMap((it) => [it.name, it.brand ?? "", ...(it.options ?? []).flatMap((f) => [f.name, f.brand ?? ""])]),
  ].join(" "));
  const list = all.filter((sm) => (!onlyReady || sm.can_make) && (!words.length || words.every((w) => hay(sm).includes(w))));
  const ready = all.filter((sm) => sm.can_make).length;
  $("#sm-count").textContent = list.length === all.length ? `(${all.length})` : `(${list.length} of ${all.length})`;
  $("#sm-only-ready").nextElementSibling.textContent = `Only what I can make now${all.length ? ` (${ready})` : ""}`;
  if (!list.length) {
    $("#sm-list").innerHTML = !all.length
      ? `<p class="empty-note">No meals yet. Add foods with the form, or press <b>☆ save</b> on a meal in the Day tab.</p>`
      : words.length
      ? `<p class="empty-note">No meal${onlyReady ? " you can make now" : ""} matches “${esc($("#sm-filter").value.trim())}”.</p>`
      : `<p class="empty-note">Your groceries aren't enough for any of your meals right now.</p>`;
    return;
  }
  $("#sm-list").innerHTML = list
    .map((sm) => {
      const t = sm.totals;
      const food = (it) => {
        const title = it.missing > 0
          ? `${fmtQty(it.in_stock)} ${it.unit} in stock: ${fmtQty(it.missing)} ${it.unit} short`
          : `${fmtQty(it.in_stock)} ${it.unit} in stock`;
        const any = it.is_meta
          ? ` <span class="meta-pill" title="${esc(it.options.length ? `Any of: ${it.options.map((f) => f.brand ? `${f.name} (${f.brand})` : f.name).join(", ")}` : "No food is one of it yet")}">🔀 any</span>`
          : "";
        return `<li class="${it.missing > 0 ? "short" : ""}" title="${esc(title)}"><span>${groupEmoji(it.food_group)}${esc(it.name)}${any}${it.kcal_missing ? ` <span class="warn-kcal" title="No kcal entered yet for this food: counted as 0">⚠</span>` : ""}</span><span class="n">${it.missing > 0 ? "⚠ " : "✓ "}${fmtQty(it.quantity)} ${esc(it.unit)}</span></li>`;
      };
      return `<article class="sm-card${sm.id === state.editingSavedMealId ? " editing" : ""}" id="sm-card-${sm.id}">
        <div class="sm-top">
          <h3>${favButton("sm", sm)}${esc(sm.name)} <span class="sm-place" title="${PLACES[sm.place].title}">${PLACES[sm.place].emoji} ${PLACES[sm.place].label}</span>${stockedOf(sm)}</h3>
          ${usualMeals(sm).length ? `<span class="sm-fors">${usualMeals(sm).map((m) => `<span class="sm-for">${esc(mealLabel(m))}</span>`).join("")}</span>` : ""}
        </div>
        ${tagPills(sm.tags)}
        <ul class="sm-foods">${sm.items.map(food).join("")}</ul>
        <div class="sm-tot"><b>${fmt(t.kcal)}</b> kcal · ${MACROS.map((m) => `${m.short} ${fmt(t[m.key])}`).join(" · ")}</div>
        ${availability(sm)}
        ${sm.recipe ? `<details class="sm-recipe"><summary>📝 Recipe</summary><p>${esc(sm.recipe)}</p></details>` : ""}
        <div class="sm-actions">
          <button type="button" class="btn" data-use-sm="${sm.id}" title="Open today with this meal as a draft">Use today</button>
          ${sm.can_make ? "" : `<button type="button" class="row-btn add-to" data-buy-sm="${sm.id}" title="Put what's missing in the cart in Carts">+ Buy missing</button>`}
          <button type="button" class="row-btn icon" data-edit-sm="${sm.id}" title="Edit" aria-label="Edit ${esc(sm.name)}">${PENCIL}</button>
          <button type="button" class="row-btn del" data-del-sm="${sm.id}" aria-label="Delete ${esc(sm.name)}">✕</button>
        </div>
      </article>`;
    })
    .join("");
}

/** Scrolls to a meal's card and flashes it, showing all meals if the filter hides it. */
function goToMeal(id) {
  if (!document.getElementById(`sm-card-${id}`) && ($("#sm-only-ready").checked || $("#sm-filter").value)) {
    $("#sm-only-ready").checked = false; // just for now: the saved preference stays
    $("#sm-filter").value = "";
    renderSavedMeals();
  }
  const card = document.getElementById(`sm-card-${id}`);
  if (!card) return toast("That meal isn't in Meals anymore", true);
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  card.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "center" });
  card.classList.remove("flash");
  void card.offsetWidth; // restart the animation
  card.classList.add("flash");
}

/** Adds what a meal is short of to the cart being filled in, in whole packs when the
 * food has a package size, and opens Carts. */
function buyMissing(id) {
  const sm = state.savedMeals.find((x) => x.id === id);
  if (!sm) return;
  // A meta food is bought as its most used food; one with no foods yet can't be.
  const short = sm.items
    .filter((it) => it.missing > 0)
    .map((it) => (it.is_meta ? it.options[0] && { ...it.options[0], missing: it.missing } : { ...it, id: it.food_id }));
  const can = short.filter(Boolean);
  for (const f of can) {
    const q = f.package_qty ? Math.ceil(f.missing / f.package_qty - 1e-6) * f.package_qty : f.missing;
    addTripItem({ id: f.id, name: f.name, brand: f.brand, unit: f.unit, package_qty: f.package_qty, basis_qty: f.basis_qty }, q);
  }
  const skipped = short.length - can.length;
  toast(`${can.length} food${can.length === 1 ? "" : "s"} added to the cart${skipped ? ` (${skipped} meta food${skipped === 1 ? " has" : "s have"} no foods to buy yet)` : ""}`);
  showView("carts");
}

function resetSmForm() {
  $("#sm-form").reset();
  state.smItems = [];
  state.editingSavedMealId = null;
  $("#sm-form-h").textContent = "New meal";
  $("#sm-submit").textContent = "Save meal";
  $("#sm-cancel").hidden = true;
  smTable.render();
  renderSavedMeals();
}

function editSavedMeal(id) {
  const sm = state.savedMeals.find((x) => x.id === id);
  if (!sm) return;
  state.editingSavedMealId = id;
  state.smItems = sm.items.map(itemFromSaved);
  const el = $("#sm-form").elements;
  el.name.value = sm.name;
  setUsualMeals(sm.default_meals);
  el.place.value = sm.place;
  el.recipe.value = sm.recipe || "";
  $("#sm-form-h").textContent = "Edit meal";
  $("#sm-submit").textContent = "Update meal";
  $("#sm-cancel").hidden = false;
  smTable.render();
  renderSavedMeals();
  el.name.focus();
}

async function submitSavedMeal(ev) {
  ev.preventDefault();
  const v = formValues(ev.currentTarget);
  if (!state.smItems.length) {
    toast("Add at least one food", true);
    $("#sm-search").focus();
    return;
  }
  const bad = state.smItems.findIndex((it) => !(it.quantity > 0));
  if (bad >= 0) {
    toast(`Enter an amount for ${state.smItems[bad].name}`, true);
    return;
  }
  const body = {
    name: v.name.trim(),
    default_meals: usualMealsTicked(),
    items: state.smItems.map((it) => ({ food_id: it.food_id, quantity: it.quantity })),
    recipe: (v.recipe || "").trim(),
    place: v.place || "home",
  };
  try {
    if (state.editingSavedMealId) {
      await api("PUT", `/saved-meals/${state.editingSavedMealId}`, body);
      toast("Meal updated");
    } else {
      await api("POST", "/saved-meals", body);
      toast("Meal added");
    }
    await loadSavedMeals();
    resetSmForm();
  } catch (err) {
    showError(err);
  }
}

async function toggleFavoriteMeal(id) {
  const sm = state.savedMeals.find((x) => x.id === id);
  if (!sm) return;
  try {
    await api("PUT", `/saved-meals/${id}/favorite`, { favorite: !sm.favorite });
    await loadSavedMeals(); // favorites first, as the server orders them
    renderSavedMeals();
    $(`#sm-card-${id} [data-fav-sm]`)?.focus();
    toast(!sm.favorite ? `♥ ${sm.name} is a favorite` : `${sm.name} is no longer a favorite`);
  } catch (err) {
    showError(err);
  }
}

async function deleteSavedMeal(id) {
  const sm = state.savedMeals.find((x) => x.id === id);
  if (!sm) return;
  const ok = await confirmDialog({
    title: "🗑️ Delete this meal?",
    body: `<p><b>${esc(sm.name)}</b> leaves your meals, recipe included. Days you already logged with it don't change.</p>
      <p>This can't be undone.</p>`,
    ok: "Delete meal",
  });
  if (!ok) return;
  try {
    await api("DELETE", `/saved-meals/${id}`);
    if (state.editingSavedMealId === id) resetSmForm();
    await loadSavedMeals();
    renderSavedMeals();
  } catch (err) {
    showError(err);
  }
}

function useSavedMealToday(id) {
  const sm = state.savedMeals.find((x) => x.id === id);
  if (!sm) return;
  setEntryMode("saved");
  $("#saved-pick").value = String(id);
  goDay(todayISO());
  startDraft(sm);
}

// --- settings view (exercise types) ------------------------------------------------

async function loadProfile() {
  state.profile = await api("GET", "/profile");
}

/** Weight for calorie estimates today: the latest logged one, else info/config.toml's. */
function estimateWeight() {
  return state.profile?.estimate_weight_kg ?? state.config.profile.weight_kg;
}

function renderProfile() {
  const p = state.profile;
  const form = $("#profile-form");
  form.elements.gender.value = p.gender;
  form.elements.height_cm.value = p.height_cm ?? "";
  form.elements.birth_date.value = p.birth_date ?? "";
  form.elements.birth_date.max = todayISO();
  const lw = p.last_weight;
  const rows = [
    ["Age", p.age != null ? `${p.age} <small>born ${fmtDay(p.birth_date)}</small>` : `<span class="muted">no date of birth</span>`],
    ["Latest weight", lw ? `${fmt(lw.weight_kg, 1)} kg <small>on ${fmtDay(lw.day)}</small>` : `<span class="muted">none logged yet</span>`],
    ["Used for estimates", `${fmt(p.estimate_weight_kg, 1)} kg${lw ? "" : " <small>(from info/config.toml)</small>"}`],
  ];
  if (lw && p.height_cm) rows.push(["BMI", fmt(lw.weight_kg / (p.height_cm / 100) ** 2, 1)]);
  $("#profile-stats").innerHTML = rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("");
}

/** The references editor: one BMI input per bracket boundary, kg next to it. */
function renderRefsForm(values) {
  const refs = state.bodyRefs;
  if (!refs) return;
  const cut = values ?? refs.cutoffs;
  const groupLabel = { male: "men", female: "women", other: "everyone else" }[refs.gender_group];
  $("#refs-status").textContent = refs.custom
    ? "Using your own values."
    : `Using the defaults for ${groupLabel} (from your gender).`;
  $("#refs-inputs").innerHTML = refs.brackets
    .slice(1)
    .map(
      (b, i) => `<label class="field"><span>${esc(b.label)} from</span>
        <input type="number" name="cut${i}" min="0" step="0.1" inputmode="decimal" value="${cut[i]}" data-cut="${i}">
        <small class="refs-kg" data-kg="${i}"></small></label>`
    )
    .join("");
  checkRefs();
}

/** Validates the inputs (above 0, strictly increasing), shows kg, toggles Save. */
function checkRefs() {
  const inputs = $$("#refs-inputs [data-cut]");
  const vals = inputs.map((el) => num(el.value));
  const h = heightM();
  inputs.forEach((el, i) => {
    $(`[data-kg="${i}"]`).textContent = h && vals[i] > 0 ? `≈ ${fmt(vals[i] * h ** 2, 1)} kg` : "";
  });
  let error = "";
  const bad = new Set();
  vals.forEach((v, i) => {
    const problem =
      v == null || v <= 0
        ? "Every value must be a number above 0."
        : i && vals[i - 1] != null && v <= vals[i - 1]
          ? "Each value must be higher than the one before."
          : "";
    if (problem) {
      bad.add(i);
      error ||= problem;
    }
  });
  inputs.forEach((el, i) => el.setAttribute("aria-invalid", String(bad.has(i))));
  $("#refs-error").textContent = error;
  $("#refs-save").disabled = !!error;
  return error ? null : vals;
}

async function saveRefs(cutoffs) {
  try {
    state.bodyRefs = await api("PUT", "/body-references", { cutoffs });
    renderRefsForm();
    toast(cutoffs ? "References saved" : "Back to your gender's defaults");
  } catch (err) {
    showError(err);
  }
}

async function submitProfile(ev) {
  ev.preventDefault();
  const v = formValues(ev.currentTarget);
  try {
    state.profile = await api("PUT", "/profile", { gender: v.gender, height_cm: num(v.height_cm), birth_date: v.birth_date || null });
    state.bodyRefs = await api("GET", "/body-references"); // the defaults follow the gender
    renderProfile();
    renderRefsForm();
    toast("Profile saved");
  } catch (err) {
    showError(err);
  }
}

async function loadSettings() {
  document.title = `${VIEW_TITLE[state.view] ?? "Settings"} · Pamela`;
  try {
    await Promise.all([
      loadActivityTypes(),
      loadTargets(),
      loadProfile(),
      loadReminders(),
      api("GET", "/body-references").then((r) => (state.bodyRefs = r)),
    ]);
    renderProfile();
    renderRefsForm();
    renderTargets();
    renderTypes();
    updateTypeEmojiPlaceholder();
    fillReminderControls();
    if (!state.editingReminderId) resetReminderForm();
    else renderReminders();
    syncReminderForm();
  } catch (err) {
    showError(err);
  }
}

function renderTypes() {
  const words = searchWords($("#at-filter"));
  const all = state.activityTypes;
  const rows = all.filter((t) => words.every((w) => fold(`${t.name} ${t.category}`).includes(w)));
  $("#at-count").textContent = rows.length === all.length ? `(${all.length})` : `(${rows.length} of ${all.length})`;
  $("#at-categories").innerHTML = [...new Set(all.map((t) => t.category))].map((c) => `<option value="${esc(c)}">`).join("");
  const w = estimateWeight();
  let html = "", cat = null;
  for (const t of rows) {
    if (t.category !== cat) {
      cat = t.category;
      html += `<tr class="group-head"><td colspan="7"><span class="at-emoji" aria-hidden="true">${t.category_icon}</span>${esc(cat)}</td></tr>`;
    }
    html += `<tr class="${t.id === state.editingTypeId ? "editing" : ""}">
      <td><span class="at-emoji${t.emoji ? "" : " inherited"}" aria-hidden="true" title="${t.emoji ? "" : "Group default"}">${t.icon}</span>${esc(t.name)}</td><td class="n">${fmtQty(t.met)}</td><td class="n">${fmt(t.met * w)}</td>
      <td>${t.distance ? "yes" : ""}</td><td class="n">${t.steps_per_min ? fmtQty(t.steps_per_min) : ""}</td><td class="n">${t.uses || ""}</td>
      <td class="act"><button type="button" class="row-btn icon" data-edit-type="${t.id}" title="Edit" aria-label="Edit ${esc(t.name)}">${PENCIL}</button><button type="button" class="row-btn del" data-del-type="${t.id}" aria-label="Delete ${esc(t.name)}">✕</button></td>
    </tr>`;
  }
  $("#at-body").innerHTML = html || `<tr class="empty"><td colspan="7">No matches</td></tr>`;
}

function updateTypeHint() {
  const met = num($("#at-form").elements.met.value);
  const w = estimateWeight();
  $("#at-hint").textContent = met ? `≈ ${fmt(met * w)} kcal per hour at your weight (${fmtQty(w)} kg)` : "";
}

/** The emoji box shows its group's default as a placeholder while it's empty. */
function updateTypeEmojiPlaceholder() {
  const el = $("#at-form").elements;
  const cat = el.category.value.trim();
  const known = state.activityTypes.find((t) => t.category === cat);
  el.emoji.placeholder = known ? known.category_icon : "💪"; // a new group: the server's fallback
}

function resetTypeForm() {
  $("#at-form").reset();
  state.editingTypeId = null;
  $("#at-form-h").textContent = "New exercise type";
  $("#at-submit").textContent = "Add type";
  $("#at-cancel").hidden = true;
  updateTypeHint();
  updateTypeEmojiPlaceholder();
  renderTypes();
}

function editType(id) {
  const t = state.activityTypes.find((x) => x.id === id);
  if (!t) return;
  state.editingTypeId = id;
  const el = $("#at-form").elements;
  el.name.value = t.name;
  el.category.value = t.category;
  el.met.value = t.met;
  el.distance.checked = t.distance;
  el.emoji.value = t.emoji;
  el.steps_per_min.value = t.steps_per_min ?? "";
  updateTypeEmojiPlaceholder();
  $("#at-form-h").textContent = "Edit exercise type";
  $("#at-submit").textContent = "Update type";
  $("#at-cancel").hidden = false;
  updateTypeHint();
  renderTypes();
  el.name.focus();
}

async function submitType(ev) {
  ev.preventDefault();
  const form = ev.currentTarget;
  const v = formValues(form);
  const body = {
    name: v.name.trim(),
    category: v.category.trim(),
    met: num(v.met),
    distance: form.elements.distance.checked,
    emoji: (v.emoji || "").trim(),
    steps_per_min: num(v.steps_per_min),
  };
  try {
    if (state.editingTypeId) {
      await api("PUT", `/activity-types/${state.editingTypeId}`, body);
      toast("Type updated");
    } else {
      await api("POST", "/activity-types", body);
      toast("Type added");
    }
    await loadActivityTypes();
    resetTypeForm();
  } catch (err) {
    showError(err);
  }
}

async function deleteType(id) {
  const t = state.activityTypes.find((x) => x.id === id);
  if (!t) return;
  const ok = await confirmDialog({
    title: "🗑️ Delete this exercise type?",
    body: `<p><b>${esc(t.name)}</b> leaves your exercise types. Activities already logged with it keep their name and kcal.</p>
      <p>This can't be undone.</p>`,
    ok: "Delete type",
  });
  if (!ok) return;
  try {
    await api("DELETE", `/activity-types/${id}`);
    if (state.editingTypeId === id) resetTypeForm();
    await loadActivityTypes();
    renderTypes();
  } catch (err) {
    showError(err);
  }
}

// --- reminders ---------------------------------------------------------------------

/** "1st", "2nd", "23rd", "11th" */
function ordinal(n) {
  const s = n % 100 >= 11 && n % 100 <= 13 ? "th" : { 1: "st", 2: "nd", 3: "rd" }[n % 10] ?? "th";
  return `${n}${s}`;
}

/** "Every day", "Every Monday", "Every 2 weeks on Monday", "Monthly on the 15th" */
function repeatText(r) {
  if (r.repeat === "weekly") {
    const wd = state.vocab.weekdays[r.weekday];
    return r.every > 1 ? `Every ${r.every} weeks on ${wd}` : `Every ${wd}`;
  }
  if (r.repeat === "monthly") return `Monthly on the ${ordinal(r.month_day)}${r.month_day > 28 ? " (or the last day)" : ""}`;
  return "Every day";
}

function whenText(iso) {
  if (!iso) return "–";
  const today = todayISO();
  if (iso === today) return "Today";
  if (iso === addDays(today, 1)) return "Tomorrow";
  return fmtDayWd(iso);
}

const reminderLabel = (r) => `${esc(r.name)}${r.brand ? ` <span class="brand-tag">${esc(r.brand)}</span>` : ""}${r.is_meta ? ` <span class="meta-pill" title="Any of its foods ticks it off">🔀 any brand</span>` : ""}${r.saved_meal_id ? ` <span class="meta-pill" title="A meal">⭐ meal</span>` : ""}`;

/** The Day tab: the reminders due that day that weren't logged yet. */
function renderDayReminders() {
  const due = (state.dayData?.reminders ?? []).filter((r) => !r.done);
  const ul = $("#day-reminders");
  ul.hidden = !due.length;
  ul.innerHTML = due
    .map((r) => {
      const opts = state.rmOptions[r.id];
      const picks = opts
        ? `<span class="rm-picks">${opts.map((f) => `<button type="button" class="chip" data-rem-food="${f.id}" data-rem="${r.id}">${esc(f.name)}${f.brand ? ` <small>${esc(f.brand)}</small>` : ""}</button>`).join("")}</span>`
        : `<button type="button" class="chip" data-rem-log="${r.id}">Log it</button>`;
      return `<li><span class="rm-bell" aria-hidden="true">⏰</span><span class="rm-text">Eat ${reminderLabel(r)}${r.note ? ` <small>· ${esc(r.note)}</small>` : ""}</span>${picks}</li>`;
    })
    .join("");
}

function logReminderFood(food) {
  setEntryMode("catalog");
  onEatenOutChange();
  selectFood(food);
}

/** "Log it": fills in the entry form with the reminder's food, or starts its meal's draft. */
async function logReminder(id) {
  const r = state.dayData.reminders.find((x) => x.id === id);
  if (!r) return;
  try {
    if (r.saved_meal_id) {
      const sm = state.savedMeals.find((x) => x.id === r.saved_meal_id);
      if (!sm) return toast("That meal is gone", true);
      setEntryMode("saved");
      onEatenOutChange();
      $("#saved-pick").value = String(sm.id);
      return startDraft(sm);
    }
    if (!r.is_meta) return logReminderFood(await api("GET", `/foods/${r.food_id}`));
    // a meta food: pick which of its foods
    const opts = await api("GET", `/foods?kind=foods&limit=50&meta=${r.food_id}`);
    if (!opts.length) return toast(`No food is one of “${r.name}” yet: set that in Food items`, true);
    if (opts.length === 1) return logReminderFood(opts[0]);
    state.rmOptions[id] = opts;
    renderDayReminders();
    $(`#day-reminders [data-rem="${id}"]`)?.focus();
  } catch (err) {
    showError(err);
  }
}

async function loadReminders() {
  state.reminders = await api("GET", "/reminders");
}

function renderReminders() {
  const all = state.reminders;
  $("#rm-count").textContent = `(${all.length})`;
  $("#rm-body").innerHTML =
    all
      .map(
        (r) => `<tr class="${r.id === state.editingReminderId ? "editing" : ""}">
      <td>${reminderLabel(r)}</td><td>${esc(repeatText(r))}</td><td>${esc(whenText(r.next_day))}</td><td>${esc(r.note)}</td>
      <td class="act"><button type="button" class="row-btn icon" data-edit-rem="${r.id}" title="Edit" aria-label="Edit the reminder for ${esc(r.name)}">${PENCIL}</button><button type="button" class="row-btn del" data-del-rem="${r.id}" aria-label="Delete the reminder for ${esc(r.name)}">✕</button></td>
    </tr>`
      )
      .join("") || `<tr class="empty"><td colspan="5">No reminders yet. Add one with the form.</td></tr>`;
}

function fillReminderControls() {
  $("#rm-weekday").innerHTML = state.vocab.weekdays.map((d, i) => `<option value="${i}">${d}</option>`).join("");
  const sel = $("#rm-meal");
  const prev = sel.value;
  sel.innerHTML =
    `<option value="">${state.savedMeals.length ? "Choose a meal…" : "No meals yet"}</option>` +
    state.savedMeals.map((sm) => `<option value="${sm.id}">${sm.favorite ? "♥ " : ""}${esc(sm.name)}</option>`).join("");
  sel.value = state.savedMeals.some((sm) => String(sm.id) === prev) ? prev : "";
}

/** Shows only the fields the chosen kind and repeat use (the others are disabled, so
 * they're neither validated nor sent), and what the reminder will do. */
function syncReminderForm() {
  const form = $("#rm-form");
  const el = form.elements;
  const kind = el.kind.value;
  const repeat = el.repeat.value;
  const show = { "rm-food": kind === "food", "rm-meal": kind === "meal", "rm-weekly": repeat === "weekly", "rm-monthly": repeat === "monthly" };
  for (const [cls, on] of Object.entries(show)) {
    for (const x of $$(`.${cls}`, form)) {
      x.hidden = !on;
      for (const i of $$("input, select", x)) i.disabled = !on;
    }
  }
  const what = kind === "food" ? state.rmFood?.name : state.savedMeals.find((sm) => String(sm.id) === el.saved_meal_id.value)?.name;
  const r = { repeat, every: Math.max(1, Number(el.every.value) || 1), weekday: Number(el.weekday.value), month_day: Number(el.month_day.value) || 1 };
  $("#rm-hint").textContent = what ? `⏰ ${what}: ${repeatText(r).toLowerCase()}, starting ${whenText(el.start_day.value).toLowerCase()}.` : "";
}

function setReminderFood(food) {
  state.rmFood = food;
  $("#rm-food-search").value = food ? (food.brand ? `${food.name} (${food.brand})` : food.name) : "";
  syncReminderForm();
}

function resetReminderForm() {
  const form = $("#rm-form");
  form.reset();
  form.elements.start_day.value = todayISO();
  form.elements.weekday.value = String((parseISO(todayISO()).getDay() + 6) % 7); // 0 = Monday
  form.elements.month_day.value = String(parseISO(todayISO()).getDate());
  state.editingReminderId = null;
  setReminderFood(null);
  $("#rm-form-h").textContent = "New reminder";
  $("#rm-submit").textContent = "Add reminder";
  $("#rm-cancel").hidden = true;
  renderReminders();
}

function editReminder(id) {
  const r = state.reminders.find((x) => x.id === id);
  if (!r) return;
  state.editingReminderId = id;
  const el = $("#rm-form").elements;
  el.kind.value = r.saved_meal_id ? "meal" : "food";
  el.saved_meal_id.value = r.saved_meal_id ? String(r.saved_meal_id) : "";
  el.repeat.value = r.repeat;
  el.every.value = r.every;
  if (r.weekday != null) el.weekday.value = String(r.weekday);
  if (r.month_day != null) el.month_day.value = r.month_day;
  el.start_day.value = r.start_day;
  el.note.value = r.note;
  setReminderFood(r.food_id ? { id: r.food_id, name: r.name, brand: r.brand } : null);
  $("#rm-form-h").textContent = "Edit reminder";
  $("#rm-submit").textContent = "Update reminder";
  $("#rm-cancel").hidden = false;
  renderReminders();
  (r.food_id ? $("#rm-food-search") : $("#rm-meal")).focus();
}

async function submitReminder(ev) {
  ev.preventDefault();
  const el = ev.currentTarget.elements;
  const kind = el.kind.value;
  const body = { repeat: el.repeat.value, start_day: el.start_day.value, note: el.note.value.trim() };
  if (kind === "food") {
    if (!state.rmFood) return toast("Pick a food from the search first", true);
    body.food_id = state.rmFood.id;
  } else {
    if (!el.saved_meal_id.value) return toast("Choose a meal first", true);
    body.saved_meal_id = Number(el.saved_meal_id.value);
  }
  if (body.repeat === "weekly") Object.assign(body, { every: Number(el.every.value), weekday: Number(el.weekday.value) });
  if (body.repeat === "monthly") body.month_day = Number(el.month_day.value);
  try {
    if (state.editingReminderId) {
      await api("PUT", `/reminders/${state.editingReminderId}`, body);
      toast("Reminder updated");
    } else {
      await api("POST", "/reminders", body);
      toast("Reminder added");
    }
    await loadReminders();
    resetReminderForm();
  } catch (err) {
    showError(err);
  }
}

async function deleteReminder(id) {
  const r = state.reminders.find((x) => x.id === id);
  if (!r) return;
  const ok = await confirmDialog({
    title: "🗑️ Delete this reminder?",
    body: `<p>You won't be reminded to eat <b>${esc(r.name)}</b> any more (${esc(repeatText(r).toLowerCase())}). Days you logged it on stay as they are.</p>`,
    ok: "Delete reminder",
  });
  if (!ok) return;
  try {
    await api("DELETE", `/reminders/${id}`);
    if (state.editingReminderId === id) resetReminderForm();
    await loadReminders();
    renderReminders();
  } catch (err) {
    showError(err);
  }
}

// --- settings view (targets) ------------------------------------------------------

function fmtTarget(t, v) {
  return t.key === "sleep_h" ? `${v} h` : `${fmt(v)} ${t.unit}`;
}

/** "Until 2 Nov: 2,000 · 3 Nov – 4 Nov: 2,400 · From 5 Nov: 1,800" */
function periodsSummary(t) {
  if (t.periods.length === 1) return `<span class="muted">Same every day</span>`;
  return t.periods
    .map((p, i) => {
      const next = t.periods[i + 1];
      const end = next ? fmtDay(addDays(next.start, -1)) : null;
      const when = p.start == null ? `Until ${end}` : end ? `${fmtDay(p.start)} – ${end}` : `From ${fmtDay(p.start)}`;
      return `<span class="period">${when}: <b>${fmtTarget(t, p.value)}</b></span>`;
    })
    .join("");
}

function renderTargets() {
  const today = todayISO();
  const ed = state.targetEdit;
  $("#targets-body").innerHTML = state.targets
    .map((t) => {
      const v = targetOn(t.periods, today);
      let html = `<tr class="${ed?.key === t.key ? "editing" : ""}">
        <td><span aria-hidden="true">${TARGET_EMOJI[t.key] ?? ""}</span> ${esc(t.label)}</td>
        <td class="n"><b>${v == null ? "—" : fmtTarget(t, v)}</b></td>
        <td class="periods">${periodsSummary(t)}</td>
        <td class="act"><button type="button" class="row-btn icon" data-edit-target="${t.key}" title="Edit" aria-label="Edit the ${esc(t.label)} target">${PENCIL}</button></td>
      </tr>`;
      if (ed?.key === t.key) html += `<tr class="target-editor"><td colspan="4">${targetEditor(t, ed)}</td></tr>`;
      return html;
    })
    .join("");
}

function targetEditor(t, ed) {
  const unit = t.key === "sleep_h" ? "h" : t.unit;
  const valueInput = (i, v) =>
    `<span class="with-unit"><input type="number" min="1" step="1" ${t.max ? `max="${t.max}"` : ""} inputmode="numeric" value="${v ?? ""}" data-tval="${i}" aria-label="${esc(t.label)} target"><span class="unit">${esc(unit)}</span></span>`;
  let body;
  if (ed.mode === "single") {
    body = `<div class="tsingle">${valueInput(0, ed.periods[0].value)}<span class="hint">Used for every day, past and future.</span></div>`;
  } else {
    const rows = ed.periods
      .map((p, i) => {
        const next = ed.periods[i + 1];
        const until = next?.start ? fmtDay(addDays(next.start, -1)) : next ? "…" : "onwards";
        const from = i === 0 ? `<span class="muted">The beginning</span>` : `<input type="text" class="date-text" value="${p.start ?? ""}" data-tstart="${i}" placeholder="YYYY-MM-DD" maxlength="10" inputmode="numeric" aria-label="Period ${i + 1} starts on (YYYY-MM-DD)" required>`;
        const del = i === 0 ? "" : `<button type="button" class="row-btn del" data-tdel="${i}" title="Remove period" aria-label="Remove period ${i + 1}">✕</button>`;
        return `<tr><td>${from}</td><td class="muted">${until}</td><td>${valueInput(i, p.value)}</td><td class="act">${del}</td></tr>`;
      })
      .join("");
    body = `<table class="tperiods"><thead><tr><th>From</th><th>Until</th><th>Target</th><th class="act"><span class="sr">Actions</span></th></tr></thead><tbody>${rows}</tbody></table>
      <button type="button" class="btn ghost" data-tadd>+ Add period</button>`;
  }
  return `<div class="tedit">
    <div class="seg" role="radiogroup" aria-label="How the ${esc(t.label)} target is set">
      <label><input type="radio" name="tmode" value="single" ${ed.mode === "single" ? "checked" : ""}><span>Single value</span></label>
      <label><input type="radio" name="tmode" value="periods" ${ed.mode === "periods" ? "checked" : ""}><span>Custom periods</span></label>
    </div>
    ${body}
    <p class="hint error" id="target-error" aria-live="polite"></p>
    <div class="tactions"><button type="button" class="btn ghost" data-tcancel>Cancel</button><button type="button" class="btn primary" data-tsave>Save</button></div>
  </div>`;
}

function editTarget(key) {
  const t = state.targets.find((x) => x.key === key);
  state.targetEdit = {
    key,
    mode: t.periods.length > 1 ? "periods" : "single",
    periods: t.periods.map((p) => ({ ...p })),
  };
  renderTargets();
  $("#targets-body [data-tval]")?.focus();
}

function setTargetMode(mode) {
  const ed = state.targetEdit;
  const today = todayISO();
  if (mode === "single") {
    // keep the value in force today
    const [first, ...rest] = ed.periods;
    const dated = rest.filter((p) => p.start).sort((a, b) => (a.start < b.start ? -1 : 1));
    ed.periods = [{ start: null, value: targetOn([first, ...dated], today) }];
  } else if (ed.periods.length === 1) {
    // start with "until yesterday" + "from today", both with the current value
    ed.periods.push({ start: today, value: ed.periods[0].value });
  }
  ed.mode = mode;
  renderTargets();
}

function addTargetPeriod() {
  const ed = state.targetEdit;
  const last = ed.periods[ed.periods.length - 1];
  const today = todayISO();
  const start = last.start && last.start >= today ? addDays(last.start, 1) : today;
  ed.periods.push({ start, value: last.value });
  renderTargets();
  $(`#targets-body [data-tstart="${ed.periods.length - 1}"]`)?.focus();
}

/** Checks the edited periods; returns them sorted, or shows why not and returns null. */
function validTargetPeriods(t, ed) {
  const err = (msg) => {
    $("#target-error").textContent = msg;
    return null;
  };
  const [first, ...rest] = ed.periods;
  if (rest.some((p) => !p.start)) return err("Every period after the first needs a start date.");
  if (rest.some((p) => !isISODate(p.start))) return err("Start dates must be real dates written as YYYY-MM-DD.");
  const sorted = [first, ...rest.sort((a, b) => (a.start < b.start ? -1 : 1))];
  const starts = rest.map((p) => p.start);
  if (new Set(starts).size !== starts.length) return err("Two periods start on the same day.");
  for (const p of sorted) {
    if (!Number.isInteger(p.value) || p.value < 1) return err(`${t.label} targets must be whole numbers greater than 0.`);
    if (t.max && p.value > t.max) return err(`${t.label} can't be more than ${t.max} ${t.unit}.`);
  }
  return sorted;
}

async function saveTarget() {
  const ed = state.targetEdit;
  const t = state.targets.find((x) => x.key === ed.key);
  const periods = validTargetPeriods(t, ed);
  if (!periods) return;
  const reset = ed.mode === "single" && t.periods.length > 1;
  if (
    reset &&
    !(await confirmDialog({
      title: `🎯 Reset the ${t.label} target?`,
      body: `<p>Its ${t.periods.length} custom periods will be deleted, and <b>${esc(fmtTarget(t, periods[0].value))}</b>
        will be the target for every day, past and future.</p>`,
      ok: "Reset target",
    }))
  ) {
    return;
  }
  try {
    await api("PUT", `/targets/${ed.key}`, { periods });
    await loadTargets();
    state.targetEdit = null;
    renderTargets();
    toast(reset ? `${t.label} target reset` : `${t.label} target saved`);
  } catch (err) {
    $("#target-error").textContent = err.message;
  }
}

function wireTargets() {
  const body = $("#targets-body");
  body.addEventListener("click", (e) => {
    const edit = e.target.closest("[data-edit-target]");
    if (edit) {
      // the pencil toggles the editor
      if (state.targetEdit?.key === edit.dataset.editTarget) {
        state.targetEdit = null;
        return renderTargets();
      }
      return editTarget(edit.dataset.editTarget);
    }
    if (e.target.closest("[data-tadd]")) return addTargetPeriod();
    if (e.target.closest("[data-tsave]")) return saveTarget();
    if (e.target.closest("[data-tcancel]")) {
      state.targetEdit = null;
      return renderTargets();
    }
    const del = e.target.closest("[data-tdel]");
    if (del) {
      state.targetEdit.periods.splice(Number(del.dataset.tdel), 1);
      if (state.targetEdit.periods.length === 1) state.targetEdit.mode = "single";
      renderTargets();
    }
  });
  body.addEventListener("input", (e) => {
    const ed = state.targetEdit;
    if (!ed) return;
    if (e.target.dataset.tval != null) {
      const raw = e.target.value.trim();
      ed.periods[Number(e.target.dataset.tval)].value = raw === "" ? null : Number(raw);
    }
  });
  body.addEventListener("change", (e) => {
    const ed = state.targetEdit;
    if (!ed) return;
    if (e.target.name === "tmode") return setTargetMode(e.target.value);
    if (e.target.dataset.tstart != null) {
      ed.periods[Number(e.target.dataset.tstart)].start = e.target.value || null;
      const i = Number(e.target.dataset.tstart);
      renderTargets(); // refresh the "Until" column
      $(`#targets-body [data-tstart="${i}"]`)?.focus();
    }
  });
  body.addEventListener("keydown", (e) => {
    if (isEnter(e) && e.target.closest("input[data-tval]")) saveTarget();
    if (e.key === "Escape" && state.targetEdit) {
      state.targetEdit = null;
      renderTargets();
    }
  });
}

// --- history view ------------------------------------------------------------

async function loadHistory() {
  document.title = "History · Pamela";
  const end = todayISO();
  const start = addDays(end, -(state.historyRange - 1));
  try {
    $("#history-range").textContent = `${fmtDayWd(start)} → ${fmtDayWd(end)}`;
    const [days, baseline] = await Promise.all([
      api("GET", `/history?start=${start}&end=${end}`),
      api("GET", `/history/baseline?before=${start}`),
    ]);
    for (const d of days) d.sleep_h = d.sleep_min != null ? d.sleep_min / 60 : null;
    // the profile (height) and the weight references, for the BMI view
    [state.profile, state.bodyRefs] = await Promise.all([api("GET", "/profile"), api("GET", "/body-references")]);
    state.historyDays = days;
    renderHistory(days, baseline);
  } catch (err) {
    showError(err);
  }
}

function moodLabel(mood) {
  return state.vocab.moods.find((m) => Number(m.key) === mood)?.label ?? "";
}

function renderHistory(days, baseline) {
  // The tiles leave out the days set not to count in the statistics (Day tab); the
  // charts and the table still show them, faded.
  const counted = days.filter((d) => !d.excluded);
  const left = days.length - counted.length;
  // A logged day has food with calories: a day with only a 0 kcal entry (a pill,
  // water) would count as eating nothing and pull the averages down.
  const logged = counted.filter((d) => d.kcal > 0);
  // Today is still going: its food, steps and burned kcal would pull the averages down.
  const today = todayISO();
  const done = counted.filter((d) => d.day !== today);
  const avg = (key, list = logged.filter((d) => d.day !== today)) =>
    list.length ? list.reduce((s, d) => s + d[key], 0) / list.length : null;
  const withKey = (key, list = counted) => list.filter((d) => d[key] != null);
  const t = days[days.length - 1].targets; // in force on the last (latest) day
  const activeDays = counted.filter((d) => d.active_min > 0).length;
  const sleepAvg = avg("sleep_min", withKey("sleep_min"));
  const moodAvg = avg("mood", withKey("mood"));
  const lastOf = (key) => withKey(key).at(-1);
  /** ▲ / – / ▼ for the period's latest measurement against the latest one before it. */
  const trend = (key, unit) => {
    const last = lastOf(key), before = baseline[key];
    if (!last) return null;
    const now = last[key];
    if (!before) return { cls: "flat", text: "–", title: `Logged ${fmtDay(last.day)}. Nothing logged before this period to compare with` };
    const d = Math.round((now - before.value) * 10) / 10;
    const change = d === 0 ? "No change" : `${d > 0 ? "+" : "−"}${fmt(Math.abs(d), 1)}${unit}`;
    const title = `${change} since ${fmt(before.value, 1)}${unit} on ${fmtDay(before.day)}, the latest before this period (this one: ${fmtDay(last.day)})`;
    if (d === 0) return { cls: "flat", text: "–", title };
    return { cls: d > 0 ? "up" : "down", text: d > 0 ? "▲" : "▼", title };
  };
  // A gauge fills the tile up to value / target, and turns amber when an
  // overshoot counts (kcal, protein: more than 10% over).
  // A limit (caffeine, sodium) turns amber as soon as it's passed.
  const gauge = (value, target, overshoot = false, limit = false) =>
    value != null && target ? { pct: value / target, overshoot: (overshoot && value > target * 1.1) || (limit && value > target) } : null;
  const sleepAvgH = sleepAvg != null ? sleepAvg / 60 : null;
  const stepsAvg = avg("steps", withKey("steps", done));
  const weight = trend("weight_kg", " kg"), fat = trend("body_fat_pct", " %");
  // { k: label, v: value, s: note, g: gauge, t: trend } (a trend replaces the note)
  const tiles = [
    { k: "Avg kcal / logged day", v: fmt(avg("kcal")), s: t.kcal ? `of ${fmt(t.kcal)}` : "", g: gauge(avg("kcal"), t.kcal, true) },
    { k: "Avg protein", v: `${fmt(avg("protein_g"))} g`, s: t.protein_g ? `of ${fmt(t.protein_g)} g` : "", g: gauge(avg("protein_g"), t.protein_g, true) },
    { k: "Days logged", v: `${logged.length}`, s: `of ${counted.length}`, g: gauge(logged.length, counted.length) },
    { k: "Active days", v: `${activeDays}`, s: `of ${counted.length}`, g: gauge(activeDays, counted.length) },
    { k: "Avg burned / day", v: fmt(avg("burned_kcal", done)), s: "kcal" },
    { k: "Avg steps", v: fmt(stepsAvg), s: t.steps ? `of ${fmt(t.steps)}` : "", g: gauge(stepsAvg, t.steps) },
    { k: "Avg sleep", v: sleepAvg != null ? fmtSleep(sleepAvg) : "–", s: t.sleep_h ? `of ${fmtSleep(t.sleep_h * 60)} h` : "h", g: gauge(sleepAvgH, t.sleep_h) },
    { k: "Latest weight", v: lastOf("weight_kg") ? `${fmt(lastOf("weight_kg").weight_kg, 1)} kg` : "–", t: weight },
    { k: "Latest body fat", v: lastOf("body_fat_pct") ? `${fmt(lastOf("body_fat_pct").body_fat_pct, 1)} %` : "–", t: fat },
    // mood runs from 1 (awful) to 5 (great): awful is an empty tile, great a full one
    { k: "Avg mood", v: moodAvg != null ? `${MOOD_EMOJI[Math.round(moodAvg)]}` : "–", s: moodAvg != null ? `${moodLabel(Math.round(moodAvg))} · ${fmt(moodAvg, 1)} / 5` : "", g: gauge(moodAvg != null ? moodAvg - 1 : null, 4) },
    // over the finished logged days with a value: a food without one adds nothing
    ...MICROS.map((mi) => {
      const known = withKey(mi.key, logged.filter((d) => d.day !== today));
      const v = avg(mi.key, known);
      const limit = LIMIT_MICROS.has(mi.key);
      const tgt = t[mi.key];
      const over = known.length ? ` · ${known.length} day${known.length === 1 ? "" : "s"}` : "";
      return { k: `Avg ${mi.label.replace("Vitamin", "vitamin").replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase())}`, v: v != null ? `${fmt(v, v < 10 ? 1 : 0)} ${mi.unit}` : "–", s: `${tgt ? `${limit ? "max" : "of"} ${fmt(tgt)} ${mi.unit}` : ""}${over}`, g: gauge(v, tgt, false, limit), limit };
    }),
    { k: "Days with ailments", v: `${counted.filter((d) => d.ailments.length).length}`, s: `of ${counted.length}`, title: ailmentTally(counted) },
  ];
  $("#history-tiles").innerHTML = tiles
    .map(({ k, v, s = "", g, t: tr, limit, title: tip }) => {
      const note = tr ? `<small class="trend ${tr.cls}" aria-label="${esc(tr.title)}">${tr.text}</small>` : `<small>${s}</small>`;
      const body = `<div class="k" title="${esc(k)}">${k}</div><div class="v">${v} ${note}</div>`;
      const plain = tr?.title ?? tip;
      if (!g) return `<div class="tile"${plain ? ` title="${esc(plain)}"` : ""}>${body}</div>`;
      const pct = Math.round(g.pct * 100);
      const over = !g.overshoot ? "" : limit ? ": over the limit" : ": more than 10% over";
      const title = k === "Avg mood" ? "" : ` title="${pct}% of ${limit ? "the limit" : k.startsWith("Avg") ? "target" : "the period"}${over}"`;
      return `<div class="tile gauge${g.overshoot ? " overshoot" : ""}" style="--fill:${Math.min(100, Math.max(0, pct))}%"${title}>${body}</div>`;
    })
    .join("");
  const excl = $("#history-excluded");
  excl.hidden = !left;
  excl.textContent = left ? `${left} day${left === 1 ? " is" : "s are"} left out of these figures (set on the Day tab); the charts and the table show ${left === 1 ? "it" : "them"} faded.` : "";

  barChart($("#chart-kcal"), days, "kcal", "kcal");
  barChart($("#chart-protein"), days, "protein_g", "g");
  barChart($("#chart-steps"), days, "steps", "steps");
  barChart($("#chart-sleep"), days, "sleep_h", "h", 1);
  renderWeight();
  splitChart($("#chart-split"), days);
  renderVitamin();
  renderLimitMicro();

  $("#history-body").innerHTML = days
    .toReversed()
    .map(
      (d) => `<tr class="${d.entry_count || d.active_min || d.has_note || d.ailments.length || ["steps", "sleep_min", "mood", "weight_kg", "body_fat_pct"].some((k) => d[k] != null) ? "" : "nodata"}${d.excluded ? " excluded" : ""}">
      <td class="dow">${weekdayShort.format(parseISO(d.day))}</td>
      <td><a href="#/day/${d.day}">${fmtDay(d.day)}</a>${d.has_note ? `<span class="note-flag" title="Has a note">📝</span>` : ""}${d.excluded ? `<span class="note-flag" title="Not counted in the statistics">🚫<span class="sr"> not counted in the statistics</span></span>` : ""}</td>
      <td class="n">${fmt(d.kcal)}</td>
      ${MACROS.map((m) => `<td class="n">${fmt(d[m.key])}</td>`).join("")}
      <td class="n">${fmt(d.burned_kcal)}</td><td class="n">${fmt(d.active_min)}</td>
      <td class="n"${d.steps_estimated ? ' title="Estimated from the day\'s walks and runs"' : ""}>${d.steps_estimated ? "~" : ""}${fmt(d.steps)}</td><td class="n">${fmtSleep(d.sleep_min)}</td>
      <td class="n">${d.weight_kg != null ? fmt(d.weight_kg, 1) : "–"}</td><td class="n">${d.body_fat_pct != null ? `${fmt(d.body_fat_pct, 1)} %` : "–"}</td>
      ${MICROS.map((mi) => `<td class="n"${microGap(d, mi.key) ? ` title="${esc(microGap(d, mi.key))}"` : ""}>${d[mi.key] == null ? "–" : fmt(d[mi.key], d[mi.key] < 10 ? 1 : 0)}</td>`).join("")}
      <td>${d.mood != null ? `<span title="${esc(moodLabel(d.mood))}">${MOOD_EMOJI[d.mood]} ${esc(moodLabel(d.mood))}</span>` : ""}</td>
      <td class="ailments">${esc(d.ailments.map(ailmentLabel).join(", "))}</td>
    </tr>`
    )
    .join("");
}

function ailmentLabel(key) {
  return state.vocab.ailments.find((a) => a.key === key)?.label ?? key;
}

/** "Diarrhea ×2, Shivers ×1": how often each ailment came up in the period. */
function ailmentTally(days) {
  const n = new Map();
  for (const d of days) for (const a of d.ailments) n.set(a, (n.get(a) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1]).map(([a, c]) => `${ailmentLabel(a)} ×${c}`).join(", ");
}

/** "2 of 5 foods logged have no value for it": a day's B12 / D / caffeine / sodium may be short. */
function microGap(d, key) {
  const gap = d.micros_unknown?.[key] ?? 0;
  if (!gap) return "";
  return `${gap} of ${d.entry_count} food${d.entry_count === 1 ? "" : "s"} logged ${gap === 1 ? "has" : "have"} no value for it yet: the total may be short`;
}

/** The vitamins chart, for B12 or vitamin D. */
function renderVitamin() {
  const days = state.historyDays;
  if (!days) return;
  const mi = MICROS.find((x) => x.key === state.vitamin);
  $(`input[name="vitamin"][value="${mi.key}"]`).checked = true;
  $("#vitamin-h").textContent = `${mi.label} (${mi.unit})`;
  $(".vitamin-card").style.setProperty("--series", mi.key === "b12_ug" ? "var(--c-b12)" : "var(--c-vitd)");
  barChart($("#chart-vitamin"), days, mi.key, mi.unit, 1);
}

/** The most-per-day chart, for caffeine or sodium. */
function renderLimitMicro() {
  const days = state.historyDays;
  if (!days) return;
  const mi = MICROS.find((x) => x.key === state.limitMicro);
  $(`input[name="limit-micro"][value="${mi.key}"]`).checked = true;
  $("#limit-h").textContent = `${mi.label} (${mi.unit})`;
  $(".limit-card").style.setProperty("--series", mi.key === "sodium_mg" ? "var(--c-sodium)" : "var(--c-caffeine)");
  barChart($("#chart-limit"), days, mi.key, mi.unit, 0, { limit: true });
}

/** Height in meters, or null when it isn't set (no BMI then). */
function heightM() {
  const h = state.profile?.height_cm;
  return h ? h / 100 : null;
}

/** The body chart in kg, BMI or body fat %, and the weight references below it (not for fat). */
function renderWeight() {
  const days = state.historyDays;
  if (!days) return;
  const h = heightM();
  const bmiRadio = $('input[name="weight-unit"][value="bmi"]');
  bmiRadio.disabled = !h;
  bmiRadio.parentElement.title = h ? "" : "Set your height in Settings to see BMI";
  const unit = state.weightUnit === "fat" ? "fat" : h && state.weightUnit === "bmi" ? "bmi" : "kg";
  $(`input[name="weight-unit"][value="${unit}"]`).checked = true;
  $("#weight-h").textContent = { bmi: "Body mass index (BMI)", fat: "Body fat (%)", kg: "Body weight (kg)" }[unit];
  $(".weight-card").style.setProperty("--series", unit === "fat" ? "var(--c-bodyfat)" : "var(--c-weight)");
  if (unit === "fat") {
    lineChart($("#chart-weight"), days, "body_fat_pct", "%", 1);
    $("#body-refs").replaceChildren(); // the references are about weight
    return;
  }
  if (unit === "bmi") {
    const withBmi = days.map((d) => ({ ...d, bmi: d.weight_kg != null ? d.weight_kg / h ** 2 : null }));
    lineChart($("#chart-weight"), withBmi, "bmi", "BMI", 1);
  } else {
    lineChart($("#chart-weight"), days, "weight_kg", "kg", 1);
  }
  renderBodyRefs(unit);
}

/** The weight brackets as a list, in kg or BMI, with the latest weight's highlighted. */
function renderBodyRefs(unit) {
  const box = $("#body-refs");
  const refs = state.bodyRefs, h = heightM();
  if (!refs) return (box.innerHTML = "");
  if (!h) {
    box.innerHTML = `<p class="hint">📐 Weight references are based on BMI, so they need your height: add it in <a href="#/settings">Settings</a>.</p>`;
    return;
  }
  const last = state.historyDays.findLast((d) => d.weight_kg != null);
  const lastBmi = last ? last.weight_kg / h ** 2 : state.profile.last_weight ? state.profile.last_weight.weight_kg / h ** 2 : null;
  const show = (bmi) => (unit === "bmi" ? fmt(bmi, 1) : `${fmt(bmi * h ** 2, 1)} kg`);
  const range = (b) =>
    b.min_bmi == null ? `under ${show(b.max_bmi)}` : b.max_bmi == null ? `${show(b.min_bmi)} and up` : `${show(b.min_bmi)} – ${show(b.max_bmi)}`;
  const inside = (b) => lastBmi != null && (b.min_bmi == null || lastBmi >= b.min_bmi) && (b.max_bmi == null || lastBmi < b.max_bmi);
  const groupLabel = { male: "men", female: "women", other: "everyone else" }[refs.gender_group];
  const cur = refs.brackets.find(inside);
  // folded by default, so the chart's card is as tall as the one next to it
  box.innerHTML = `
    <details class="refs-details"${prefGet("pamela-refs-open") === "1" ? " open" : ""}>
      <summary>Weight references <small>${cur ? `latest: ${esc(cur.label)} · ` : ""}${refs.custom ? "your own values" : `defaults for ${groupLabel}`} · <a href="#/settings">edit</a></small></summary>
      <table class="refs-table">
        <thead><tr><th>Bracket</th><th>Body type</th><th class="n">${unit === "bmi" ? "BMI" : "Weight"}</th></tr></thead>
        <tbody>${refs.brackets
          .map(
            (b) => `<tr class="${inside(b) ? "current" : ""}">
          <td>${esc(b.label)}${inside(b) ? ` <span class="you">← latest</span>` : ""}</td><td>${esc(b.body_type)}</td><td class="n">${range(b)}</td></tr>`
          )
          .join("")}</tbody>
      </table>
    </details>`;
  $("details", box).addEventListener("toggle", (e) => prefSet("pamela-refs-open", e.target.open ? "1" : "0"));
}

const SVG_NS = "http://www.w3.org/2000/svg";
const chartData = new WeakMap();

/**
 * Single-series bar chart with per-bar hover tooltip. The dashed target line is
 * each day's target (same key), so it steps where a target period changes.
 */
function barChart(el, days, key, unit, digits = 0, { limit = false } = {}) {
  chartData.set(el, { days, key, unit, digits, line: false, limit });
  drawChart(el);
}

/** Dots joined by a line, for measurements (weight, body fat) whose axis shouldn't start at 0. */
function lineChart(el, days, key, unit, digits = 1) {
  chartData.set(el, { days, key, unit, digits, line: true });
  drawChart(el);
}

/** 100% stacked bars: each day's calories split into protein, carbs and fat (the
 * energy of each, 4 / 4 / 9 kcal a gram), with the targets' split as two dashed lines. */
function splitChart(el, days) {
  chartData.set(el, { days, split: true });
  const macros = ENERGY.map((e) => MACROS.find((m) => m.key === e.key));
  $("#split-chart-legend").innerHTML =
    macros.map((m) => `<span style="--c:${m.color}"><b>${m.label}</b></span>`).join("") + `<span class="dash-key">targets</span>`;
  drawChart(el);
}

function niceMax(v) {
  if (v <= 0) return 1;
  const pow = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * pow >= v) return m * pow;
  return 10 * pow;
}

function drawChart(el) {
  const spec = chartData.get(el);
  if (!spec) return;
  if (spec.split) return drawSplitChart(el, spec.days);
  const { days, key, unit, digits, line, limit } = spec;
  const tname = limit ? "limit" : "target";
  const tgt = (d) => d.targets?.[key] ?? null;
  const W = el.clientWidth, H = el.clientHeight;
  if (!W || !H) return;
  const m = { top: 14, right: 8, bottom: 22, left: 44 };
  const iw = W - m.left - m.right, ih = H - m.top - m.bottom;
  let minV = 0, maxV;
  if (line) {
    // a padded range around the values, in whole steps
    const vals = days.map((d) => d[key]).filter((v) => v != null);
    const lo = vals.length ? Math.min(...vals) : 0, hi = vals.length ? Math.max(...vals) : 1;
    const raw = Math.max(hi - lo, 1) / 4, pow = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 2.5, 5, 10].map((k) => k * pow).find((v) => v >= raw); // round steps
    minV = Math.max(0, Math.floor(lo / step) * step - step);
    maxV = minV + step * Math.max(4, Math.ceil((hi - minV) / step) + 1);
  } else {
    maxV = niceMax(Math.max(...days.map((d) => tgt(d) ?? 0), ...days.map((d) => d[key] ?? 0)) * 1.05);
  }
  const y = (v) => m.top + ih - ((v - minV) / (maxV - minV)) * ih;
  const band = iw / days.length;
  const gap = Math.min(2, band * 0.25);
  const bw = Math.max(1, band - gap);

  let s = `<g class="grid axis">`;
  for (let i = 0; i <= 4; i++) {
    const v = minV + ((maxV - minV) / 4) * i;
    s += `<line x1="${m.left}" x2="${W - m.right}" y1="${y(v)}" y2="${y(v)}"/>`;
    s += `<text x="${m.left - 6}" y="${y(v) + 4}" text-anchor="end">${fmt(v, digits)}</text>`;
  }
  s += `</g><g class="axis">`;
  const every = Math.ceil(days.length / Math.max(1, Math.floor(iw / 64)));
  days.forEach((d, i) => {
    if ((days.length - 1 - i) % every) return;
    // MM-DD: the year is the same for nearly every label
    s += `<text x="${m.left + i * band + band / 2}" y="${H - 6}" text-anchor="middle">${d.day.slice(5)}</text>`;
  });
  s += `</g><g>`;
  if (line) {
    // a day left out of the statistics: its dot shows, the line goes past it
    const pts = days.map((d, i) => [d.excluded ? null : d[key], m.left + i * band + band / 2]).filter(([v]) => v != null);
    if (pts.length > 1) s += `<path class="line" d="${pts.map(([v, x], j) => `${j ? "L" : "M"}${x},${y(v)}`).join("")}"/>`;
  }
  days.forEach((d, i) => {
    const v = d[key];
    if (line) {
      if (v != null) s += `<circle class="dot${d.excluded ? " excluded" : ""}" data-i="${i}" cx="${m.left + i * band + band / 2}" cy="${y(v)}" r="3.5"/>`;
      return;
    }
    if (!v) return;
    const x = m.left + i * band + gap / 2, top = y(v), h = m.top + ih - top;
    const r = Math.min(4, bw / 2, h);
    // rounded data-end, square baseline
    s += `<path class="bar${d.excluded ? " excluded" : ""}" data-i="${i}" d="M${x},${m.top + ih}V${top + r}Q${x},${top} ${x + r},${top}H${x + bw - r}Q${x + bw},${top} ${x + bw},${top + r}V${m.top + ih}Z"/>`;
  });
  s += `</g>`;
  // target: one horizontal segment per run of days with the same value
  let path = "";
  let prev = null;
  days.forEach((d, i) => {
    const v = tgt(d);
    const x0 = m.left + i * band, x1 = x0 + band;
    if (v == null) {
      // no target that day: the line breaks
    } else if (prev == null) path += `M${x0},${y(v)}H${x1}`;
    else if (prev === v) path += `H${x1}`;
    else path += `V${y(v)}H${x1}`; // step to the new period's value
    prev = v;
  });
  if (path) {
    s += `<path class="target" fill="none" d="${path}"/>`;
    const last = tgt(days[days.length - 1]);
    if (last != null) s += `<text class="target-lbl" x="${W - m.right}" y="${y(last) - 5}" text-anchor="end">${tname} ${fmt(last, digits)}</text>`;
  }
  if (!days.some((d) => d[key] != null && d[key] !== 0)) {
    s += `<text class="empty-msg" x="${m.left + iw / 2}" y="${m.top + ih / 2}" text-anchor="middle">No data in this range</text>`;
  }
  // full-height hit targets, wider than the bars
  days.forEach((d, i) => {
    s += `<rect class="hit" data-i="${i}" x="${m.left + i * band}" y="${m.top}" width="${band}" height="${ih}"/>`;
  });

  el.innerHTML = `<svg xmlns="${SVG_NS}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(key)} per day">${s}</svg>`;

  const svg = el.firstChild;
  const tip = $("#tooltip");
  svg.addEventListener("mousemove", (e) => {
    const hit = e.target.closest(".hit");
    $$(".bar.hot, .dot.hot", svg).forEach((b) => b.classList.remove("hot"));
    if (!hit) return (tip.hidden = true);
    const i = Number(hit.dataset.i);
    const d = days[i];
    $(`.bar[data-i="${i}"], .dot[data-i="${i}"]`, svg)?.classList.add("hot");
    const v = d[key];
    const target = tgt(d);
    const gap = d.micros_unknown && key in d.micros_unknown ? microGap(d, key) : "";
    tip.innerHTML = `<b>${fmtDayWd(d.day)}</b>${fmt(v, digits)} ${unit}${target && v != null ? ` · ${fmt((v / target) * 100)}% of ${tname} ${fmt(target, digits)}` : ""}${gap ? `<br><small>${esc(gap)}</small>` : ""}${d.excluded ? "<br><small>🚫 Not counted in the statistics</small>" : ""}`;
    tip.hidden = false;
    const tw = tip.offsetWidth;
    tip.style.left = `${Math.min(e.clientX + 12, window.innerWidth - tw - 8)}px`;
    tip.style.top = `${e.clientY + 14}px`;
  });
  svg.addEventListener("mouseleave", () => {
    tip.hidden = true;
    $$(".bar.hot, .dot.hot", svg).forEach((b) => b.classList.remove("hot"));
  });
  svg.addEventListener("click", (e) => {
    const hit = e.target.closest(".hit");
    if (hit) {
      tip.hidden = true;
      goDay(days[Number(hit.dataset.i)].day);
    }
  });
}

/** Draws splitChart's bars: protein at the bottom, then carbs, then fat. */
function drawSplitChart(el, days) {
  const W = el.clientWidth, H = el.clientHeight;
  if (!W || !H) return;
  const m = { top: 14, right: 8, bottom: 22, left: 44 };
  const iw = W - m.left - m.right, ih = H - m.top - m.bottom;
  const y = (share) => m.top + ih - share * ih;
  const band = iw / days.length;
  const gap = Math.min(2, band * 0.25);
  const bw = Math.max(1, band - gap);
  const macros = ENERGY.map((e) => MACROS.find((x) => x.key === e.key));
  const shares = days.map((d) => (d.kcal > 0 ? energySplit(d) : null));
  // the target split, only when all three are set that day
  const goals = days.map((d) => (d.targets && ENERGY.every((e) => d.targets[e.key]) ? energySplit(d.targets) : null));
  const pct = (p) => `${Math.round(p * 100)}%`;

  let s = `<g class="grid axis">`;
  for (let i = 0; i <= 4; i++) {
    const v = i / 4;
    s += `<line x1="${m.left}" x2="${W - m.right}" y1="${y(v)}" y2="${y(v)}"/>`;
    s += `<text x="${m.left - 6}" y="${y(v) + 4}" text-anchor="end">${pct(v)}</text>`;
  }
  s += `</g><g class="axis">`;
  const every = Math.ceil(days.length / Math.max(1, Math.floor(iw / 64)));
  days.forEach((d, i) => {
    if ((days.length - 1 - i) % every) return;
    s += `<text x="${m.left + i * band + band / 2}" y="${H - 6}" text-anchor="middle">${d.day.slice(5)}</text>`;
  });
  s += `</g>`;
  shares.forEach((sh, i) => {
    if (!sh) return;
    const x = m.left + i * band + gap / 2;
    let at = 0;
    s += `<g class="stack${days[i].excluded ? " excluded" : ""}" data-i="${i}">`;
    sh.forEach((p, j) => {
      s += `<rect x="${x}" y="${y(at + p)}" width="${bw}" height="${p * ih}" style="fill:${macros[j].color}"/>`;
      at += p;
    });
    s += `</g>`;
  });
  // the targets: where protein ends and where carbs end, stepping where a target changed
  for (const upTo of [1, 2]) {
    let path = "", prev = null;
    goals.forEach((g, i) => {
      const v = g ? g.slice(0, upTo).reduce((a, b) => a + b, 0) : null;
      const x0 = m.left + i * band, x1 = x0 + band;
      if (v == null) {
        // no target that day: the line breaks
      } else if (prev == null) path += `M${x0},${y(v)}H${x1}`;
      else if (Math.abs(prev - v) < 1e-9) path += `H${x1}`;
      else path += `V${y(v)}H${x1}`;
      prev = v;
    });
    if (path) s += `<path class="target" fill="none" d="${path}"/>`;
  }
  if (!shares.some(Boolean)) {
    s += `<text class="empty-msg" x="${m.left + iw / 2}" y="${m.top + ih / 2}" text-anchor="middle">No data in this range</text>`;
  }
  days.forEach((d, i) => {
    s += `<rect class="hit" data-i="${i}" x="${m.left + i * band}" y="${m.top}" width="${band}" height="${ih}"/>`;
  });
  el.innerHTML = `<svg xmlns="${SVG_NS}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Share of each day's calories from protein, carbs and fat">${s}</svg>`;

  const svg = el.firstChild;
  const tip = $("#tooltip");
  const cool = () => $$(".stack.hot", svg).forEach((g) => g.classList.remove("hot"));
  svg.addEventListener("mousemove", (e) => {
    const hit = e.target.closest(".hit");
    cool();
    if (!hit) return (tip.hidden = true);
    const i = Number(hit.dataset.i);
    const sh = shares[i], g = goals[i];
    $(`.stack[data-i="${i}"]`, svg)?.classList.add("hot");
    tip.innerHTML = `<b>${fmtDayWd(days[i].day)}</b>${
      sh
        ? `${fmt(days[i].kcal)} kcal: ${macros.map((x, j) => `${x.label} ${pct(sh[j])}${g ? ` <small>(target ${pct(g[j])})</small>` : ""}`).join(" · ")}`
        : "Nothing logged"
    }`;
    tip.hidden = false;
    const tw = tip.offsetWidth;
    tip.style.left = `${Math.min(e.clientX + 12, window.innerWidth - tw - 8)}px`;
    tip.style.top = `${e.clientY + 14}px`;
  });
  svg.addEventListener("mouseleave", () => {
    tip.hidden = true;
    cool();
  });
  svg.addEventListener("click", (e) => {
    const hit = e.target.closest(".hit");
    if (hit) {
      tip.hidden = true;
      goDay(days[Number(hit.dataset.i)].day);
    }
  });
}

// --- help view ---------------------------------------------------------------

function renderHelp() {
  document.title = "Help · Pamela";
  const { profile, meals } = state.config;
  const today = todayISO();
  const tgt = state.targets
    .map((t) => {
      const v = targetOn(t.periods, today);
      const shown = v == null ? "—" : t.key === "sleep_h" ? `${v} h` : `${fmt(v)} ${t.unit === "kcal" || t.unit === "steps" ? "" : t.unit}`;
      return `<tr><td>${TARGET_EMOJI[t.key] ?? ""} ${esc(t.label)}</td><td class="n">${shown}</td></tr>`;
    })
    .join("");
  $("#help-settings").innerHTML = `
    <dl class="help-dl">
      <dt>⚖️ Body weight</dt><dd>${
        state.profile.last_weight
          ? `${fmt(state.profile.last_weight.weight_kg, 1)} kg, logged ${fmtDay(state.profile.last_weight.day)}`
          : `${fmtQty(profile.weight_kg)} kg, from <code>info/config.toml</code> until you log a weigh-in`
      }</dd>
      <dt>📏 Height</dt><dd>${state.profile.height_cm != null ? `${fmt(state.profile.height_cm, 1)} cm` : "not set"}, in <a href="#/settings">Settings</a></dd>
      <dt>🎂 Age</dt><dd>${state.profile.age != null ? `${state.profile.age}` : "no date of birth"}, in <a href="#/settings">Settings</a></dd>
      <dt>🍽️ Meals</dt><dd>${meals.names.map(esc).join(", ")}</dd>
      <dt>🏃 Exercise types</dt><dd>${state.activityTypes.length}, in <a href="#/settings">Settings</a></dd>
    </dl>
    <h3>🎯 Today's targets</h3>
    <table class="help-table"><tbody>${tgt}</tbody></table>
    <p>Change them in <a href="#/settings">Settings</a>.</p>`;
}

// --- help pages ----------------------------------------------------------------

/** Help is one page per section (#/help throughout): the index and the pager below each
 * page switch between them. A subsection link opens its page and scrolls to it, and the
 * subsection being read is marked in the index. */
let markHelpIndex = () => {};

function wireHelpIndex() {
  const pages = $$(".help-content > .help-card");
  const links = $$(".help-index a[data-jump]");
  const pageOf = (id) => document.getElementById(id)?.closest(".help-card");
  const pager = document.createElement("nav");
  pager.className = "help-pager";
  pager.setAttribute("aria-label", "Help pages");
  $(".help-content").append(pager);
  const title = (page) => page.querySelector("h2").textContent.trim();
  let current = pages[0];

  const setCurrent = (id) => {
    for (const a of links) {
      if (a.dataset.jump === id) a.setAttribute("aria-current", "location");
      else a.removeAttribute("aria-current");
    }
  };
  /** Shows ``page``; ``at`` is the id to scroll to (none: the top of the page). */
  const show = (page, at) => {
    current = page;
    for (const p of pages) p.hidden = p !== page;
    const i = pages.indexOf(page);
    const prev = pages[i - 1], next = pages[i + 1];
    pager.innerHTML = `
      ${prev ? `<button type="button" class="btn ghost" data-help-page="${prev.id}">← ${esc(title(prev))}</button>` : "<span></span>"}
      <span class="help-page-n">${i + 1} / ${pages.length}</span>
      ${next ? `<button type="button" class="btn ghost" data-help-page="${next.id}">${esc(title(next))} →</button>` : "<span></span>"}`;
    setCurrent(at ?? page.id);
    jumping = true;
    clearTimeout(jumpTimer);
    jumpTimer = setTimeout(() => (jumping = false), 1500); // in case no scrollend comes
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (at && at !== page.id) document.getElementById(at).scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    else scrollTo({ top: 0 });
  };
  $(".help-index").addEventListener("click", (e) => {
    const a = e.target.closest("a[data-jump]");
    if (!a) return;
    e.preventDefault(); // a plain #anchor would change the route
    show(pageOf(a.dataset.jump), a.dataset.jump);
  });
  pager.addEventListener("click", (e) => {
    const b = e.target.closest("[data-help-page]");
    if (b) show(document.getElementById(b.dataset.helpPage));
  });
  let jumping = false, jumpTimer;
  addEventListener("scrollend", () => (jumping = false));
  const mark = () => {
    if (state.view !== "help" || jumping) return;
    // The page, or the last of its subsections whose top has scrolled past the upper
    // third of the window.
    const line = innerHeight / 3;
    let at = current.id;
    for (const h of $$("h3[id]", current)) if (h.getBoundingClientRect().top <= line) at = h.id;
    if (!links.some((a) => a.dataset.jump === at)) at = current.id;
    setCurrent(at);
  };
  addEventListener("scroll", mark, { passive: true });
  show(current);
  markHelpIndex = () => requestAnimationFrame(mark); // also on a direct load of #/help
}

// --- light / dark mode -------------------------------------------------------------

// The theme lives in <meta name="color-scheme">: "light dark" follows the system, "light"
// or "dark" is the toggle's pick. The CSS maps it to color-scheme, and light-dark() does the rest.
const schemeMeta = () => $('meta[name="color-scheme"]');
const systemTheme = () => (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");

/** The theme on screen: the one picked with the toggle, else the system's. */
function currentTheme() {
  const picked = schemeMeta().content;
  return picked === "light" || picked === "dark" ? picked : systemTheme();
}

function applyTheme(picked) {
  schemeMeta().content = picked === "light" || picked === "dark" ? picked : "light dark";
  labelThemeButton(); // everything else, charts included, is drawn with CSS variables
}

function labelThemeButton() {
  const label = currentTheme() === "dark" ? "Switch to light mode" : "Switch to dark mode";
  $("#theme-btn").title = label;
  $("#theme-btn").setAttribute("aria-label", label);
}

/** Switches to the other theme. Switching back to the system's one forgets the pick, so
 * Pamela follows the system again; a pick that the system later matches is kept. */
function toggleTheme() {
  const next = currentTheme() === "dark" ? "light" : "dark";
  const picked = next === systemTheme() ? null : next;
  try {
    // only a per-browser preference
    if (picked) localStorage.setItem("pamela-theme", picked);
    else localStorage.removeItem("pamela-theme");
  } catch {}
  applyTheme(picked);
}

// --- deleting: one day, or whole kinds of data (Danger Zone) ----------------------

/** Lets saves in progress (and a note being typed) land first, so none of them
 * recreates what's about to be deleted. With ``dropNote``, unsaved note typing is discarded. */
async function settleSaves(dropNote = false) {
  if (dropNote) {
    clearTimeout(noteTimer);
    notePending = null;
  }
  document.activeElement?.blur?.();
  if (!dropNote) flushNote();
  while (inFlight.size) await Promise.allSettled([...inFlight]);
}

async function clearDay() {
  const d = state.dayData;
  if (!d) return;
  const m = d.metrics;
  const parts = [];
  if (d.entries.length) parts.push(`${d.entries.length} food entr${d.entries.length === 1 ? "y" : "ies"}`);
  if (d.activities.length) parts.push(`${d.activities.length} activit${d.activities.length === 1 ? "y" : "ies"}`);
  if (["steps", "sleep_min", "mood", "weight_kg", "body_fat_pct"].some((k) => m[k] != null) || m.feelings?.length || m.ailments?.length) parts.push("the check-in");
  if (d.note || $("#notes-input").value.trim()) parts.push("the note");
  if (!parts.length) return toast("Nothing is logged on this day");
  const list = parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts[0];
  const ok = await confirmDialog({
    title: `🗑️ Clear ${fmtDayWd(d.day)}?`,
    body: `<p>This deletes ${esc(list)}, as if the day had never been filled in.</p><p>This can't be undone.</p>`,
    ok: "Clear day",
  });
  if (!ok) return;
  const day = d.day;
  try {
    await settleSaves(true);
    await api("DELETE", `/days/${day}`);
    resetActivityForm();
    await loadDay();
    toast(`${fmtDayWd(day)} cleared`);
  } catch (err) {
    showError(err);
  }
}

function buildWipeList() {
  $("#wipe-list").innerHTML = state.vocab.wipe_targets
    .map((t) => `<label class="wipe-item"><input type="checkbox" name="what" value="${t.key}"><span><b>${esc(t.label)}</b><small>${esc(t.hint)}</small></span></label>`)
    .join("");
}

/** Keeps "Select all" (checked, unchecked or in between) and the button in step. */
function updateWipeForm() {
  const boxes = $$('#wipe-list input[name="what"]');
  const n = boxes.filter((b) => b.checked).length;
  const all = $("#wipe-all");
  all.checked = n === boxes.length;
  all.indeterminate = n > 0 && n < boxes.length;
  const btn = $("#wipe-btn");
  btn.disabled = !n;
  btn.textContent = n === boxes.length ? "Delete everything…" : n ? `Delete ${n} selected…` : "Delete selected…";
}

function wipeSelection() {
  return $$('#wipe-list input[name="what"]').filter((b) => b.checked).map((b) => b.value);
}

function openWipeDialog() {
  const what = wipeSelection();
  if (!what.length) return;
  const everything = what.length === state.vocab.wipe_targets.length;
  $("#wipe-sum").innerHTML = state.vocab.wipe_targets
    .filter((t) => what.includes(t.key))
    .map((t) => `<li><b>${esc(t.label)}</b>: ${esc(t.hint)}</li>`)
    .join("");
  $("#wipe-alert").hidden = !everything;
  $("#wipe-phrase").textContent = everything ? "delete all" : "delete";
  $("#wipe-input").value = "";
  $("#wipe-confirm").disabled = true;
  $("#wipe-confirm").textContent = everything ? "Delete everything" : "Delete";
  $("#wipe-dialog").classList.toggle("everything", everything);
  $("#wipe-dialog").showModal();
  $("#wipe-input").focus();
}

function wipeTyped() {
  return $("#wipe-input").value.trim().toLowerCase() === $("#wipe-phrase").textContent;
}

async function runWipe() {
  const what = wipeSelection();
  if (!what.length || !wipeTyped()) return;
  const btn = $("#wipe-confirm");
  btn.disabled = true;
  try {
    await settleSaves(true);
    const { counts } = await api("POST", "/wipe", { what });
    $("#wipe-dialog").close();
    for (const b of $$('#wipe-list input[name="what"]')) b.checked = false;
    updateWipeForm();
    if (what.includes("foods")) state.draft = null; // its foods are gone
    state.foods = [];
    state.groceries = null;
    if (what.includes("foods") || what.includes("groceries")) resetCartForm();
    await loadSavedMeals().catch(() => {});
    const total = Object.values(counts).reduce((a, b) => a + b, 0);
    toast(`Deleted ${fmt(total)} item${total === 1 ? "" : "s"}`);
  } catch (err) {
    btn.disabled = false;
    showError(err);
  }
}

// --- confirm ------------------------------------------------------------------

/** Pamela's own "Are you sure?" pop-up. ``body`` is HTML (escape what goes in it).
 * Resolves true if confirmed, false if cancelled (Cancel, Esc or the backdrop). */
function confirmDialog({ title, body, ok = "Delete", danger = true }) {
  const dlg = $("#confirm-dialog");
  $("#confirm-h").textContent = title;
  $("#confirm-body").innerHTML = body;
  $("#confirm-ok").textContent = ok;
  $("#confirm-ok").className = `btn ${danger ? "danger" : "primary"}`;
  return new Promise((resolve) => {
    const onClose = () => {
      dlg.removeEventListener("close", onClose);
      resolve(dlg.returnValue === "ok");
    };
    dlg.returnValue = "";
    dlg.addEventListener("close", onClose);
    dlg.showModal();
    $("#confirm-cancel").focus();
  });
}

// --- exit ("Save & close") ------------------------------------------------------

/** What's only in this page and would be lost with it: a meal draft not logged yet, and
 * a new cart with items in it (a cart being edited is in the database already). */
function unsavedWork() {
  const notes = [];
  if (state.draft) notes.push(`The meal draft “${state.draft.name}” isn't logged yet and will be discarded.`);
  if (!state.editingCartId && (state.trip.length || state.tripExtras.length)) {
    notes.push(`The new cart (${cartCounts(state.trip.length, state.tripExtras.length)}) isn't added yet and will be discarded.`);
  }
  return notes;
}

function openExitDialog() {
  const notes = unsavedWork();
  $("#exit-warn").textContent = notes.join(" ");
  $("#exit-warn").hidden = !notes.length;
  $("#exit-dialog").showModal();
}

async function saveAndClose() {
  const btn = $("#exit-confirm");
  btn.disabled = true;
  btn.textContent = "Saving…";
  // Blurring fires "change" on a field still being typed in (steps, weight…), so it saves too.
  document.activeElement?.blur?.();
  flushNote();
  try {
    // A save can start another (e.g. a reload after it), so wait until nothing is left.
    while (inFlight.size) await Promise.allSettled([...inFlight]);
    await api("GET", "/config"); // still running? /exit can't report an error once it's down
  } catch (err) {
    btn.disabled = false;
    btn.textContent = "Save & close";
    $("#exit-dialog").close();
    return showError(err.status ? err : new Error("Couldn't reach Pamela's server. Is it still running?"));
  }
  // The farewell page stops the server once it has been sent.
  exiting = true; // the exit dialog already said what's discarded
  // A POST: nothing but this button (no link, image or prefetch) can stop the server.
  const form = document.createElement("form");
  form.method = "post";
  form.action = "/exit";
  document.body.append(form);
  form.submit();
}

// --- wiring ------------------------------------------------------------------

function wire() {
  window.addEventListener("hashchange", route);
  $(".skip-link").addEventListener("click", (e) => {
    e.preventDefault(); // the #hash is the router's: following the link would open the Day tab
    $("#main").focus();
  });
  $("#exit-btn").addEventListener("click", openExitDialog);
  $("#theme-btn").addEventListener("click", toggleTheme);
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => labelThemeButton());
  // another tab switched the theme
  addEventListener("storage", (e) => {
    if (e.key === "pamela-theme" || e.key === null) applyTheme(prefGet("pamela-theme"));
  });
  // a dialog's error message goes away once it closes or something in it changes
  for (const type of ["close", "input"]) {
    document.addEventListener(type, (e) => {
      const slot = e.target.closest?.("dialog")?.querySelector(".dialog-error");
      if (slot) slot.hidden = true;
    }, true);
  }
  labelThemeButton();
  $("#exit-confirm").addEventListener("click", saveAndClose);
  $("#confirm-ok").addEventListener("click", () => $("#confirm-dialog").close("ok"));
  wireHelpIndex();
  wireNavMenus();
  wireToast();

  // top bar
  $("#prev-day").addEventListener("click", () => goDay(addDays(state.day, -1)));
  $("#next-day").addEventListener("click", () => goDay(addDays(state.day, 1)));
  $("#today-btn").addEventListener("click", () => goDay(todayISO()));
  $("#day-btn").addEventListener("click", openDayPicker);
  $("#day-input").addEventListener("change", (e) => {
    const v = e.target.value;
    if (!v) return;
    if (v > todayISO()) {
      toast("Days in the future can't be opened yet", true);
      e.target.value = state.day;
      return;
    }
    goDay(v);
  });
  document.addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target.closest("input, select, textarea")) return;
    if (e.key === "?") location.hash = "#/help";
    if (state.view !== "day") return;
    if (e.key === "[") goDay(addDays(state.day, -1));
    if (e.key === "]") goDay(addDays(state.day, 1)); // ignored on today
  });

  // entry form
  for (const r of $$('input[name="entry-mode"]')) r.addEventListener("change", () => {
    setEntryMode(entryMode());
    onEatenOutChange();
  });
  $("#entry-form").addEventListener("submit", submitEntry);
  $("#edit-cancel").addEventListener("click", cancelEdit);
  $("#entry-qty").addEventListener("input", () => updatePreview("qty"));
  $("#entry-servings").addEventListener("input", () => onEntryAlt("servings"));
  $("#entry-packs").addEventListener("input", () => onEntryAlt("packs"));
  $("#entry-meal").addEventListener("change", () => {
    updateDraftCommit();
    updateEatCommit();
  });
  $("#entry-out").addEventListener("change", onEatenOutChange);
  for (const r of $$("#draft-place input")) r.addEventListener("change", () => {
    if (state.draft?.place !== "both") return;
    state.draft.out = r.value === "out";
    renderDraft(); // stock checks and the Log button follow the choice
  });
  foodCombo({
    input: $("#food-search"),
    order: "have", // favorites, then what you have in stock, then A-Z
    showStock: () => !eatenOut(),
    list: $("#food-suggest"),
    onPick: selectFood,
    onCreate: createFoodFrom,
    onInput: () => {
      state.selectedFood = null;
      updatePreview();
    },
    canSubmit: () => !!state.selectedFood,
  });
  $("#portion-chips").addEventListener("click", (e) => {
    const chip = e.target.closest("[data-portion], [data-portion-all]");
    if (!chip) return;
    // all that's left is taken exactly (rounding it could leave a crumb in stock, or ask for more)
    $("#entry-qty").value = "portionAll" in chip.dataset
      ? Number(Number(chip.dataset.portionAll).toPrecision(12))
      : Math.round(Number(chip.dataset.portion) * 100) / 100;
    updatePreview();
    $("#entry-qty").focus();
  });

  // meal draft
  draftTable = itemsTable({
    tbody: $("#draft-body"),
    tfoot: $("#draft-foot"),
    getItems: () => state.draft?.items ?? [],
    fiber: true,
    empty: "No foods left in this draft. Add one below, or discard it.",
    onChange: updateDraftCommit,
    qtyExtra: (it, i) =>
      draftLeft(i) > 1e-6
        ? `<button type="button" class="row-btn all-left" data-all-left="${i}" title="Finish it: use all that's left of it in stock">🛒 All that's left</button>`
        : "",
  });
  $("#draft-body").addEventListener("click", (e) => {
    const b = e.target.closest("[data-all-left]");
    if (!b) return;
    const i = Number(b.dataset.allLeft);
    const left = draftLeft(i);
    if (!(left > 1e-6)) return;
    state.draft.items[i].quantity = Number(left.toPrecision(12)); // exact: no crumb left in stock
    draftTable.render();
    updateDraftCommit();
    $(`#draft-body [data-qty-i="${i}"]`)?.focus();
  });
  $("#saved-pick").addEventListener("change", async (e) => {
    const value = e.target.value;
    // another meal than the one in stock being edited (or a meal in stock, while editing a
    // logged meal): that's something new, not the edit
    const ed = state.editing?.kind;
    if (ed === "portion" || (ed === "log" && value.startsWith("stock:"))) {
      cancelEdit();
      e.target.value = value;
    }
    if (value.startsWith("stock:")) {
      const m = state.stockedMeals.find((x) => `stock:${x.id}` === value);
      if (m) startEating(m);
      return;
    }
    const sm = state.savedMeals.find((x) => String(x.id) === value);
    if (!sm) return;
    // fresh from the server: what's left of its foods may have changed since it was loaded
    const fresh = await api("GET", `/saved-meals/${sm.id}`).catch(() => sm);
    if (e.target.value !== String(sm.id)) return; // another one was picked meanwhile
    state.savedMeals = state.savedMeals.map((x) => (x.id === sm.id ? fresh : x));
    startDraft(fresh);
  });
  foodCombo({
    input: $("#draft-search"),
    order: "have", // favorites, then what you have in stock, then A-Z
    showStock: () => !draftOut(),
    list: $("#draft-suggest"),
    onPick: (f) => {
      state.draft.items.push(itemFromFood(f));
      $("#draft-search").value = "";
      draftTable.render();
      updateDraftCommit();
      $(`#draft-body [data-qty-i="${state.draft.items.length - 1}"]`)?.select();
    },
  });
  $("#draft-servings").addEventListener("click", (e) => {
    const chip = e.target.closest("[data-servings]");
    if (chip) scaleDraft(Number(chip.dataset.servings));
  });
  // any number of times the meal: every food scales, the box keeps what's typed
  $("#draft-times").addEventListener("input", (e) => {
    const f = num(e.target.value);
    if (f > 0) scaleDraft(f);
  });
  $("#draft-times").addEventListener("change", renderDraftServings);
  $("#draft-times").addEventListener("keydown", (e) => {
    if (isEnter(e)) e.preventDefault();
  });
  $("#draft-discard").addEventListener("click", discardDraft);
  $("#draft-commit").addEventListener("click", commitDraft);
  $("#draft-keep").addEventListener("click", openKeep);
  $("#keep-form").addEventListener("submit", submitKeep);
  $("#save-meal-form").addEventListener("submit", submitSaveMeal);
  $("#save-meal-dialog").addEventListener("close", () => (savingMeal = null));
  $("#keep-dialog").addEventListener("close", () => (keeping = null));

  // eating a meal in stock
  $("#eat-chips").addEventListener("click", (e) => {
    const chip = e.target.closest("[data-eat]");
    if (!chip || !state.eating) return;
    state.eating.servings = Number(chip.dataset.eat);
    renderEat();
  });
  $("#eat-servings").addEventListener("input", (e) => {
    if (!state.eating) return;
    state.eating.servings = num(e.target.value) ?? 0;
    renderEatAmounts();
  });
  $("#eat-servings").addEventListener("keydown", (e) => {
    if (isEnter(e)) {
      e.preventDefault();
      commitEat();
    }
  });
  $("#eat-discard").addEventListener("click", discardEat);
  $("#eat-commit").addEventListener("click", commitEat);

  // check-in
  $("#steps-input").addEventListener("change", () => commitUnlessAdding("steps", commitSteps));
  $("#sleep-input").addEventListener("change", () => commitUnlessAdding("sleep", commitSleep));
  for (const btn of $$("[data-add]")) {
    const which = btn.dataset.add;
    const commit = which === "steps" ? commitSteps : commitSleep;
    // keep the focus in the field, so clicking "+" doesn't first save the value as the total
    btn.addEventListener("mousedown", (e) => e.preventDefault());
    btn.addEventListener("click", () => addToMetric(which));
    // tabbed to "+" and then away without pressing it: save as a normal edit
    btn.addEventListener("blur", (e) => e.relatedTarget !== $(`#${which}-input`) && commit());
  }
  $("#weight-input").addEventListener("change", (e) =>
    commitBody(e.target, "weight_kg", 0, 500, "Weight: type kilograms, like 72.5")
  );
  $("#bodyfat-input").addEventListener("change", (e) =>
    commitBody(e.target, "body_fat_pct", 0, 99.9, "Body fat: type a percentage, like 18.5")
  );
  for (const id of ["#steps-input", "#sleep-input", "#weight-input", "#bodyfat-input"]) {
    $(id).addEventListener("keydown", (e) => isEnter(e) && e.target.blur());
  }
  $("#mood-scale").addEventListener("click", (e) => {
    const b = e.target.closest("[data-mood]");
    if (!b) return;
    const mood = Number(b.dataset.mood);
    saveCheckin({ mood: state.dayData.metrics.mood === mood ? null : mood }); // click again to clear
  });
  for (const [box, attr, key] of [["#feelings", "feeling", "feelings"], ["#ailments", "ailment", "ailments"]]) {
    $(box).addEventListener("click", (e) => {
      const b = e.target.closest(`[data-${attr}]`);
      if (!b) return;
      const cur = new Set(state.dayData.metrics[key]);
      if (cur.has(b.dataset[attr])) cur.delete(b.dataset[attr]);
      else cur.add(b.dataset[attr]);
      saveCheckin({ [key]: [...cur] });
    });
  }

  // notes
  $("#notes-input").addEventListener("input", noteTyped);
  $("#notes-input").addEventListener("change", flushNote);
  window.addEventListener("pagehide", () => {
    unloading = true;
    // A field still being typed in (steps, weight, an amount…) saves on "change" or on
    // "blur". Blurring fires both in Chromium, but Firefox skips "change" while the page
    // goes, so it's sent by hand there (the handlers skip a value that didn't change).
    const field = document.activeElement?.closest?.("input, textarea, select");
    if (field) {
      let changed = false;
      const seen = () => (changed = true);
      field.addEventListener("change", seen);
      field.blur();
      field.removeEventListener("change", seen);
      if (!changed) field.dispatchEvent(new Event("change", { bubbles: true }));
    }
    flushNote(); // the note saves on its own
  });
  // back from the back/forward cache: the page lives on
  window.addEventListener("pageshow", () => (unloading = false));
  // a meal draft or a new cart that isn't saved yet: ask before the page goes
  window.addEventListener("beforeunload", (e) => {
    if (!exiting && unsavedWork().length) e.preventDefault();
  });

  // sorting the log and the activities by hand
  sortable({ root: $("#log-body"), sel: state.logSel, layout: logLayout, save: saveLogOrder });
  sortable({
    root: $("#act-list"),
    sel: state.actSel,
    layout: () => [{ bucket: "", keys: (state.dayData?.activities ?? []).map((a) => `a:${a.id}`) }],
    save: saveActivityOrder,
  });

  // log table
  $("#log-body").addEventListener("click", async (e) => {
    const add = e.target.closest("[data-add-meal]");
    if (add) {
      $("#entry-meal").value = add.dataset.addMeal;
      updateDraftCommit();
      const mode = entryMode();
      (mode === "catalog" ? $("#food-search") : mode === "quick" ? $("#quick-name") : $("#saved-pick")).focus();
      return;
    }
    const save = e.target.closest("[data-save-meal]");
    if (save) return saveMealAsSaved(save.dataset.saveMeal);
    const again = e.target.closest("[data-again-meal]");
    if (again) return logAgainToday(again.dataset.againMeal);
    const fold = e.target.closest("[data-fold-log]");
    if (fold) {
      const id = Number(fold.dataset.foldLog);
      if (!state.foldedLogs.delete(id)) state.foldedLogs.add(id);
      renderLog();
      $(`#log-body [data-fold-log="${id}"]`)?.focus();
      return;
    }
    const editE = e.target.closest("[data-edit-entry]");
    if (editE) return editEntry(Number(editE.dataset.editEntry));
    const editL = e.target.closest("[data-edit-log]");
    if (editL) return editMealLog(Number(editL.dataset.editLog));
    const editP = e.target.closest("[data-edit-portion]");
    if (editP) return editPortion(Number(editP.dataset.editPortion));
    const delLog = e.target.closest("[data-del-log]");
    if (delLog) return deleteMealLog(Number(delLog.dataset.delLog));
    const del = e.target.closest("[data-del-entry]");
    if (del) {
      try {
        await api("DELETE", `/entries/${del.dataset.delEntry}`);
        await loadDay();
      } catch (err) {
        showError(err);
      }
      return;
    }
    const qty = e.target.closest("[data-edit-qty]");
    if (qty) startQtyEdit(qty);
  });

  // activity
  $("#activity-form").addEventListener("submit", submitActivity);
  $("#act-type").addEventListener("change", updateActivityForm);
  $("#activity-form").elements.duration_min.addEventListener("input", updateActivityForm);
  $("#act-cancel").addEventListener("click", resetActivityForm);
  $("#clear-day").addEventListener("click", clearDay);
  $("#summary").addEventListener("change", (e) => {
    if (e.target.id === "day-counted") setDayCounted(e.target.checked);
  });

  // Danger Zone (its checkboxes come with the vocabulary: buildVocabControls)
  $("#wipe-list").addEventListener("change", updateWipeForm);
  $("#wipe-all").addEventListener("change", (e) => {
    for (const b of $$('#wipe-list input[name="what"]')) b.checked = e.target.checked;
    updateWipeForm();
  });
  $("#wipe-form").addEventListener("submit", (e) => {
    e.preventDefault();
    openWipeDialog();
  });
  $("#wipe-input").addEventListener("input", () => ($("#wipe-confirm").disabled = !wipeTyped()));
  $("#wipe-dialog-form").addEventListener("submit", (e) => {
    e.preventDefault(); // stay open until the delete is done
    runWipe();
  });
  $("#comfort-stars").addEventListener("click", (e) => {
    const star = e.target.closest("[data-star]");
    if (!star) return;
    const input = $("#activity-form").elements.comfort;
    input.value = input.value === star.dataset.star ? "" : star.dataset.star;
    renderComfortStars();
  });
  renderComfortStars();
  // the reminder shows up at 9 PM (and goes at midnight) without a reload
  setInterval(updateStepsReminder, 60_000);
  $("#act-list").addEventListener("click", async (e) => {
    const edit = e.target.closest("[data-edit-activity]");
    if (edit) return editActivity(Number(edit.dataset.editActivity));
    const del = e.target.closest("[data-del-activity]");
    if (!del) return;
    try {
      await api("DELETE", `/activities/${del.dataset.delActivity}`);
      if (state.editingActivityId === Number(del.dataset.delActivity)) resetActivityForm();
      await loadDay();
    } catch (err) {
      showError(err);
    }
  });

  // foods
  const foodForm = $("#food-form");
  foodForm.addEventListener("submit", submitFood);
  foodForm.addEventListener("input", (e) => {
    updateKcalHint();
    updateAbvHint();
    if (e.target.name === "unit") updateFormUnit();
  });
  foodForm.elements.food_group.addEventListener("change", updateFoodFormKind);
  foodForm.addEventListener("change", (e) => {
    // A diet implies the broader ones (vegan -> vegetarian -> pescatarian and
    // ovolactovegetarian): checking one checks those, unchecking one unchecks the
    // stricter ones.
    const implies = state.vocab.diet_implies;
    if (!(e.target.name in implies) && !Object.values(implies).flat().includes(e.target.name)) return;
    const el = foodForm.elements;
    if (e.target.checked) {
      const todo = [e.target.name];
      while (todo.length) {
        for (const t of implies[todo.pop()] ?? []) {
          el[t].checked = true;
          todo.push(t);
        }
      }
    } else {
      for (let changed = true; changed; ) {
        changed = false;
        for (const [strict, broader] of Object.entries(implies)) {
          if (el[strict].checked && !broader.every((b) => el[b].checked)) {
            el[strict].checked = false;
            changed = true;
          }
        }
      }
    }
  });
  $("#ean-lookup").addEventListener("click", lookupBarcode);
  foodForm.elements.ean.addEventListener("keydown", (e) => {
    // barcode scanners type the digits and press Enter
    if (isEnter(e)) {
      e.preventDefault();
      lookupBarcode();
    }
  });
  $("#food-cancel").addEventListener("click", resetFoodForm);
  $("#food-is-meta").addEventListener("change", updateMetaLock);
  $("#meta-members").addEventListener("click", (e) => {
    if (e.target.closest("#meta-unlink")) unlinkMetaMembers();
  });
  $("#food-meta").addEventListener("change", fillFromMeta);
  $("#foods-filter").addEventListener("input", renderFoods);
  $("#group-filter").addEventListener("change", renderFoods);
  $("#meta-filter").addEventListener("change", renderFoods);
  $("#ean-status").addEventListener("click", (e) => {
    const edit = e.target.closest("[data-edit-food]");
    if (edit) editFood(Number(edit.dataset.editFood));
  });
  $("#tag-filter").addEventListener("click", (e) => {
    const chip = e.target.closest("[data-tag]");
    if (!chip) return;
    const on = !state.foodTagFilter.has(chip.dataset.tag);
    if (on) state.foodTagFilter.add(chip.dataset.tag);
    else state.foodTagFilter.delete(chip.dataset.tag);
    chip.setAttribute("aria-pressed", String(on));
    renderFoods();
  });
  $("#food-saved").addEventListener("click", (e) => {
    const go = e.target.closest("[data-goto-food]");
    if (go) goToFood(Number(go.dataset.gotoFood));
  });
  const hideBtn = $("#hide-tags");
  hideBtn.setAttribute("aria-pressed", String(state.hideTags));
  hideBtn.addEventListener("click", () => {
    state.hideTags = !state.hideTags;
    prefSet("pamela-hide-tags", state.hideTags ? "1" : "0");
    hideBtn.setAttribute("aria-pressed", String(state.hideTags));
    $("#foods-groups").classList.toggle("hide-tags", state.hideTags);
  });
  $("#foods-groups").addEventListener("click", (e) => {
    const sort = e.target.closest("[data-sort]");
    if (sort) return sortFoodsBy(sort.dataset.sort);
    const fav = e.target.closest("[data-fav-food]");
    if (fav) return toggleFavoriteFood(Number(fav.dataset.favFood));
    const edit = e.target.closest("[data-edit-food]");
    if (edit) return editFood(Number(edit.dataset.editFood));
    // ticks: "click" carries Shift, and the box is already (un)ticked by then
    const cb = e.target.closest("[data-sel-food]");
    if (cb) return tickFood(cb, e.shiftKey);
    const all = e.target.closest("[data-sel-group]");
    if (all) tickFoodGroup(all);
  });
  $("#foods-delete").addEventListener("click", deleteSelectedFoods);
  $("#foods-clear-sel").addEventListener("click", () => {
    state.foodSel.clear();
    state.foodSelAnchor = null;
    syncFoodSelection();
  });

  // groceries
  foodCombo({
    input: $("#trip-search"),
    list: $("#trip-suggest"),
    onPick: (f) => {
      $("#trip-search").value = "";
      addTripItem(f);
    },
  });
  $("#trip-form").addEventListener("submit", submitTrip);
  $("#trip-day").addEventListener("change", renderTrip); // expiry dates can't be before it
  $("#trip-body").addEventListener("input", tripInput);
  $("#trip-body").addEventListener("keydown", (e) => {
    if (isEnter(e) && e.target.closest("input")) {
      e.preventDefault(); // Enter in a row moves on to the next food instead of submitting
      $("#trip-search").focus();
    }
  });
  $("#trip-body").addEventListener("click", async (e) => {
    const del = e.target.closest("[data-trip-del]");
    if (!del) return;
    const it = state.trip[Number(del.dataset.tripDel)];
    if (
      it.used > 1e-6 &&
      !(await confirmDialog({
        title: "Remove from this cart?",
        body: `<p><b>${esc(fmtQty(it.used))} ${esc(it.food.unit)}</b> of <b>${esc(it.food.name)}</b> was already eaten or thrown out.
          Those meals will take it from other carts, if there's any.</p>`,
        ok: "Remove",
      }))
    )
      return;
    const i = state.trip.indexOf(it);
    if (i < 0) return;
    state.trip.splice(i, 1);
    renderTrip();
  });
  $("#cart-cancel").addEventListener("click", resetCartForm);
  $("#extra-add").addEventListener("click", addExtra);
  $("#extra-body").addEventListener("input", extraInput);
  $("#extra-body").addEventListener("keydown", (e) => {
    if (isEnter(e) && e.target.closest("input")) e.preventDefault();
  });
  $("#extra-body").addEventListener("click", (e) => {
    const del = e.target.closest("[data-extra-del]");
    if (!del) return;
    state.tripExtras.splice(Number(del.dataset.extraDel), 1);
    renderTrip();
  });
  $("#trip-discount").addEventListener("input", renderTripTotal);
  $("#trip-fee").addEventListener("input", renderTripTotal);
  $("#trip-gift").addEventListener("change", renderTripTotal);
  $("#trip-fee").addEventListener("keydown", (e) => isEnter(e) && e.preventDefault());
  $("#trip-discount").addEventListener("keydown", (e) => isEnter(e) && e.preventDefault());
  $("#cart-delete").addEventListener("click", () => deleteCart(state.editingCartId));
  $("#stock-filter").addEventListener("input", () => renderGroceries());
  $("#carts-filter").addEventListener("input", () => {
    state.cartsShown = CARTS_PAGE;
    renderCarts();
  });
  for (const r of $$('input[name="stock-sort"]')) r.addEventListener("change", () => renderGroceries());
  const onGroceriesClick = (e) => {
    const t = e.target.closest("[data-buy-again], [data-expire-lot], [data-copy-cart], [data-edit-cart], [data-del-cart], [data-undo-expired], [data-more-carts], [data-eat-stocked], [data-edit-stocked], [data-throw-stocked], [data-del-stocked], [data-undo-throw]");
    if (!t) return;
    const d = t.dataset;
    if (d.eatStocked) eatStockedToday(Number(d.eatStocked));
    else if (d.editStocked) openEditStocked(Number(d.editStocked));
    else if (d.throwStocked) openThrowOutMeal(Number(d.throwStocked));
    else if (d.delStocked) deleteStocked(Number(d.delStocked));
    else if (d.undoThrow) undoThrowOut(Number(d.undoThrow));
    else if (d.buyAgain) buyAgain(Number(d.buyAgain));
    else if (d.expireLot) openExpire(Number(d.expireLot));
    else if (d.copyCart) copyCart(Number(d.copyCart));
    else if (d.editCart) editCart(Number(d.editCart));
    else if (d.delCart) deleteCart(Number(d.delCart));
    else if (d.undoExpired) undoExpired(Number(d.undoExpired));
    else if ("moreCarts" in d) {
      state.cartsShown += CARTS_PAGE;
      renderCarts();
    }
  };
  for (const v of GROCERY_VIEWS) $(`#view-${v}`).addEventListener("click", onGroceriesClick);

  // shopping list: in Carts; the 🛒 / "+ List" buttons in Food items, Stock and Fridge
  for (const v of ["foods", "stock", "fridge"]) {
    $(`#view-${v}`).addEventListener("click", (e) => {
      const t = e.target.closest("[data-shop-toggle]");
      if (t) toggleShopping(Number(t.dataset.shopToggle));
    });
  }
  foodCombo({
    input: $("#shop-search"),
    list: $("#shop-suggest"),
    kind: "all",
    onPick: (f) => {
      $("#shop-search").value = "";
      addShopping(f.id);
    },
    onCreate: (q) => {
      $("#shop-search").value = "";
      addShopping(null, q);
    },
    createLabel: (q) => `+ Add “${esc(q)}”, not a food <small>(only to remember: it's never tracked)</small>`,
  });
  $("#shop-list").addEventListener("click", (e) => {
    const t = e.target.closest("[data-shop-cart], [data-shop-del]");
    if (!t) return;
    if (t.dataset.shopCart) shopToCart(Number(t.dataset.shopCart));
    else removeShopping(Number(t.dataset.shopDel));
  });
  $("#shop-list").addEventListener("change", (e) => {
    const note = e.target.closest("[data-shop-note]");
    if (note) return saveShoppingNote(Number(note.dataset.shopNote), note.value);
    const pick = e.target.closest("[data-shop-pick]");
    if (pick) state.shopPicks.set(Number(pick.dataset.shopPick), Number(pick.value));
  });
  $("#shop-list").addEventListener("keydown", (e) => {
    if (isEnter(e) && e.target.matches("[data-shop-note]")) {
      e.preventDefault();
      e.target.blur();
    }
  });
  $("#shop-list").addEventListener("focusout", (e) => {
    // the "in the cart" marks wait while a note is being typed
    if (!e.relatedTarget || !$("#shop-list").contains(e.relatedTarget)) requestAnimationFrame(() => {
      if (!$("#shop-list").contains(document.activeElement)) renderShopping();
    });
  });
  $("#shop-all").addEventListener("click", shopAllToCart);
  $("#shop-clear").addEventListener("click", clearShopping);
  $("#expire-form").addEventListener("submit", submitExpire);
  $("#expire-dialog").addEventListener("close", () => (takingOut = null));

  // meals
  smTable = itemsTable({
    tbody: $("#sm-body"),
    tfoot: $("#sm-foot"),
    getItems: () => state.smItems,
    fiber: false,
    empty: "Add foods from your catalog with the search below.",
  });
  foodCombo({
    input: $("#sm-search"),
    list: $("#sm-suggest"),
    kind: "all",
    onPick: (f) => {
      state.smItems.push(itemFromFood(f));
      $("#sm-search").value = "";
      smTable.render();
      $(`#sm-body [data-qty-i="${state.smItems.length - 1}"]`)?.select();
    },
  });
  $("#sm-form").addEventListener("submit", submitSavedMeal);
  $("#sm-cancel").addEventListener("click", resetSmForm);
  $("#sm-only-ready").addEventListener("change", () => {
    prefSet("pamela-meals-ready", $("#sm-only-ready").checked ? "1" : "0");
    renderSavedMeals();
  });
  $("#sm-only-ready").checked = prefGet("pamela-meals-ready") === "1";
  $("#sm-filter").addEventListener("input", renderSavedMeals);
  $("#sm-list").addEventListener("click", (e) => {
    const fav = e.target.closest("[data-fav-sm]");
    if (fav) return toggleFavoriteMeal(Number(fav.dataset.favSm));
    const use = e.target.closest("[data-use-sm]");
    if (use) return useSavedMealToday(Number(use.dataset.useSm));
    const buy = e.target.closest("[data-buy-sm]");
    if (buy) return buyMissing(Number(buy.dataset.buySm));
    const edit = e.target.closest("[data-edit-sm]");
    if (edit) return editSavedMeal(Number(edit.dataset.editSm));
    const del = e.target.closest("[data-del-sm]");
    if (del) deleteSavedMeal(Number(del.dataset.delSm));
  });

  wireFridge();

  // settings
  wireTargets();
  $("#profile-form").addEventListener("submit", submitProfile);
  const refsForm = $("#refs-form");
  refsForm.addEventListener("input", checkRefs);
  refsForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const vals = checkRefs();
    if (vals) saveRefs(vals);
  });
  refsForm.addEventListener("click", (e) => {
    const preset = e.target.closest("[data-refs-preset]");
    if (preset) renderRefsForm(state.bodyRefs.defaults[preset.dataset.refsPreset]);
  });
  $("#refs-reset").addEventListener("click", () => saveRefs(null));
  $("#at-form").addEventListener("submit", submitType);
  $("#at-form").elements.met.addEventListener("input", updateTypeHint);
  $("#at-form").elements.category.addEventListener("input", updateTypeEmojiPlaceholder);
  $("#at-cancel").addEventListener("click", resetTypeForm);
  $("#at-filter").addEventListener("input", renderTypes);
  $("#at-body").addEventListener("click", (e) => {
    const edit = e.target.closest("[data-edit-type]");
    if (edit) return editType(Number(edit.dataset.editType));
    const del = e.target.closest("[data-del-type]");
    if (del) deleteType(Number(del.dataset.delType));
  });

  // reminders
  $("#rm-form").addEventListener("submit", submitReminder);
  $("#rm-form").addEventListener("input", syncReminderForm);
  $("#rm-form").addEventListener("change", syncReminderForm);
  $("#rm-cancel").addEventListener("click", resetReminderForm);
  foodCombo({
    input: $("#rm-food-search"),
    list: $("#rm-food-suggest"),
    kind: "all",
    showStock: () => false,
    onPick: setReminderFood,
    onInput: () => {
      state.rmFood = null;
      syncReminderForm();
    },
  });
  $("#rm-body").addEventListener("click", (e) => {
    const edit = e.target.closest("[data-edit-rem]");
    if (edit) return editReminder(Number(edit.dataset.editRem));
    const del = e.target.closest("[data-del-rem]");
    if (del) deleteReminder(Number(del.dataset.delRem));
  });
  $("#day-reminders").addEventListener("click", (e) => {
    const log = e.target.closest("[data-rem-log]");
    if (log) return logReminder(Number(log.dataset.remLog));
    const pick = e.target.closest("[data-rem-food]");
    if (!pick) return;
    const food = state.rmOptions[pick.dataset.rem]?.find((f) => f.id === Number(pick.dataset.remFood));
    if (food) logReminderFood(food);
  });

  // history
  for (const r of $$('input[name="weight-unit"]')) {
    r.addEventListener("change", () => {
      state.weightUnit = r.value;
      prefSet("pamela-weight-unit", r.value);
      renderWeight();
    });
  }
  for (const r of $$('input[name="vitamin"]')) {
    r.addEventListener("change", () => {
      state.vitamin = r.value;
      prefSet("pamela-vitamin", r.value);
      renderVitamin();
    });
  }
  for (const r of $$('input[name="limit-micro"]')) {
    r.addEventListener("change", () => {
      state.limitMicro = r.value;
      prefSet("pamela-limit-micro", r.value);
      renderLimitMicro();
    });
  }
  for (const r of $$('input[name="range"]')) {
    r.addEventListener("change", () => {
      state.historyRange = Number(r.value);
      loadHistory();
    });
  }
  const ro = new ResizeObserver((entries) => entries.forEach((en) => drawChart(en.target)));
  for (const id of ["#chart-kcal", "#chart-protein", "#chart-steps", "#chart-sleep", "#chart-weight", "#chart-split", "#chart-vitamin", "#chart-limit"]) {
    ro.observe($(id));
  }

  // Past midnight, the Day tab moves on to the new day: checked when the page is back in
  // view, and every minute while it's open.
  document.addEventListener("visibilitychange", () => document.hidden || followToday());
  setInterval(followToday, 60_000);

  // Pick up hand edits to info/config.toml when coming back to the tab.
  window.addEventListener("focus", async () => {
    followToday();
    const before = JSON.stringify(state.config);
    await loadConfig().catch(() => {});
    if (JSON.stringify(state.config) !== before) {
      fillConfigControls();
      render();
    }
  });
}

async function init() {
  wire();
  setEntryMode("catalog");
  try {
    await loadConfig();
  } catch {
    return; // banner already explains the problem
  }
  try {
    [state.vocab] = await Promise.all([api("GET", "/vocab"), loadActivityTypes(), loadSavedMeals(), loadTargets(), loadProfile()]);
  } catch (err) {
    return showError(err);
  }
  buildVocabControls();
  $("#profile-gender").innerHTML = state.vocab.genders.map((g) => `<option value="${g.key}">${esc(g.label)}</option>`).join("");
  fillConfigControls();
  updateFoodFormKind();
  route();
}

init();
