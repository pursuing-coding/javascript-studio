import { lessons, coreCount } from "./lessons.js";
import { startBoxOffice } from "./box-office.js";
import { checkLesson } from "./checks.js";
import { downloadProject, projectGuide } from "./download.js";

const el = id => document.getElementById(id);
if (location.pathname === "/" || location.pathname === "/index.html") {
  document.querySelector(".back").href = "https://pursuing-coding.github.io/";
}
const source = el("source");
let screen = el("screen");
let displayedLesson = null;
const stillsUrl = new URL("./film-stills.jpg", import.meta.url).href;
const memory = new Map();
const prefix = "pursuing.cinema.v1.";
let persistence = true;
let storageReadable = true;
let current = 0;
let template, styles, checker, timeout, previewId, pendingPreview;
let downloadRequest;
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
  feedback.dataset.kind = kind;
  feedback.classList.toggle("mismatch", mismatch);
  el("diagnostic").hidden = true;
}
function showFailure(error) {
  const message = String(error?.message ?? error);
  const missing = message.match(/can't find variable:\s*([\p{L}_$][\p{L}\p{N}_$]*)|([\p{L}_$][\p{L}\p{N}_$]*) is not defined/iu);
  const advice = {
    SyntaxError: "浏览器还没读懂这段代码。先检查引号、括号和大括号是否成对。",
    ReferenceError: missing ? "代码里找不到名字「" + (missing[1] || missing[2]) + "」。如果它是要印出的文字，请加英文引号。如果是变量，请检查拼写和声明。" :
      "有一个名字还找不到。请检查变量的拼写和声明。",
    TypeError: "这行代码拿到的值和预想不同。先检查传入的是文字、数字、元素，还是空值。"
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
  Array.from(el("chapters").options).forEach((option,i) => {
    option.disabled = first !== -1 && i > first;
    const status = passed[i] === null ? "" : changed[i] ? " · 待试映" : " ✓";
    option.textContent = (i < coreCount ? (i+1) + ". " : "") + lessons[i].title + status;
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
    let storedTickets = ${JSON.stringify(read("wallet"))};
    const storage = {
      getItem(key) { return key === "tickets" ? storedTickets : null; },
      setItem(key, value) {
        if (key === "tickets") { storedTickets = String(value); notify("wallet", storedTickets); }
      }
    };
    const demoShows = ${JSON.stringify(demoShows)};
    const displayShow = startBoxOffice(${last+1}, storage, demoShows);
    if (${last} === 0) {
      const edit = document.getElementById("editSign");
      edit.addEventListener("click", () => notify("edit-sign"));
    } else if (demoShows) {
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
    await document.querySelector(".landscape img").decode().catch(() => {});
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
  if (!checking && last < 3) {
    const sample = last === 1 ? '<label class="sample">片单里的片名<input id="sample-title" type="text" autocomplete="off" spellcheck="false"></label>' : "";
    const action = last === 0 ? "改名字" : "换场试试";
    rehearsal = template.replace("</article>", `</article><div class="ticket-tools">${sample}<button id="editSign" type="button">${action}</button></div>`);
  }
  return rehearsal.replace('<html lang="zh-CN">', '<html lang="zh-CN" class="embedded">')
    .replace('src="film-stills.jpg"', () => checking ? "" : `src="${stillsUrl}"`)
    .replace('<link rel="stylesheet" href="style.css">', () => policy + "<style>" + styles + "</style>")
    .replace('<script src="app.js"></script>', () => asScript(bootstrap + load));
}
function preview(code) {
  pendingPreview?.frame.remove();
  if (displayedLesson !== current) screen.hidden = true;
  el("preview-title").textContent = "票面预览";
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
  if (!downloading) preview(code);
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
    if (msg.type === "ready") {
      pendingPreview.frame.style.height = screen.style.height;
      screen.remove();
      screen = pendingPreview.frame;
      previewId = pendingPreview.id;
      displayedLesson = current;
      pendingPreview = null;
      screen.id = "screen";
      screen.hidden = false;
    } else if (msg.type === "error") {
      pendingPreview.frame.remove();
      pendingPreview = null;
      el("preview-title").textContent = displayedLesson === current ? "上次试映的票面" : "本场票面尚未生成";
      if (!checker) showFailure(msg.value);
    }
  } else if (event.source === screen.contentWindow && msg.studio === previewId) {
    if (msg.type === "height" && Number.isFinite(msg.value) && msg.value > 0) screen.style.height = Math.min(720,Math.max(100,msg.value))+"px";
    if (msg.type === "wallet" && typeof msg.value === "string") write("wallet",msg.value);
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
function sizeEditor() {
  const count = source.value.split("\n").length;
  const first = lessons[current].fullSource ? 1 : 2;
  if (numberedFrom === first && numberedCount === count) return;
  numberedFrom = first;
  numberedCount = count;
  source.rows = Math.min(12, Math.max(first === 1 ? 7 : 1, count));
  el("numbers").textContent = Array.from({length: count}, (_, n) => String(first + n)).join("\n");
  el("numbers").scrollTop = source.scrollTop;
  el("last-line").textContent = first + count;
}
function openLesson(i) {
  cancelCheck();
  current = i;
  write("current",String(i));
  const lesson = lessons[i];
  el("chapters").value = String(i);
  el("phase").textContent = phaseOf(i);
  el("step").textContent = i < coreCount ? "第 " + String(i+1).padStart(2,"0") + " / " + coreCount + " 场" : "基础场次已完成";
  for (const key of ["title","topic","exampleTitle","observe"]) el(key).textContent = lesson[key];
  for (const key of ["intro","task","explanation","hint"]) setInstruction(el(key), lesson[key]);
  el("prediction").hidden = !lesson.question;
  el("prediction").open = false;
  setInstruction(el("question"), lesson.question || "");
  setInstruction(el("answer"), lesson.answer || "");
  el("observe").hidden = i < 2;
  el("exampleCode").textContent = lesson.example;
  el("signature").hidden = el("closing").hidden = Boolean(lesson.fullSource);
  el("fn-name").textContent = lesson.name;
  el("fn-args").textContent = lesson.args;
  source.value = draft(i);
  source.placeholder = lesson.fullSource ? "从完整的函数声明开始写…" : "在这里写下你的实现…";
  sizeEditor();
  el("help").open = false;
  updateControls();
  preview(program(approvedThrough(i)));
  say(!persistence ? "当前浏览器只会在本页保留草稿。" :
    source.value === approved(i) ? "这场已通过。" : source.value !== lesson.starter ? "已恢复草稿，试映后更新票面。" : "");
}
source.addEventListener("input", () => {
  const passed = approved(current);
  const wasApproved = passed !== null && draft(current) === passed;
  cancelCheck(); write("draft." + lessons[current].name,source.value);
  sizeEditor();
  if (wasApproved !== (source.value === passed) || !el("load-draft").hidden) updateControls();
  say(persistence ? "草稿已保存，试映后更新票面。" : "已在本页保留草稿。");
});
document.querySelector(".editor").addEventListener("click", event => {
  if (event.target === event.currentTarget) source.focus();
});
source.addEventListener("scroll", () => { el("numbers").scrollTop = source.scrollTop; });
source.addEventListener("keydown", event => {
  if (event.key !== "Enter" || event.isComposing) return;
  if (event.metaKey || event.ctrlKey) {
    event.preventDefault(); run("check");
    return;
  }
  if (event.altKey || event.shiftKey || source.selectionStart !== source.selectionEnd) return;
  const before = source.value.slice(0, source.selectionStart);
  const line = before.slice(before.lastIndexOf("\n") + 1);
  const indent = line.match(/^[\t ]*/)[0] + (/[{[(]\s*$/.test(line) ? "  " : "");
  if (indent && document.execCommand("insertText", false, "\n" + indent)) {
    event.preventDefault();
  }
});
el("chapters").addEventListener("change", e => openLesson(Number(e.target.value)));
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

window.addEventListener("storage", event => {
  if (!template || !persistence || (event.key && !event.key.startsWith(prefix))) return;
  if (event.key === prefix + "current" || event.key === prefix + "wallet") return;
  updateControls();
  if (event.key === prefix + "draft." + lessons[current].name && source.value !== draft(current)) {
    say("另一页已更新本场草稿。可以读取它，也可以继续编辑当前内容。");
  }
});

el("shortcut").textContent = /Mac/.test(navigator.platform) ? "⌘ ↵" : "Ctrl ↵";

async function asset(path, signal) {
  const response = await fetch(path, {signal});
  if (!response.ok) throw new Error("Could not load " + path);
  return response.text();
}
try {
  [template,styles] = await Promise.all([asset("./theater.html"),asset("./theater.css")]);
  for (const phase of phaseNames) {
    const group = document.createElement("optgroup");
    group.label = phase;
    lessons.forEach((_,i) => {
      if (phaseOf(i) === phase) group.append(new Option("",String(i)));
    });
    el("chapters").append(group);
  }
  const resumePractice = location.hash === "#lesson-9";
  const saved = resumePractice ? 8 : Number(read("current"));
  openLesson(Number.isInteger(saved) && saved >= 0 ? Math.min(saved, firstOpen()) : 0);
  if (resumePractice) history.replaceState(history.state, "", location.pathname + location.search);
} catch {
  say("放映室未能加载。请刷新页面重试。","error");
}
