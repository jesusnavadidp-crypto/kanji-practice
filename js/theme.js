// One saved accent, color pair or seasonal preset, shared across all views.
// Answer green/red remain semantic.
window.Theme = (() => {
  const { getThemeColor, getThemePreset, getDualColors, DEFAULT_THEME_COLOR, onChange } = window.State;
  const rgb = (hex) => hex.match(/[0-9a-f]{2}/gi).map((part) => parseInt(part, 16));
  const hex = (values) => '#' + values.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
  const mix = (color, target, amount) => hex(rgb(color).map((v, i) => v + (rgb(target)[i] - v) * amount));
  const luminance = (color) => rgb(color).reduce((sum, v, i) => {
    const c = v / 255;
    return sum + (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4) * [0.2126, 0.7152, 0.0722][i];
  }, 0);
  const contrast = (a, b) => (Math.max(luminance(a), luminance(b)) + 0.05) / (Math.min(luminance(a), luminance(b)) + 0.05);
  const readable = (color, background, minimum = 4.5) => {
    for (let i = 0; i <= 100; i++) {
      const candidate = mix(color, '#000000', i / 100);
      if (contrast(candidate, background) >= minimum) return candidate;
    }
    return '#000000';
  };
  const palette = (color) => {
    const values = {
      '--bg': mix(color, '#ffffff', 0.91),
      '--border': mix(color, '#ffffff', 0.78),
      '--hover': mix(color, '#ffffff', 0.85),
      '--accent': readable(color, mix(color, '#ffffff', 0.91)),
      '--pastel-blue-line': color,
    };
    [0.92, 0.80, 0.65].forEach((amount, i) => {
      const bg = mix(color, '#ffffff', amount);
      values[`--band-${i + 1}-bg`] = bg;
      values[`--band-${i + 1}-border`] = i === 2 ? readable(readable(color, '#ffffff'), bg, 3) : readable(mix(color, '#ffffff', [0.50, 0.22][i]), bg, [1.6, 2.4][i]);
      values[`--band-${i + 1}-ink`] = readable(color, bg);
    });
    return values;
  };
  // A two-color theme: `page` washes the background, header, accent and pattern,
  // and `tiles` makes the tile scale, a single hue from light to deep. Fills are
  // mixed far toward white to stay soft, and text is darkened until readable, so
  // any pair of colors works.
  const duo = (page, tiles) => {
    const tint = (color, amount) => mix(color, '#ffffff', amount);
    const bg = tint(page, 0.88);
    const header = tint(page, 0.76);
    const values = {
      '--bg': bg,
      '--header-bg': header,
      '--border': tint(page, 0.70),
      '--hover': tint(page, 0.93),
      // The header is the darkest paper muted text sits on.
      '--muted': readable(mix(page, '#6b6b6b', 0.6), header),
      '--accent': readable(page, bg),
      '--accent-soft': tint(page, 0.91),
      '--pastel-blue-line': page,
    };
    [0.86, 0.70, 0.52].forEach((amount, i) => {
      const fill = tint(tiles, amount);
      values[`--band-${i + 1}-bg`] = fill;
      values[`--band-${i + 1}-border`] = readable(tint(tiles, [0.45, 0.22, 0][i]), fill, [1.4, 1.8, 2.4][i]);
      values[`--band-${i + 1}-ink`] = readable(mix(tiles, '#000000', 0.35), fill, 5.5);
    });
    return values;
  };
  // [page, tiles]
  const SEASONS = {
    spring: ['#7fae62', '#e284b0'],
    summer: ['#4ba7c4', '#f0c53a'],
    autumn: ['#bd7a48', '#a8a23c'],
    winter: ['#6c83b0', '#5fbacb'],
    halloween: ['#8a68ac', '#ee9334'],
    christmas: ['#bd5560', '#4f9c6c'],
  };
  const PRESETS = Object.fromEntries(Object.entries(SEASONS).map(([name, pair]) => [name, duo(...pair)]));
  // Every variable any theme may set, so switching never leaves one behind.
  const THEMED_KEYS = [...new Set([DEFAULT_THEME_COLOR, ...Object.values(PRESETS)]
    .flatMap((theme) => Object.keys(typeof theme === 'string' ? palette(theme) : theme)))];
  const apply = () => {
    const preset = getThemePreset();
    document.documentElement.dataset.theme = preset;
    const color = getThemeColor();
    // The default blue comes straight from styles.css, so it sets nothing.
    const dual = getDualColors();
    const values = preset === 'dual'
      ? duo(dual.page, dual.tiles)
      : PRESETS[preset] || (color === DEFAULT_THEME_COLOR ? {} : palette(color));
    for (const key of THEMED_KEYS) {
      if (values[key]) document.documentElement.style.setProperty(key, values[key]);
      else document.documentElement.style.removeProperty(key);
    }
  };
  apply();
  onChange(apply);
  return { palette, duo, contrast, PRESETS };
})();
