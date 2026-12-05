(() => {
  const MAX_ITEMS = 25;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const docEl = document.documentElement;

  const isVisible = (el) => {
    if (!el || el.nodeType !== 1) return false;
    const style = window.getComputedStyle(el);
    if (
      style.display === 'none' ||
      style.visibility === 'hidden' ||
      parseFloat(style.opacity || '1') === 0
    ) {
      return false;
    }
    const r = el.getBoundingClientRect();
    return r.width > 0.5 && r.height > 0.5;
  };

  const describe = (el) => {
    if (!el) return '';
    const tag = el.tagName.toLowerCase();
    const id = el.id ? `#${el.id}` : '';
    const testId = el.getAttribute?.('data-testid')
      ? `[data-testid="${el.getAttribute('data-testid')}"]`
      : '';
    const role = el.getAttribute?.('role') ? `[role="${el.getAttribute('role')}"]` : '';
    const text = (el.innerText || el.textContent || '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 50);
    return `${tag}${id}${testId}${role}${text ? ` "${text}"` : ''}`;
  };

  const rectSummary = (r) => ({
    x: Math.round(r.left),
    y: Math.round(r.top),
    w: Math.round(r.width),
    h: Math.round(r.height),
  });

  const horizontalOverflow = docEl.scrollWidth > docEl.clientWidth + 1;
  const overflowOffenders = [];
  const clippedText = [];
  const brokenMedia = [];
  const tinyTargets = [];
  const wrappedNumbers = [];
  const rawLeakPatterns = [
    /\bNaN\b/,
    /\bundefined\b/,
    /\[object Object\]/,
    /\bInvalid Date\b/,
    /\bLorem ipsum\b/i,
  ];
  const rawLeaks = [];

  const all = Array.from(document.querySelectorAll('*'));
  const interactiveSelector =
    'a[href], button, input, select, textarea, [role="button"], [role="tab"], [role="menuitem"], [tabindex]:not([tabindex="-1"])';

  // 1. Horizontal overflow, clipped text, broken media, tiny targets, wrapped currency/numbers
  for (const el of all) {
    if (!isVisible(el)) continue;
    const style = window.getComputedStyle(el);
    const r = el.getBoundingClientRect();

    // Off-screen right overflow
    if (
      horizontalOverflow &&
      overflowOffenders.length < MAX_ITEMS &&
      r.right > vw + 2 &&
      el.tagName !== 'HTML' &&
      el.tagName !== 'BODY'
    ) {
      overflowOffenders.push({
        el: describe(el),
        right: Math.round(r.right),
        viewportWidth: vw,
        rect: rectSummary(r),
      });
    }

    // Clipped / silently truncated text without title/aria-label recovery
    const directText = Array.from(el.childNodes)
      .filter((n) => n.nodeType === 3)
      .map((n) => n.textContent || '')
      .join(' ')
      .trim();

    if (directText.length > 0 && clippedText.length < MAX_ITEMS) {
      const ox = style.overflowX;
      const oy = style.overflowY;
      const clipsX =
        (ox === 'hidden' || ox === 'clip') && el.scrollWidth > el.clientWidth + 2;
      const clipsY =
        (oy === 'hidden' || oy === 'clip') && el.scrollHeight > el.clientHeight + 2;
      const hasTooltip = Boolean(el.getAttribute('title') || el.getAttribute('aria-describedby'));
      if ((clipsX || clipsY) && !hasTooltip) {
        clippedText.push({
          el: describe(el),
          axis: clipsX && clipsY ? 'both' : clipsX ? 'x' : 'y',
          scroll: { w: el.scrollWidth, h: el.scrollHeight },
          client: { w: el.clientWidth, h: el.clientHeight },
        });
      }
    }

    // Raw debug / placeholder leaks
    if (directText.length > 0 && rawLeaks.length < MAX_ITEMS) {
      for (const re of rawLeakPatterns) {
        if (re.test(directText)) {
          rawLeaks.push({
            el: describe(el),
            match: directText.match(re)?.[0] || '',
            rect: rectSummary(r),
          });
          break;
        }
      }
    }

    // Broken images or empty SVG charts
    if (el.tagName === 'IMG' && brokenMedia.length < MAX_ITEMS) {
      if (!el.complete || el.naturalWidth === 0) {
        brokenMedia.push({
          kind: 'broken-img',
          el: describe(el),
          src: el.getAttribute('src') || '',
        });
      }
    } else if (
      el.tagName === 'SVG' &&
      r.width >= 120 &&
      r.height >= 80 &&
      brokenMedia.length < MAX_ITEMS
    ) {
      const shapes = el.querySelectorAll('path, rect, circle, line, polyline, polygon, text');
      if (shapes.length === 0) {
        brokenMedia.push({
          kind: 'empty-svg-chart',
          el: describe(el),
          rect: rectSummary(r),
        });
      }
    }

    // WCAG 2.5.8 tiny interactive targets (<24x24px)
    if (el.matches(interactiveSelector) && tinyTargets.length < MAX_ITEMS) {
      if (r.width < 24 || r.height < 24) {
        tinyTargets.push({
          el: describe(el),
          size: { w: Math.round(r.width), h: Math.round(r.height) },
        });
      }
    }

    // Accounting / financial numeric wrap & tabular-nums checks on table cells & numeric spans
    if (
      (el.tagName === 'TD' || el.tagName === 'TH' || el.matches('[data-numeric], .amount, .currency')) &&
      wrappedNumbers.length < MAX_ITEMS
    ) {
      const text = (el.innerText || '').trim();
      const isCurrencyOrNum = /^[+\-(]?[$€£¥]?\s?\d[\d,]*(\.\d+)?[)%KkMmBb]?$/.test(text);
      if (isCurrencyOrNum) {
        const lineHeight = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.2 || 18;
        const wrapped = r.height > lineHeight * 1.75 && !el.querySelector('br, div, p');
        const fontVariant = `${style.fontVariantNumeric} ${style.fontFeatureSettings}`;
        const hasTabular = /tabular-nums|tnum/.test(fontVariant);
        if (wrapped || (el.tagName === 'TD' && !hasTabular)) {
          wrappedNumbers.push({
            el: describe(el),
            issue: wrapped ? 'wrapped-number' : 'missing-tabular-nums',
            textAlign: style.textAlign,
            rect: rectSummary(r),
          });
        }
      }
    }
  }

  // 2. Sibling / sticky-header overlap detection on visible interactive controls & headings
  const overlaps = [];
  const stickyHeaders = all.filter((el) => {
    if (!isVisible(el)) return false;
    const pos = window.getComputedStyle(el).position;
    if (pos !== 'fixed' && pos !== 'sticky') return false;
    const r = el.getBoundingClientRect();
    return r.top <= 4 && r.height >= 28 && r.height <= 160 && r.width >= vw * 0.5;
  });

  const keyNodes = Array.from(
    document.querySelectorAll('h1, h2, h3, button, a[href], input, select, th')
  ).filter((el) => {
    if (!isVisible(el)) return false;
    const r = el.getBoundingClientRect();
    return r.bottom > 0 && r.top < vh && r.right > 0 && r.left < vw;
  });

  const intersects = (a, b) => {
    const ix = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
    const iy = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
    return ix > 4 && iy > 4 ? { ix: Math.round(ix), iy: Math.round(iy) } : null;
  };

  // Check sticky header colliding with non-descendant visible key controls
  for (const header of stickyHeaders) {
    const hr = header.getBoundingClientRect();
    for (const node of keyNodes) {
      if (overlaps.length >= MAX_ITEMS) break;
      if (header === node || header.contains(node) || node.contains(header)) continue;
      const nr = node.getBoundingClientRect();
      const hit = intersects(hr, nr);
      if (hit && nr.top < hr.bottom - 4 && nr.bottom > hr.bottom) {
        overlaps.push({
          kind: 'sticky-header-overlap',
          a: describe(header),
          b: describe(node),
          overlapPx: hit,
        });
      }
    }
  }

  // Check pairwise overlap among non-ancestor key elements in viewport
  const sample = keyNodes.slice(0, 120);
  for (let i = 0; i < sample.length && overlaps.length < MAX_ITEMS; i++) {
    const a = sample[i];
    const ar = a.getBoundingClientRect();
    for (let j = i + 1; j < sample.length && overlaps.length < MAX_ITEMS; j++) {
      const b = sample[j];
      if (a.contains(b) || b.contains(a)) continue;
      const br = b.getBoundingClientRect();
      const hit = intersects(ar, br);
      if (hit) {
        overlaps.push({
          kind: 'element-overlap',
          a: describe(a),
          b: describe(b),
          overlapPx: hit,
        });
      }
    }
  }

  return {
    url: window.location.href,
    title: document.title,
    viewport: { width: vw, height: vh },
    documentSize: { scrollWidth: docEl.scrollWidth, scrollHeight: docEl.scrollHeight },
    summary: {
      horizontalOverflow,
      overflowOffenderCount: overflowOffenders.length,
      clippedTextCount: clippedText.length,
      overlapCount: overlaps.length,
      brokenMediaCount: brokenMedia.length,
      tinyTargetCount: tinyTargets.length,
      numericIssueCount: wrappedNumbers.length,
      rawLeakCount: rawLeaks.length,
    },
    overflowOffenders,
    clippedText,
    overlaps,
    brokenMedia,
    tinyTargets,
    wrappedNumbers,
    rawLeaks,
  };
})()
