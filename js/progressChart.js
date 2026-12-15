// "Your kanji over time": a stacked chart of how many kanji had each status at
// the end of each day, replayed from State's status change log. Section and time
// range are filters, the legend doubles as the status filter and the readout,
// and picking a day lists the kanji that moved on it.
// Plain script (no ES modules), exposed as window.ProgressChart — see state.js for why.

window.ProgressChart = (() => {
  const { getStatusHistory } = window.State;
  const { today, addDays, daysBetween } = window.Srs;
  const { chipHtml, bindChips } = window.Ui;

  const STATUS_LABELS = ['Not studying', 'New', 'Learning', 'Mature'];
  // Bottom to top: what is already solid is the ground the rest is stacked on.
  const STACK = [3, 2, 1];
  const RANGES = [['30', '30 days'], ['90', '90 days'], ['365', '1 year'], ['all', 'All']];
  const MIN_DAYS = 14;
  const MAX_MOVES = 40;
  const HEIGHT = 220;
  const MARGIN = { top: 10, right: 6, bottom: 24, left: 36 };

  let root = null;
  let dataset = null;
  let onOpen = () => {};
  // Filters outlive a re-render, so a status change elsewhere doesn't reset them.
  let section = 'all';
  let range = '30';
  const hidden = new Set();
  // The picked date, or null to follow today.
  let picked = null;
  let days = [];

  const inSection = (char) =>
    section === 'all' || (section === 'rtk' ? Boolean(dataset.getRtk(char)) : dataset.getJlptLevel(char) === Number(section));

  // One entry per calendar day from the first logged date to `end`:
  // { date, counts: [_, new, learning, mature], moves: [{ char, from, to }] }.
  // The first day is the starting point, so it has no moves.
  const buildDays = (history, end, includes = () => true) => {
    if (history.length === 0) return [];
    const log = new Map(history);
    const start = history[0][0];
    const last = history[history.length - 1][0];
    const total = daysBetween(start, end > last ? end : last) + 1;
    const status = new Map();
    const counts = [0, 0, 0, 0];
    return Array.from({ length: total }, (_, i) => {
      const date = addDays(start, i);
      const moves = [];
      for (const [char, to] of Object.entries(log.get(date) || {})) {
        const from = status.get(char) ?? 0;
        if (from === to || !includes(char)) continue;
        status.set(char, to);
        if (from) counts[from] -= 1;
        if (to) counts[to] += 1;
        if (i > 0) moves.push({ char, from, to });
      }
      return { date, counts: [...counts], moves };
    });
  };

  // The days on the axis. Days before tracking began are left as gaps (null).
  const windowed = (all) => {
    const length = range === 'all' ? Math.max(all.length, MIN_DAYS) : Number(range);
    return Array.from({ length }, (_, i) => all[all.length - length + i] || null);
  };

  const formatDate = (date, withYear = false) => {
    const [y, m, d] = date.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString('en', { day: 'numeric', month: 'short', ...(withYear ? { year: 'numeric' } : {}) });
  };

  // The smallest round, evenly divisible axis top that fits `max`.
  const axisTop = (max) => {
    for (let unit = 1; ; unit *= 10) {
      for (const step of [2, 4, 6, 8, 10]) if (step * unit >= max) return step * unit;
    }
  };

  const pickedIndex = (shown) => {
    const index = picked ? shown.findIndex((day) => day?.date === picked) : -1;
    return index === -1 ? shown.length - 1 : index;
  };

  const drawPlot = () => {
    const plot = root.querySelector('.history-plot');
    const shown = windowed(days);
    const width = Math.max(plot.clientWidth || 600, 200);
    const innerWidth = width - MARGIN.left - MARGIN.right;
    const innerHeight = HEIGHT - MARGIN.top - MARGIN.bottom;
    const stack = STACK.filter((status) => !hidden.has(status));
    const top = axisTop(Math.max(1, ...shown.map((day) => (day ? stack.reduce((sum, s) => sum + day.counts[s], 0) : 0))));
    const slot = innerWidth / shown.length;
    // Separate bars while there is room for them, one solid area once there isn't.
    const gap = slot >= 6 ? 2 : 0;
    const y = (value) => MARGIN.top + innerHeight * (1 - value / top);

    const paths = new Map(stack.map((status) => [status, '']));
    shown.forEach((day, i) => {
      if (!day) return;
      let base = 0;
      for (const status of stack) {
        const count = day.counts[status];
        if (!count) continue;
        const bottom = y(base);
        const height = bottom - y(base + count);
        // A sliver of surface keeps stacked segments apart.
        const seam = base > 0 && height > 3 ? 1 : 0;
        const x = MARGIN.left + slot * i + gap / 2;
        paths.set(status, `${paths.get(status)}M${x.toFixed(2)} ${(bottom - seam).toFixed(2)}h${(slot - gap).toFixed(2)}v${(seam - height).toFixed(2)}h${(gap - slot).toFixed(2)}z`);
        base += count;
      }
    });

    const ticks = [0, top / 2, top].map((value) => `
      <line class="history-grid" x1="${MARGIN.left}" x2="${width - MARGIN.right}" y1="${y(value)}" y2="${y(value)}"/>
      <text x="${MARGIN.left - 6}" y="${y(value) + 4}" text-anchor="end">${value.toLocaleString('en')}</text>`).join('');
    const lastDate = days[days.length - 1].date;
    const labels = [[0, 'start'], [Math.floor((shown.length - 1) / 2), 'middle'], [shown.length - 1, 'end']].map(([i, anchor]) => {
      const x = MARGIN.left + (anchor === 'start' ? 0 : anchor === 'end' ? innerWidth : slot * (i + 0.5));
      return `<text x="${x}" y="${HEIGHT - 6}" text-anchor="${anchor}">${formatDate(addDays(lastDate, i - shown.length + 1))}</text>`;
    }).join('');

    const index = pickedIndex(shown);
    const day = shown[index];
    const marker = MARGIN.left + slot * (index + 0.5);
    plot.innerHTML = `<svg width="${width}" height="${HEIGHT}" viewBox="0 0 ${width} ${HEIGHT}" aria-hidden="true">
      ${ticks}${labels}
      ${stack.map((status) => `<path class="history-fill-${status}" d="${paths.get(status)}" shape-rendering="crispEdges"/>`).join('')}
      <rect class="history-picked" x="${marker - Math.max(slot, 8) / 2}" y="${MARGIN.top}" width="${Math.max(slot, 8)}" height="${innerHeight}"/>
    </svg>`;

    const tracked = shown.filter(Boolean);
    plot.setAttribute('aria-valuemin', 1);
    plot.setAttribute('aria-valuemax', tracked.length);
    plot.setAttribute('aria-valuenow', tracked.indexOf(day) + 1);
    plot.setAttribute('aria-valuetext', `${formatDate(day.date, true)}: ${STACK.map((s) => `${day.counts[s]} ${STATUS_LABELS[s].toLowerCase()}`).join(', ')}`);
    drawDay(day);
  };

  const deltaText = (delta) => (delta > 0 ? `+${delta}` : delta < 0 ? `−${-delta}` : '');

  const movesHtml = (label, moves) => moves.length === 0 ? '' : `
    <div class="history-moves"><h4>${label} <span>${moves.length}</span></h4>
      <div class="chip-grid compact">${moves.slice(0, MAX_MOVES).map(({ char, from, to }) =>
        chipHtml(char, { band: to, title: `${STATUS_LABELS[from]} → ${STATUS_LABELS[to]}` })).join('')}
        ${moves.length > MAX_MOVES ? `<span class="stat-line">+${moves.length - MAX_MOVES} more</span>` : ''}
      </div></div>`;

  const drawDay = (day) => {
    const previous = days[days.indexOf(day) - 1];
    const total = day.counts[1] + day.counts[2] + day.counts[3];
    root.querySelector('.history-day').textContent =
      `${day.date === today() ? 'Today, ' : ''}${formatDate(day.date, true)} · ${total.toLocaleString('en')} studying`;
    root.querySelectorAll('[data-status]').forEach((button) => {
      const status = Number(button.dataset.status);
      button.setAttribute('aria-pressed', String(!hidden.has(status)));
      button.querySelector('strong').textContent = day.counts[status].toLocaleString('en');
      button.querySelector('.history-delta').textContent = previous ? deltaText(day.counts[status] - previous.counts[status]) : '';
    });
    const up = day.moves.filter(({ from, to }) => to > from);
    const down = day.moves.filter(({ from, to }) => to < from);
    const detail = root.querySelector('.history-detail');
    detail.innerHTML = previous
      ? movesHtml('Moved up', up) + movesHtml('Moved down', down) || '<p class="stat-line">No kanji changed status this day.</p>'
      : '<p class="stat-line">Tracking started this day. Changes show up from the next day you study.</p>';
    const chars = [...up, ...down].map(({ char }) => char);
    bindChips(detail, (char) => onOpen(char, chars));
  };

  const pick = (index) => {
    const shown = windowed(days);
    const first = shown.findIndex(Boolean);
    const day = shown[Math.min(Math.max(index, first), shown.length - 1)];
    const next = day === days[days.length - 1] ? null : day.date;
    if (next === picked) return;
    picked = next;
    drawPlot();
  };

  const pickAt = (event) => {
    const plot = root.querySelector('.history-plot');
    const x = event.clientX - plot.getBoundingClientRect().left - MARGIN.left;
    const { length } = windowed(days);
    pick(Math.floor((x / (plot.clientWidth - MARGIN.left - MARGIN.right)) * length));
  };

  const onKey = (event) => {
    const shown = windowed(days);
    const index = pickedIndex(shown);
    const target = {
      ArrowLeft: index - 1, ArrowDown: index - 1, ArrowRight: index + 1, ArrowUp: index + 1,
      PageUp: index + 7, PageDown: index - 7, Home: 0, End: shown.length - 1,
    }[event.key];
    if (target === undefined) return;
    event.preventDefault();
    pick(target);
  };

  const rebuild = () => {
    days = buildDays(getStatusHistory(), today(), inSection);
    drawPlot();
  };

  const render = (mount, loadedDataset, openDetail) => {
    root = mount;
    dataset = loadedDataset;
    onOpen = openDetail;
    days = buildDays(getStatusHistory(), today(), inSection);
    if (days.length === 0) {
      root.innerHTML = '<article class="progress-summary"><h3>Your kanji over time</h3><p class="stat-line">Turn on Studying for a kanji and its progress will be charted here, day by day.</p></article>';
      return;
    }
    root.innerHTML = `<article class="progress-summary">
      <h3>Your kanji over time</h3>
      <div class="history-filters">
        <div class="history-ranges" role="group" aria-label="Time range">${RANGES.map(([value, label]) =>
          `<button type="button" data-range="${value}" aria-pressed="${value === range}">${label}</button>`).join('')}</div>
        <select class="history-section" aria-label="Kanji shown">
          <option value="all">All kanji</option><option value="rtk">RTK</option>
          ${[5, 4, 3, 2, 1].map((level) => `<option value="${level}">JLPT N${level}</option>`).join('')}
        </select>
      </div>
      <p class="history-day" aria-live="off"></p>
      <div class="history-legend" role="group" aria-label="Statuses shown">${[...STACK].reverse().map((status) =>
        `<button type="button" data-status="${status}"><span class="history-swatch history-swatch-${status}"></span>${STATUS_LABELS[status]} <strong></strong> <span class="history-delta"></span></button>`).join('')}</div>
      <div class="history-plot" role="slider" tabindex="0" aria-label="Day shown"></div>
      <div class="history-detail"></div>
    </article>`;

    const select = root.querySelector('.history-section');
    select.value = section;
    select.addEventListener('change', () => {
      section = select.value;
      rebuild();
    });
    root.querySelectorAll('[data-range]').forEach((button) => button.addEventListener('click', () => {
      range = button.dataset.range;
      root.querySelectorAll('[data-range]').forEach((other) => other.setAttribute('aria-pressed', String(other === button)));
      drawPlot();
    }));
    root.querySelectorAll('[data-status]').forEach((button) => button.addEventListener('click', () => {
      const status = Number(button.dataset.status);
      if (!hidden.delete(status)) hidden.add(status);
      drawPlot();
    }));
    const plot = root.querySelector('.history-plot');
    plot.addEventListener('pointerdown', pickAt);
    plot.addEventListener('pointermove', pickAt);
    plot.addEventListener('keydown', onKey);
    drawPlot();
  };

  // The plot is drawn at its real pixel width, so text keeps its size.
  window.addEventListener?.('resize', () => {
    if (root?.querySelector('.history-plot')?.clientWidth) drawPlot();
  });

  return { STATUS_LABELS, buildDays, render };
})();
