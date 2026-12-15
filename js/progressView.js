// Derived statistics only: catalog membership is independent of personal RTK numbering.
window.ProgressView = (() => {
  const { isStudying, getSrs, getSrsSteps, getStatus, getDailyCount, getDailyGoal, onChange } = window.State;
  const { bandForLevel, today } = window.Srs;
  const { chipHtml, bindChips } = window.Ui;
  const { STATUS_LABELS } = window.ProgressChart;
  const root = document.getElementById('progress-view');
  let dataset;
  let renderedDay = null;
  // JLPT lists the user folded away; kept across re-renders.
  const folded = new Set();

  // RTK number first (the user's own when set), like the Kanji tab.
  const byRtk = (a, b) =>
    (dataset.getRtkNumber(a) ?? Infinity) - (dataset.getRtkNumber(b) ?? Infinity) || a.codePointAt(0) - b.codePointAt(0);

  const tile = (char) => {
    const rtk = dataset.getRtkNumber(char);
    const status = getStatus(char);
    return chipHtml(char, { band: status, title: `${rtk ? `#${rtk} · ` : ''}${STATUS_LABELS[status]}` });
  };

  // Every kanji of a section with its status; the counts double as the color key.
  const listHtml = (level, chars) => {
    const counts = [0, 0, 0, 0];
    for (const char of chars) counts[getStatus(char)] += 1;
    return `<details class="progress-kanji" data-level="${level}"${folded.has(level) ? '' : ' open'}>
      <summary>${STATUS_LABELS.map((label, status) =>
        `<span class="progress-key"><span class="progress-key-tile band-${status}"></span>${counts[status]} ${label.toLowerCase()}</span>`).join('')}</summary>
      <div class="chip-grid compact">${chars.map(tile).join('')}</div></details>`;
  };

  const row = (label, chars, list = '') => {
    const studying = chars.filter(isStudying);
    const levels = getSrsSteps().length;
    const mature = (char, track) => {
      const srs = getSrs(char);
      return srs && bandForLevel(srs[track].level, levels) === 3;
    };
    const meaning = studying.filter((char) => mature(char, 'meaning')).length;
    const writing = studying.filter((char) => mature(char, 'writing')).length;
    const both = studying.filter((char) => mature(char, 'meaning') && mature(char, 'writing')).length;
    return `<article class="progress-summary"><h3>${label}</h3>
      <p>${studying.length} / ${chars.length} studying · ${chars.length ? Math.round(studying.length / chars.length * 100) : 0}%</p>
      <progress value="${studying.length}" max="${chars.length || 1}" aria-label="${label} studying coverage"></progress>
      <p class="stat-line">Mature: ${both} both tracks · ${meaning} meaning · ${writing} writing</p>${list}</article>`;
  };

  // Thousands of tiles, so it only renders while on screen; opening the view refreshes it.
  const refresh = () => {
    if (!dataset || root.classList.contains('hidden')) return;
    renderedDay = today();
    const openDetail = window.DetailPanel?.openDetail;
    const chars = dataset.kanji.map((k) => k.char).filter(dataset.isTestEligible);
    const sections = [5, 4, 3, 2, 1].map((level) =>
      [level, chars.filter((char) => dataset.getJlptLevel(char) === level).sort(byRtk)]);
    const goal = getDailyGoal();
    root.innerHTML = `<div class="progress-page"><h2>Progress</h2>
      <article class="progress-summary"><h3>Today's goal</h3><p>${getDailyCount()}${goal ? ` / ${goal}` : ''} new kanji studied${goal ? '' : ' · goal off'}</p>
      ${goal ? `<progress value="${Math.min(getDailyCount(), goal)}" max="${goal}" aria-label="Daily goal"></progress>` : ''}
      <p class="stat-line">Only first-time studying activations count. Existing progress starts with no daily history.</p></article>
      <div id="progress-history"></div>
      ${row('RTK · Volume 1, sixth edition', chars.filter((char) => dataset.getRtk(char)))}
      <h2>JLPT</h2>${sections.map(([level, list]) => row(`JLPT N${level}`, list, listHtml(level, list))).join('')}
      <p class="stat-line">Each JLPT row uses its own bundled list, in RTK order. A kanji's status follows the lower of its Meaning and Writing levels, or the one you review if you test a single direction. Mature means the final SRS band; both tracks must reach it for the combined count. Excluded kanji retain their study progress.</p>
      </div>`;
    window.ProgressChart.render(root.querySelector('#progress-history'), dataset, openDetail);
    root.querySelectorAll('.progress-kanji').forEach((details) => {
      const level = Number(details.dataset.level);
      details.addEventListener('toggle', () => (details.open ? folded.delete(level) : folded.add(level)));
      bindChips(details, (char) => openDetail(char, sections.find(([name]) => name === level)[1]));
    });
  };

  const refreshOnNewDay = () => {
    if (renderedDay !== today()) refresh();
  };

  onChange(refresh);
  return { init: (loadedDataset) => { dataset = loadedDataset; refresh(); }, refresh, refreshOnNewDay };
})();
