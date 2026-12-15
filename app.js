(() => {
  'use strict';

  const TIME_ZONE = 'Asia/Manila';
  const LINK_STORAGE_KEY = 'ts01-course-meeting-links-v1';
  const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const HOUR_MS = 60 * 60 * 1000;

  // Schedule transcribed from the supplied TS01 timetable.
  const COURSES = [
    { code: 'CCS0005',  title: 'Introduction to Human Computer Interaction', type: 'LEC', units: 2, days: [5],    start: '10:00', end: '12:40', room: 'ONLINE' },
    { code: 'CCS0005L', title: 'Introduction to Human Computer Interaction', type: 'LAB', units: 1, days: [1],    start: '10:00', end: '12:50', room: 'F1202' },
    { code: 'CCS0007',  title: 'Computer Programming 2',                     type: 'LEC', units: 2, days: [2],    start: '10:00', end: '12:40', room: 'ONLINE' },
    { code: 'CCS0007L', title: 'Computer Programming 2',                     type: 'LAB', units: 1, days: [4],    start: '10:00', end: '12:50', room: 'F1202' },
    { code: 'GED0001',  title: 'Specialized English Program 1',              type: '',    units: 3, days: [1, 4], start: '13:00', end: '14:50', room: 'F505' },
    { code: 'GED0015',  title: 'Physical Education 2',                       type: '',    units: 3, days: [2, 5], start: '13:00', end: '14:50', room: 'ONLINE' },
    { code: 'GED0027',  title: 'Mathematics in the Modern World',            type: '',    units: 3, days: [2, 5], asyncDays: [2], start: '07:00', end: '08:50', room: 'ONLINE' },
    { code: 'GED0029',  title: 'Analytic Geometry with Calculus',            type: '',    units: 3, days: [1, 4], start: '07:00', end: '08:50', room: 'F607' },
    { code: 'NSTP1',    title: 'Civic Welfare Training Service 1',           type: 'NSTP',units: 0, days: [3],    start: '13:00', end: '17:00', room: 'E606' }
  ];

  const byCode = new Map(COURSES.map(course => [course.code, course]));
  const datePartsFormatter = new Intl.DateTimeFormat('en-US', {
    timeZone: TIME_ZONE, year: 'numeric', month: 'numeric', day: 'numeric', weekday: 'long'
  });
  const dateFormatter = new Intl.DateTimeFormat('en-US', {
    timeZone: TIME_ZONE, weekday: 'long', month: 'long', day: 'numeric', year: 'numeric'
  });
  const clockFormatter = new Intl.DateTimeFormat('en-US', {
    timeZone: TIME_ZONE, hour: 'numeric', minute: '2-digit', second: '2-digit', hour12: true
  });
  const nextDateFormatter = new Intl.DateTimeFormat('en-US', {
    timeZone: TIME_ZONE, weekday: 'long', month: 'short', day: 'numeric'
  });

  const $ = id => document.getElementById(id);
  const ui = {
    dayName: $('day-name'), dateLine: $('date-line'), clock: $('clock'),
    focusCard: document.querySelector('.focus-card'), statusDot: $('status-dot'),
    statusLabel: $('status-label'), focusCode: $('focus-code'),
    focusTitle: $('focus-course-title'), focusDetail: $('focus-detail'), focusActions: $('focus-actions'),
    countdownLabel: $('countdown-label'), countdown: $('countdown'),
    progressLabel: $('progress-label'), progressValue: $('progress-value'),
    progressTrack: $('progress-track'), progressFill: $('progress-fill'),
    classCount: $('class-count'), scheduleList: $('schedule-list'),
    linkInstructions: $('link-instructions'), emptyState: $('empty-state'), emptyCopy: $('empty-copy'),
    dialog: $('link-dialog'), dialogForm: $('link-form'), dialogCode: $('dialog-code'),
    dialogTitle: $('dialog-title'), dialogCourseName: $('dialog-course-name'),
    meetingUrl: $('meeting-url'), linkError: $('link-error'), removeLink: $('remove-link'),
    dialogClose: $('dialog-close'), dialogCancel: $('dialog-cancel'), toast: $('toast')
  };

  let meetingLinks = readLinks();
  let linksVersion = 0;
  let lastScheduleSignature = '';
  let lastFocusSignature = '';
  let toastTimeout = 0;

  function readLinks() {
    try {
      const parsed = JSON.parse(localStorage.getItem(LINK_STORAGE_KEY) || '{}');
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
      const clean = {};
      for (const [code, value] of Object.entries(parsed)) {
        if (byCode.has(code)) {
          const url = normalizeUrl(value);
          if (url) clean[code] = url;
        }
      }
      return clean;
    } catch (_) {
      return {};
    }
  }

  function normalizeUrl(value) {
    if (typeof value !== 'string') return null;
    const raw = value.trim();
    if (!/^https?:\/\//i.test(raw)) return null;
    try {
      const url = new URL(raw);
      if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
      return url.href;
    } catch (_) {
      return null;
    }
  }

  function persistLinks() {
    try {
      localStorage.setItem(LINK_STORAGE_KEY, JSON.stringify(meetingLinks));
      return true;
    } catch (_) {
      return false;
    }
  }

  function getManilaDateParts(date) {
    const parts = Object.fromEntries(datePartsFormatter.formatToParts(date).map(part => [part.type, part.value]));
    return {
      year: Number(parts.year), month: Number(parts.month), day: Number(parts.day),
      weekday: DAY_NAMES.indexOf(parts.weekday), weekdayName: parts.weekday
    };
  }

  function shiftedDate(base, offset) {
    const date = new Date(Date.UTC(base.year, base.month - 1, base.day + offset, 12));
    return {
      year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate(),
      weekday: date.getUTCDay(), weekdayName: DAY_NAMES[date.getUTCDay()]
    };
  }

  // Manila is UTC+8 year-round. All schedule comparisons use that timezone,
  // even if the device's own timezone is different.
  function manilaTimestamp(dateParts, hhmm) {
    const [hour, minute] = hhmm.split(':').map(Number);
    return Date.UTC(dateParts.year, dateParts.month - 1, dateParts.day, hour - 8, minute, 0, 0);
  }

  function eventsForDateOffset(base, offset) {
    const date = shiftedDate(base, offset);
    return COURSES
      .filter(course => course.days.includes(date.weekday))
      .map(course => ({
        ...course,
        date,
        dateOffset: offset,
        isAsync: Array.isArray(course.asyncDays) && course.asyncDays.includes(date.weekday),
        startMs: manilaTimestamp(date, course.start),
        endMs: manilaTimestamp(date, course.end)
      }))
      .sort((a, b) => a.startMs - b.startMs || a.code.localeCompare(b.code));
  }

  function getSurroundingEvents(base) {
    const events = [];
    for (let offset = -7; offset <= 7; offset += 1) {
      events.push(...eventsForDateOffset(base, offset));
    }
    return events.sort((a, b) => a.startMs - b.startMs || a.code.localeCompare(b.code));
  }

  function buildState(now) {
    const today = getManilaDateParts(now);
    const todayEvents = eventsForDateOffset(today, 0);
    const todayLiveEvents = todayEvents.filter(event => !event.isAsync);
    const surrounding = getSurroundingEvents(today);
    const liveSurrounding = surrounding.filter(event => !event.isAsync);
    const active = todayLiveEvents.find(event => now.getTime() >= event.startMs && now.getTime() < event.endMs) || null;
    const nextToday = todayLiveEvents.find(event => event.startMs > now.getTime()) || null;
    const nextEvent = liveSurrounding.find(event => event.startMs > now.getTime()) || null;
    const previousEvent = liveSurrounding
      .filter(event => event.endMs <= now.getTime())
      .sort((a, b) => b.endMs - a.endMs)[0] || null;

    let mode;
    let focusEvent;
    if (active) {
      mode = 'active';
      focusEvent = active;
    } else if (nextToday) {
      mode = 'next';
      focusEvent = nextToday;
    } else if (todayLiveEvents.length > 0) {
      mode = 'done';
      focusEvent = nextEvent;
    } else if (todayEvents.length > 0) {
      mode = 'async-only';
      focusEvent = nextEvent;
    } else {
      mode = 'clear';
      focusEvent = nextEvent;
    }

    let progress = 0;
    let progressLabel = 'Progress toward next class';
    let countdownMs = 0;
    let countdownLabel = 'NEXT CLASS IN';
    if (mode === 'active' && active) {
      const duration = active.endMs - active.startMs;
      progress = duration > 0 ? (now.getTime() - active.startMs) / duration : 0;
      progressLabel = 'Class progress';
      countdownMs = active.endMs - now.getTime();
      countdownLabel = 'ENDS IN';
    } else if (focusEvent) {
      countdownMs = focusEvent.startMs - now.getTime();
      progressLabel = 'Time toward next class';
      countdownLabel = mode === 'next' ? 'STARTS IN' : 'NEXT CLASS IN';
      const gapStart = previousEvent ? previousEvent.endMs : focusEvent.startMs - 24 * HOUR_MS;
      const gap = focusEvent.startMs - gapStart;
      progress = gap > 0 ? (now.getTime() - gapStart) / gap : 0;
    }

    return {
      now, today, todayEvents, todayLiveEvents, surrounding, active, nextToday, nextEvent,
      previousEvent, mode, focusEvent, progress: clamp(progress, 0, 1),
      countdownMs: Math.max(0, countdownMs), countdownLabel, progressLabel
    };
  }

  function clamp(value, min, max) { return Math.min(max, Math.max(min, value)); }

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, char => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[char]);
  }

  function timeLabel(hhmm) {
    const [hour24, minute] = hhmm.split(':').map(Number);
    const suffix = hour24 >= 12 ? 'PM' : 'AM';
    const hour12 = hour24 % 12 || 12;
    return `${hour12}:${String(minute).padStart(2, '0')} ${suffix}`;
  }

  function rangeLabel(event) {
    return `${timeLabel(event.start)} – ${timeLabel(event.end)}`;
  }

  function durationLabel(milliseconds) {
    let seconds = Math.max(0, Math.ceil(milliseconds / 1000));
    const days = Math.floor(seconds / 86400); seconds %= 86400;
    const hours = Math.floor(seconds / 3600); seconds %= 3600;
    const minutes = Math.floor(seconds / 60); seconds %= 60;
    if (days > 0) return `${days}d ${String(hours).padStart(2, '0')}h ${String(minutes).padStart(2, '0')}m`;
    if (hours > 0) return `${hours}h ${String(minutes).padStart(2, '0')}m ${String(seconds).padStart(2, '0')}s`;
    return `${minutes}m ${String(seconds).padStart(2, '0')}s`;
  }

  function courseActionMarkup(course, focus = false, isAsync = Boolean(course && course.isAsync)) {
    if (!course) return '<span class="focus-course-title">No upcoming classes</span>';
    const className = focus ? 'focus-course-title' : 'course-title';
    const buttonClass = focus ? 'focus-course-button' : 'course-title-button';
    const url = meetingLinks[course.code];
    const label = escapeHtml(course.title);
    const actionKind = isAsync ? 'course link' : 'meeting link';
    const openLabel = isAsync ? 'OPEN COURSE ↗' : 'OPEN LINK ↗';
    const addLabel = isAsync ? 'ADD COURSE LINK +' : 'ADD LINK +';
    if (url) {
      return `<a class="${className}" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" aria-label="Open ${actionKind} for ${escapeHtml(course.title)}">${label}<span>${openLabel}</span></a>`;
    }
    return `<button class="${buttonClass}" type="button" data-course-action="${escapeHtml(course.code)}" aria-label="Add a ${actionKind} for ${escapeHtml(course.title)}">${label}<span>${addLabel}</span></button>`;
  }

  function editLinkMarkup(course) {
    if (!meetingLinks[course.code]) return '';
    return `<button type="button" class="link-edit" data-edit-link="${escapeHtml(course.code)}" aria-label="Edit meeting link for ${escapeHtml(course.title)}">EDIT LINK</button>`;
  }

  function renderHero(state) {
    const date = state.now;
    const day = state.today.weekdayName;
    ui.dayName.textContent = day;
    ui.dateLine.textContent = dateFormatter.format(date);
    ui.clock.textContent = clockFormatter.format(date);
  }

  function focusCopy(state) {
    const event = state.focusEvent;
    if (!event) {
      return {
        label: state.mode === 'clear' ? 'NO CLASSES TODAY' : 'ALL CLASSES FINISHED',
        code: 'TS01 · WEEKLY SCHEDULE',
        detail: 'No upcoming classes were found in the timetable.'
      };
    }
    const dateLabel = nextDateFormatter.format(new Date(event.startMs));
    const room = event.room === 'ONLINE' ? 'ONLINE' : `ROOM ${event.room}`;
    if (state.mode === 'active') {
      return {
        label: 'IN CLASS NOW',
        code: `CURRENT CLASS · ${event.code}${event.type ? ` · ${event.type}` : ''}`,
        detail: `${rangeLabel(event)} · ${room}`
      };
    }
    if (state.mode === 'next') {
      return {
        label: 'UP NEXT TODAY',
        code: `NEXT CLASS · ${event.code}${event.type ? ` · ${event.type}` : ''}`,
        detail: `${timeLabel(event.start)} · ${room}`
      };
    }
    if (state.mode === 'done') {
      return {
        label: 'ALL DONE FOR TODAY',
        code: `NEXT UP · ${dateLabel} · ${event.code}`,
        detail: `${dateLabel} at ${timeLabel(event.start)} · ${room}`
      };
    }
    if (state.mode === 'async-only') {
      return {
        label: 'NO LIVE CLASSES TODAY',
        code: `NEXT LIVE CLASS · ${dateLabel} · ${event.code}`,
        detail: `Today has asynchronous coursework. Next live class: ${dateLabel} at ${timeLabel(event.start)} · ${room}`
      };
    }
    return {
      label: 'NO CLASSES TODAY',
      code: `NEXT UP · ${dateLabel} · ${event.code}`,
      detail: `Next class ${dateLabel} at ${timeLabel(event.start)} · ${room}`
    };
  }

  function updateFocus(state) {
    const event = state.focusEvent;
    const copy = focusCopy(state);
    const signature = [state.mode, event ? event.code : '-', event ? event.startMs : '-', linksVersion].join('|');
    if (signature !== lastFocusSignature) {
      ui.focusCard.dataset.mode = state.mode;
      ui.statusLabel.textContent = copy.label;
      ui.focusCode.textContent = copy.code;
      ui.focusTitle.innerHTML = courseActionMarkup(event, true);
      ui.focusDetail.textContent = copy.detail;
      ui.focusActions.innerHTML = event ? editLinkMarkup(event) : '';
      lastFocusSignature = signature;
    }
    ui.countdownLabel.textContent = state.countdownLabel;
    ui.countdown.textContent = event ? durationLabel(state.countdownMs) : '—';
    ui.progressLabel.textContent = state.progressLabel;
    const percent = Math.round(state.progress * 100);
    ui.progressValue.textContent = `${percent}%`;
    ui.progressFill.style.width = `${percent}%`;
    ui.progressTrack.setAttribute('aria-valuenow', String(percent));
    ui.progressTrack.setAttribute('aria-label', state.mode === 'active' ? 'Current class progress' : 'Progress toward the next class');
  }

  function eventState(event, state) {
    const now = state.now.getTime();
    if (event.isAsync) return 'async';
    if (now >= event.startMs && now < event.endMs) return 'current';
    if (event.endMs <= now) return 'done';
    if (state.nextToday && event.startMs === state.nextToday.startMs) return 'next';
    return 'later';
  }

  function eventCardMarkup(event, state) {
    const status = eventState(event, state);
    const labels = { current: 'NOW', next: 'UP NEXT', done: 'DONE', later: 'LATER', async: 'ASYNCH' };
    const room = event.room === 'ONLINE' ? 'ONLINE' : event.room;
    const type = event.type ? `<span class="course-type">${escapeHtml(event.type)}</span>` : '';
    return `
      <article class="event-card is-${status}">
        <div class="event-time"><span class="event-time-label">TIME</span>${escapeHtml(rangeLabel(event))}</div>
        <div class="course-copy">
          <div class="course-meta"><span class="course-code">${escapeHtml(event.code)}</span>${type}${editLinkMarkup(event)}</div>
          ${courseActionMarkup(event, false, event.isAsync)}
        </div>
        <div class="event-room"><span class="room-label">${room === 'ONLINE' ? 'LOCATION' : 'ROOM'}</span><strong class="room-value">${escapeHtml(room)}</strong></div>
        <span class="event-state">${labels[status]}</span>
      </article>`;
  }

  function renderSchedule(state) {
    const count = state.todayEvents.length;
    ui.classCount.textContent = `${count} ${count === 1 ? 'class' : 'classes'}`;
    ui.emptyState.hidden = count !== 0;
    ui.scheduleList.hidden = count === 0;
    ui.linkInstructions.hidden = count === 0;
    if (count === 0) {
      ui.emptyCopy.textContent = `There are no TS01 classes scheduled for ${state.today.weekdayName}.`;
      ui.scheduleList.innerHTML = '';
      return;
    }
    const upcoming = state.todayEvents.find(event => event.startMs > state.now.getTime());
    const signature = [
      state.today.year, state.today.month, state.today.day, linksVersion,
      ...state.todayEvents.map(event => `${event.code}:${eventState(event, state)}`)
    ].join('|');
    if (signature === lastScheduleSignature) return;
    ui.scheduleList.innerHTML = state.todayEvents.map(event => eventCardMarkup(event, state)).join('');
    lastScheduleSignature = signature;
    if (upcoming) ui.linkInstructions.textContent = 'Select a course title to open its meeting, or add a link. Links are saved by course code.';
    else ui.linkInstructions.textContent = 'Select a course title to open its meeting, or add a link.';
  }

  function update() {
    const now = new Date();
    const state = buildState(now);
    renderHero(state);
    updateFocus(state);
    renderSchedule(state);
  }

  function openLinkDialog(code) {
    const course = byCode.get(code);
    if (!course) return;
    const existing = meetingLinks[code] || '';
    ui.dialog.dataset.courseCode = code;
    ui.dialogCode.textContent = `${course.code}${course.type ? ` · ${course.type}` : ''}`;
    ui.dialogTitle.textContent = existing ? 'Update meeting link' : 'Add a meeting link';
    ui.dialogCourseName.textContent = course.title;
    ui.meetingUrl.value = existing;
    ui.linkError.hidden = true;
    ui.removeLink.hidden = !existing;
    if (!ui.dialog.open) ui.dialog.showModal();
    window.setTimeout(() => ui.meetingUrl.focus(), 30);
  }

  function closeLinkDialog() {
    if (ui.dialog.open) ui.dialog.close();
    ui.linkError.hidden = true;
  }

  function showToast(message) {
    ui.toast.textContent = message;
    ui.toast.classList.add('is-visible');
    window.clearTimeout(toastTimeout);
    toastTimeout = window.setTimeout(() => ui.toast.classList.remove('is-visible'), 2800);
  }

  document.addEventListener('click', event => {
    const addButton = event.target.closest('[data-course-action]');
    const editButton = event.target.closest('[data-edit-link]');
    if (addButton) openLinkDialog(addButton.dataset.courseAction);
    else if (editButton) openLinkDialog(editButton.dataset.editLink);
  });

  ui.dialogForm.addEventListener('submit', event => {
    event.preventDefault();
    const code = ui.dialog.dataset.courseCode;
    const course = byCode.get(code);
    const url = normalizeUrl(ui.meetingUrl.value);
    if (!course || !url) {
      ui.linkError.hidden = false;
      ui.meetingUrl.setAttribute('aria-invalid', 'true');
      ui.meetingUrl.focus();
      return;
    }
    ui.meetingUrl.removeAttribute('aria-invalid');
    meetingLinks[code] = url;
    linksVersion += 1;
    const stored = persistLinks();
    closeLinkDialog();
    update();
    showToast(stored ? `Meeting link saved for ${course.code}.` : 'Link added for this session, but browser storage is unavailable.');
  });

  ui.removeLink.addEventListener('click', () => {
    const code = ui.dialog.dataset.courseCode;
    const course = byCode.get(code);
    if (!course || !meetingLinks[code]) return;
    delete meetingLinks[code];
    linksVersion += 1;
    persistLinks();
    closeLinkDialog();
    update();
    showToast(`Meeting link removed for ${course.code}.`);
  });

  ui.dialogClose.addEventListener('click', closeLinkDialog);
  ui.dialogCancel.addEventListener('click', closeLinkDialog);
  ui.dialog.addEventListener('click', event => {
    if (event.target === ui.dialog) closeLinkDialog();
  });
  ui.meetingUrl.addEventListener('input', () => {
    ui.linkError.hidden = true;
    ui.meetingUrl.removeAttribute('aria-invalid');
  });

  window.addEventListener('storage', event => {
    if (event.key === LINK_STORAGE_KEY) {
      meetingLinks = readLinks();
      linksVersion += 1;
      update();
    }
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) update();
  });

  update();
  window.setInterval(update, 1000);
})();
