import { lessons, coreCount } from "./lessons.js";
import { startBoxOffice } from "./box-office.js";
import { checkLesson } from "./checks.js";
import { downloadProject, projectGuide } from "./download.js";
import { highlightJS, highlightSnippet } from "./highlight.js";

const el = id => document.getElementById(id);
if (location.pathname === "/" || location.pathname === "/index.html") {
  document.querySelector(".back").href = "https://pursuing-coding.github.io/";
}
const source = el("source");
const highlight = el("highlight");
let screen = el("screen");
let displayedLesson = null;
const stillsUrl = new URL("./film-stills.jpg", import.meta.url).href;
const memory = new Map();
const prefix = "pursuing.cinema.v1.";
const themeKey = "pursuing-coding.theme";
let persistence = true;
let storageReadable = true;
let current = 0;
let template, styles, checker, timeout, previewId, pendingPreview;
let downloadRequest, themeFadeTimer, copyTimer;
let composing = false;
const catalogItems = [];

// Keyboard-only focus rings (never shown on mouse/touch clicks)
document.addEventListener("keydown", event => {
  if (event.key === "Tab" || event.key === "Escape" || event.key.startsWith("Arrow")) {
    document.documentElement.classList.add("is-keyboard-nav");
  }
}, true);
document.addEventListener("pointerdown", () => {
  document.documentElement.classList.remove("is-keyboard-nav");
}, true);

function currentTheme() {
  return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}
function applyTheme(theme) {
  const value = theme === "dark" ? "dark" : "light";
  document.documentElement.dataset.theme = value;
  const meta = el("themeColor");
  if (meta) meta.content = value === "dark" ? "#0b0d16" : "#f3f1fb";
  const toggle = el("theme-toggle");
  if (toggle) {
    toggle.setAttribute("aria-pressed", String(value === "dark"));
    toggle.setAttribute("aria-label", value === "dark" ? "切换浅色模式" : "切换暗色模式");
  }
  try {
    screen?.contentWindow?.postMessage({ studioTheme: value }, "*");
    pendingPreview?.frame?.contentWindow?.postMessage({ studioTheme: value }, "*");
  } catch {}
}
function toggleTheme() {
  const next = currentTheme() === "dark" ? "light" : "dark";
  const persist = () => {
    applyTheme(next);
    try { localStorage.setItem(themeKey, next); } catch {}
  };
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (typeof document.startViewTransition === "function" && !reduced) {
    document.documentElement.classList.add("is-theme-switching");
    document.startViewTransition(() => persist()).finished.finally(() => {
      document.documentElement.classList.remove("is-theme-switching");
    });
    return;
  }
  document.documentElement.classList.add("is-theme-fading");
  clearTimeout(themeFadeTimer);
  persist();
  themeFadeTimer = setTimeout(() => {
    document.documentElement.classList.remove("is-theme-fading");
  }, 240);
}
function read(key) {
  if (!persistence && memory.has(key)) return memory.get(key);
  if (storageReadable) {
    try {
      const value = localStorage.getItem(prefix + key);
      memory.set(key, value);
      return value;
    } catch {
      storageReadable = persistence = false;
    }
  }
  return memory.get(key) ?? null;
}
function write(key, value) {
  memory.set(key, value);
  try { if (persistence) localStorage.setItem(prefix + key, value); }
  catch { persistence = false; }
}
const approved = i => read("passed." + lessons[i].name);
const draft = i => read("draft." + lessons[i].name) ?? approved(i) ?? lessons[i].starter;
const phaseNames = ["跟着改", "动手补全", "自己写", "独立委托"];
const phaseOf = i => phaseNames[Math.min(3, Math.floor(i / 4))];
const firstOpen = () => {
  const index = lessons.findIndex((_, i) => approved(i) === null);
  return index < 0 ? lessons.length - 1 : index;
};
function say(text, kind = "", mismatch = false) {
  const feedback = el("feedback");
  if (feedback.textContent !== text) feedback.textContent = text;
  feedback.title = text;
  feedback.dataset.kind = kind;
  feedback.classList.toggle("mismatch", mismatch);
  el("diagnostic").hidden = true;
}
function showFailure(error) {
  const message = String(error?.message ?? error);
  const missing = message.match(/can't find variable:\s*([\p{L}_$][\p{L}\p{N}_$]*)|([\p{L}_$][\p{L}\p{N}_$]*) is not defined/iu);
  const advice = {
    SyntaxError: "语法有误：先检查引号、括号和大括号是否成对。",
    ReferenceError: missing ? "找不到「" + (missing[1] || missing[2]) + "」：文字请加英文引号，变量请检查拼写。" :
      "有名字未定义：请检查变量拼写或声明。",
    TypeError: "类型不匹配：检查传入的是文字、数字、元素还是空值。",
    RangeError: "调用层数或数值超限：检查函数是否不小心在内部调用了自己（无限递归）。"
  }[error?.name];
  const opaque = /^script error\.?$/i.test(message.trim());
  say(advice || (opaque ? "这次试映被中断了。请再试映一次。" : message), "error", error?.name === "LessonMismatch");
  if (advice) {
    el("diagnostic").hidden = false;
    el("diagnostic").open = false;
    el("raw-error").textContent = message;
  }
}
function setInstruction(element, text) {
  const parts = text.split("`");
  element.replaceChildren(...parts.map((part, i) => {
    if (i % 2 === 0) return document.createTextNode(part);
    const code = document.createElement("code");
    code.textContent = part;
    return code;
  }));
}
const lockSvg = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';
let catalogCloseTimer = null;
function closeCatalog(restoreFocus = false, { immediate = false } = {}) {
  const menu = el("catalog-menu");
  const toggle = el("catalog-toggle");
  if (!menu) return;
  if (catalogCloseTimer) {
    clearTimeout(catalogCloseTimer);
    catalogCloseTimer = null;
  }
  toggle?.setAttribute("aria-expanded", "false");
  if (menu.hidden) {
    menu.classList.remove("is-closing");
    return;
  }
  const finish = () => {
    menu.classList.remove("is-closing");
    menu.hidden = true;
    if (restoreFocus) toggle?.focus();
  };
  if (immediate || matchMedia("(prefers-reduced-motion: reduce)").matches) {
    finish();
    return;
  }
  menu.classList.add("is-closing");
  catalogCloseTimer = setTimeout(() => {
    catalogCloseTimer = null;
    finish();
  }, 115);
}
function openCatalog(focusMenu = false) {
  const menu = el("catalog-menu");
  const toggle = el("catalog-toggle");
  if (!menu || !toggle) return;
  if (catalogCloseTimer) {
    clearTimeout(catalogCloseTimer);
    catalogCloseTimer = null;
  }
  menu.classList.remove("is-closing");
  menu.hidden = false;
  toggle.setAttribute("aria-expanded", "true");
  const currentBtn = catalogItems[current];
  currentBtn?.scrollIntoView({ block: "nearest" });
  if (focusMenu) {
    const target = currentBtn && !currentBtn.disabled ? currentBtn : catalogItems.find(btn => !btn.disabled);
    target?.focus();
  }
}
function toggleCatalog() {
  const menu = el("catalog-menu");
  if (!menu) return;
  if (menu.hidden || menu.classList.contains("is-closing")) openCatalog(false);
  else closeCatalog(false);
}
function updateControls() {
  const passed = lessons.map((_, i) => approved(i));
  const count = passed.slice(0, coreCount).filter(code => code !== null).length;
  const first = passed.indexOf(null);
  const changed = lessons.map((lesson, i) =>
    (read("draft." + lesson.name) ?? passed[i] ?? lesson.starter) !== passed[i]);
  const dirtyCore = changed.slice(0, coreCount).indexOf(true);
  const canDownload = count === coreCount && dirtyCore === -1;
  const reportReady = !changed[coreCount];
  el("load-draft").hidden = source.value === draft(current);
  el("progress").value = count;
  el("progress").setAttribute("aria-valuetext", "已完成 " + count + " 场基础练习，共 " + coreCount + " 场");
  const pCount = el("progress-count");
  if (pCount) pCount.textContent = count + "/" + coreCount;
  const pPct = el("progress-pct");
  if (pPct) pPct.textContent = Math.round((count / coreCount) * 100) + "%";
  const unlockedCount = first === -1 ? lessons.length : first + 1;
  const prevBtn = el("prev-lesson");
  const nextBtn = el("next-lesson");
  if (prevBtn) prevBtn.disabled = current <= 0;
  if (nextBtn) nextBtn.disabled = current + 1 >= unlockedCount;
  const summary = el("catalog-summary");
  if (summary) summary.textContent = "已完成 " + count + " / " + coreCount + " 场";
  const note = el("catalog-note");
  if (note) note.textContent = count === coreCount ? "全部解锁" : "按顺序解锁";
  catalogItems.forEach((btn, i) => {
    const locked = first !== -1 && i > first;
    btn.disabled = locked;
    btn.classList.toggle("is-current", i === current);
    btn.classList.toggle("is-done", !locked && passed[i] !== null && !changed[i]);
    if (i === current) btn.setAttribute("aria-current", "true");
    else btn.removeAttribute("aria-current");
    const status = btn.querySelector(".catalog-status");
    if (!status) return;
    if (locked) {
      status.className = "catalog-status is-locked";
      status.innerHTML = lockSvg;
    } else if (passed[i] !== null && changed[i]) {
      status.className = "catalog-status is-dirty";
      status.textContent = "待试映";
    } else if (passed[i] !== null) {
      status.className = "catalog-status is-done";
      status.textContent = "✓";
    } else if (i === current) {
      status.className = "catalog-status is-current";
      status.textContent = "当前";
    } else {
      status.className = "catalog-status";
      status.textContent = "";
    }
  });
  const ready = !changed[current] && passed[current] === source.value;
  const practice = lessons[current].practice;
  el("next").hidden = !ready || !!practice || current === lessons.length - 1;
  el("practice").hidden = !ready || !practice;
  if (practice) {
    const url = new URL(practice.href, location.href);
    if (!persistence) {
      url.searchParams.delete("from");
      if (current < coreCount - 1) el("next").hidden = !ready;
    }
    el("practice").href = url.href;
    el("practice").target = persistence ? "_self" : "_blank";
    el("practice").textContent = practice.title + " →";
  }
  el("final-practice").target = persistence ? "_self" : "_blank";
  el("extra-lesson").hidden = current !== coreCount - 1;
  el("final-practice").hidden = current === coreCount - 1 && ready;
  el("project").hidden = count < coreCount;
  el("download").hidden = !canDownload;
  el("download").textContent = reportReady ? "下载含小结的作品" : "下载基础作品";
  el("project-note").textContent = !canDownload ? "请先试映第 " + (dirtyCore + 1) + " 场的草稿，再下载作品。" :
    reportReady ? "交班小结会随作品一起打包。" : "售票窗口可以离线运行。";
  el("preview")?.classList.toggle("is-ok", ready);
}
function cancelCheck() {
  clearTimeout(timeout);
  downloadRequest?.abort();
  downloadRequest = null;
  checker?.remove();
  checker = null;
  el("run").disabled = !template;
  el("download").disabled = false;
}
function asScript(code) {
  return "<script>" + code.replace(/<\/script/gi, "<\\/script") + "<" + "/script>";
}
function approvedThrough(last) {
  return lessons.slice(0, last + 1).map((_, i) => approved(i));
}
function program(savedBodies, currentCode) {
  return savedBodies.map((saved, i) => {
    const lesson = lessons[i];
    const body = i === current && currentCode !== undefined ? currentCode : saved ?? lesson.starter;
    if (lesson.fullSource) return body;
    return "function " + lesson.name + "(" + lesson.args + ") {\n" + body + "\n}";
  }).join("\n\n") + "\n\n" + startBoxOffice.toString();
}
function frameDocument(code, last, mode, id) {
  const policy = '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\' blob:; style-src \'unsafe-inline\'; img-src ' + stillsUrl + '; form-action \'none\'; base-uri \'none\'">';
  const bootstrap = `
    const notify = (type, value) => parent.postMessage({studio: ${JSON.stringify(id)}, type, value}, "*");
    let opaqueError = false;
    addEventListener("error", e => {
      if (!e.error && /^script error[.]?$/i.test(e.message || "")) {
        opaqueError = true;
        notify("opaque-error");
      } else if (e.message) {
        notify("error", {name: e.error?.name, message: e.message});
      }
    });
    addEventListener("unhandledrejection", e => notify("error", String(e.reason)));
    addEventListener("message", ev => {
      if (ev.data && typeof ev.data.studioTheme === "string") {
        document.documentElement.dataset.theme = ev.data.studioTheme === "dark" ? "dark" : "light";
      }
      if (ev.data && typeof ev.data.studioCompact === "boolean") {
        document.documentElement.dataset.compact = ev.data.studioCompact ? "true" : "false";
      }
    });
  `;
  const checking = mode !== "preview";
  const demoShows = last === 1 || last === 2 ? [
    {id: "ferry", title: "末班渡轮", start: 1115, price: 28},
    {id: "roof", title: "天台来信", start: 545, price: 32},
    {id: "rain", title: "雨后的街灯", start: 0, price: 24}
  ] : undefined;
  const actions = checking ? `
    ${checkLesson.toString()}
    const markup = document.querySelector("main").innerHTML;
    let stage = ${mode === "download" ? 1 : last+1};
    try {
      for (; stage <= ${last+1}; stage++) checkLesson(stage, markup);
      if (opaqueError) throw new Error("操作票面时程序中断了。请检查事件处理函数后再试映。");
      notify("passed");
    } catch (err) {
      notify("error", { name: err?.name, message: (${mode === "download"} ? "第 " + stage + " 场 · " : "") + (err?.message ?? err) });
    }
  ` : `
    const formatLogArg = value => {
      if (typeof value === "string") return value;
      if (value === null) return "null";
      if (value === undefined) return "undefined";
      if (typeof value === "object") {
        try { return JSON.stringify(value); } catch { return String(value); }
      }
      return String(value);
    };
    for (const level of ["log", "warn", "error"]) {
      const original = console[level].bind(console);
      console[level] = (...args) => {
        original(...args);
        notify("console", { level, text: args.map(formatLogArg).join(" ") });
      };
    }
    let storedTickets = ${JSON.stringify(read("wallet"))};
    const storage = {
      getItem(key) { return key === "tickets" ? storedTickets : null; },
      setItem(key, value) {
        if (key === "tickets") { storedTickets = String(value); notify("wallet", storedTickets); }
      }
    };
    const demoShows = ${JSON.stringify(demoShows)};
    const displayShow = startBoxOffice(${last+1}, storage, demoShows);
    if (demoShows) {
      const button = document.getElementById("editSign");
      const title = document.getElementById("sample-title");
      let sample = 0;
      if (title) {
        title.value = demoShows[sample].title;
        title.addEventListener("input", () => {
          demoShows[sample].title = title.value;
          displayShow(demoShows[sample]);
        });
      }
      button.addEventListener("click", () => {
        sample = (sample + 1) % demoShows.length;
        if (title) title.value = demoShows[sample].title;
        displayShow(demoShows[sample]);
      });
    }
    document.querySelector(".ticket")?.addEventListener("click", ev => {
      if (document.documentElement.dataset.compact !== "true") return;
      if (ev.target.closest("button, input, select, a, label")) return;
      notify("expand-preview");
    });
    await document.querySelector(".landscape img").decode().catch(() => {});
    notify("height", document.querySelector("main").offsetHeight);
    notify("ready");
    new ResizeObserver(() => notify("height", document.querySelector("main").offsetHeight)).observe(document.querySelector("main"));
  `;
  // WebKit can redact errors from a classic script in an opaque iframe. Loading a
  // local module lets the frame report the original parse or startup error.
  const load = `
    const url = URL.createObjectURL(new Blob([${JSON.stringify(code + "\n" + actions)}], {type: "text/javascript"}));
    import(url).catch(err => notify("error", {name: err.name, message: err.message}))
      .finally(() => URL.revokeObjectURL(url));
  `;
  let rehearsal = template;
  if (!checking && (last === 1 || last === 2)) {
    const sample = last === 1 ? '<label class="sample">片单里的片名<input id="sample-title" type="text" autocomplete="off" spellcheck="false"></label>' : "";
    rehearsal = template.replace("</article>", `</article><div class="ticket-tools">${sample}<button id="editSign" type="button">换场试试</button></div>`);
  }
  const themeAttr = checking ? "" : ` data-theme="${currentTheme()}" data-compact="${isPreviewExpanded() ? "false" : "true"}"`;
  return rehearsal.replace('<html lang="zh-CN">', `<html lang="zh-CN" class="embedded"${themeAttr}>`)
    .replace('src="film-stills.jpg"', () => checking ? "" : `src="${stillsUrl}"`)
    .replace('<link rel="stylesheet" href="style.css">', () => policy + "<style>" + styles + "</style>")
    .replace('<script src="app.js"></script>', () => asScript(bootstrap + load));
}
function clearConsole() {
  const out = el("console-output");
  if (out) out.textContent = "";
  const box = el("console-box");
  if (box) box.hidden = true;
}
function appendConsole(entry) {
  const out = el("console-output");
  const box = el("console-box");
  if (!out || !box) return;
  const prefixText = entry?.level === "warn" ? "[warn] " : entry?.level === "error" ? "[error] " : "";
  const line = document.createElement("span");
  line.className = "console-line" + (entry?.level ? " is-" + entry.level : "");
  line.textContent = prefixText + String(entry?.text ?? "") + "\n";
  out.append(line);
  box.hidden = false;
  out.scrollTop = out.scrollHeight;
}
function isPreviewExpanded() {
  return Boolean(el("preview")?.classList.contains("is-expanded"));
}
function setPreviewTitle(text) {
  el("preview-title").textContent = text;
}
let pipPosRatios = null;
let pipCustomSize = null;
function pipBounds() {
  const previewPane = el("preview");
  const w = previewPane?.offsetWidth || 332;
  const h = previewPane?.offsetHeight || 240;
  return {
    minLeft: 12,
    maxLeft: Math.max(12, window.innerWidth - w - 12),
    minTop: 62,
    maxTop: Math.max(62, window.innerHeight - h - 12)
  };
}
function clampPipPosition(left, top) {
  const b = pipBounds();
  return {
    left: Math.round(Math.min(b.maxLeft, Math.max(b.minLeft, left))),
    top: Math.round(Math.min(b.maxTop, Math.max(b.minTop, top)))
  };
}
function readPipState() {
  try {
    const parsed = JSON.parse(read("pip"));
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch { return {}; }
}
function savePipState(patch) {
  const next = { ...readPipState(), ...patch };
  delete next.left;
  delete next.top;
  write("pip", JSON.stringify(next));
}
function applyPipPosition(left, top, persist = false) {
  const previewPane = el("preview");
  if (!previewPane) return;
  const b = pipBounds();
  const pos = clampPipPosition(left, top);
  previewPane.style.left = pos.left + "px";
  previewPane.style.top = pos.top + "px";
  previewPane.style.right = "auto";
  previewPane.style.bottom = "auto";
  const rx = b.maxLeft > b.minLeft ? (pos.left - b.minLeft) / (b.maxLeft - b.minLeft) : 1;
  const ry = b.maxTop > b.minTop ? (pos.top - b.minTop) / (b.maxTop - b.minTop) : 1;
  pipPosRatios = { rx, ry };
  if (persist) savePipState({ rx, ry });
}
function applyPipSize(width, bodyMaxH, persist = false) {
  const previewPane = el("preview");
  const body = previewPane?.querySelector(".preview-body");
  if (!previewPane || !body) return;
  const maxW = Math.min(540, Math.max(260, window.innerWidth - 28));
  const maxH = Math.min(520, Math.max(170, window.innerHeight - 140));
  const w = Math.round(Math.min(maxW, Math.max(260, width)));
  const h = Math.round(Math.min(maxH, Math.max(170, bodyMaxH)));
  previewPane.style.width = w + "px";
  body.style.maxHeight = h + "px";
  pipCustomSize = { width: w, bodyMaxH: h };
  reclampPip();
  if (persist) savePipState({ width: w, bodyMaxH: h });
}
function resetPipPosition() {
  const previewPane = el("preview");
  if (!previewPane) return;
  previewPane.style.removeProperty("left");
  previewPane.style.removeProperty("top");
  previewPane.style.removeProperty("right");
  previewPane.style.removeProperty("bottom");
  previewPane.style.removeProperty("width");
  previewPane.querySelector(".preview-body")?.style.removeProperty("max-height");
  pipPosRatios = null;
  pipCustomSize = null;
  memory.delete("pip");
  try { if (persistence) localStorage.removeItem(prefix + "pip"); } catch {}
}
function setPreviewMinimized(minimized) {
  const previewPane = el("preview");
  const btn = el("toggle-preview-min");
  if (!previewPane || isPreviewExpanded()) return;
  previewPane.classList.toggle("is-minimized", minimized);
  if (btn) {
    btn.setAttribute("aria-pressed", String(minimized));
    btn.setAttribute("aria-label", minimized ? "展开小窗" : "折叠小窗");
  }
  reclampPip();
}
function reclampPip() {
  const previewPane = el("preview");
  if (!previewPane || isPreviewExpanded()) return;
  if (matchMedia("(max-width: 959px)").matches) {
    previewPane.style.removeProperty("left");
    previewPane.style.removeProperty("top");
    previewPane.style.removeProperty("right");
    previewPane.style.removeProperty("bottom");
    previewPane.style.removeProperty("width");
    previewPane.querySelector(".preview-body")?.style.removeProperty("max-height");
    return;
  }
  const body = previewPane.querySelector(".preview-body");
  if (pipCustomSize && body) {
    const maxW = Math.min(540, Math.max(260, window.innerWidth - 28));
    const maxH = Math.min(520, Math.max(170, window.innerHeight - 140));
    previewPane.style.width = Math.round(Math.min(maxW, Math.max(260, pipCustomSize.width))) + "px";
    body.style.maxHeight = Math.round(Math.min(maxH, Math.max(170, pipCustomSize.bodyMaxH))) + "px";
  }
  if (pipPosRatios) {
    const b = pipBounds();
    const left = b.minLeft + pipPosRatios.rx * (b.maxLeft - b.minLeft);
    const top = b.minTop + pipPosRatios.ry * (b.maxTop - b.minTop);
    const pos = clampPipPosition(left, top);
    previewPane.style.left = pos.left + "px";
    previewPane.style.top = pos.top + "px";
    previewPane.style.right = "auto";
    previewPane.style.bottom = "auto";
  }
}
let lastPreviewTrigger = null;
let previewCloseTimer = null;
function expandPreview(triggerEl = document.activeElement) {
  const previewPane = el("preview");
  const backdrop = el("preview-backdrop");
  if (!previewPane || !backdrop || previewPane.classList.contains("is-expanded")) return;
  if (previewCloseTimer) {
    clearTimeout(previewCloseTimer);
    previewCloseTimer = null;
  }
  closeCatalog(false, { immediate: true });
  lastPreviewTrigger = triggerEl instanceof HTMLElement ? triggerEl : el("toggle-preview-zoom");
  backdrop.classList.remove("is-closing");
  backdrop.hidden = false;
  previewPane.classList.add("is-expanded");
  document.body.classList.add("is-preview-expanded");
  try {
    screen?.contentWindow?.postMessage({ studioCompact: false }, "*");
    pendingPreview?.frame?.contentWindow?.postMessage({ studioCompact: false }, "*");
  } catch {}
  el("close-preview-zoom")?.focus();
}
function collapsePreview(restoreFocus = false) {
  const previewPane = el("preview");
  const backdrop = el("preview-backdrop");
  if (!previewPane || !previewPane.classList.contains("is-expanded")) return;
  if (previewCloseTimer) {
    clearTimeout(previewCloseTimer);
    previewCloseTimer = null;
  }
  previewPane.classList.remove("is-expanded");
  document.body.classList.remove("is-preview-expanded");
  reclampPip();
  try {
    screen?.contentWindow?.postMessage({ studioCompact: true }, "*");
    pendingPreview?.frame?.contentWindow?.postMessage({ studioCompact: true }, "*");
  } catch {}
  if (backdrop) {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      backdrop.classList.remove("is-closing");
      backdrop.hidden = true;
    } else {
      backdrop.classList.add("is-closing");
      previewCloseTimer = setTimeout(() => {
        previewCloseTimer = null;
        backdrop.classList.remove("is-closing");
        backdrop.hidden = true;
      }, 115);
    }
  }
  if (restoreFocus && lastPreviewTrigger?.isConnected) lastPreviewTrigger.focus();
  lastPreviewTrigger = null;
}
function preview(code) {
  pendingPreview?.frame.remove();
  clearConsole();
  if (displayedLesson !== current) screen.hidden = true;
  setPreviewTitle("票面预览");
  const frame = document.createElement("iframe");
  frame.title = screen.title;
  frame.setAttribute("sandbox", "allow-scripts");
  frame.hidden = true;
  const id = crypto.randomUUID();
  pendingPreview = {frame, id};
  frame.srcdoc = frameDocument(code, current, "preview", id);
  screen.after(frame);
}
function run(mode) {
  if (!template) return;
  cancelCheck();
  const downloading = mode === "download";
  const i = current;
  const reportReady = approved(coreCount) !== null && approved(coreCount) === draft(coreCount);
  const last = downloading ? (reportReady ? coreCount : coreCount - 1) : i;
  const body = source.value;
  if (!downloading && draft(i) !== body) {
    say("另一页已保存不同的草稿。可以读取它，也可以继续编辑当前内容。");
    updateControls();
    return;
  }
  const inputSnapshot = approvedThrough(last);
  const code = program(inputSnapshot, downloading ? undefined : body);
  if (!downloading) {
    setPreviewMinimized(false);
    preview(code);
  }
  checker = document.createElement("iframe");
  checker.hidden = true;
  checker.setAttribute("sandbox","allow-scripts");
  checker.title = "作品行为检查";
  const id = crypto.randomUUID();
  checker.dataset.id = id;
  checker.srcdoc = frameDocument(code, last, mode, id);
  document.body.append(checker);
  el("run").disabled = true;
  el("download").disabled = true;
  say(downloading ? "正在复查整部作品…" : "正在试映…");
  timeout = setTimeout(() => { cancelCheck(); say("这次试映没有完成，请检查代码后重试。","error"); }, 6500);
  checker.addEventListener("passed", async () => {
    const active = checker;
    clearTimeout(timeout);
    function stillCurrent() {
      if (checker !== active) return false;
      const updated = inputSnapshot.some((saved, j) => saved !== approved(j) || (downloading && saved !== draft(j)));
      if (updated || (!downloading && draft(i) !== body)) {
        cancelCheck();
        updateControls();
        say("另一页刚更新了作品，请核对草稿并重新试映。");
        return false;
      }
      return true;
    }
    if (!stillCurrent()) return;
    if (downloading) {
      let stills, assignment;
      const request = new AbortController();
      downloadRequest = request;
      timeout = setTimeout(() => request.abort(), 15000);
      try {
        const [response, brief] = await Promise.all([fetch(stillsUrl, {signal: request.signal}), asset("./independent.html", request.signal)]);
        if (!response.ok) throw new Error();
        stills = new Uint8Array(await response.arrayBuffer());
        assignment = brief;
      } catch {
        if (!stillCurrent()) return;
        cancelCheck();
        say("作品文件暂时读不到，请重新下载。","error");
        return;
      }
      if (!stillCurrent()) return;
      cancelCheck();
      downloadProject({
        "index.html": template,
        "style.css": styles,
        "independent.html": assignment,
        "film-stills.jpg": stills,
        "app.js": '"use strict";\n\n' + code + "\n\n" + openStandalone.toString() + "\nopenStandalone(" + (last+1) + ");\n",
        "START-HERE.txt": projectGuide(last >= coreCount)
      });
      say("解压后打开 index.html 就能营业。在 app.js 的 shows 数组里，还可以换成自己的片单。","ok");
      return;
    }
    cancelCheck();
    write("passed." + lessons[i].name,body);
    updateControls();
    const success = i === coreCount ? "交班小结通过了空票夹、多笔订单和重新开门的检查。" :
      i === coreCount-1 ? "售票窗口已完成。结课验收另起一个空目录，由你写入场计数器。" :
      lessons[i].practice ? "试映通过。接下来用刚学的点击事件，自己做一块散场投票牌。" : "试映通过。";
    const storageNote = lessons[i].practice ? " 实作将在新标签页打开，请保留当前课程页。" : " 本次进度仅保留在当前页。";
    say(persistence ? success : success + storageNote, "ok");
  }, {once:true});
}
// Included verbatim in the ZIP. The box office can still operate when a browser disallows file storage.
function openStandalone(stage) {
  const fallback = new Map();
  let canStore = true;
  function useMemory() {
    canStore = false;
    const notice = document.createElement("p");
    notice.setAttribute("role", "status");
    notice.textContent = "浏览器暂时无法保存票夹。本次仍可出票，刷新可能丢失新票。";
    document.getElementById("wallet").append(notice);
  }
  const storage = {
    getItem(key) {
      if (canStore) {
        try { return localStorage.getItem("corner-cinema." + key); }
        catch { useMemory(); }
      }
      return fallback.get(key) ?? null;
    },
    setItem(key,value) {
      fallback.set(key,String(value));
      try { if (canStore) localStorage.setItem("corner-cinema." + key,value); }
      catch { useMemory(); }
    }
  };
  startBoxOffice(stage,storage);
}
window.addEventListener("message",event => {
  const msg = event.data;
  if (!msg || typeof msg !== "object") return;
  if (checker && event.source === checker.contentWindow && msg.studio === checker.dataset.id) {
    if (msg.type === "error") { cancelCheck(); showFailure(msg.value); }
    else if (msg.type === "passed") checker.dispatchEvent(new Event("passed"));
  } else if (pendingPreview && event.source === pendingPreview.frame.contentWindow && msg.studio === pendingPreview.id) {
    if (msg.type === "console") {
      appendConsole(msg.value);
    } else if (msg.type === "height" && Number.isFinite(msg.value) && msg.value > 0) {
      pendingPreview.height = Math.min(720, Math.max(100, msg.value)) + "px";
    } else if (msg.type === "ready") {
      pendingPreview.frame.style.height = pendingPreview.height || screen.style.height;
      screen.remove();
      screen = pendingPreview.frame;
      previewId = pendingPreview.id;
      displayedLesson = current;
      pendingPreview = null;
      screen.id = "screen";
      screen.hidden = false;
      try {
        screen.contentWindow?.postMessage({
          studioTheme: currentTheme(),
          studioCompact: !isPreviewExpanded()
        }, "*");
      } catch {}
      reclampPip();
    } else if (msg.type === "error") {
      pendingPreview.frame.remove();
      pendingPreview = null;
      setPreviewTitle(displayedLesson === current ? "上次试映的票面" : "本场票面尚未生成");
      if (!checker) showFailure(msg.value);
    }
  } else if (event.source === screen.contentWindow && msg.studio === previewId) {
    if (msg.type === "height" && Number.isFinite(msg.value) && msg.value > 0) screen.style.height = Math.min(720,Math.max(100,msg.value))+"px";
    if (msg.type === "wallet" && typeof msg.value === "string") write("wallet",msg.value);
    if (msg.type === "console") appendConsole(msg.value);
    if (msg.type === "expand-preview") expandPreview(el("toggle-preview-zoom"));
    if (msg.type === "error" && !checker) showFailure(msg.value);
    if (msg.type === "opaque-error" && !checker && el("feedback").dataset.kind !== "error") {
      showFailure("Script error.");
    }
    if (msg.type === "edit-sign" && current === 0) {
      source.focus();
      const literal = /sign\.textContent\s*=\s*(["'])(.*?)\1/.exec(source.value);
      if (literal) {
        const end = literal.index + literal[0].length - 1;
        source.setSelectionRange(end - literal[2].length, end);
      }
    }
  }
});
let numberedFrom, numberedCount;
function syncHighlight() {
  if (!highlight) return;
  const text = source.value;
  highlight.innerHTML = highlightJS(text) + (text.endsWith("\n") ? " " : "");
  highlight.scrollTop = source.scrollTop;
  highlight.scrollLeft = source.scrollLeft;
}
function sizeEditor() {
  const count = source.value.split("\n").length;
  const first = lessons[current].fullSource ? 1 : 2;
  if (numberedFrom === first && numberedCount === count) return;
  numberedFrom = first;
  numberedCount = count;
  source.rows = Math.max(first === 1 ? 6 : 1, count);
  el("numbers").textContent = Array.from({length: count}, (_, n) => String(first + n)).join("\n");
  el("numbers").scrollTop = source.scrollTop;
  el("last-line").textContent = first + count;
}
function updateActiveLine() {
  const bar = el("active-line");
  if (!bar) return;
  if (document.activeElement !== source) {
    bar.hidden = true;
    return;
  }
  const pos = source.selectionStart ?? 0;
  const lineIndex = source.value.slice(0, pos).split("\n").length - 1;
  const leading = parseFloat(getComputedStyle(source).lineHeight) || 24;
  bar.style.transform = `translateY(${Math.round(lineIndex * leading - source.scrollTop)}px)`;
  bar.hidden = false;
}
function editRange(start, end, replacement, nextStart, nextEnd = nextStart, direction = "none") {
  source.focus({ preventScroll: true });
  source.setSelectionRange(start, end);
  const ok = replacement
    ? document.execCommand("insertText", false, replacement)
    : document.execCommand("delete");
  if (!ok) {
    source.setRangeText(replacement, start, end);
    source.dispatchEvent(new Event("input", { bubbles: true }));
  }
  source.setSelectionRange(nextStart, nextEnd, direction);
  syncHighlight();
  sizeEditor();
  updateActiveLine();
}
let lastModalTrigger = null;
let modalCloseTimer = null;
function closeModal(restoreFocus = false, { immediate = false } = {}) {
  const modal = el("studio-modal");
  if (!modal) return;
  if (modalCloseTimer) {
    clearTimeout(modalCloseTimer);
    modalCloseTimer = null;
  }
  if (modal.hidden) {
    modal.classList.remove("is-closing");
    document.body.classList.remove("is-modal-open");
    return;
  }
  document.body.classList.remove("is-modal-open");
  const trigger = restoreFocus ? lastModalTrigger : null;
  lastModalTrigger = null;
  const finish = () => {
    modal.classList.remove("is-closing");
    modal.hidden = true;
    if (trigger?.isConnected) trigger.focus();
  };
  if (immediate || matchMedia("(prefers-reduced-motion: reduce)").matches) {
    finish();
    return;
  }
  modal.classList.add("is-closing");
  modalCloseTimer = setTimeout(() => {
    modalCloseTimer = null;
    finish();
  }, 115);
}
const cheatsheetCards = [
  {
    title: "变量、字符串与比较",
    tag: "第 1–3, 6 场",
    code: `const name = "海盐放映室"; // 不可改指向\nlet count = 0;            // 可 count += 1\nconst s = \`\${name} · \${count} 张\`;\nconst isZero = count === 0; // 严格相等`
  },
  {
    title: "数字转换与边界限幅",
    tag: "第 3, 7 场",
    code: `const n = Number("2.9");  // 失败得 NaN\nif (!Number.isFinite(n)) return 1;\nMath.min(4, Math.max(1, Math.floor(n)));\nString(5).padStart(2, "0"); // "05"`
  },
  {
    title: "对象、数组与循环",
    tag: "第 2, 4, 9 场",
    code: `const show = { title: "夜车", price: 31 };\nshow.title;           // 或 show["title"]\nconst list = [show];\nlist.push(nextShow);  // 追加到末尾\nfor (const item of list) { /* 逐项处理 */ }`
  },
  {
    title: "函数、返回与事件监听",
    tag: "第 5, 6, 8, 13 场",
    code: `function total(price, count) {\n  return price * count;\n}\nbtn.addEventListener("click", issue);\nmenu.addEventListener("change", () => {\n  choose(menu.value);\n});`
  },
  {
    title: "DOM 查找、创建与追加",
    tag: "第 1, 4, 10, 13 场",
    code: `const el = document.getElementById("out");\nel.textContent = "3 张 · ¥84"; // 覆盖文字\nconst li = document.createElement("li");\nli.textContent = "夜车 · 20:10";\nlist.append(li); // 保留旧项并追加`
  },
  {
    title: "JSON、存储与异常兜底",
    tag: "第 11–12 场",
    code: `const raw = JSON.stringify(list);\nstorage.setItem("tickets", raw);\ntry {\n  const d = JSON.parse(storage.getItem("tickets"));\n  if (Array.isArray(d)) return d;\n} catch {}\nreturn [];`
  }
];
let cheatsheetReady = false;
function renderCheatsheet() {
  if (cheatsheetReady) return;
  const grid = el("cheatsheet-grid");
  if (!grid) return;
  grid.replaceChildren(...cheatsheetCards.map(item => {
    const card = document.createElement("section");
    card.className = "cheat-card";
    const head = document.createElement("div");
    head.className = "cheat-head";
    const title = document.createElement("span");
    title.className = "cheat-title";
    title.textContent = item.title;
    const tag = document.createElement("span");
    tag.className = "cheat-tag";
    tag.textContent = item.tag;
    head.append(title, tag);
    const pre = document.createElement("pre");
    const code = document.createElement("code");
    code.innerHTML = highlightJS(item.code);
    pre.append(code);
    card.append(head, pre);
    return card;
  }));
  cheatsheetReady = true;
}
function openModal(mode, triggerEl = document.activeElement) {
  const modal = el("studio-modal");
  if (!modal) return;
  if (modalCloseTimer) {
    clearTimeout(modalCloseTimer);
    modalCloseTimer = null;
  }
  closeCatalog(false, { immediate: true });
  modal.classList.remove("is-closing");
  const titles = { hint: "这题的提示", solution: "参考答案", answer: "思考解析", reset: "重置全部进度", cheatsheet: "JS 语法速查" };
  if (mode === "cheatsheet") renderCheatsheet();
  modal.dataset.kind = mode;
  el("modal-title").textContent = titles[mode] || "";
  el("modal-hint-pane").hidden = mode !== "hint";
  el("modal-solution-pane").hidden = mode !== "solution";
  el("modal-answer-pane").hidden = mode !== "answer";
  const resetPane = el("modal-reset-pane");
  if (resetPane) resetPane.hidden = mode !== "reset";
  const cheatPane = el("modal-cheatsheet-pane");
  if (cheatPane) cheatPane.hidden = mode !== "cheatsheet";
  lastModalTrigger = triggerEl instanceof HTMLElement ? triggerEl : null;
  modal.hidden = false;
  document.body.classList.add("is-modal-open");
  el("modal-close")?.focus();
}
let hasBootedLesson = false;
function openLesson(i) {
  cancelCheck();
  clearConsole();
  closeCatalog(false, { immediate: true });
  closeModal(false, { immediate: true });
  current = i;
  write("current",String(i));
  const lesson = lessons[i];
  const guidePane = document.querySelector(".guide-pane");
  if (hasBootedLesson && guidePane) {
    guidePane.classList.remove("is-entering");
    void guidePane.offsetWidth;
    guidePane.classList.add("is-entering");
  }
  hasBootedLesson = true;
  const eyebrowStep = el("eyebrow-step");
  if (eyebrowStep) eyebrowStep.textContent = i < coreCount ? "第 " + String(i + 1).padStart(2, "0") + " 场" : "选做委托";
  const phaseEl = el("phase");
  if (phaseEl) phaseEl.textContent = phaseOf(i);
  el("step").textContent = i < coreCount ? (i + 1) + " / " + coreCount : "选做";
  for (const key of ["title","topic","exampleTitle","observe"]) {
    const node = el(key);
    if (node) node.textContent = lesson[key];
  }
  for (const key of ["intro","task","explanation","hint"]) setInstruction(el(key), lesson[key]);
  const pitfall = el("pitfall");
  const pitfallText = el("pitfall-text");
  pitfall.hidden = !lesson.pitfall;
  if (lesson.pitfall) setInstruction(pitfallText, lesson.pitfall);
  else pitfallText.textContent = "";
  el("prediction").hidden = !lesson.question;
  setInstruction(el("question"), lesson.question || "");
  if (el("modal-question")) setInstruction(el("modal-question"), lesson.question || "");
  setInstruction(el("answer"), lesson.answer || "");
  el("observe").hidden = i < 2;
  el("preview")?.classList.toggle("is-rich", i >= 8);
  el("exampleCode").innerHTML = highlightSnippet(lesson.example);
  const solBtn = el("open-solution");
  if (solBtn) solBtn.hidden = !lesson.solution;
  el("solution-code").innerHTML = lesson.solution ? highlightJS(lesson.solution) : "";
  el("signature").hidden = el("closing").hidden = Boolean(lesson.fullSource);
  el("fn-name").textContent = lesson.name;
  el("fn-args").textContent = lesson.args;
  source.value = draft(i);
  source.placeholder = lesson.fullSource ? "从完整的函数声明开始写…" : "在这里写下你的实现…";
  sizeEditor();
  syncHighlight();
  updateActiveLine();
  updateControls();
  document.querySelector(".guide-pane")?.scrollTo({ top: 0 });
  document.querySelector(".editor")?.scrollTo({ top: 0 });
  document.querySelector(".preview-body")?.scrollTo({ top: 0 });
  preview(program(approvedThrough(i)));
  say(!persistence ? "当前浏览器只会在本页保留草稿。" :
    source.value === approved(i) ? "这场已通过。" : source.value !== lesson.starter ? "已恢复草稿，试映后更新票面。" : "");
}
source.addEventListener("compositionstart", () => {
  composing = true;
  document.querySelector(".editor")?.classList.add("is-composing");
});
source.addEventListener("compositionend", () => {
  composing = false;
  document.querySelector(".editor")?.classList.remove("is-composing");
  syncHighlight();
});
source.addEventListener("input", () => {
  const passed = approved(current);
  const wasApproved = passed !== null && draft(current) === passed;
  cancelCheck(); write("draft." + lessons[current].name,source.value);
  sizeEditor();
  syncHighlight();
  updateActiveLine();
  if (wasApproved !== (source.value === passed) || !el("load-draft").hidden) updateControls();
  say(persistence ? "草稿已保存，试映后更新票面。" : "已在本页保留草稿。");
});
source.addEventListener("focus", updateActiveLine);
source.addEventListener("blur", updateActiveLine);
source.addEventListener("click", updateActiveLine);
source.addEventListener("keyup", updateActiveLine);
document.querySelector(".editor").addEventListener("click", event => {
  if (event.target === event.currentTarget) source.focus();
});
source.addEventListener("scroll", () => {
  el("numbers").scrollTop = source.scrollTop;
  if (highlight) {
    highlight.scrollTop = source.scrollTop;
    highlight.scrollLeft = source.scrollLeft;
  }
  updateActiveLine();
});
function startOfLine(text, pos) {
  return pos === 0 ? 0 : text.lastIndexOf("\n", pos - 1) + 1;
}
function toggleCommentLines() {
  const { value, selectionStart: start, selectionEnd: end, selectionDirection } = source;
  const first = startOfLine(value, start);
  const last = start !== end && value[end - 1] === "\n" ? end - 1 : end;
  const nextBreak = value.indexOf("\n", last);
  const limit = nextBreak === -1 ? value.length : nextBreak;
  const lines = value.slice(first, limit).split("\n");
  const nonEmpty = lines.filter(line => line.trim().length > 0);
  const uncomment = nonEmpty.length > 0 && nonEmpty.every(line => /^\s*\/\//.test(line));
  let minIndent = Infinity;
  if (!uncomment && nonEmpty.length) {
    minIndent = Math.min(...nonEmpty.map(line => line.match(/^\s*/)[0].length));
  }
  let firstDelta = 0, totalDelta = 0;
  const replacement = lines.map((line, idx) => {
    let next = line;
    if (uncomment) next = line.replace(/^(\s*)\/\/\s?/, "$1");
    else if (line.trim().length > 0) next = line.slice(0, minIndent) + "// " + line.slice(minIndent);
    else if (lines.length === 1) next = line + "// ";
    const delta = next.length - line.length;
    if (idx === 0) firstDelta = delta;
    totalDelta += delta;
    return next;
  }).join("\n");
  const nextStart = start === end ? Math.max(first, start + firstDelta) : Math.max(first, start + (start > first ? firstDelta : 0));
  const nextEnd = start === end ? nextStart : Math.max(nextStart, end + totalDelta);
  editRange(first, limit, replacement, nextStart, nextEnd, selectionDirection);
}
function indentSelection(outdent) {
  const { value, selectionStart: start, selectionEnd: end, selectionDirection } = source;
  const first = startOfLine(value, start);
  const last = start !== end && value[end - 1] === "\n" ? end - 1 : end;
  const nextBreak = value.indexOf("\n", last);
  const limit = nextBreak === -1 ? value.length : nextBreak;
  const original = value.slice(first, limit);
  const lines = original.split("\n");
  let lineStart = first, movedStart = start, movedEnd = end;
  const replacement = lines.map(line => {
    const added = outdent ? "" : "  ";
    const removed = outdent ? (line.match(/^(?: {1,2}|\t)/)?.[0].length ?? 0) : 0;
    if (lineStart <= start) movedStart += added.length - Math.min(removed, start - lineStart);
    if (lineStart <= end) movedEnd += added.length - Math.min(removed, end - lineStart);
    lineStart += line.length + 1;
    return added + line.slice(removed);
  }).join("\n");
  if (replacement === original) return;
  editRange(first, limit, replacement, movedStart, movedEnd, selectionDirection);
}
source.addEventListener("keydown", event => {
  if (event.isComposing || composing) return;
  if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
    event.preventDefault(); run("check");
    return;
  }
  if ((event.metaKey || event.ctrlKey) && !event.altKey && (event.key === "/" || event.code === "Slash")) {
    event.preventDefault(); toggleCommentLines();
    return;
  }
  if (event.altKey || event.metaKey || event.ctrlKey) return;
  const start = source.selectionStart;
  const end = source.selectionEnd;
  if (event.key === "Tab") {
    event.preventDefault();
    if (!event.shiftKey && start === end && !source.value.slice(startOfLine(source.value, start), end).includes("\n")) {
      const spaces = "  ";
      editRange(start, end, spaces, start + spaces.length);
    } else {
      indentSelection(event.shiftKey);
    }
    return;
  }
  const pairs = { "(": ")", "[": "]", "{": "}", '"': '"', "'": "'", "`": "`" };
  if (event.key === "Backspace" && !event.shiftKey && start === end && start > 0) {
    if (pairs[source.value[start - 1]] === source.value[start]) {
      event.preventDefault();
      editRange(start - 1, start + 1, "", start - 1);
      return;
    }
  }
  if (event.key === "Enter") {
    if (event.shiftKey || start !== end) return;
    const before = source.value.slice(0, start);
    const after = source.value.slice(end);
    const line = before.slice(before.lastIndexOf("\n") + 1);
    const baseIndent = line.match(/^[\t ]*/)[0];
    const openChar = before.at(-1);
    const closePairs = { "{": "}", "[": "]", "(": ")" };
    if (openChar && closePairs[openChar] === after[0]) {
      event.preventDefault();
      const innerIndent = baseIndent + "  ";
      editRange(start, end, "\n" + innerIndent + "\n" + baseIndent, start + 1 + innerIndent.length);
      return;
    }
    const indent = baseIndent + (/[{[(]\s*$/.test(line) ? "  " : "");
    if (indent && document.execCommand("insertText", false, "\n" + indent)) {
      event.preventDefault();
      syncHighlight();
      sizeEditor();
      updateActiveLine();
    }
    return;
  }
  if (start === end && Object.values(pairs).includes(event.key) && source.value[start] === event.key) {
    event.preventDefault();
    source.setSelectionRange(start + 1, start + 1);
    return;
  }
  if (Object.hasOwn(pairs, event.key) && (start !== end || !source.value[end] || /[\s)\]}>,;:]/.test(source.value[end]))) {
    if (start === end && (event.key === '"' || event.key === "'" || event.key === "`")) {
      const slashes = source.value.slice(0, start).match(/\\+$/)?.[0].length ?? 0;
      if (slashes % 2) return;
    }
    event.preventDefault();
    const selected = source.value.slice(start, end);
    editRange(start, end, event.key + selected + pairs[event.key], start + 1, end + 1, source.selectionDirection);
  }
});
el("catalog-toggle")?.addEventListener("click", toggleCatalog);
el("catalog-toggle")?.addEventListener("keydown", event => {
  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    event.preventDefault();
    openCatalog(true);
  }
});
el("catalog-list")?.addEventListener("click", event => {
  const item = event.target.closest(".catalog-item");
  if (!item || item.disabled) return;
  openLesson(Number(item.dataset.index));
});
el("catalog-menu")?.addEventListener("keydown", event => {
  const enabled = catalogItems.filter(btn => !btn.disabled);
  if (!enabled.length) return;
  const idx = enabled.indexOf(document.activeElement);
  if (event.key === "ArrowDown") {
    event.preventDefault();
    enabled[(idx + 1) % enabled.length].focus();
  } else if (event.key === "ArrowUp") {
    event.preventDefault();
    enabled[(idx - 1 + enabled.length) % enabled.length].focus();
  } else if (event.key === "Home") {
    event.preventDefault();
    enabled[0].focus();
  } else if (event.key === "End") {
    event.preventDefault();
    enabled[enabled.length - 1].focus();
  }
});
document.addEventListener("pointerdown", event => {
  const catalog = el("catalog");
  if (catalog && !catalog.contains(event.target)) closeCatalog(false);
});
document.addEventListener("keydown", event => {
  if (event.key !== "Escape") return;
  if (!el("studio-modal")?.hidden) {
    event.preventDefault();
    closeModal(true);
  } else if (isPreviewExpanded()) {
    event.preventDefault();
    collapsePreview(true);
  } else if (!el("catalog-menu")?.hidden) {
    event.preventDefault();
    closeCatalog(true);
  }
});
el("toggle-preview-zoom")?.addEventListener("click", event => {
  if (isPreviewExpanded()) collapsePreview(true);
  else expandPreview(event.currentTarget);
});
el("toggle-preview-min")?.addEventListener("click", () => {
  const previewPane = el("preview");
  if (!previewPane || isPreviewExpanded()) return;
  setPreviewMinimized(!previewPane.classList.contains("is-minimized"));
});
el("close-preview-zoom")?.addEventListener("click", () => collapsePreview(true));
el("preview-backdrop")?.addEventListener("click", () => collapsePreview(true));
{
  const handle = el("preview-drag-handle");
  const previewPane = el("preview");
  if (handle && previewPane) {
    let dragStartX = 0, dragStartY = 0, boxStartLeft = 0, boxStartTop = 0;
    let dragging = false, moved = false;
    handle.addEventListener("pointerdown", event => {
      if (event.button !== 0 || event.target.closest("button, a")) return;
      if (isPreviewExpanded() || matchMedia("(max-width: 959px)").matches) return;
      const rect = previewPane.getBoundingClientRect();
      dragging = true;
      moved = false;
      dragStartX = event.clientX;
      dragStartY = event.clientY;
      boxStartLeft = rect.left;
      boxStartTop = rect.top;
      document.documentElement.classList.add("is-dragging");
      handle.setPointerCapture(event.pointerId);
      event.preventDefault();
    });
    handle.addEventListener("pointermove", event => {
      if (!dragging) return;
      const dx = event.clientX - dragStartX;
      const dy = event.clientY - dragStartY;
      if (!moved && Math.hypot(dx, dy) < 3) return;
      moved = true;
      applyPipPosition(boxStartLeft + dx, boxStartTop + dy, true);
    });
    const endDrag = event => {
      if (!dragging) return;
      dragging = false;
      document.documentElement.classList.remove("is-dragging");
      if (event.pointerId !== undefined && handle.hasPointerCapture(event.pointerId)) {
        handle.releasePointerCapture(event.pointerId);
      }
    };
    handle.addEventListener("pointerup", endDrag);
    handle.addEventListener("pointercancel", endDrag);
    handle.addEventListener("dblclick", event => {
      if (event.target.closest("button, a") || isPreviewExpanded() || matchMedia("(max-width: 959px)").matches) return;
      resetPipPosition();
    });
    window.addEventListener("resize", reclampPip);
  }
  const resizeHandle = el("preview-resize-handle");
  if (resizeHandle && previewPane) {
    let startX = 0, startY = 0, startW = 0, startBodyH = 0;
    let resizing = false;
    resizeHandle.addEventListener("pointerdown", event => {
      if (event.button !== 0 || isPreviewExpanded() || previewPane.classList.contains("is-minimized") || matchMedia("(max-width: 959px)").matches) return;
      const body = previewPane.querySelector(".preview-body");
      if (!body) return;
      const rect = previewPane.getBoundingClientRect();
      if (!previewPane.style.left) applyPipPosition(rect.left, rect.top, false);
      resizing = true;
      startX = event.clientX;
      startY = event.clientY;
      startW = rect.width;
      startBodyH = body.getBoundingClientRect().height;
      document.documentElement.classList.add("is-resizing-pip");
      resizeHandle.setPointerCapture(event.pointerId);
      event.preventDefault();
    });
    resizeHandle.addEventListener("pointermove", event => {
      if (!resizing) return;
      applyPipSize(startW + (event.clientX - startX), startBodyH + (event.clientY - startY), true);
    });
    const endResize = event => {
      if (!resizing) return;
      resizing = false;
      document.documentElement.classList.remove("is-resizing-pip");
      if (event.pointerId !== undefined && resizeHandle.hasPointerCapture(event.pointerId)) {
        resizeHandle.releasePointerCapture(event.pointerId);
      }
    };
    resizeHandle.addEventListener("pointerup", endResize);
    resizeHandle.addEventListener("pointercancel", endResize);
  }
}
el("open-cheatsheet")?.addEventListener("click", event => openModal("cheatsheet", event.currentTarget));
el("open-hint")?.addEventListener("click", event => openModal("hint", event.currentTarget));
el("open-solution")?.addEventListener("click", event => openModal("solution", event.currentTarget));
el("open-answer")?.addEventListener("click", event => openModal("answer", event.currentTarget));
el("modal-close")?.addEventListener("click", () => closeModal(true));
el("modal-cancel")?.addEventListener("click", () => closeModal(true));
el("studio-modal")?.addEventListener("pointerdown", event => {
  if (event.target === el("studio-modal")) closeModal(true);
});
el("studio-modal")?.addEventListener("keydown", event => {
  if (event.key !== "Tab") return;
  const modal = el("studio-modal");
  if (!modal || modal.hidden) return;
  const focusable = Array.from(modal.querySelectorAll('button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'))
    .filter(node => node.offsetParent !== null);
  if (!focusable.length) return;
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
});
el("prev-lesson")?.addEventListener("click", () => {
  if (current > 0) openLesson(current - 1);
});
el("next-lesson")?.addEventListener("click", () => {
  const unlocked = catalogItems.filter(btn => !btn.disabled).length;
  if (current + 1 < unlocked) openLesson(current + 1);
});
el("next").addEventListener("click", () => {
  openLesson(current+1); el("title").tabIndex = -1; el("title").focus();
});
el("extra-lesson").addEventListener("click", () => {
  openLesson(coreCount); el("title").tabIndex = -1; el("title").focus();
});
el("run").addEventListener("click",()=>run("check"));
el("download").addEventListener("click",()=>run("download"));
el("load-draft").addEventListener("click", () => {
  openLesson(current);
  source.focus();
});
el("reset-lesson")?.addEventListener("click", () => {
  cancelCheck();
  const starter = lessons[current].starter;
  if (source.value !== starter) {
    editRange(0, source.value.length, starter, starter.length);
  }
  say("已恢复本场初始代码。");
});
el("apply-solution")?.addEventListener("click", () => {
  const solution = lessons[current].solution;
  if (!solution) return;
  cancelCheck();
  if (source.value !== solution) {
    editRange(0, source.value.length, solution, solution.length);
  }
  closeModal(false);
  source.focus();
  say("已填入参考答案，点「试映」查看效果。");
});
for (const dismiss of document.querySelectorAll(".modal-dismiss")) {
  dismiss.addEventListener("click", () => closeModal(true));
}
async function copyTextWithFeedback(text, btn, idleText) {
  let copied = false;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      copied = true;
    }
  } catch {}
  if (!copied) {
    try {
      const area = document.createElement("textarea");
      area.value = text;
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.append(area);
      area.select();
      copied = document.execCommand("copy");
      area.remove();
    } catch {}
  }
  const label = btn?.querySelector(".copy-label") || btn;
  if (label) label.textContent = copied ? "已复制" : "失败";
  btn.classList.toggle("copied", copied);
  clearTimeout(btn._copyTimer);
  btn._copyTimer = setTimeout(() => {
    if (label) label.textContent = idleText;
    btn.classList.remove("copied");
  }, 1400);
}
el("copy-example")?.addEventListener("click", () => {
  copyTextWithFeedback(lessons[current].example || "", el("copy-example"), "复制");
});
el("copy-solution")?.addEventListener("click", () => {
  copyTextWithFeedback(lessons[current].solution || "", el("copy-solution"), "复制代码");
});
el("clear-console")?.addEventListener("click", clearConsole);
el("theme-toggle")?.addEventListener("click", toggleTheme);
el("reset-progress")?.addEventListener("click", event => {
  openModal("reset", event.currentTarget);
});
el("confirm-reset")?.addEventListener("click", () => {
  cancelCheck();
  for (const key of Array.from(memory.keys())) {
    if (key !== "current" && key !== "pip") memory.delete(key);
  }
  try {
    for (let k = localStorage.length - 1; k >= 0; k--) {
      const name = localStorage.key(k);
      if (name && name.startsWith(prefix) && name !== prefix + "pip") localStorage.removeItem(name);
    }
  } catch {}
  closeModal(false);
  openLesson(0);
  say("已清空全部学习进度。");
});
document.addEventListener("keydown", event => {
  if (event.isComposing || event.defaultPrevented || !event.altKey || event.target.matches("input, textarea, select")) return;
  if (event.key === "ArrowLeft" && current > 0) {
    event.preventDefault();
    openLesson(current - 1);
  } else if (event.key === "ArrowRight") {
    const unlocked = catalogItems.filter(btn => !btn.disabled).length;
    if (current + 1 < unlocked) {
      event.preventDefault();
      openLesson(current + 1);
    }
  }
});

window.addEventListener("storage", event => {
  if (event.key === themeKey) {
    applyTheme(event.newValue === "dark" ? "dark" : "light");
    return;
  }
  if (!template || !persistence || (event.key && !event.key.startsWith(prefix))) return;
  if (event.key === prefix + "current" || event.key === prefix + "wallet") return;
  updateControls();
  if (event.key === prefix + "draft." + lessons[current].name && source.value !== draft(current)) {
    say("另一页已更新本场草稿。可以读取它，也可以继续编辑当前内容。");
  }
});

const isMac = /Mac/.test(navigator.platform);
el("shortcut").textContent = isMac ? "⌘ ↵" : "Ctrl ↵";
el("feedback").dataset.idle = isMac ? "按 ⌘↵ 或点「试映」实时更新票面" : "按 Ctrl+↵ 或点「试映」实时更新票面";
applyTheme(document.documentElement.dataset.theme);
try {
  const savedPip = readPipState();
  if (Number.isFinite(savedPip.width) && Number.isFinite(savedPip.bodyMaxH)) {
    pipCustomSize = { width: savedPip.width, bodyMaxH: savedPip.bodyMaxH };
  }
  if (Number.isFinite(savedPip.rx) && Number.isFinite(savedPip.ry)) {
    pipPosRatios = {
      rx: Math.min(1, Math.max(0, savedPip.rx)),
      ry: Math.min(1, Math.max(0, savedPip.ry))
    };
  }
  reclampPip();
} catch {}

async function asset(path, signal) {
  const response = await fetch(path, {signal});
  if (!response.ok) throw new Error("Could not load " + path);
  return response.text();
}
try {
  [template,styles] = await Promise.all([asset("./theater.html?v=22"),asset("./theater.css?v=22")]);
  const list = el("catalog-list");
  for (const phase of phaseNames) {
    const group = document.createElement("div");
    group.className = "catalog-group";
    const heading = document.createElement("div");
    heading.className = "catalog-group-label";
    heading.textContent = phase;
    group.append(heading);
    lessons.forEach((lesson, i) => {
      if (phaseOf(i) !== phase) return;
      const item = document.createElement("button");
      item.type = "button";
      item.setAttribute("role", "menuitem");
      item.className = "catalog-item";
      item.dataset.index = String(i);
      const indexSpan = document.createElement("span");
      indexSpan.className = "catalog-index" + (i >= coreCount ? " is-extra" : "");
      indexSpan.textContent = i < coreCount ? String(i + 1).padStart(2, "0") : "选做";
      const titleSpan = document.createElement("span");
      titleSpan.className = "catalog-title";
      titleSpan.textContent = lesson.title;
      const statusSpan = document.createElement("span");
      statusSpan.className = "catalog-status";
      item.append(indexSpan, titleSpan, statusSpan);
      group.append(item);
      catalogItems[i] = item;
    });
    list.append(group);
  }
  const resumePractice = location.hash === "#lesson-9";
  const saved = resumePractice ? 8 : Number(read("current"));
  openLesson(Number.isInteger(saved) && saved >= 0 ? Math.min(saved, firstOpen()) : 0);
  if (resumePractice) history.replaceState(history.state, "", location.pathname + location.search);
} catch {
  say("放映室未能加载。请刷新页面重试。","error");
}
