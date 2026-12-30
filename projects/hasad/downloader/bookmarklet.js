// Builds the Hasad bookmarklet: a self-contained script the user saves as a
// browser bookmark. It runs on the page the user is viewing, shows an overlay
// with the images of that page, and lets the user download them. No remote code.

/**
 * Runs inside the visited page (not in the extension). Keep it self-contained:
 * no imports, and use block comments only (the source is flattened to one line).
 */
export function hasadBookmarklet() {
  'use strict';
  var previous = document.getElementById('hasad-bm-host');
  if (previous && previous.parentNode) previous.parentNode.removeChild(previous);

  var base = document.baseURI;
  var NON_HTTP = /^(data|blob|javascript|mailto|tel|about|file|chrome|chrome-extension|edge|moz-extension):/i;

  function resolve(raw) {
    if (raw == null) return null;
    raw = String(raw).trim();
    if (!raw || raw.charAt(0) === '#' || NON_HTTP.test(raw)) return null;
    try {
      var url = new URL(raw, base);
      if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
      return url.href;
    } catch (error) {
      return null;
    }
  }

  var URL_TOKEN = /url\(\s*(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|([^)'"\s]*))\s*\)/gi;

  function backgroundUrls(value) {
    var out = [];
    if (!value || value.indexOf('url(') === -1) return out;
    URL_TOKEN.lastIndex = 0;
    var match;
    while ((match = URL_TOKEN.exec(value))) {
      var raw = (match[1] || match[2] || match[3] || '').replace(/\\(["'()\\ ])/g, '$1');
      var resolved = resolve(raw);
      if (resolved && out.indexOf(resolved) === -1) out.push(resolved);
    }
    return out;
  }

  function pickLargest(srcset) {
    if (!srcset) return null;
    var text = String(srcset);
    var n = text.length;
    var i = 0;
    var best = null;
    var bestScore = -1;
    while (i < n) {
      while (i < n && /[\s,]/.test(text.charAt(i))) i += 1;
      if (i >= n) break;
      var start = i;
      while (i < n && !/\s/.test(text.charAt(i))) i += 1;
      var url = text.slice(start, i);
      var descriptor = '';
      if (url.charAt(url.length - 1) === ',') {
        url = url.replace(/,+$/, '');
      } else {
        while (i < n && /\s/.test(text.charAt(i))) i += 1;
        var dStart = i;
        while (i < n && text.charAt(i) !== ',') i += 1;
        descriptor = text.slice(dStart, i).trim();
      }
      var resolved = resolve(url);
      if (!resolved) continue;
      var width = 0;
      var density = 0;
      var tokens = descriptor.toLowerCase().split(/\s+/);
      for (var t = 0; t < tokens.length; t += 1) {
        var m = /^(\d+)w$/.exec(tokens[t]);
        if (m && Number(m[1]) > 0) { width = Number(m[1]); continue; }
        m = /^(\d*\.?\d+)x$/.exec(tokens[t]);
        if (m && Number(m[1]) > 0) density = Number(m[1]);
      }
      var score = width ? 1e9 + width : (density || 1) * 1000;
      if (score > bestScore) { bestScore = score; best = { url: resolved, width: width || null }; }
    }
    return best;
  }

  var byUrl = {};
  var order = [];

  function add(raw, source, alt) {
    var url = resolve(raw);
    if (!url) return;
    if (byUrl[url]) {
      if (!byUrl[url].alt && alt) byUrl[url].alt = alt;
      return;
    }
    byUrl[url] = { url: url, source: source, alt: alt || '', width: null, height: null };
    order.push(url);
  }

  function clean(value) {
    return String(value || '').replace(/\s+/g, ' ').trim().slice(0, 120);
  }

  /* meta tags */
  var ogW = 0;
  var ogH = 0;
  var metas = document.querySelectorAll('meta[property], meta[name]');
  var k;
  for (k = 0; k < metas.length; k += 1) {
    var metaKey = (metas[k].getAttribute('property') || metas[k].getAttribute('name') || '').toLowerCase();
    if (metaKey === 'og:image:width') ogW = Number(metas[k].content) || 0;
    if (metaKey === 'og:image:height') ogH = Number(metas[k].content) || 0;
  }
  for (k = 0; k < metas.length; k += 1) {
    var key = (metas[k].getAttribute('property') || metas[k].getAttribute('name') || '').toLowerCase();
    if (key === 'og:image' || key === 'og:image:url' || key === 'og:image:secure_url' || key === 'twitter:image' || key === 'twitter:image:src') {
      add(metas[k].content, 'meta', '');
      var metaUrl = resolve(metas[k].content);
      if (metaUrl && byUrl[metaUrl] && key.indexOf('og:') === 0 && ogW && !byUrl[metaUrl].width) {
        byUrl[metaUrl].width = ogW;
        byUrl[metaUrl].height = ogH || null;
      }
    }
  }

  /* <img>, srcset, <picture>, lazy attributes */
  var LAZY = ['data-src', 'data-lazy-src', 'data-original', 'data-orig-file', 'data-original-src', 'data-lazy', 'data-echo', 'data-src-large', 'data-large-src', 'data-large-file', 'data-full-src', 'data-full', 'data-hi-res-src', 'data-high-res-src', 'data-actualsrc', 'data-url', 'data-image', 'data-image-url', 'data-zoom-image', 'data-original-image', 'data-img'];
  var images = document.images;
  var a;
  for (a = 0; a < images.length; a += 1) {
    var img = images[a];
    var alt = clean(img.getAttribute('alt') || img.getAttribute('title') || '');
    var best = null;
    var picture = img.closest ? img.closest('picture') : null;
    if (picture) {
      var sources = picture.querySelectorAll('source');
      for (var s = 0; s < sources.length; s += 1) {
        var type = (sources[s].getAttribute('type') || '').toLowerCase();
        if (type && type.indexOf('image/') !== 0) continue;
        var fromSource = pickLargest(sources[s].getAttribute('srcset') || sources[s].getAttribute('data-srcset'));
        if (fromSource && (!best || (fromSource.width || 0) > (best.width || 0))) best = fromSource;
      }
    }
    var own = pickLargest(img.getAttribute('srcset'));
    if (own && (!best || (own.width || 0) > (best.width || 0))) best = own;
    if (best) {
      add(best.url, 'img', alt);
      var bestUrl = resolve(best.url);
      if (bestUrl && byUrl[bestUrl] && best.width && !byUrl[bestUrl].width) byUrl[bestUrl].width = best.width;
    } else {
      add(img.currentSrc || img.getAttribute('src'), 'img', alt);
    }
    for (var l = 0; l < LAZY.length; l += 1) {
      var lazyValue = img.getAttribute(LAZY[l]);
      if (lazyValue) add(lazyValue, 'lazy', alt);
    }
    var lazySet = pickLargest(img.getAttribute('data-srcset') || img.getAttribute('data-lazy-srcset') || img.getAttribute('data-original-srcset'));
    if (lazySet) add(lazySet.url, 'lazy', alt);
  }

  /* SVG <image> */
  var svgImages = document.querySelectorAll('image');
  for (var sv = 0; sv < svgImages.length; sv += 1) {
    var node = svgImages[sv];
    var href = node.getAttribute('href') || node.getAttributeNS('http://www.w3.org/1999/xlink', 'href') || node.getAttribute('xlink:href');
    if (href) add(href, 'svg', clean(node.getAttribute('aria-label') || ''));
  }

  /* computed background images */
  var elements = document.body ? document.body.querySelectorAll('*') : [];
  var limit = Math.min(elements.length, 5000);
  for (var e = 0; e < limit; e += 1) {
    var tag = elements[e].tagName;
    if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT') continue;
    var bg = '';
    try { bg = getComputedStyle(elements[e]).backgroundImage; } catch (error) { bg = ''; }
    var urls = backgroundUrls(bg);
    for (var u = 0; u < urls.length; u += 1) add(urls[u], 'background', '');
  }

  /* real sizes of loaded <img> elements */
  for (a = 0; a < images.length; a += 1) {
    var loaded = images[a];
    if (!loaded.naturalWidth) continue;
    var resolvedSrc = resolve(loaded.getAttribute('src'));
    var resolvedCurrent = resolve(loaded.currentSrc);
    var pick = (resolvedSrc && byUrl[resolvedSrc]) ? resolvedSrc : resolvedCurrent;
    var target = pick ? byUrl[pick] : null;
    if (!target) continue;
    if (!target.width) {
      target.width = loaded.naturalWidth;
      target.height = loaded.naturalHeight;
    } else if (!target.height) {
      /* srcset width descriptor is the real width; naturalHeight/naturalWidth
         keep the aspect ratio even when the browser corrects for density. */
      target.height = Math.round((target.width * loaded.naturalHeight) / loaded.naturalWidth);
    }
  }

  var items = [];
  for (var o = 0; o < order.length; o += 1) {
    var item = byUrl[order[o]];
    if (item.width && item.height && item.width <= 64 && item.height <= 64) continue; /* tiny icons */
    items.push(item);
  }
  if (!items.length) {
    window.alert('حصاد: لم نعثر على صور في هذه الصفحة.');
    return;
  }

  /* overlay inside a shadow root so page CSS cannot break it */
  var host = document.createElement('div');
  host.id = 'hasad-bm-host';
  host.style.cssText = 'all: initial; position: fixed; top: 0; right: 0; bottom: 0; left: 0; z-index: 2147483647;';
  var shadow = host.attachShadow ? host.attachShadow({ mode: 'open' }) : host;

  var style = document.createElement('style');
  style.textContent = [
    '.wrap{position:fixed;top:0;right:0;bottom:0;left:0;background:rgba(10,24,18,.78);display:flex;align-items:center;justify-content:center;padding:14px;box-sizing:border-box;font-family:"Segoe UI",Tahoma,Arial,sans-serif;}',
    '.panel{background:#f7f2e6;color:#1b2a22;width:min(940px,100%);max-height:92vh;border-radius:16px;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 20px 60px rgba(0,0,0,.45);direction:rtl;text-align:right;}',
    '.head{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:12px 16px;background:#143627;color:#fff8e8;}',
    '.head b{font-size:17px;} .head .cnt{font-size:12px;color:#cfe2d5;font-weight:400;margin-right:8px;}',
    '.bar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding:10px 16px;border-bottom:1px solid #e2dac8;background:#fffdf8;}',
    '.bar .sp{flex:1;}',
    'button{font:inherit;font-size:12px;font-weight:700;border-radius:8px;padding:6px 11px;cursor:pointer;border:1px solid #cfc5ac;background:transparent;color:#143627;}',
    'button.p{background:#1f4c38;color:#fff8e8;border-color:#1f4c38;}',
    'button.x{background:transparent;color:#fff8e8;border-color:rgba(255,255,255,.35);}',
    '.grid{overflow:auto;padding:12px 16px 16px;display:grid;grid-template-columns:repeat(auto-fill,minmax(158px,1fr));gap:10px;align-content:start;}',
    '.card{background:#fffdf8;border:1px solid #e2dac8;border-radius:10px;overflow:hidden;display:flex;flex-direction:column;min-width:0;}',
    '.card.is-off{opacity:.45;}',
    '.thumb{position:relative;height:108px;background:#efe8d7;display:flex;align-items:center;justify-content:center;color:#6b7369;font-size:12px;overflow:hidden;}',
    '.thumb img{width:100%;height:100%;object-fit:cover;display:block;}',
    '.thumb .pick{position:absolute;top:6px;right:6px;width:18px;height:18px;margin:0;accent-color:#1f4c38;}',
    '.meta{padding:6px 8px 4px;font-size:11px;color:#3d4a42;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
    '.meta b{direction:ltr;display:inline-block;color:#1b2a22;}',
    '.card a.dl{display:block;margin:2px 8px 8px;text-align:center;background:#1f4c38;color:#fff8e8;text-decoration:none;border-radius:7px;padding:5px 8px;font-size:12px;font-weight:700;}',
    '.note{padding:8px 16px;font-size:11px;color:#6b7369;border-top:1px solid #e2dac8;background:#fffdf8;line-height:1.6;}',
  ].join('');
  shadow.appendChild(style);

  var wrap = document.createElement('div');
  wrap.className = 'wrap';

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  var panel = el('div', 'panel');
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'حصاد — صور هذه الصفحة');

  var head = el('div', 'head');
  var title = el('div');
  title.appendChild(el('b', null, 'حصاد — صور هذه الصفحة'));
  title.appendChild(el('span', 'cnt', 'عدد الصور: ' + items.length));
  var close = el('button', 'x', 'إغلاق');
  close.type = 'button';
  close.addEventListener('click', function () { if (host.parentNode) host.parentNode.removeChild(host); });
  head.appendChild(title);
  head.appendChild(close);

  var bar = el('div', 'bar');
  var toggleAll = el('button', null, 'تغيير التحديد');
  toggleAll.type = 'button';
  var downloadSelected = el('button', 'p', 'تنزيل المحدد');
  downloadSelected.type = 'button';
  var downloadAll = el('button', null, 'تنزيل الكل');
  downloadAll.type = 'button';
  var countLabel = el('span', 'cnt', '');
  countLabel.style.cssText = 'font-size:12px;color:#6b7369;margin-right:auto;';
  bar.appendChild(toggleAll);
  bar.appendChild(downloadSelected);
  bar.appendChild(downloadAll);
  bar.appendChild(countLabel);

  var grid = el('div', 'grid');
  var cards = [];

  function refreshCount() {
    var selected = 0;
    for (var c = 0; c < cards.length; c += 1) if (cards[c].checked) selected += 1;
    countLabel.textContent = 'المحدد: ' + selected + ' من ' + cards.length;
    downloadSelected.textContent = 'تنزيل المحدد (' + selected + ')';
  }

  function startDownload(url) {
    var link = document.createElement('a');
    link.href = url;
    link.download = '';
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    setTimeout(function () { if (link.parentNode) link.parentNode.removeChild(link); }, 1000);
  }

  function downloadChosen(onlyChecked) {
    var chosen = [];
    for (var c = 0; c < cards.length; c += 1) {
      if (onlyChecked && !cards[c].checked) continue;
      chosen.push(cards[c].url);
    }
    chosen.forEach(function (url, index) {
      setTimeout(function () { startDownload(url); }, index * 180);
    });
  }

  for (var it = 0; it < items.length; it += 1) {
    (function (data) {
      var card = el('div', 'card');
      var thumb = el('div', 'thumb');
      var preview = document.createElement('img');
      preview.loading = 'lazy';
      preview.alt = data.alt || '';
      preview.src = data.url;
      preview.addEventListener('error', function () {
        thumb.textContent = 'لا معاينة';
        if (preview.parentNode) preview.parentNode.removeChild(preview);
      });
      var pick = document.createElement('input');
      pick.type = 'checkbox';
      pick.className = 'pick';
      pick.checked = true;
      pick.setAttribute('aria-label', 'تحديد الصورة');
      pick.addEventListener('change', function () {
        card.className = pick.checked ? 'card' : 'card is-off';
        refreshCount();
      });
      thumb.appendChild(preview);
      thumb.appendChild(pick);

      var meta = el('div', 'meta');
      var dims = data.width && data.height ? data.width + ' × ' + data.height : 'المقاس غير معروف';
      meta.appendChild(el('b', null, dims));
      if (data.alt) meta.appendChild(document.createTextNode(' · ' + data.alt));
      meta.title = data.url;

      var link = el('a', 'dl', 'تنزيل');
      link.href = data.url;
      link.download = '';
      link.target = '_blank';
      link.rel = 'noopener noreferrer';

      card.appendChild(thumb);
      card.appendChild(meta);
      card.appendChild(link);
      grid.appendChild(card);
      cards.push({ checked: true, url: data.url, input: pick, card: card });
    }(items[it]));
  }

  toggleAll.addEventListener('click', function () {
    var anyChecked = false;
    for (var c = 0; c < cards.length; c += 1) if (cards[c].checked) anyChecked = true;
    for (var d = 0; d < cards.length; d += 1) {
      cards[d].checked = !anyChecked;
      cards[d].input.checked = cards[d].checked;
      cards[d].card.className = cards[d].checked ? 'card' : 'card is-off';
    }
    refreshCount();
  });
  downloadSelected.addEventListener('click', function () { downloadChosen(true); });
  downloadAll.addEventListener('click', function () { downloadChosen(false); });

  var note = el('div', 'note', 'تُنزَّل الصور مباشرة من مواقعها. إن منع المتصفح تنزيلاً تلقائياً لعدة ملفات فاسمح بذلك من شريط العنوان. حصاد لا يرسل بياناتك إلى أي خادم.');
  panel.appendChild(head);
  panel.appendChild(bar);
  panel.appendChild(grid);
  panel.appendChild(note);
  wrap.appendChild(panel);
  shadow.appendChild(wrap);
  document.documentElement.appendChild(host);
  refreshCount();
}

/** The plain script text of the bookmarklet (without the javascript: prefix). */
export function bookmarkletSource() {
  return `(${hasadBookmarklet.toString()})();`.replace(/\n\s*/g, ' ');
}

/** A ready-to-save javascript: bookmark URL. */
export function buildBookmarklet() {
  return `javascript:${encodeURIComponent(bookmarkletSource())}`;
}
