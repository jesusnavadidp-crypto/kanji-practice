// One saved accent or seasonal preset, shared across all views. Answer
// green/red remain semantic.
window.Theme = (() => {
  const { getThemeColor, getThemePreset, DEFAULT_THEME_COLOR, onChange } = window.State;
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
  // Seasonal presets are two-tone, so they can't be derived from one color:
  // one family dresses the page (background, header, accent, pattern) and a
  // contrasting one is the tile scale, still a single hue from light to deep.
  // `bands` rows are [bg, border, ink] for bands 1-3.
  const seasonal = ({ page, bands }) => {
    const values = { ...page };
    bands.forEach(([bg, border, ink], i) => {
      values[`--band-${i + 1}-bg`] = bg;
      values[`--band-${i + 1}-border`] = border;
      values[`--band-${i + 1}-ink`] = ink;
    });
    return values;
  };
  const PRESETS = {
    // Cranberry page, pine-green tiles.
    christmas: seasonal({
      page: {
        '--bg': '#f0d5d6', '--border': '#d9aeb1', '--hover': '#f8e8e9', '--muted': '#6d474c',
        '--accent': '#98192e', '--accent-soft': '#fbe9eb', '--header-bg': '#8c1c2b', '--pastel-blue-line': '#8c1c2b',
      },
      bands: [['#e4f2e7', '#6aa57e', '#1c5936'], ['#c2e2cb', '#3c8057', '#124528'], ['#9bceac', '#1d5c39', '#0b2f1b']],
    }),
    // Twilight-purple page, pumpkin tiles.
    halloween: seasonal({
      page: {
        '--bg': '#ddd2ec', '--border': '#bcaad6', '--hover': '#eee8f6', '--muted': '#514166',
        '--accent': '#5f2787', '--accent-soft': '#f0e8f8', '--header-bg': '#351b4d', '--pastel-blue-line': '#351b4d',
      },
      bands: [['#fff0dc', '#d2822f', '#793c00'], ['#ffd9a6', '#a95a0c', '#5f2e00'], ['#ffb760', '#874200', '#391b00']],
    }),
  };
  // Every variable any theme may set, so switching never leaves one behind.
  const THEMED_KEYS = [...new Set([DEFAULT_THEME_COLOR, ...Object.values(PRESETS)]
    .flatMap((theme) => Object.keys(typeof theme === 'string' ? palette(theme) : theme)))];
  const apply = () => {
    const preset = getThemePreset();
    document.documentElement.dataset.theme = preset;
    const color = getThemeColor();
    // The default blue comes straight from styles.css, so it sets nothing.
    const values = PRESETS[preset] || (color === DEFAULT_THEME_COLOR ? {} : palette(color));
    for (const key of THEMED_KEYS) {
      if (values[key]) document.documentElement.style.setProperty(key, values[key]);
      else document.documentElement.style.removeProperty(key);
    }
  };
  apply();
  onChange(apply);
  return { palette, contrast, PRESETS };
})();
