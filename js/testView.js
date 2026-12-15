// Practice Test drills, in uniform shuffled cycles, the studying kanji that SRS
// will not bring back for a long time: Meaning on one of the last two steps.
// Practice never grades an SRS track.
// Plain script (no ES modules), exposed as window.TestView — see state.js for why.

window.TestView = (() => {
  const { isExcludedFromTests, isStudying, getSrs, getSrsSteps, getStudyingChars, getTestDirection } = window.State;
  const { isLongInterval } = window.Srs;
  const { icons } = window.Ui;
  const { render: renderFlashcard, shuffle, setBottomTabsHidden } = window.Flashcard;

  const container = document.getElementById('test-view');
  let dataset = null;
  let onShowKanjiTab = () => {};

  let currentChar = null;
  let flipped = false;
  let correctCount = 0;
  let incorrectCount = 0;
  let finished = false;

  // Uniform coverage: each eligible character appears once per shuffled cycle.
  // Practice reads SRS levels for eligibility only and never grades them.
  let bag = [];
  let bagIndex = 0;
  // The last few characters dealt, oldest first, so a new cycle doesn't open
  // with what the previous one just ended on.
  const RECENT_GAP = 5;
  let recent = [];
  // Cards ask for the meaning, so the Meaning track is the one that counts,
  // unless only Writing is reviewed and Meaning can never advance.
  const eligibilityTrack = () => (getTestDirection() === 'writing' ? 'writing' : 'meaning');
  const isEligible = (char) => {
    const srs = getSrs(char);
    return dataset.isTestEligible(char) && isStudying(char) && !isExcludedFromTests(char)
      && Boolean(srs) && isLongInterval(srs[eligibilityTrack()].level, getSrsSteps().length);
  };
  const eligibleChars = () => dataset.kanji.map((k) => k.char).filter(isEligible);
  // The eligible characters the current cycle already accounts for.
  let pool = new Set();
  const buildBag = () => {
    const shuffled = shuffle(eligibleChars());
    // Capped at half the pool so there are always enough other characters.
    const gap = Math.min(RECENT_GAP, Math.floor(shuffled.length / 2));
    if (gap === 0) return shuffled;
    const justSeen = new Set(recent.slice(-gap));
    const head = shuffled.filter((char) => !justSeen.has(char)).slice(0, gap);
    return [...head, ...shuffled.filter((char) => !head.includes(char))];
  };

  const dealNext = () => {
    if (bagIndex >= bag.length) {
      bag = buildBag();
      bagIndex = 0;
    }
    if (bag.length === 0) return null;
    if (!isEligible(bag[bagIndex])) {
      bag.splice(bagIndex, 1);
      return dealNext();
    }
    const char = bag[bagIndex++];
    recent = [...recent, char].slice(-RECENT_GAP);
    return char;
  };

  const startSession = () => {
    bag = [];
    bagIndex = 0;
    pool = new Set(eligibleChars());
    correctCount = 0;
    incorrectCount = 0;
    finished = false;
    flipped = false;
    currentChar = dealNext();
    render();
  };

  const answer = (isCorrect) => {
    if (isCorrect) correctCount += 1;
    else incorrectCount += 1;
    flipped = false;
    currentChar = dealNext();
    render();
  };

  const finishSession = () => {
    finished = true;
    render();
  };

  const renderEmptyState = () => {
    setBottomTabsHidden(container, false);
    const days = getSrsSteps().slice(-2).join(' or ');
    const hint = getStudyingChars().some((char) => dataset.isTestEligible(char))
      ? `Practice Test is for kanji you won't see in SRS Review for a while. They join once their ${eligibilityTrack() === 'writing' ? 'Writing' : 'Meaning'} reaches a ${days} day interval.`
      : 'Choose some kanji and turn on Studying to begin.';
    container.innerHTML = `
      <div class="session-empty">
        <h2>No kanji to practice yet</h2>
        <p class="stat-line">${hint}</p>
        <button type="button" class="primary-btn" id="test-browse-btn">Browse kanji</button>
      </div>
    `;
    container.querySelector('#test-browse-btn').addEventListener('click', onShowKanjiTab);
  };

  const renderReport = () => {
    setBottomTabsHidden(container, false);
    const total = correctCount + incorrectCount;
    container.innerHTML = `
      <div class="session-report">
        <h2>Test Report</h2>
        <p class="stat-line">Total tested: ${total}</p>
        <p class="stat-line">Correct: ${correctCount}</p>
        <p class="stat-line">Incorrect: ${incorrectCount}</p>
        <button id="test-restart-btn" class="primary-btn">Start New Test</button>
      </div>
    `;
    container.querySelector('#test-restart-btn').addEventListener('click', startSession);
  };

  const renderCard = () => {
    setBottomTabsHidden(container, true);
    const total = correctCount + incorrectCount;
    const accuracyPct = total === 0 ? 0 : Math.round((correctCount / total) * 100);

    container.innerHTML = `
      <div class="session-topbar">
        <button id="test-finish-btn" class="icon-btn ghost-icon-btn" title="Finish test" aria-label="Finish test">
          ${icons.close}
        </button>
        <span class="stat-line">${correctCount} correct &middot; ${incorrectCount} incorrect</span>
      </div>
      <div class="session-progress"><div class="session-progress-fill" style="width:${accuracyPct}%"></div></div>

      <div class="session-body">
        <div id="test-card-mount"></div>
      </div>
    `;

    // Practice always asks kanji -> meaning; the writing direction is SRS-only.
    renderFlashcard(container.querySelector('#test-card-mount'), {
      char: currentChar,
      direction: 'meaning',
      revealed: flipped,
      dataset,
      onReveal: () => {
        flipped = true;
        render();
      },
      onAnswer: answer,
    });

    container.querySelector('#test-finish-btn').addEventListener('click', finishSession);
  };

  const render = () => {
    if (finished) return renderReport();
    if (!currentChar) return renderEmptyState();
    renderCard();
  };

  const renderTestView = (loadedDataset, showKanjiTab) => {
    onShowKanjiTab = showKanjiTab;
    dataset = loadedDataset;
    startSession();
  };

  // An eligibility change keeps the cycle going: dropped characters leave the
  // rest of the bag and new ones join it at random places, so what was already
  // seen doesn't come round early. An empty session picks up kanji that have
  // just been included or enabled elsewhere.
  const refreshTestIfEmpty = () => {
    const eligible = eligibleChars();
    const added = eligible.filter((char) => !pool.has(char));
    if (added.length || eligible.length !== pool.size) {
      pool = new Set(eligible);
      const remaining = bag.slice(bagIndex).filter((char) => pool.has(char) && !added.includes(char));
      for (const char of added) {
        if (char !== currentChar) remaining.splice(Math.floor(Math.random() * (remaining.length + 1)), 0, char);
      }
      bag = remaining;
      bagIndex = 0;
    }
    if (!finished && currentChar && !isEligible(currentChar)) {
      currentChar = dealNext();
      flipped = false;
      render();
    }
    if (!finished && !currentChar) startSession();
  };

  // Called whenever Test becomes the visible view (the ☰ menu item). Starts a
  // session if there isn't one, otherwise re-renders the current one untouched
  // — the re-render is what re-applies setBottomTabsHidden() for Test, which
  // would otherwise keep whatever state the *previous* view left it in.
  const showTestView = () => {
    if (!currentChar && !finished) startSession();
    else render();
  };

  return { renderTestView, refreshTestIfEmpty, showTestView };
})();
