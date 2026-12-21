export function buildInteractiveScript() {
  return `(() => {
  const SEL = [
    'a[href]', 'button', 'input', 'select', 'textarea',
    '[role="button"]', '[role="link"]', '[role="textbox"]',
    '[role="tab"]', '[role="checkbox"]', '[role="radio"]',
    '[role="menuitem"]', '[role="combobox"]', '[contenteditable="true"]'
  ].join(',');

  const vis = (el) => {
    const st = getComputedStyle(el);
    if (st.display === 'none' || st.visibility === 'hidden' || st.opacity === '0') return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };

  const clean = (s, n = 60) => String(s || '').replace(/\\s+/g, ' ').trim().slice(0, n);

  const label = (el) => {
    const aria = el.getAttribute('aria-label');
    if (aria) return clean(aria);
    if (el.labels && el.labels[0]) return clean(el.labels[0].innerText);
    const ph = el.getAttribute('placeholder');
    const txt = clean(el.innerText || el.value || '');
    if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
      return clean(ph || el.name || el.id || txt);
    }
    return txt || clean(el.title || ph || el.name || el.id);
  };

  const shortHref = (href) => {
    if (!href) return '';
    try {
      const u = new URL(href, location.href);
      if (u.protocol === 'javascript:') return '';
      const out = (u.origin === location.origin ? '' : u.host) + u.pathname;
      return out.length > 44 ? out.slice(0, 43) + '…' : out;
    } catch {
      return '';
    }
  };

  const lines = [];
  let ref = 1;
  const seen = new Set();

  for (const el of document.querySelectorAll(SEL)) {
    if (seen.has(el) || !vis(el)) continue;
    seen.add(el);
    const tag = el.tagName.toLowerCase();
    if (tag === 'input' && el.type === 'hidden') continue;
    el.setAttribute('data-cmcp-ref', String(ref));

    const kind = tag === 'input' ? 'in:' + (el.type || 'text')
      : tag === 'button' ? 'btn'
      : tag === 'textarea' ? 'ta'
      : tag === 'select' ? 'sel'
      : tag === 'a' ? 'a'
      : el.getAttribute('role') || tag;

    const lbl = label(el);
    let extra = '';
    if (tag === 'a') {
      const h = shortHref(el.getAttribute('href'));
      if (h) extra = ' -> ' + h;
    } else if (tag === 'input' || tag === 'textarea') {
      if (el.type === 'checkbox' || el.type === 'radio') extra = el.checked ? ' [on]' : ' [off]';
      else if (el.value && el.type !== 'password') extra = ' =' + clean(el.value, 28);
    } else if (tag === 'select') {
      const opt = el.options && el.options[el.selectedIndex];
      if (opt) extra = ' =' + clean(opt.text, 28);
    }
    if (el.disabled) extra += ' [dis]';
    lines.push('@' + ref + ' [' + kind + '] ' + lbl + extra);
    ref += 1;
  }

  return {
    title: clean(document.title, 80),
    url: location.href,
    count: ref - 1,
    body: lines.join('\\n'),
  };
})()`;
}

export function buildTextScript() {
  return `(() => {
  const skip = new Set(['SCRIPT','STYLE','NOSCRIPT','SVG','TEMPLATE','HEAD']);
  const out = [];
  const walk = (node) => {
    if (!node) return;
    if (node.nodeType === 3) {
      const t = node.nodeValue.replace(/\\s+/g, ' ').trim();
      if (t) out.push(t);
      return;
    }
    if (node.nodeType !== 1 || skip.has(node.tagName)) return;
    const st = getComputedStyle(node);
    if (st.display === 'none' || st.visibility === 'hidden') return;
    for (const c of node.childNodes) walk(c);
  };
  walk(document.body);
  return {
    title: String(document.title || '').replace(/\\s+/g, ' ').trim().slice(0, 80),
    url: location.href,
    body: out.join('\\n'),
  };
})()`;
}

export function buildSelectorScript(selector) {
  const selJson = JSON.stringify(String(selector));
  return `(() => {
  const els = [...document.querySelectorAll(${selJson})];
  const body = els.map((el, i) => {
    const t = String(el.innerText ?? el.textContent ?? '').replace(/\\s+/g, ' ').trim();
    return '[' + i + '] ' + t;
  }).join('\\n');
  return {
    title: String(document.title || '').replace(/\\s+/g, ' ').trim().slice(0, 80),
    url: location.href,
    count: els.length,
    body,
  };
})()`;
}

export function buildActScript(steps) {
  const stepsJson = JSON.stringify(steps);
  return `(async () => {
  const steps = ${stepsJson};
  const find = (s) => {
    if (s.ref !== undefined && s.ref !== null) {
      const id = String(s.ref).replace(/^@/, '');
      return document.querySelector('[data-cmcp-ref="' + id + '"]');
    }
    if (s.sel) return document.querySelector(s.sel);
    return null;
  };
  const setVal = (el, val) => {
    const proto = el.tagName === 'TEXTAREA'
      ? HTMLTextAreaElement.prototype
      : el.tagName === 'SELECT'
        ? HTMLSelectElement.prototype
        : HTMLInputElement.prototype;
    const desc = Object.getOwnPropertyDescriptor(proto, 'value');
    if (desc && desc.set) desc.set.call(el, val);
    else el.value = val;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const res = [];
  for (let i = 0; i < steps.length; i += 1) {
    const s = steps[i];
    try {
      if (s.op === 'wait') {
        const ms = Math.min(Math.max(Number(s.ms) || 250, 0), 10000);
        await new Promise((r) => setTimeout(r, ms));
        res.push((i + 1) + ':ok');
      } else if (s.op === 'scroll') {
        const el = (s.ref || s.sel) ? find(s) : null;
        const target = el || window;
        if (s.val === 'top') target.scrollTo(0, 0);
        else if (s.val === 'bottom') target.scrollTo(0, document.documentElement.scrollHeight);
        else target.scrollBy(0, Number(s.y) || 500);
        res.push((i + 1) + ':ok');
      } else if (s.op === 'click') {
        const el = find(s);
        if (!el) throw new Error('missing');
        el.click();
        res.push((i + 1) + ':ok');
      } else if (s.op === 'fill') {
        const el = find(s);
        if (!el) throw new Error('missing');
        if (el.isContentEditable) {
          el.textContent = String(s.val ?? '');
          el.dispatchEvent(new Event('input', { bubbles: true }));
        } else {
          setVal(el, String(s.val ?? ''));
        }
        res.push((i + 1) + ':ok');
      } else if (s.op === 'paste') {
        const el = find(s) || document.activeElement;
        if (!el) throw new Error('missing');
        const dt = new DataTransfer();
        dt.setData('text/plain', String(s.val ?? ''));
        el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
        res.push((i + 1) + ':ok');
      } else if (s.op === 'key') {
        const el = (s.ref || s.sel) ? find(s) : (document.activeElement || document.body);
        const key = String(s.key || 'Enter');
        const code = key.length === 1 ? 'Key' + key.toUpperCase() : key;
        const keyCode = key === 'Enter' ? 13 : key === 'Escape' ? 27 : key === 'Tab' ? 9 : 0;
        const init = { key, code, keyCode, which: keyCode, bubbles: true, cancelable: true };
        el.dispatchEvent(new KeyboardEvent('keydown', init));
        el.dispatchEvent(new KeyboardEvent('keyup', init));
        res.push((i + 1) + ':ok');
      } else {
        throw new Error('bad op:' + s.op);
      }
    } catch (e) {
      res.push((i + 1) + ':err(' + e.message + ')');
      break;
    }
  }
  return {
    steps: res.join(' '),
    url: location.href,
    title: String(document.title || '').replace(/\\s+/g, ' ').trim().slice(0, 80),
  };
})()`;
}
