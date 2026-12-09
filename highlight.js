const KEYWORDS = new Set([
  "const", "let", "var", "function", "return", "if", "else", "for", "of", "in",
  "while", "do", "switch", "case", "default", "break", "continue", "try",
  "catch", "finally", "throw", "new", "typeof", "instanceof", "delete", "void",
  "this", "class", "true", "false", "null", "undefined", "NaN", "Infinity", "async", "await"
]);

const BUILTINS = new Set([
  "document", "window", "console", "Math", "Number", "String", "Boolean", "Array",
  "JSON", "Object", "Map", "Set", "Date", "Promise", "RegExp", "localStorage",
  "Error", "Option", "Event", "parseInt", "parseFloat", "isNaN"
]);

const TOKEN_RE = /\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|`(?:\\[\s\S]|[^`\\])*`|\b(?:0[xX][\da-fA-F]+|\d+(?:\.\d+)?)\b|\b[A-Za-z_$][\w$]*\b/g;
const HTML_TAG_RE = /<\/?[a-z][\w-]*(?:\s+[\w-]+(?:=(?:"[^"]*"|'[^']*'))?)*\s*\/?>/gi;
const HTML_ATTR_RE = /(\s+)([\w-]+)(=)("[^"]*"|'[^']*')/g;

function escapeHtml(text) {
  return String(text)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function highlightHtmlTag(tag) {
  const m = tag.match(/^(<\/?)([a-z][\w-]*)([\s\S]*?)(\/?>)$/i);
  if (!m) return escapeHtml(tag);
  const [, open, name, attrs, close] = m;
  const coloredAttrs = attrs.replace(HTML_ATTR_RE, (_, ws, attr, eq, val) =>
    `${ws}<span class="tok-bi">${escapeHtml(attr)}</span>${eq}<span class="tok-str">${escapeHtml(val)}</span>`
  );
  return `<span class="tok-com">${escapeHtml(open)}</span><span class="tok-kw">${escapeHtml(name)}</span>${coloredAttrs}<span class="tok-com">${escapeHtml(close)}</span>`;
}

/** Tokenize JavaScript source into syntax-highlighted HTML spans. */
export function highlightJS(code) {
  const source = String(code ?? "");
  let html = "";
  let last = 0;

  for (const match of source.matchAll(TOKEN_RE)) {
    const token = match[0];
    if (match.index > last) {
      html += escapeHtml(source.slice(last, match.index));
    }
    const safe = escapeHtml(token);
    const end = match.index + token.length;
    const afterDot = match.index > 0 && source[match.index - 1] === ".";
    const beforeCall = source[end] === "(";
    if (token.startsWith("//") || token.startsWith("/*")) {
      html += `<span class="tok-com">${safe}</span>`;
    } else if (token.startsWith('"') || token.startsWith("'") || token.startsWith("`")) {
      html += `<span class="tok-str">${safe}</span>`;
    } else if (/^\d/.test(token)) {
      html += `<span class="tok-num">${safe}</span>`;
    } else if (!afterDot && KEYWORDS.has(token)) {
      html += `<span class="tok-kw">${safe}</span>`;
    } else if (!afterDot && BUILTINS.has(token)) {
      html += `<span class="tok-bi">${safe}</span>`;
    } else if (beforeCall) {
      html += `<span class="tok-fn">${safe}</span>`;
    } else {
      html += safe;
    }
    last = end;
  }

  if (last < source.length) {
    html += escapeHtml(source.slice(last));
  }
  return html;
}

/** Highlight example snippets that may contain standalone HTML lines alongside JS. */
export function highlightSnippet(code) {
  const source = String(code ?? "");
  if (!/^\s*<[a-z]/im.test(source)) return highlightJS(source);
  return source.split("\n").map(line => {
    if (!/^\s*</.test(line)) return highlightJS(line);
    let out = "";
    let last = 0;
    for (const match of line.matchAll(HTML_TAG_RE)) {
      if (match.index > last) out += escapeHtml(line.slice(last, match.index));
      out += highlightHtmlTag(match[0]);
      last = match.index + match[0].length;
    }
    if (last < line.length) out += escapeHtml(line.slice(last));
    return out;
  }).join("\n");
}
