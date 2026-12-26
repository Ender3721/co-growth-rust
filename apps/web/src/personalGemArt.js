/* Deterministic, top-down gemstone colour/shape study. No dependencies. */

  'use strict';
  const works = Object.freeze([
    Object.freeze({ key: 'cognitive', name: '认知性价值', hue: 300, meaning: '探索、理解与自主' }),
    Object.freeze({ key: 'social_altruistic', name: '社会／利他性价值', hue: 15, meaning: '连接、合作与帮助' }),
    Object.freeze({ key: 'instrumental', name: '工具性价值', hue: 185, meaning: '稳定、条件与支持' }),
    Object.freeze({ key: 'prestige', name: '声望性价值', hue: 85, meaning: '影响力与认可' })
  ]);
  const profiles = Object.freeze([
    Object.freeze({ name: '修长·锐角', personality: Object.freeze({ o: 25, c: 85, e: 20, a: 20, s: 75 }) }),
    Object.freeze({ name: '八角·错光', personality: Object.freeze({ o: 85, c: 25, e: 60, a: 35, s: 25 }) }),
    Object.freeze({ name: '柔角·宽展', personality: Object.freeze({ o: 60, c: 65, e: 85, a: 85, s: 75 }) })
  ]);
  const families = { cognitive: .625, social_altruistic: .635, instrumental: .72, prestige: .845 };
  let serial = 0;
  const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
  const f = x => Number(x.toFixed(2));
  const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  const ps = a => a.map(p => p.map(f).join(',')).join(' ');
  const hex = rgb => '#' + rgb.map(x => Math.round(clamp(x, 0, 1) * 255).toString(16).padStart(2, '0')).join('').toUpperCase();

  // OKLCH -> linear sRGB. Gamut mapping changes only C, preserving L and h.
  function linearRGB(L, C, hue) {
    const h = hue * Math.PI / 180, a = C * Math.cos(h), b = C * Math.sin(h);
    const l = Math.pow(L + .3963377774 * a + .2158037573 * b, 3);
    const m = Math.pow(L - .1055613458 * a - .0638541728 * b, 3);
    const s = Math.pow(L - .0894841775 * a - 1.291485548 * b, 3);
    return [4.0767416621 * l - 3.3077115913 * m + .2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - .3413193965 * s, -.0041960863 * l - .7034186147 * m + 1.707614701 * s];
  }
  function oklch(L, C, h) {
    const valid = rgb => rgb.every(x => x >= -1e-7 && x <= 1.0000001);
    let rgb = linearRGB(L, C, h);
    if (!valid(rgb)) {
      let low = 0, high = C;
      for (let i = 0; i < 25; i++) {
        const middle = (low + high) / 2;
        if (valid(linearRGB(L, middle, h))) low = middle; else high = middle;
      }
      rgb = linearRGB(L, low, h);
    }
    return hex(rgb.map(v => v <= .0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - .055));
  }
  function blend(a, b, t) {
    const rgb = str => [1, 3, 5].map(i => parseInt(str.slice(i, i + 2), 16) / 255);
    const aa = rgb(a), bb = rgb(b);
    return hex(aa.map((v, i) => v * (1 - t) + bb[i] * t));
  }
  function palette(workKey, modeKey) {
    const work = works.find(w => w.key === workKey) || works[0];
    const mode = ['analogous', 'split', 'complementary'].includes(modeKey) ? modeKey : 'split';
    const offset = mode === 'analogous' ? 35 : mode === 'split' ? 150 : 180;
    const secondaryHue = (work.hue + offset) % 360;
    const reflectionHue = (work.hue + (mode === 'split' ? 210 : offset)) % 360;
    // Fixed art-direction calibration for each family, independent of all scores.
    // Warm yellow needs greater L to remain sun-yellow instead of brown ochre.
    const secondaryL = secondaryHue >= 55 && secondaryHue <= 115 ? .84 : secondaryHue >= 135 && secondaryHue <= 205 ? .755 : .705;
    return {
      main: oklch(families[work.key], .40, work.hue),
      secondary: oklch(secondaryL, .40, secondaryHue),
      reflection: oklch(.925, .095, reflectionHue),
      shadow: oklch(.305, .13, work.hue),
      relation: mode === 'analogous' ? '相似色 · +35°' : mode === 'split' ? '分裂互补 · +150° / 反光 +210°' : '互补色 · +180°'
    };
  }

  function roundedPath(vertices, t) {
    const n = vertices.length;
    const start = lerp(vertices[0], vertices[1], t);
    let path = `M${f(start[0])} ${f(start[1])}`;
    for (let j = 1; j <= n; j++) {
      const i = j % n, v = vertices[i];
      const before = lerp(v, vertices[(i + n - 1) % n], t);
      const after = lerp(v, vertices[(i + 1) % n], t);
      path += `L${f(before[0])} ${f(before[1])}Q${f(v[0])} ${f(v[1])} ${f(after[0])} ${f(after[1])}`;
    }
    return path + 'Z';
  }
  function geometry(personality) {
    const score = key => { const n = Number(personality[key]); return Number.isFinite(n) ? clamp(n, 0, 100) / 100 : .5; };
    const o = score('o'), c = score('c'), e = score('e'), a = score('a'), s = score('s');
    const n = o < 1 / 3 ? 4 : o < 2 / 3 ? 6 : 8;
    const rx = 63 + e * 28, ry = 98 - e * 25;
    const angle = n === 8 ? -Math.PI / 2 + Math.PI / 8 : -Math.PI / 2;
    const outer = Array.from({ length: n }, (_, i) => [128 + Math.cos(angle + i * Math.PI * 2 / n) * rx, 128 + Math.sin(angle + i * Math.PI * 2 / n) * ry]);
    const skew = (1 - c) * .21, cs = Math.cos(skew), sn = Math.sin(skew);
    const center = [128 + (1 - c) * 4, 128 - (1 - c) * 3];
    const inner = outer.map(p => {
      const x = (p[0] - 128) * .59, y = (p[1] - 128) * .59;
      return [center[0] + x * cs - y * sn, center[1] + x * sn + y * cs];
    });
    return { n, rx, ry, outer, inner, center, path: roundedPath(outer, .007 + a * .21), s };
  }

  function render(config = {}, size = 210, id = 'chroma') {
    const work = works.find(w => w.key === config.work) || works[0];
    const p = palette(work.key, config.mode), g = geometry(config.personality || {});
    const uid = `${String(id).replace(/[^a-zA-Z0-9_-]/g, '-') || 'chroma'}-${++serial}`;
    const dimension = clamp(Number(size) || 210, 16, 2048);
    const rank = clamp(Math.trunc(Number(config.level) || 1), 1, 3);
    const lightMain = blend(p.main, p.reflection, .16), deepMain = blend(p.main, p.shadow, .15);
    const poly = (vertices, color, label) => `<polygon points="${ps(vertices)}" fill="${color}"${label ? ` data-facet="${label}"` : ''}/>`;
    let facets = '';
    // A broad, uninterrupted inner table carries the dominant colour. Only the
    // surrounding narrow bands alternate colours; no side wall is projected.
    const secondarySlots = g.n === 4 ? [0] : g.n === 6 ? [0, 1] : [0, 1, 2];
    const shadowSlot = g.n === 4 ? 2 : g.n === 6 ? 3 : 5;
    const reflectionSlot = g.n === 8 ? 6 : g.n - 1;
    for (let i = 0; i < g.n; i++) {
      const j = (i + 1) % g.n;
      const plane = [g.outer[i], g.outer[j], g.inner[j], g.inner[i]];
      // Light fills a complete upper-left cut, bounded by its actual edges.
      // Both arrangements occupy the same area; neither floats over the table.
      if (i === reflectionSlot) {
        if (g.s >= .5) facets += poly(plane, p.reflection, 'reflection');
        else {
          facets += poly([plane[0], plane[1], plane[2]], p.reflection, 'reflection');
          facets += poly([plane[0], plane[2], plane[3]], blend(p.reflection, p.main, .16), 'reflection');
        }
        continue;
      }
      const fill = i === shadowSlot ? p.shadow : secondarySlots.includes(i) ? p.secondary : i % 2 ? lightMain : deepMain;
      // Split two broad diamond bands so their colour areas stay comparable
      // with the six/eight-sided cuts (about 25% secondary and 10% shadow).
      if (g.n === 4 && (i === 1 || i === 2)) {
        facets += poly([g.outer[i], g.outer[j], g.inner[j]], i === 1 ? p.secondary : p.shadow, 'rim');
        facets += poly([g.outer[i], g.inner[j], g.inner[i]], i === 1 ? lightMain : deepMain, 'rim');
        continue;
      }
      facets += poly(plane, fill, 'rim');
    }
    facets += poly(g.inner, p.main, 'table');
    let border = `<path d="${g.path}" transform="translate(128 128) scale(1.045) translate(-128 -128)" fill="none" stroke="${deepMain}" stroke-width="1.8"/>`;
    if (rank > 1) border += `<path d="${g.path}" transform="translate(128 128) scale(1.09) translate(-128 -128)" fill="none" stroke="${p.secondary}" stroke-width="${rank === 2 ? 1.6 : 3.2}"/>`;
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${dimension}" height="${dimension}" viewBox="0 0 256 256" role="img" aria-labelledby="${uid}-title ${uid}-desc"><title id="${uid}-title">个性宝石</title><desc id="${uid}-desc">二维切面宝石，光沿左上方的完整切面亮起。</desc><defs><clipPath id="${uid}-clip"><path d="${g.path}"/></clipPath></defs><g data-gem-decoration="${rank}">${border}</g><g data-gem-body="${work.key}" clip-path="url(#${uid}-clip)"><path d="${g.path}" fill="${p.main}"/>${facets}</g></svg>`;
  }
export { palette, render };

