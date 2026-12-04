'use strict';

const STORAGE_KEY = 'flashcards.v1';
const META_KEY = 'flashcards.meta';
const app = document.getElementById('app');

let data = loadData();
let meta = loadMeta();
let test = null;
let ctx = {};
let focusAfterRender = null;

/* ---------- Storage ---------- */

function loadData() {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (raw) {
    try {
      return normalize(JSON.parse(raw));
    } catch (err) {
      // Keep the unreadable copy so the next save can't overwrite the only one.
      localStorage.setItem(`${STORAGE_KEY}.unreadable-${Date.now()}`, raw);
      alert('Your saved flash cards could not be read. A copy was kept in browser storage; use Import to restore from a backup file.');
    }
  }
  return { courses: [], sessions: [] };
}

function loadMeta() {
  try {
    const m = JSON.parse(localStorage.getItem(META_KEY));
    if (m) return m;
  } catch {}
  return { lastBackup: null, changedSinceBackup: data.courses.length > 0 };
}

function saveMeta() {
  localStorage.setItem(META_KEY, JSON.stringify(meta));
  updateBackupButton();
}

function updateBackupButton() {
  const btn = document.getElementById('export-btn');
  btn.classList.toggle('attention', meta.changedSinceBackup);
  btn.textContent = meta.changedSinceBackup ? 'Back up' : 'Export';
  btn.title = (meta.lastBackup ? `Last backup: ${fmtDate(meta.lastBackup)}. ` : 'Never backed up. ')
    + 'Downloads a backup file of all courses, cards and scores.';
}

function requestPersistentStorage() {
  navigator.storage?.persist?.().catch(() => {});
}

function normalize(d) {
  if (!d || !Array.isArray(d.courses)) throw new Error('Not a flash card backup file');
  return {
    courses: d.courses.map(c => ({
      id: String(c.id),
      name: String(c.name ?? 'Untitled course'),
      decks: (c.decks || []).map(dk => ({
        id: String(dk.id),
        name: String(dk.name ?? 'Untitled deck'),
        cards: (dk.cards || []).map(card => ({ id: String(card.id), q: String(card.q ?? ''), a: String(card.a ?? '') })),
      })),
    })),
    sessions: Array.isArray(d.sessions) ? d.sessions : [],
  };
}

function saveData() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch (err) {
    alert(`Your last change could not be saved: ${err.message}`);
    return;
  }
  meta.changedSinceBackup = true;
  saveMeta();
}

/* ---------- Helpers ---------- */

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const pct = (correct, total) => (total ? Math.round((correct / total) * 100) : 0);
const fmtDate = iso => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const scoreClass = p => (p >= 80 ? 'good' : p >= 60 ? 'ok' : 'bad');

const findCourse = id => data.courses.find(c => c.id === id);
const cardCount = course => course.decks.reduce((n, d) => n + d.cards.length, 0);
const courseSessions = courseId => data.sessions.filter(s => s.courseId === courseId);

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function deckStats(courseId) {
  const stats = {};
  for (const s of courseSessions(courseId)) {
    for (const r of s.results) {
      const st = (stats[r.deckId] ??= { attempts: 0, correct: 0 });
      st.attempts++;
      if (r.correct) st.correct++;
    }
  }
  return stats;
}

function cardStats(courseId) {
  const stats = {};
  for (const s of courseSessions(courseId)) {
    for (const r of s.results) {
      const st = (stats[r.cardId] ??= { attempts: 0, correct: 0 });
      st.attempts++;
      if (r.correct) st.correct++;
    }
  }
  return stats;
}

function crumbs(items) {
  return `<nav class="crumbs">${items
    .map(([label, href]) => (href ? `<a href="${href}">${esc(label)}</a>` : `<span>${esc(label)}</span>`))
    .join('<span class="sep">/</span>')}</nav>`;
}

const empty = (title, text) => `<div class="empty"><h3>${title}</h3><p class="muted">${text}</p></div>`;

function go(path) {
  const target = '#/' + path;
  if (location.hash === target) route();
  else location.hash = target;
}

/* ---------- Dialog ---------- */

const dialog = document.getElementById('dialog');
document.getElementById('dialog-cancel').addEventListener('click', () => dialog.close());

function openDialog({ title, fields, submitLabel = 'Save' }) {
  dialog.querySelector('h2').textContent = title;
  dialog.querySelector('.fields').innerHTML = fields
    .map(f => `<label>${esc(f.label)}${f.multiline
      ? `<textarea name="${f.name}" rows="4" required>${esc(f.value)}</textarea>`
      : `<input name="${f.name}" value="${esc(f.value)}" required autocomplete="off">`}</label>`)
    .join('');
  dialog.querySelector('[value=ok]').textContent = submitLabel;
  dialog.returnValue = '';
  dialog.showModal();
  dialog.querySelector('input, textarea')?.select();
  return new Promise(resolve => {
    dialog.addEventListener('close', () => {
      if (dialog.returnValue !== 'ok') return resolve(null);
      const out = {};
      for (const f of fields) out[f.name] = dialog.querySelector(`[name="${f.name}"]`).value.trim();
      resolve(Object.values(out).every(Boolean) ? out : null);
    }, { once: true });
  });
}

/* ---------- Router ---------- */

function route(scroll = false) {
  const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  const onRun = parts[0] === 'course' && parts[2] === 'run';

  if (test && !test.done && !onRun) {
    if (!confirm('Leave this test? Your answers so far will not be saved.')) {
      location.hash = `#/course/${test.courseId}/run`;
      return;
    }
    test = null;
  }

  ctx = {};
  if (parts[0] === 'course' && parts[1]) {
    const course = findCourse(parts[1]);
    if (!course) return go('');
    ctx.course = course;
    if (parts[2] === 'deck') {
      const deck = course.decks.find(d => d.id === parts[3]);
      if (!deck) return go(`course/${course.id}`);
      ctx.deck = deck;
      renderDeck(course, deck);
    } else if (parts[2] === 'test') {
      renderTestSetup(course, parts[3]);
    } else if (parts[2] === 'run') {
      renderRun(course);
    } else if (parts[2] === 'progress') {
      renderProgress(course);
    } else {
      renderCourse(course);
    }
  } else {
    renderHome();
  }

  if (scroll) window.scrollTo(0, 0);
  if (focusAfterRender) {
    app.querySelector(focusAfterRender)?.focus();
    focusAfterRender = null;
  }
}

/* ---------- Views ---------- */

function renderHome() {
  document.title = 'Flash Cards';
  const tiles = data.courses.map(c => {
    const full = courseSessions(c.id).filter(s => s.kind === 'full');
    const last = full[full.length - 1];
    return `
      <article class="tile">
        <a class="tile-main" href="#/course/${c.id}">
          <h3>${esc(c.name)}</h3>
          <p class="muted">${plural(c.decks.length, 'deck')} · ${plural(cardCount(c), 'card')}</p>
          ${last ? `<p class="muted">Last test: <strong class="${scoreClass(pct(last.correct, last.total))}">${pct(last.correct, last.total)}%</strong></p>` : ''}
        </a>
        <div class="tile-actions">
          ${cardCount(c) ? `<a class="btn small" href="#/course/${c.id}/test">Test</a>` : ''}
          <a class="btn small ghost" href="#/course/${c.id}/progress">Progress</a>
          <span class="spacer"></span>
          <button class="btn small ghost" data-action="rename-course" data-id="${c.id}">Rename</button>
          <button class="btn small ghost danger" data-action="delete-course" data-id="${c.id}">Delete</button>
        </div>
      </article>`;
  }).join('');

  app.innerHTML = `
    <div class="page-head"><h1>Courses</h1></div>
    <form class="inline-form" data-form="add-course">
      <input name="name" placeholder="New course name, e.g. Linux Foundations" required autocomplete="off">
      <button class="btn primary">Add course</button>
    </form>
    ${tiles ? `<div class="tiles">${tiles}</div>` : empty('No courses yet', 'Create a course above, then add decks of flash cards to it.')}`;
}

function renderCourse(course) {
  document.title = `${course.name} · Flash Cards`;
  const stats = deckStats(course.id);
  const total = cardCount(course);
  const tiles = course.decks.map(d => {
    const s = stats[d.id];
    return `
      <article class="tile">
        <a class="tile-main" href="#/course/${course.id}/deck/${d.id}">
          <h3>${esc(d.name)}</h3>
          <p class="muted">${plural(d.cards.length, 'card')}</p>
          ${s ? `<p class="muted">Overall: <strong class="${scoreClass(pct(s.correct, s.attempts))}">${pct(s.correct, s.attempts)}%</strong> correct</p>` : ''}
        </a>
        <div class="tile-actions">
          <a class="btn small" href="#/course/${course.id}/deck/${d.id}">Edit cards</a>
          ${d.cards.length ? `<a class="btn small ghost" href="#/course/${course.id}/test/${d.id}">Test</a>` : ''}
          <span class="spacer"></span>
          <button class="btn small ghost" data-action="rename-deck" data-id="${d.id}">Rename</button>
          <button class="btn small ghost danger" data-action="delete-deck" data-id="${d.id}">Delete</button>
        </div>
      </article>`;
  }).join('');

  app.innerHTML = `
    ${crumbs([['Courses', '#/'], [course.name]])}
    <div class="page-head">
      <h1>${esc(course.name)}</h1>
      <div class="actions">
        <a class="btn" href="#/course/${course.id}/progress">Progress</a>
        ${total
          ? `<a class="btn primary" href="#/course/${course.id}/test">Start test</a>`
          : `<button class="btn primary" disabled title="Add some cards first">Start test</button>`}
      </div>
    </div>
    <h2>Decks</h2>
    <form class="inline-form" data-form="add-deck">
      <input name="name" placeholder="New deck name, e.g. File permissions" required autocomplete="off">
      <button class="btn primary">Add deck</button>
    </form>
    ${tiles ? `<div class="tiles">${tiles}</div>` : empty('No decks yet', 'Add a deck above, then open it to write cards.')}`;
}

function renderDeck(course, deck) {
  document.title = `${deck.name} · Flash Cards`;
  const stats = cardStats(course.id);
  const rows = deck.cards.map((card, i) => {
    const s = stats[card.id];
    return `
      <li class="card-row">
        <div class="card-num">${i + 1}</div>
        <div class="card-body">
          <div class="qa"><span class="qa-label">Q</span><div class="qa-text">${esc(card.q)}</div></div>
          <div class="qa"><span class="qa-label a">A</span><div class="qa-text">${esc(card.a)}</div></div>
          ${s ? `<p class="muted small">Right ${s.correct} of ${plural(s.attempts, 'time')}</p>` : ''}
        </div>
        <div class="card-actions">
          <button class="btn small ghost" data-action="edit-card" data-id="${card.id}">Edit</button>
          <button class="btn small ghost danger" data-action="delete-card" data-id="${card.id}">Delete</button>
        </div>
      </li>`;
  }).join('');

  app.innerHTML = `
    ${crumbs([['Courses', '#/'], [course.name, `#/course/${course.id}`], [deck.name]])}
    <div class="page-head">
      <h1>${esc(deck.name)}</h1>
      <div class="actions">
        <button class="btn ghost" data-action="rename-deck" data-id="${deck.id}">Rename</button>
        ${deck.cards.length ? `<a class="btn primary" href="#/course/${course.id}/test/${deck.id}">Test this deck</a>` : ''}
      </div>
    </div>
    <form class="panel card-form" data-form="add-card">
      <h2>Add a card</h2>
      <label>Question<textarea name="q" rows="3" required placeholder="e.g. What does chmod 755 do?"></textarea></label>
      <label>Answer<textarea name="a" rows="3" required placeholder="e.g. Owner: rwx, group: r-x, others: r-x"></textarea></label>
      <div class="form-foot">
        <span class="muted small">Tip: press Ctrl/⌘ + Enter to add</span>
        <button class="btn primary">Add card</button>
      </div>
    </form>
    <h2>Cards (${deck.cards.length})</h2>
    ${rows ? `<ol class="card-list">${rows}</ol>` : empty('No cards yet', 'Write your first question and answer above.')}`;
}

function renderTestSetup(course, preselectDeckId) {
  document.title = `Test · ${course.name}`;
  const rows = course.decks.map(d => {
    const usable = d.cards.length > 0;
    const checked = usable && (!preselectDeckId || preselectDeckId === d.id);
    return `
      <label class="check-row ${usable ? '' : 'disabled'}">
        <input type="checkbox" name="deck" value="${d.id}" ${usable ? '' : 'disabled'} ${checked ? 'checked' : ''}>
        <span class="check-name">${esc(d.name)}</span>
        <span class="muted">${plural(d.cards.length, 'card')}</span>
      </label>`;
  }).join('');

  app.innerHTML = `
    ${crumbs([['Courses', '#/'], [course.name, `#/course/${course.id}`], ['Test']])}
    <div class="page-head"><h1>Set up a test</h1></div>
    <form class="panel" data-form="start-test">
      <div class="panel-head">
        <h2>Choose decks</h2>
        <div>
          <button type="button" class="btn small ghost" data-action="select-decks" data-value="1">Select all</button>
          <button type="button" class="btn small ghost" data-action="select-decks" data-value="0">Clear</button>
        </div>
      </div>
      <div class="check-list">${rows || '<p class="muted">This course has no decks yet.</p>'}</div>
      <label class="check-row option"><input type="checkbox" name="shuffle" checked> Shuffle the cards</label>
      <div class="form-foot">
        <span id="selected-count" class="muted"></span>
        <button class="btn primary" id="start-btn">Start test</button>
      </div>
    </form>`;
  updateSelectedCount();
}

function updateSelectedCount() {
  const form = app.querySelector('[data-form="start-test"]');
  if (!form) return;
  const ids = [...form.querySelectorAll('input[name=deck]:checked')].map(i => i.value);
  const n = ctx.course.decks.filter(d => ids.includes(d.id)).reduce((sum, d) => sum + d.cards.length, 0);
  form.querySelector('#selected-count').textContent = `${plural(n, 'card')} selected`;
  form.querySelector('#start-btn').disabled = n === 0;
}

function renderRun(course) {
  if (!test || test.courseId !== course.id) return go(`course/${course.id}/test`);
  if (test.done) return renderResults(course);

  document.title = `Testing · ${course.name}`;
  test.flipped = false;
  const card = test.queue[test.index];
  const right = test.results.filter(r => r.correct).length;
  const wrong = test.results.length - right;

  app.innerHTML = `
    <div class="run-head">
      <div><strong>Card ${test.index + 1}</strong> of ${test.queue.length}${test.kind === 'retry' ? ' <span class="tag">Retry missed</span>' : ''}</div>
      <div class="tally"><span class="good">✓ ${right}</span><span class="bad">✗ ${wrong}</span></div>
      <button class="btn small ghost" data-action="quit-test">Quit</button>
    </div>
    <div class="progress"><div style="width:${(test.index / test.queue.length) * 100}%"></div></div>
    <div class="flashcard" id="flashcard" data-action="flip" role="button" tabindex="0" aria-label="Flash card, click to flip">
      <div class="flashcard-inner">
        <div class="face front">
          <span class="face-label">Question · ${esc(card.deckName)}</span>
          <div class="face-text"><div>${esc(card.q)}</div></div>
          <span class="hint">Click the card or press Space to reveal the answer</span>
        </div>
        <div class="face back">
          <span class="face-label">Answer</span>
          <div class="face-text"><div>${esc(card.a)}</div></div>
          <span class="hint">Click to see the question again</span>
        </div>
      </div>
    </div>
    <div class="grade" id="grade" hidden>
      <p class="muted">Did you get it right?</p>
      <div class="grade-buttons">
        <button class="btn big bad-btn" data-action="grade" data-correct="0">✗ Got it wrong <kbd>N</kbd></button>
        <button class="btn big good-btn" data-action="grade" data-correct="1">✓ Got it right <kbd>Y</kbd></button>
      </div>
    </div>`;
  focusAfterRender = '#flashcard';
}

function renderResults(course) {
  document.title = `Results · ${course.name}`;
  const session = data.sessions.find(s => s.id === test.sessionId);
  if (!session) {
    test = null;
    return go(`course/${course.id}`);
  }
  const p = pct(session.correct, session.total);

  let compare = '';
  if (session.kind === 'full') {
    const prev = courseSessions(course.id).filter(s => s.kind === 'full' && s.id !== session.id).pop();
    if (prev) {
      const diff = p - pct(prev.correct, prev.total);
      compare = diff > 0
        ? `<p class="good">▲ ${diff} points better than your last test</p>`
        : diff < 0
          ? `<p class="bad">▼ ${-diff} points lower than your last test</p>`
          : `<p class="muted">Same score as your last test</p>`;
    }
  }

  const message = p === 100 ? 'Perfect score!' : p >= 80 ? 'Great work!' : p >= 60 ? 'Getting there.' : 'Keep practicing.';
  const missed = test.queue.filter((_, i) => !test.results[i].correct);
  const missedList = missed.map(c => `
    <li class="card-row">
      <div class="card-body">
        <div class="qa"><span class="qa-label">Q</span><div class="qa-text">${esc(c.q)}</div></div>
        <div class="qa"><span class="qa-label a">A</span><div class="qa-text">${esc(c.a)}</div></div>
        <p class="muted small">${esc(c.deckName)}</p>
      </div>
    </li>`).join('');

  app.innerHTML = `
    ${crumbs([['Courses', '#/'], [course.name, `#/course/${course.id}`], ['Results']])}
    <section class="panel results">
      <p class="muted">${session.kind === 'retry' ? 'Retry of missed cards' : esc(session.deckNames.join(', '))}</p>
      <div class="big-score ${scoreClass(p)}">${p}%</div>
      <p class="score-line">${session.correct} of ${session.total} correct · ${message}</p>
      ${compare}
      <div class="actions center">
        ${missed.length ? `<button class="btn primary" data-action="retry-missed">Retry ${plural(missed.length, 'missed card')}</button>` : ''}
        <button class="btn" data-action="test-again">Test again</button>
        <a class="btn ghost" href="#/course/${course.id}/test">Choose decks</a>
        <a class="btn ghost" href="#/course/${course.id}/progress">View progress</a>
      </div>
    </section>
    ${missed.length ? `<h2>Cards you missed</h2><ol class="card-list">${missedList}</ol>` : ''}`;
}

function renderProgress(course) {
  document.title = `Progress · ${course.name}`;
  const all = courseSessions(course.id);
  const head = `
    ${crumbs([['Courses', '#/'], [course.name, `#/course/${course.id}`], ['Progress']])}
    <div class="page-head">
      <h1>Progress</h1>
      <div class="actions">
        ${all.length ? '<button class="btn ghost danger" data-action="clear-history">Clear history</button>' : ''}
        ${cardCount(course) ? `<a class="btn primary" href="#/course/${course.id}/test">Start test</a>` : ''}
      </div>
    </div>`;

  if (!all.length) {
    app.innerHTML = head + empty('No tests taken yet', 'Finish a test and your scores will show up here.');
    return;
  }

  const full = all.filter(s => s.kind === 'full');
  const pcts = full.map(s => pct(s.correct, s.total));
  const stat = (label, value) => `<div class="stat"><div class="stat-value">${value}</div><div class="muted small">${label}</div></div>`;
  const summary = `
    <div class="stats">
      ${stat('Tests taken', full.length)}
      ${stat('Latest score', pcts.length ? `${pcts[pcts.length - 1]}%` : '—')}
      ${stat('Best score', pcts.length ? `${Math.max(...pcts)}%` : '—')}
      ${stat('Average', pcts.length ? `${Math.round(pcts.reduce((a, b) => a + b, 0) / pcts.length)}%` : '—')}
    </div>`;

  const dStats = deckStats(course.id);
  const deckRows = course.decks.filter(d => dStats[d.id]).map(d => {
    const s = dStats[d.id];
    const p = pct(s.correct, s.attempts);
    return `
      <div class="bar-row">
        <span class="bar-label">${esc(d.name)}</span>
        <div class="bar"><div class="${scoreClass(p)}-bg" style="width:${p}%"></div></div>
        <span class="bar-value">${p}% <span class="muted small">(${s.correct}/${s.attempts})</span></span>
      </div>`;
  }).join('');

  const cStats = cardStats(course.id);
  const hardest = course.decks
    .flatMap(d => d.cards.map(c => ({ card: c, deck: d, s: cStats[c.id] })))
    .filter(x => x.s && x.s.correct < x.s.attempts)
    .sort((a, b) => (a.s.correct / a.s.attempts) - (b.s.correct / b.s.attempts) || (b.s.attempts - b.s.correct) - (a.s.attempts - a.s.correct))
    .slice(0, 10)
    .map(x => `
      <li class="card-row">
        <div class="card-body">
          <div class="qa"><span class="qa-label">Q</span><div class="qa-text">${esc(x.card.q)}</div></div>
          <div class="qa"><span class="qa-label a">A</span><div class="qa-text">${esc(x.card.a)}</div></div>
          <p class="muted small">${esc(x.deck.name)} · missed ${x.s.attempts - x.s.correct} of ${plural(x.s.attempts, 'time')}</p>
        </div>
      </li>`).join('');

  const history = [...all].reverse().map(s => {
    const p = pct(s.correct, s.total);
    return `
      <tr>
        <td>${fmtDate(s.date)}</td>
        <td>${s.kind === 'retry' ? '<span class="tag">Retry</span> ' : ''}${esc((s.deckNames || []).join(', '))}</td>
        <td class="num">${s.correct}/${s.total}</td>
        <td class="num"><strong class="${scoreClass(p)}">${p}%</strong></td>
        <td class="num"><button class="btn small ghost danger" data-action="delete-session" data-id="${s.id}" title="Delete this result">✕</button></td>
      </tr>`;
  }).join('');

  app.innerHTML = `
    ${head}
    ${summary}
    ${full.length ? `<section class="panel"><h2>Score over time</h2>${chart(full)}</section>` : ''}
    ${deckRows ? `<section class="panel"><h2>Accuracy by deck</h2>${deckRows}</section>` : ''}
    ${hardest ? `<h2>Cards to review</h2><ol class="card-list">${hardest}</ol>` : ''}
    <section class="panel">
      <h2>History</h2>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Date</th><th>Decks</th><th class="num">Score</th><th class="num">%</th><th></th></tr></thead>
          <tbody>${history}</tbody>
        </table>
      </div>
    </section>`;
}

function chart(sessions) {
  const offset = Math.max(0, sessions.length - 20);
  const shown = sessions.slice(offset);
  const W = 640, H = 220, L = 44, R = 16, T = 16, B = 30;
  const xAt = i => L + (shown.length === 1 ? (W - L - R) / 2 : (i / (shown.length - 1)) * (W - L - R));
  const yAt = p => T + (1 - p / 100) * (H - T - B);
  const pts = shown.map((s, i) => ({ x: xAt(i), y: yAt(pct(s.correct, s.total)), s, n: offset + i + 1 }));

  const grid = [0, 25, 50, 75, 100].map(v => `
    <line x1="${L}" x2="${W - R}" y1="${yAt(v)}" y2="${yAt(v)}" class="grid"/>
    <text x="${L - 8}" y="${yAt(v) + 4}" class="axis" text-anchor="end">${v}%</text>`).join('');
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const area = pts.length > 1 ? `<path class="area" d="${line} L${pts[pts.length - 1].x.toFixed(1)},${H - B} L${pts[0].x.toFixed(1)},${H - B} Z"/>` : '';
  const labelEvery = Math.ceil(pts.length / 10);
  const dots = pts.map((p, i) => `
    <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="5" class="dot">
      <title>Test ${p.n} · ${fmtDate(p.s.date)}: ${p.s.correct}/${p.s.total} (${pct(p.s.correct, p.s.total)}%)</title>
    </circle>
    ${i % labelEvery === 0 || i === pts.length - 1 ? `<text x="${p.x.toFixed(1)}" y="${H - 10}" class="axis" text-anchor="middle">#${p.n}</text>` : ''}`).join('');

  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Score history">${grid}${area}<path class="line" d="${line}"/>${dots}</svg>
    ${offset ? `<p class="muted small">Showing your last 20 tests.</p>` : ''}`;
}

/* ---------- Test flow ---------- */

function buildQueue(course, deckIds, doShuffle) {
  const cards = course.decks
    .filter(d => deckIds.includes(d.id))
    .flatMap(d => d.cards.map(c => ({ cardId: c.id, deckId: d.id, deckName: d.name, q: c.q, a: c.a })));
  return doShuffle ? shuffle(cards) : cards;
}

function startTest(course, queue, { kind, deckIds, shuffle: doShuffle }) {
  if (!queue.length) return;
  test = { courseId: course.id, kind, deckIds, shuffle: doShuffle, queue, index: 0, flipped: false, results: [], done: false };
  go(`course/${course.id}/run`);
}

function flip() {
  const card = document.getElementById('flashcard');
  if (!card || !test || test.done) return;
  card.classList.toggle('flipped');
  test.flipped = true;
  document.getElementById('grade').hidden = false;
}

function grade(correct) {
  if (!test || test.done || !test.flipped) return;
  const card = test.queue[test.index];
  test.results.push({ cardId: card.cardId, deckId: card.deckId, correct });
  test.index++;
  if (test.index >= test.queue.length) finishTest();
  route();
}

function finishTest() {
  const course = findCourse(test.courseId);
  const session = {
    id: uid(),
    courseId: test.courseId,
    date: new Date().toISOString(),
    kind: test.kind,
    deckIds: test.deckIds,
    deckNames: test.deckIds.map(id => course.decks.find(d => d.id === id)?.name).filter(Boolean),
    total: test.results.length,
    correct: test.results.filter(r => r.correct).length,
    results: test.results,
  };
  data.sessions.push(session);
  saveData();
  test.done = true;
  test.sessionId = session.id;
}

/* ---------- Actions ---------- */

const actions = {
  async 'rename-course'(el) {
    const course = findCourse(el.dataset.id);
    const res = await openDialog({ title: 'Rename course', fields: [{ name: 'name', label: 'Course name', value: course.name }] });
    if (!res) return;
    course.name = res.name;
    saveData();
    route();
  },

  'delete-course'(el) {
    const course = findCourse(el.dataset.id);
    if (!confirm(`Delete "${course.name}"? This removes all of its decks, cards and score history.`)) return;
    data.courses = data.courses.filter(c => c !== course);
    data.sessions = data.sessions.filter(s => s.courseId !== course.id);
    saveData();
    route();
  },

  async 'rename-deck'(el) {
    const deck = ctx.course.decks.find(d => d.id === el.dataset.id);
    const res = await openDialog({ title: 'Rename deck', fields: [{ name: 'name', label: 'Deck name', value: deck.name }] });
    if (!res) return;
    deck.name = res.name;
    saveData();
    route();
  },

  'delete-deck'(el) {
    const deck = ctx.course.decks.find(d => d.id === el.dataset.id);
    if (!confirm(`Delete the deck "${deck.name}" and its ${plural(deck.cards.length, 'card')}? Past test scores are kept.`)) return;
    ctx.course.decks = ctx.course.decks.filter(d => d !== deck);
    saveData();
    route();
  },

  async 'edit-card'(el) {
    const card = ctx.deck.cards.find(c => c.id === el.dataset.id);
    const res = await openDialog({
      title: 'Edit card',
      fields: [
        { name: 'q', label: 'Question', value: card.q, multiline: true },
        { name: 'a', label: 'Answer', value: card.a, multiline: true },
      ],
    });
    if (!res) return;
    Object.assign(card, res);
    saveData();
    route();
  },

  'delete-card'(el) {
    if (!confirm('Delete this card?')) return;
    ctx.deck.cards = ctx.deck.cards.filter(c => c.id !== el.dataset.id);
    saveData();
    route();
  },

  'select-decks'(el) {
    app.querySelectorAll('input[name=deck]:not(:disabled)').forEach(i => (i.checked = el.dataset.value === '1'));
    updateSelectedCount();
  },

  flip,

  grade(el) {
    grade(el.dataset.correct === '1');
  },

  'quit-test'() {
    if (!confirm('Quit this test? Your answers so far will not be saved.')) return;
    const courseId = test.courseId;
    test = null;
    go(`course/${courseId}`);
  },

  'retry-missed'() {
    const missed = test.queue.filter((_, i) => !test.results[i].correct);
    startTest(ctx.course, shuffle(missed), { kind: 'retry', deckIds: test.deckIds, shuffle: true });
  },

  'test-again'() {
    const { deckIds, shuffle: doShuffle } = test;
    startTest(ctx.course, buildQueue(ctx.course, deckIds, doShuffle), { kind: 'full', deckIds, shuffle: doShuffle });
  },

  'delete-session'(el) {
    if (!confirm('Delete this test result?')) return;
    data.sessions = data.sessions.filter(s => s.id !== el.dataset.id);
    saveData();
    route();
  },

  'clear-history'() {
    if (!confirm(`Delete all score history for "${ctx.course.name}"? Your decks and cards are kept.`)) return;
    data.sessions = data.sessions.filter(s => s.courseId !== ctx.course.id);
    saveData();
    route();
  },

  export() {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `flashcards-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    meta = { lastBackup: new Date().toISOString(), changedSinceBackup: false };
    saveMeta();
  },
};

const forms = {
  'add-course'(form, fd) {
    const name = fd.get('name').trim();
    if (!name) return;
    data.courses.push({ id: uid(), name, decks: [] });
    saveData();
    focusAfterRender = '[name=name]';
    route();
  },

  'add-deck'(form, fd) {
    const name = fd.get('name').trim();
    if (!name) return;
    ctx.course.decks.push({ id: uid(), name, cards: [] });
    saveData();
    focusAfterRender = '[name=name]';
    route();
  },

  'add-card'(form, fd) {
    const q = fd.get('q').trim();
    const a = fd.get('a').trim();
    if (!q || !a) return;
    ctx.deck.cards.push({ id: uid(), q, a });
    saveData();
    focusAfterRender = '[name=q]';
    route();
  },

  'start-test'(form, fd) {
    const deckIds = fd.getAll('deck');
    const doShuffle = fd.has('shuffle');
    startTest(ctx.course, buildQueue(ctx.course, deckIds, doShuffle), { kind: 'full', deckIds, shuffle: doShuffle });
  },
};

/* ---------- Events ---------- */

document.addEventListener('click', e => {
  const el = e.target.closest('[data-action]');
  if (!el || !actions[el.dataset.action]) return;
  e.preventDefault();
  actions[el.dataset.action](el);
});

document.addEventListener('submit', e => {
  const form = e.target.closest('form[data-form]');
  if (!form) return;
  e.preventDefault();
  forms[form.dataset.form](form, new FormData(form));
});

document.addEventListener('change', e => {
  if (e.target.matches('[data-form="start-test"] input')) updateSelectedCount();
});

document.addEventListener('keydown', e => {
  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && e.target.form) {
    e.preventDefault();
    const ok = e.target.form.querySelector('[value=ok]');
    ok ? e.target.form.requestSubmit(ok) : e.target.form.requestSubmit();
    return;
  }
  if (!test || test.done || !document.getElementById('flashcard')) return;
  if (dialog.open || e.target.matches('input, textarea, button, a') || e.metaKey || e.ctrlKey || e.altKey) return;
  const key = e.key.toLowerCase();
  if (key === ' ' || key === 'enter') {
    e.preventDefault();
    flip();
  } else if (key === 'y' || key === 'arrowright') {
    grade(true);
  } else if (key === 'n' || key === 'arrowleft') {
    grade(false);
  }
});

document.getElementById('import-file').addEventListener('change', async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const imported = normalize(JSON.parse(await file.text()));
    const summary = `${plural(imported.courses.length, 'course')} and ${plural(imported.sessions.length, 'test result')}`;
    if (!confirm(`Replace everything currently saved with this backup (${summary})?`)) return;
    data = imported;
    test = null;
    saveData();
    meta.changedSinceBackup = false;
    saveMeta();
    go('');
  } catch (err) {
    alert(`Could not import that file: ${err.message}`);
  }
});

window.addEventListener('hashchange', () => route(true));
requestPersistentStorage();
updateBackupButton();
route();
