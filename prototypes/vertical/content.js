export const MODERN_LIMIT = 50;

// A deliberately bounded Markdown grammar. All offsets refer to the unchanged
// UTF-16 source. Code and escaped delimiters are consumed before custom syntax.
export function parseContent(source) {
  const segments = [];
  const issues = [];
  const blocks = [];
  let previousModernEnd = -1;
  function codeEnd(start, end) {
    let length = 1;
    while (start + length < end && source[start + length] === '`') length++;
    for (let i = start + length; i < end;) {
      if (source[i] !== '`') { i++; continue; }
      let run = 1;
      while (i + run < end && source[i + run] === '`') run++;
      if (run === length) return { close: i, length };
      i += run;
    }
    return { close: -1, length };
  }
  function textNode(kind, start, end, text) {
    const node = { kind, start, end, text };
    segments.push(node);
    return node;
  }
  function closing(marker, from, end) {
    for (let i = from; i < end; i++) {
      if (source[i] === '\\') { i++; continue; }
      if ((marker.startsWith('*') || marker === '//') && source[i] === '`') {
        const code = codeEnd(i, end);
        if (code.close !== -1) { i = code.close + code.length - 1; continue; }
      }
      if (marker !== '%%' && source.startsWith('%%', i)) {
        const modernClose = closing('%%', i + 2, end);
        if (modernClose !== -1) { i = modernClose + 1; continue; }
      }
      if (source.startsWith(marker, i)) return i;
    }
    return -1;
  }
  function inline(start, end, depth = 0) {
    if (depth > 16) return [textNode('text', start, end, source.slice(start, end))];
    const nodes = [];
    let i = start;
    let plain = start;
    function flush(to) {
      if (plain < to) nodes.push(textNode('text', plain, to, source.slice(plain, to)));
    }
    while (i < end) {
      if (source[i] === '\\' && i + 1 < end) {
        flush(i);
        nodes.push(textNode('text', i, i + 2, source[i + 1]));
        i += 2; plain = i; continue;
      }
      if (source[i] === '`') {
        const { close, length } = codeEnd(i, end);
        if (close !== -1) {
          flush(i);
          let value = source.slice(i + length, close);
          if (value.startsWith(' ') && value.endsWith(' ') && /[^ ]/.test(value)) value = value.slice(1, -1);
          nodes.push(textNode('code', i, close + length, value));
          i = close + length; plain = i; continue;
        }
        i += length; continue;
      }
      if (source.startsWith('%%', i)) {
        flush(i);
        const close = closing('%%', i + 2, end);
        if (close === -1) {
          nodes.push(textNode('text', i, end, source.slice(i, end)));
          issues.push({ start: i, end, message: '今のことばを囲む %%、末に見えず。' });
          return nodes;
        }
        const value = source.slice(i + 2, close);
        const finish = close + 2;
        nodes.push(textNode('modern', i, finish, value));
        if (i === previousModernEnd) issues.push({ start: i, end: finish, message: '今のことばの囲みを続けて置くべからず。' });
        const count = Array.from(value).length;
        if (count > MODERN_LIMIT) issues.push({ start: i, end: finish, message: '今のことば、五十字を超えたり。短くなすべし。' });
        previousModernEnd = finish;
        i = finish; plain = i; continue;
      }
      if (source.startsWith('//', i)) {
        flush(i);
        const close = closing('//', i + 2, end);
        if (close === -1) {
          nodes.push(textNode('text', i, end, source.slice(i, end)));
          issues.push({ start: i, end, message: '歌を囲む //、末に見えず。' });
          return nodes;
        }
        let from = i + 2;
        let to = close;
        if (source[from] === '\n') from++;
        if (source[to - 1] === '\n') to--;
        const lines = source.slice(from, to).split('\n');
        let offset = from;
        const children = lines.map((line, index) => {
          const verse = { kind: 'verse', start: offset, end: offset + line.length, indent: poemIndent(index, lines.length), children: inline(offset, offset + line.length, depth + 1) };
          offset += line.length + 1;
          return verse;
        });
        nodes.push({ kind: 'poem', start: i, end: close + 2, children });
        i = close + 2; plain = i; continue;
      }
      const marker = source.startsWith('***', i) ? '***' : source.startsWith('**', i) ? '**' : source[i] === '*' ? '*' : null;
      if (marker) {
        const close = closing(marker, i + marker.length, end);
        if (close > i + marker.length) {
          flush(i);
          const children = inline(i + marker.length, close, depth + 1);
          nodes.push({ kind: marker === '*' ? 'em' : 'strong', start: i, end: close + marker.length, children: marker === '***' ? [{ kind: 'em', start: i + 2, end: close + 1, children }] : children });
          i = close + marker.length; plain = i; continue;
        }
      }
      i++;
    }
    flush(end);
    return nodes;
  }
  const lines = [];
  for (let start = 0; start < source.length;) {
    const newline = source.indexOf('\n', start);
    const end = newline === -1 ? source.length : newline;
    lines.push({ start, end, next: newline === -1 ? end : end + 1, text: source.slice(start, end) });
    start = newline === -1 ? end : end + 1;
  }
  function special(line) { return /^(?:#{1,3} |>{1} |[-*] |`{3,})/.test(line.text); }
  for (let index = 0; index < lines.length;) {
    const line = lines[index];
    const fence = /^(`{3,})[^`]*$/.exec(line.text);
    if (fence) {
      let last = index + 1;
      while (last < lines.length && !(lines[last].text.trim() === fence[1])) last++;
      const end = last < lines.length ? lines[last].next : source.length;
      const contentEnd = last < lines.length ? lines[last].start : source.length;
      blocks.push({ kind: 'pre', start: line.start, end, children: [textNode('code', line.next, contentEnd, source.slice(line.next, contentEnd))] });
      index = last < lines.length ? last + 1 : last;
      continue;
    }
    if (line.text.trim() === '') {
      blocks.push({ kind: 'blank', start: line.start, end: line.next });
      index++; continue;
    }
    const heading = /^(#{1,3}) /.exec(line.text);
    const quote = /^> /.exec(line.text);
    const item = /^[-*] /.exec(line.text);
    if (heading || quote || item) {
      const prefix = heading ? heading[0].length : 2;
      blocks.push({ kind: heading ? 'heading' : quote ? 'quote' : 'item', level: heading?.[1].length,
        start: line.start, end: line.next, children: inline(line.start + prefix, line.end) });
      index++; continue;
    }
    let last = index;
    while (last + 1 < lines.length && ((lines[last + 1].text.trim() !== '' && !special(lines[last + 1])) || hasOpenPoem(source.slice(line.start, lines[last].end)))) last++;
    blocks.push({ kind: 'paragraph', start: line.start, end: lines[last].next, children: inline(line.start, lines[last].end) });
    index = last + 1;
  }
  const laidOut = [];
  for (const block of blocks) {
    if (block.kind !== 'paragraph' || !block.children.some(node => node.kind === 'poem')) { laidOut.push(block); continue; }
    let group = [];
    const flush = () => { if (group.length) laidOut.push({ ...block, children: group }); group = []; };
    for (const node of block.children) {
      if (node.kind === 'poem') { flush(); laidOut.push(node); }
      else group.push(node);
    }
    flush();
  }
  return { segments, issues, blocks: laidOut };
}

// Toolbar transformations never normalize unrelated source or silently add
// placeholder words. An empty selection is placed inside the inserted markers.
function unformat(source, start, end, command, nodes) {
  const kind = command === 'emphasis' ? 'em' : command;
  for (const node of nodes) {
    if (node.start > start || node.end < end) continue;
    if (node.kind === 'pre') {
      const code = node.children[0];
      const fence = source.slice(node.start, code.start - 1);
      if (command === 'code' && start === code.start && end === code.end - 1
          && /^`{3,}$/.test(fence) && source.slice(code.end, node.end).replace(/\n$/, '') === fence) {
        return { source: source.slice(0, node.start) + source.slice(start, end) + source.slice(code.end + fence.length),
          start: node.start, end: node.start + end - start };
      }
      continue;
    }
    if (node.kind === kind && ['strong', 'em', 'modern', 'poem', 'code'].includes(kind)) {
      let width = kind === 'em' ? 1 : 2;
      if (kind === 'code') width = (node.end - node.start - node.text.length) / 2;
      const triple = kind === 'strong' && node.children.length === 1 && node.children[0].kind === 'em'
        && node.children[0].start === node.start + 2 && node.children[0].end === node.end - 2;
      const inset = triple ? 3 : width;
      if ((start === node.start + inset && end === node.end - inset)
          || (start === node.start && end === node.end)) {
        const value = source.slice(node.start + width, node.end - width);
        return { source: source.slice(0, node.start) + value + source.slice(node.end),
          start: node.start + inset - width, end: node.end - inset - width };
      }
    }
    if (node.children) {
      const result = unformat(source, start, end, command, node.children);
      if (result) return result;
    }
  }
}

export function applyFormat(source, start, end, command) {
  const selected = source.slice(start, end);
  const { blocks } = parseContent(source);
  const removed = unformat(source, start, end, command, blocks);
  if (removed) return removed;
  if (command === 'code' && selected.includes('\n')) {
    const from = start === 0 ? 0 : source.lastIndexOf('\n', start - 1) + 1;
    const selectedEnd = end > start && source[end - 1] === '\n' ? end - 1 : end;
    let to = source.indexOf('\n', selectedEnd);
    if (to === -1) to = source.length;
    const content = source.slice(from, to);
    const longest = Math.max(0, ...(content.match(/`+/g) || []).map((run) => run.length));
    const fence = '`'.repeat(Math.max(3, longest + 1));
    const prefix = fence + '\n';
    return { source: source.slice(0, from) + prefix + content + '\n' + fence + source.slice(to),
      start: from + prefix.length, end: from + prefix.length + content.length };
  }
  if (['strong', 'emphasis', 'modern'].includes(command) && selected.includes('\n')) {
    throw new RangeError('行をまたぐかざりは、いまだかなはず。一行づつ選ぶべし。');
  }
  const wrappers = { strong: '**', emphasis: '*', modern: '%%', code: '`', poem: '//' };
  if (Object.hasOwn(wrappers, command)) {
    let marker = wrappers[command];
    if (command === 'code') {
      const longest = Math.max(0, ...(selected.match(/`+/g) || []).map((run) => run.length));
      marker = '`'.repeat(longest + 1);
    }
    const padding = command === 'code' && selected.length > 0 && /[^ ]/.test(selected) ? ' ' : '';
    const insertion = marker + padding + selected + padding + marker;
    const next = source.slice(0, start) + insertion + source.slice(end);
    if (command === 'modern' || command === 'poem') {
      const parsed = parseContent(next);
      const finish = start + insertion.length;
      const adjacent = command === 'modern' && parsed.segments.some(node => node.kind === 'modern' && node.start === finish);
      const issue = parsed.issues.find(item => (item.start >= start && item.start < finish)
        || (adjacent && item.start === finish));
      if (issue) throw new RangeError(issue.message);
      if (!unformat(next, start, finish, command, parsed.blocks)) {
        throw new RangeError('ここには囲みを添へられず。');
      }
    }
    return { source: next, start: start + marker.length + padding.length, end: end + marker.length + padding.length };
  }
  const prefixes = { heading: '## ', quote: '> ', list: '- ' };
  if (!Object.hasOwn(prefixes, command)) throw new Error('このかざりは、いまだかなはず。');
  const from = start === 0 ? 0 : source.lastIndexOf('\n', start - 1) + 1;
  const selectedEnd = end > start && source[end - 1] === '\n' ? end - 1 : end;
  let to = source.indexOf('\n', selectedEnd);
  if (to === -1) to = source.length;
  const lines = source.slice(from, to).split('\n');
  const starts = new Set(blocks.filter(block => block.kind === (command === 'list' ? 'item' : command))
    .map(block => block.start));
  let offset = from;
  const remove = lines.every(line => {
    const match = starts.has(offset);
    offset += line.length + 1;
    return match;
  });
  const replacement = lines.map(line => remove ? line.replace(/^(?:#{1,3}|>|[-*]) /, '') : prefixes[command] + line).join('\n');
  return { source: source.slice(0, from) + replacement + source.slice(to), start: from, end: from + replacement.length };
}

export function readDraft(raw) {
  try {
    const value = JSON.parse(raw);
    if (value?.version !== 1 || typeof value.title !== 'string' || typeof value.body !== 'string') return null;
    return { title: value.title, body: value.body };
  } catch { return null; }
}
// Versioned, browser-local drafts. Do not discard malformed or legacy data.

function validDraft(draft) {
  return draft && typeof draft.id === 'string' && /^[a-zA-Z0-9-]+$/.test(draft.id)
    && typeof draft.title === 'string' && typeof draft.body === 'string'
    && typeof draft.updatedAt === 'string' && Number.isFinite(Date.parse(draft.updatedAt))
    && (draft.cloudRevision === undefined || (Number.isSafeInteger(draft.cloudRevision) && draft.cloudRevision >= 0));
}

export function validTags(tags) {
  return Array.isArray(tags) && tags.length <= 8 && new Set(tags).size === tags.length &&
    tags.every(t => typeof t === 'string' && Array.from(t).length <= 20 && t.length &&
      !/[\s\p{Cc}、,#＃]/u.test(t));
}

export function readDraftStore(raw) {
  try {
    const store = JSON.parse(raw);
    if (store?.version !== 2 || !Array.isArray(store.drafts)
      || !store.drafts.every(validDraft)
      || new Set(store.drafts.map((draft) => draft.id)).size !== store.drafts.length) return null;
    return { version: 2, drafts: store.drafts.map(draft => {
      const { id, title, body, updatedAt, cloudRevision, createdAt, publishedPostId, reactionTotal, localBackup } = draft;
      return {
        id, title, body, updatedAt,
        ...(validTags(draft.tags) ? { tags: draft.tags } : {}),
        ...(cloudRevision === undefined ? {} : { cloudRevision }),
        ...(localBackup === true ? { localBackup } : {}),
        ...(typeof createdAt === 'string' && Number.isFinite(Date.parse(createdAt)) ? { createdAt } : {}),
        ...(typeof publishedPostId === 'string' ? { publishedPostId } : {}),
        ...(Number.isSafeInteger(reactionTotal) && reactionTotal >= 0 ? { reactionTotal } : {}),
      };
    }) };
  } catch { return null; }
}

export function migrateLegacyDraft(raw, id, updatedAt) {
  const draft = readDraft(raw);
  if (!draft) return null;
  const store = { version: 2, drafts: [{ ...draft, id, updatedAt }] };
  return readDraftStore(JSON.stringify(store));
}

export function upsertDraft(store, draft) {
  if (!validDraft(draft)) throw new TypeError('Invalid draft');
  const exists = store.drafts.some((item) => item.id === draft.id);
  return { version: 2, drafts: exists
    ? store.drafts.map((item) => item.id === draft.id ? { ...draft } : { ...item })
    : [{ ...draft }, ...store.drafts.map((item) => ({ ...item }))] };
}


export function passwordRequirements(value) {
  return { length: value.length >= 8 && value.length <= 256, letter: /[A-Za-z]/.test(value), number: /[0-9]/.test(value), characters: /^[A-Za-z0-9]+$/.test(value) };
}

export function mergeIssueRanges(source, issues) {
  const ranges = issues.filter(({ start, end }) => Number.isInteger(start) && Number.isInteger(end)
    && start >= 0 && end > start && end <= source.length).map(({ start, end }) => ({ start, end }))
    .sort((a, b) => a.start - b.start || a.end - b.end);
  const merged = [];
  for (const range of ranges) {
    const previous = merged.at(-1);
    if (previous && range.start <= previous.end) previous.end = Math.max(previous.end, range.end);
    else merged.push({ ...range });
  }
  return merged;
}

// Warnings are also publication failures: every checked passage must pass.
export function isAssessmentWarning(passage) {
  return passage?.choice !== 'classical' || !Number.isFinite(passage.confidence) || passage.confidence < 0.5 || passage.confidence > 1;
}


export function displayNameInput(value) {
  // Japanese scripts, iteration/long-vowel marks and an internal full-width space.
  // No transliteration, trimming or deletion of user input.
  if (typeof value !== 'string' || !value || Array.from(value).length > 30
    || value.startsWith('　') || value.endsWith('　')
    || !/^[ぁ-ゖァ-ヺ一-鿿㐀-䶿豈-﫿\u{20000}-\u{323AF}々〆〇ーゝゞヽヾ゙゚　]+$/u.test(value)) return null;
  return { displayName: value };
}
export function emailInput(value) {
  if (typeof value !== 'string' || value.length > 254) return null;
  const parts = value.split('@');
  if (parts.length !== 2 || parts[0].length > 64 || !/^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/.test(parts[0])) return null;
  const labels = parts[1].split('.');
  if (labels.length < 2 || !labels.every(label => /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/.test(label))) return null;
  return value.toLowerCase();
}

export function createSaveFeedback(render, { schedule = setTimeout, cancel = clearTimeout } = {}) {
  let timer;
  return (message = '', state = '') => {
    if (timer !== undefined) cancel(timer);
    timer = undefined;
    const label = state === 'saving' ? '留めつつ…' : state === 'saved' ? '留めたり' : state === 'error' ? '留め得ず' : '下書きを留む';
    render({ label, state, message });
    if (state === 'saved') timer = schedule(() => { timer = undefined; render({ label: '下書きを留む', state: '', message: '' }); }, 3000);
  };
}

// Format counts and page positions at the display boundary only.
export function formatCount(value) {
  if (!Number.isSafeInteger(value) || value < 0) return '―';
  if (value === 0) return '零';
  const digits = '零一二三四五六七八九';
  const places = ['', '十', '百', '千'];
  const groups = ['', '万', '億', '兆'];
  let result = '';
  for (const group of groups) {
    const chunk = value % 10000;
    if (chunk) {
      const words = places.map((place, index) => {
        const digit = Math.floor(chunk / 10 ** index) % 10;
        return digit ? (digit === 1 && index ? '' : digits[digit]) + place : '';
      });
      result = words.reverse().join('') + group + result;
    }
    value = Math.floor(value / 10000);
  }
  return result;
}

// Gregorian calendar, Japanese month/day names; deliberately no lunar conversion.
export function formatJapaneseDate(value) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Tokyo', year: 'numeric', month: 'numeric', day: 'numeric',
  }).formatToParts(date).map(({ type, value }) => [type, value]));
  const months = ['睦月','如月','弥生','卯月','皐月','水無月','文月','葉月','長月','神無月','霜月','師走'];
  const digits = ['','一','二','三','四','五','六','七','八','九'];
  const day = Number(parts.day);
  const namedDay = day === 1 ? '朔日' : (day < 10 ? digits[day] : (day >= 20 ? digits[Math.floor(day / 10)] : '') + '十' + digits[day % 10]) + '日';
  return Array.from(parts.year, digit => '○一二三四五六七八九'[Number(digit)]).join('') + '年' + months[Number(parts.month) - 1] + namedDay;
}

// Trim visible characters only after parsing, keeping format delimiters intact.
export function excerptContent(source, limit = 100) {
  const parsed = parseContent(source);
  let remaining = Math.max(0, limit);
  let truncated = false;
  function trim(node) {
    if (node.children) {
      const children = node.children.map(trim).filter(Boolean);
      return children.length ? { ...node, children } : null;
    }
    if (node.text === undefined) return null;
    const chars = Array.from(node.text);
    const text = chars.slice(0, remaining).join('');
    remaining -= Array.from(text).length;
    if (text.length < node.text.length) truncated = true;
    return text ? { ...node, text } : null;
  }
  const blocks = parsed.blocks.map(trim).filter(Boolean);
  if (truncated && blocks.length) blocks.at(-1).children.push({ kind: 'text', text: '…' });
  return { ...parsed, blocks, truncated };
}

export function isPublicationApproved(result) {
  if (result?.exemption === 'poem-only-v1') return result.overall === null
    && Array.isArray(result.passages) && result.passages.length === 0 && result.providerCalled === false;

  return !isAssessmentWarning(result?.overall) && Array.isArray(result?.passages)
    && result.passages.length > 0 && result.passages.every(passage => !isAssessmentWarning(passage));
}

export function poemIndent(index, count) {
  return count === 5 ? [0, 1, 2, 1, 2][index] : index * Math.min(1, 6 / Math.max(1, count - 1));
}

function hasOpenPoem(text) {
  // Only look for delimiters outside escaped text, inline code and modern spans.
  const visible = text.replace(/\\.|`+[^`]*`+|%%[\s\S]*?%%/gu, '');
  return (visible.match(/\/\//g) || []).length % 2 === 1;
}

// Join formatting leaves within a block, while retaining exact source mappings.
// Explicit modern/code spans are boundaries, never concatenated into new words.
export function assessmentTextRanges(source) {
  const parsed = parseContent(source);
  const ranges = [];
  let text = '';
  let sourceRanges = [];
  function flush() {
    if (text.trim()) ranges.push({ text, start: sourceRanges[0].start, end: sourceRanges.at(-1).end, sourceRanges });
    text = ''; sourceRanges = [];
  }
  function visit(node) {
    if (node.kind === 'text') {
      const start = source[node.start] === '\\' && node.end - node.start === 2 ? node.start + 1 : node.start;
      sourceRanges.push({ start, end: node.end, textStart: text.length, textEnd: text.length + node.text.length });
      text += node.text;
    } else if (['modern','code','pre','poem'].includes(node.kind)) flush();
    else if (node.kind === 'verse') { flush(); node.children.forEach(visit); flush(); }
    else if (node.children) node.children.forEach(visit);
  }
  for (const block of parsed.blocks) { flush(); visit(block); flush(); }
  return { ...parsed, ranges };
}

export function assessmentHighlights(passages = []) {
  return (Array.isArray(passages) ? passages : []).filter(isAssessmentWarning).flatMap(passage => (passage.sourceRanges || [passage]).map(range => ({ ...range, field: passage.field })));
}

export function isPoemOnly(source) {
  const parsed = parseContent(source);
  const text = node => node.children ? node.children.map(text).join('') : node.text || '';
  let poem = false;
  let prose = false;
  function visit(node) {
    if (node.kind === 'poem') { if (text(node).trim()) poem = true; return; }
    if (node.children) node.children.forEach(visit);
    else if (node.text?.trim()) prose = true;
  }
  parsed.blocks.forEach(visit);
  return parsed.issues.length === 0 && poem && !prose;
}
