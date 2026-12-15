// In-memory progress store (studying flags, SRS tracks, descriptions, settings),
// backed by localStorage, with change notifications so views can re-render.
// File sync (fileSync.js) hooks into onChange to write through. State only —
// the shared markup that renders it lives in ui.js, the scheduling math in srs.js.
//
// Plain script (no ES modules): module scripts are blocked by CORS on file://,
// which is how this app is meant to be opened. Exposed as window.State.

window.State = (() => {
  const { today, newTrack, grade, isDue, bandForLevel, isValidSteps, DEFAULT_STEPS } = window.Srs;

  const STORAGE_KEY = 'kanji-radicals:progress';
  const LEGACY_BACKUP_KEY = 'kanji-radicals:progress-v1-backup';
  const VERSION = 2;
  const DEFAULT_THEME_COLOR = '#2f78cf';
  const cleanThemeColor = (color) => typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color) ? color.toLowerCase() : DEFAULT_THEME_COLOR;
  const DEFAULT_DUAL_COLORS = { page: '#bd5560', tiles: '#2f78cf' };
  const cleanDualColors = (value) => Object.fromEntries(Object.entries(DEFAULT_DUAL_COLORS).map(([part, fallback]) => {
    const color = value?.[part];
    return [part, typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color) ? color.toLowerCase() : fallback];
  }));
  const TRACKS = ['meaning', 'writing'];
  // Which tracks SRS Review asks. A track that is switched off keeps its level
  // and due date, ready for when it is switched back on.
  const cleanTestDirection = (value) => (TRACKS.includes(value) ? value : 'both');
  const DESCRIPTION_MAX_WORDS = 30;
  const KEYWORD_MAX_LENGTH = 40;
  const RTK_MIN = 1;
  const RTK_MAX = 9999;

  // Legacy conversion needs to know which characters are kanji (only kanji get
  // SRS tracks). data/kanji.js is loaded before this script, so reading
  // window.KANJI_DATA here is simpler than threading a predicate through an
  // init call from app.js.
  const kanjiChars = new Set((window.KANJI_DATA || []).map((k) => k.char));

  // Legacy rank (1/2/3) -> SRS level the migrated tracks start at.
  const LEGACY_LEVELS = { 1: 0, 2: 2, 3: 4 };
  const cleanPreset = (value) => ['single', 'dual', 'spring', 'summer', 'autumn', 'winter', 'halloween', 'christmas'].includes(value) ? value : 'single';
  const cleanGoal = (value) => Number.isInteger(value) && value >= 0 && value <= 999 ? value : 5;
  const cleanActivity = (value) => Object.fromEntries(Object.entries(isPlainObject(value) ? value : {})
    .filter(([date]) => isDateString(date)).map(([date, chars]) => [date, [...new Set((Array.isArray(chars) ? chars : [])
      .filter((char) => kanjiChars.has(char) && char !== '丨' && char !== '｜'))]]));

  const isTrackedKanji = (char) => kanjiChars.has(char) && char !== '丨' && char !== '｜';

  // Status history is a change log: { date: { char: status } }, holding only the
  // kanji whose status that day ended up different. Files store each day compactly
  // as { status: 'chars' }, e.g. { '2026-01-31': { 1: '一二', 2: '三' } }.
  const cleanHistory = (value) => {
    const history = {};
    for (const [date, groups] of Object.entries(isPlainObject(value) ? value : {})) {
      if (!isDateString(date) || !isPlainObject(groups)) continue;
      const changes = {};
      for (const status of [0, 1, 2, 3]) {
        if (typeof groups[status] !== 'string') continue;
        for (const char of groups[status]) if (isTrackedKanji(char)) changes[char] = status;
      }
      if (Object.keys(changes).length) history[date] = changes;
    }
    return history;
  };

  const packHistory = (history) => Object.fromEntries(Object.entries(history).map(([date, changes]) => {
    const groups = {};
    for (const [char, status] of Object.entries(changes)) groups[status] = (groups[status] || '') + char;
    return [date, groups];
  }));

  const emptyBundle = () => ({
    version: VERSION,
    chars: {},
    uiSettings: { leftHanded: false, themeColor: DEFAULT_THEME_COLOR, themePreset: 'single', dualColors: { ...DEFAULT_DUAL_COLORS }, dailyGoal: 5, testDirection: 'both' },
    dailyActivity: {},
    statusHistory: {},
    srsSettings: { steps: [...DEFAULT_STEPS] },
  });

  const isPlainObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

  const countWords = (text) => text.split(/\s+/).filter(Boolean).length;

  // One line, trimmed, capped at the word limit — whatever was stored.
  const cleanDescription = (value) => {
    if (typeof value !== 'string') return '';
    return value.split(/\s+/).filter(Boolean).slice(0, DESCRIPTION_MAX_WORDS).join(' ');
  };

  const isDateString = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);

  const cleanTrack = (track, todayStr) => {
    if (!isPlainObject(track)) return newTrack(todayStr);
    return {
      level: Number.isInteger(track.level) && track.level >= 0 ? track.level : 0,
      nextSrsReviewDate: isDateString(track.nextSrsReviewDate) ? track.nextSrsReviewDate
        : isDateString(track.due) ? track.due : todayStr,
    };
  };

  const cleanSrs = (srs, todayStr) =>
    isPlainObject(srs)
      ? { meaning: cleanTrack(srs.meaning, todayStr), writing: cleanTrack(srs.writing, todayStr) }
      : null;

  // Same rules as the editor (Srs.isValidSteps); anything else falls back to the default ladder.
  const cleanSteps = (steps) => (isValidSteps(steps) ? [...steps] : [...DEFAULT_STEPS]);

  // One line, trimmed, capped at the length limit.
  const cleanKeyword = (value) =>
    typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, KEYWORD_MAX_LENGTH).trim() : '';

  const isValidRtk = (value) => Number.isInteger(value) && value >= RTK_MIN && value <= RTK_MAX;

  const cleanRtk = (value) => (isValidRtk(value) ? value : null);

  const cleanV2 = (parsed) => {
    const todayStr = today();
    const chars = {};
    for (const [char, record] of Object.entries(isPlainObject(parsed.chars) ? parsed.chars : {})) {
      if (!isPlainObject(record)) continue;
      chars[char] = {
        studying: record.studying === true,
        studiedBefore: record.studiedBefore === true || record.studying === true || Boolean(record.srs) || Boolean(record.activatedOn),
        excludedFromTests: record.excludedFromTests === true,
        activatedOn: isDateString(record.activatedOn) ? record.activatedOn : null,
        srs: cleanSrs(record.srs, todayStr),
        description: cleanDescription(record.description),
        keyword: cleanKeyword(record.keyword),
        rtk: cleanRtk(record.rtk),
      };
    }
    return {
      version: VERSION,
      chars,
      uiSettings: { leftHanded: parsed.uiSettings?.leftHanded === true, themeColor: cleanThemeColor(parsed.uiSettings?.themeColor), themePreset: cleanPreset(parsed.uiSettings?.themePreset), dualColors: cleanDualColors(parsed.uiSettings?.dualColors), dailyGoal: cleanGoal(parsed.uiSettings?.dailyGoal), testDirection: cleanTestDirection(parsed.uiSettings?.testDirection) },
      dailyActivity: cleanActivity(parsed.dailyActivity),
      statusHistory: cleanHistory(parsed.statusHistory),
      srsSettings: { steps: cleanSteps(parsed.srsSettings?.steps) },
    };
  };

  const isV2 = (parsed) => isPlainObject(parsed) && parsed.version === VERSION;

  // Old shapes: a flat char->rank map, or `{ ranks, testSettings }`. Rank 0 is
  // dropped; 1/2/3 become studying with both tracks at level 0/2/4, due today
  // (kanji only). Anything unparseable converts to an empty bundle.
  const convertLegacyBundle = (parsed) => {
    if (isV2(parsed)) return { bundle: cleanV2(parsed), legacy: false, summary: { kanji: 0, radicals: 0 } };

    const bundle = emptyBundle();
    const summary = { kanji: 0, radicals: 0 };
    if (!isPlainObject(parsed)) return { bundle, legacy: true, summary };

    const todayStr = today();
    const ranks = isPlainObject(parsed.ranks) ? parsed.ranks : parsed;
    for (const [char, rank] of Object.entries(ranks)) {
      if (!Object.hasOwn(LEGACY_LEVELS, rank)) continue;
      const isKanji = kanjiChars.has(char);
      const level = LEGACY_LEVELS[rank];
      bundle.chars[char] = {
        studying: true,
        activatedOn: null,
        srs: isKanji ? { meaning: newTrack(todayStr, level), writing: newTrack(todayStr, level) } : null,
        description: '',
        keyword: '',
        rtk: null,
      };
      if (isKanji) summary.kanji += 1;
      else summary.radicals += 1;
    }

    return { bundle, legacy: true, summary };
  };

  // Normalizes anything (current, legacy, garbage) into a v2 bundle; never throws.
  const normalizeStoredData = (parsed) => convertLegacyBundle(parsed).bundle;

  // Reads localStorage once at startup. A legacy blob is backed up (once) under
  // its own key before the converted bundle overwrites it.
  const readLocalStorage = () => {
    let raw = null;
    let parsed = null;
    try {
      raw = localStorage.getItem(STORAGE_KEY);
      parsed = raw ? JSON.parse(raw) : null;
    } catch {
      return { bundle: emptyBundle(), migrated: false };
    }
    const migrated = isPlainObject(parsed) && !isV2(parsed) && Object.keys(parsed).length > 0;
    if (migrated) {
      try {
        if (localStorage.getItem(LEGACY_BACKUP_KEY) === null) localStorage.setItem(LEGACY_BACKUP_KEY, raw);
      } catch {
        // Backup is best effort; conversion still proceeds.
      }
    }
    return { bundle: normalizeStoredData(parsed), migrated };
  };

  const initial = readLocalStorage();
  let { chars, srsSettings, uiSettings, dailyActivity, statusHistory } = initial.bundle;
  const listeners = new Set();

  const persistLocal = () =>
    localStorage.setItem(STORAGE_KEY, JSON.stringify(getProgressBundle()));

  const notify = () => {
    for (const listener of listeners) listener(chars);
  };

  // Where a kanji really stands: 0 = not studying, else the band of the lowest
  // of its active tracks. Unlike getChipBand, excluding it from tests changes nothing.
  const getStatus = (char) => {
    if (!isStudying(char)) return 0;
    const srs = chars[char].srs;
    return srs ? bandForLevel(Math.min(...getActiveTracks().map((track) => srs[track].level)), srsSettings.steps.length) : 1;
  };

  const historyDates = () => Object.keys(statusHistory).sort();

  // The latest logged status of every kanji, replayed from the log.
  let logged = {};
  const replayHistory = () => {
    logged = Object.assign({}, ...historyDates().map((date) => statusHistory[date]));
  };

  // Logs today's status of any given kanji that differs from its latest entry;
  // returns whether anything was added. Never writes before the newest entry, so
  // a clock or time zone moving back can't reorder the log.
  const logStatuses = (candidates) => {
    const changes = {};
    for (const char of candidates) {
      if (isTrackedKanji(char) && getStatus(char) !== (logged[char] ?? 0)) changes[char] = getStatus(char);
    }
    if (Object.keys(changes).length === 0) return false;
    const date = [today(), ...historyDates().slice(-1)].sort().pop();
    statusHistory = { ...statusHistory, [date]: { ...statusHistory[date], ...changes } };
    Object.assign(logged, changes);
    return true;
  };

  // For changes that can touch everything: startup, a loaded file, a new ladder.
  const logAllStatuses = () => logStatuses(new Set([...Object.keys(chars), ...Object.keys(logged)]));

  // [date, { char: status }] pairs, oldest first. The first one is the starting point.
  const getStatusHistory = () => historyDates().map((date) => [date, { ...statusHistory[date] }]);

  // Writes one char's record (merged over any existing one) and publishes.
  const updateChar = (char, changes) => {
    const existing = chars[char] || {
      studying: false,
      activatedOn: null,
      srs: null,
      description: '',
      keyword: '',
      rtk: null,
    };
    chars = { ...chars, [char]: { ...existing, ...changes } };
    logStatuses([char]);
    persistLocal();
    notify();
  };

  const isStudying = (char) => chars[char]?.studying === true;

  // Turning on preserves activation metadata and records first-time daily activity;
  // for a kanji that has none yet, it creates both SRS tracks. Turning off keeps
  // the SRS data and description so re-enabling resumes where it left off.
  const setStudying = (char, on, { isKanji = false } = {}) => {
    if (!on) return updateChar(char, { studying: false });
    const todayStr = today();
    const srs = chars[char]?.srs || (isKanji ? { meaning: newTrack(todayStr), writing: newTrack(todayStr) } : null);
    const prior = chars[char];
    if (isKanji && kanjiChars.has(char) && char !== '丨' && char !== '｜' && !prior?.studiedBefore && !prior?.srs && !prior?.activatedOn) {
      dailyActivity = { ...dailyActivity, [todayStr]: [...new Set([...(dailyActivity[todayStr] || []), char])] };
    }
    updateChar(char, { studying: true, studiedBefore: true, activatedOn: todayStr, srs });
  };

  const isExcludedFromTests = (char) => chars[char]?.excludedFromTests === true;

  const setExcludedFromTests = (char, excluded) => updateChar(char, { excludedFromTests: excluded === true });

  const getExcludedChars = () => Object.keys(chars).filter(isExcludedFromTests);

  const getStudyingChars = () => Object.keys(chars).filter(isStudying);

  const getTestDirection = () => uiSettings.testDirection;
  const setTestDirection = (value) => {
    uiSettings = { ...uiSettings, testDirection: cleanTestDirection(value) };
    logAllStatuses();
    persistLocal();
    notify();
  };
  const getActiveTracks = () => (uiSettings.testDirection === 'both' ? [...TRACKS] : [uiSettings.testDirection]);

  const getSrs = (char) => chars[char]?.srs || null;

  const getSrsSteps = () => [...srsSettings.steps];

  // Validates again here — never trust the caller. Invalid input is rejected
  // (returns false), not thrown. Stored `nextSrsReviewDate` dates are untouched: the new
  // ladder only applies from the next grading.
  const setSrsSteps = (steps) => {
    if (!isValidSteps(steps)) return false;
    srsSettings = { steps: [...steps] };
    logAllStatuses();
    persistLocal();
    notify();
    return true;
  };

  const gradeTrack = (char, trackName, correct) => {
    const srs = getSrs(char);
    if (isExcludedFromTests(char) || !srs || !srs[trackName]) return;
    const graded = grade(srs[trackName], correct, srsSettings.steps, today());
    updateChar(char, { srs: { ...srs, [trackName]: graded } });
  };

  const getDescription = (char) => chars[char]?.description || '';

  const setDescription = (char, text) => updateChar(char, { description: cleanDescription(text) });

  const getKeyword = (char) => chars[char]?.keyword || '';

  const setKeyword = (char, text) => updateChar(char, { keyword: cleanKeyword(text) });

  // The user's RTK number for this char, or null to use the KANJIDIC2 default.
  const getRtkOverride = (char) => chars[char]?.rtk ?? null;

  // Anything that isn't an integer in 1..9999 clears the override.
  const setRtkOverride = (char, number) => updateChar(char, { rtk: cleanRtk(number) });

  const getActivatedTodayCount = () => {
    const todayStr = today();
    return Object.values(chars).filter((c) => c.studying && c.activatedOn === todayStr).length;
  };

  // Every (char, track name) of a studying kanji whose active track is due today.
  const getDueCards = () => {
    const todayStr = today();
    const cards = [];
    for (const char of getStudyingChars()) {
      // Ignore component-only characters, even if imported progress has SRS tracks.
      if (isExcludedFromTests(char) || !kanjiChars.has(char) || char === '丨' || char === '｜') continue;
      const srs = chars[char].srs;
      if (!srs) continue;
      for (const track of getActiveTracks()) {
        if (isDue(srs[track], todayStr)) cards.push({ char, track });
      }
    }
    return cards;
  };

  // 0 = not studying, else 1..3. A kanji shows the lowest level among its
  // active tracks; a studying char with no SRS (a plain radical) is always the top band.
  const getChipBand = (char) => {
    if (isExcludedFromTests(char)) return 3;
    if (!isStudying(char)) return 0;
    const srs = chars[char].srs;
    return srs
      ? bandForLevel(Math.min(...getActiveTracks().map((track) => srs[track].level)), srsSettings.steps.length)
      : 3;
  };

  const getDailyGoal = () => uiSettings.dailyGoal;
  const getDailyCount = () => (dailyActivity[today()] || []).length;
  const setDailyGoal = (value) => {
    uiSettings = { ...uiSettings, dailyGoal: cleanGoal(value) };
    persistLocal();
    notify();
  };
  const getThemePreset = () => uiSettings.themePreset;
  const setThemePreset = (value) => {
    uiSettings = { ...uiSettings, themePreset: cleanPreset(value) };
    persistLocal();
    notify();
  };

  const getDualColors = () => ({ ...uiSettings.dualColors });
  // `part` is 'page' or 'tiles'. Picking a color also selects the dual theme.
  const setDualColor = (part, color) => {
    uiSettings = { ...uiSettings, dualColors: cleanDualColors({ ...uiSettings.dualColors, [part]: color }), themePreset: 'dual' };
    persistLocal();
    notify();
  };

  const getThemeColor = () => uiSettings.themeColor;

  const setThemeColor = (color) => {
    const next = cleanThemeColor(color);
    if (next === uiSettings.themeColor && uiSettings.themePreset === 'single') return;
    uiSettings = { ...uiSettings, themeColor: next, themePreset: 'single' };
    persistLocal();
    notify();
  };

  const isLeftHanded = () => uiSettings.leftHanded;

  const setLeftHanded = (enabled) => {
    uiSettings = { ...uiSettings, leftHanded: enabled === true };
    persistLocal();
    notify();
  };

  // The full persisted shape, for file export/sync — see fileSync.js.
  const getProgressBundle = () => ({
    version: VERSION,
    chars: Object.fromEntries(Object.entries(chars).map(([char, record]) => {
      const saved = { ...record };
      for (const key of ['description', 'keyword', 'rtk', 'excludedFromTests']) {
        if (!saved[key]) delete saved[key];
      }
      return [char, saved];
    })),
    srsSettings,
    uiSettings,
    dailyActivity,
    statusHistory: packHistory(statusHistory),
  });

  // Replaces everything from a loaded/imported file; a legacy file is converted
  // on the way in by the normalizer.
  const replaceProgressBundle = (parsed) => {
    ({ chars, srsSettings, uiSettings, dailyActivity, statusHistory } = normalizeStoredData(parsed));
    replayHistory();
    logAllStatuses();
    persistLocal();
    notify();
  };

  const onChange = (listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };

  replayHistory();
  if (logAllStatuses() || initial.migrated) persistLocal();

  return {
    DESCRIPTION_MAX_WORDS,
    countWords,
    isStudying,
    setStudying,
    isExcludedFromTests,
    setExcludedFromTests,
    getExcludedChars,
    getStudyingChars,
    getTestDirection,
    setTestDirection,
    getActiveTracks,
    getSrs,
    getSrsSteps,
    setSrsSteps,
    gradeTrack,
    getDescription,
    setDescription,
    KEYWORD_MAX_LENGTH,
    isValidRtk,
    getKeyword,
    setKeyword,
    getRtkOverride,
    setRtkOverride,
    getActivatedTodayCount,
    getDueCards,
    getChipBand,
    getStatus,
    getStatusHistory,
    DEFAULT_THEME_COLOR,
    getDailyGoal,
    setDailyGoal,
    getDailyCount,
    getThemePreset,
    setThemePreset,
    getThemeColor,
    setThemeColor,
    getDualColors,
    setDualColor,
    isLeftHanded,
    setLeftHanded,
    getProgressBundle,
    replaceProgressBundle,
    convertLegacyBundle,
    onChange,
  };
})();
