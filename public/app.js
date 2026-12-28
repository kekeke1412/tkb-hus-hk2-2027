(() => {
  const { PERIODS, WEEKS, COURSES, REG_WINDOWS } = window.HUS_DATA;

  const STORAGE_KEY = 'hus_tkb_hk2_2026_2027_v1';
  const START_MIN = 420; // 07:00
  const END_MIN = 1110;  // 18:30
  const PX_PER_MIN = 1.2;
  const GRID_HEIGHT = (END_MIN - START_MIN) * PX_PER_MIN; // 828px

  const DAY_NAMES = { 2: 'Thứ 2', 3: 'Thứ 3', 4: 'Thứ 4', 5: 'Thứ 5', 6: 'Thứ 6', 7: 'Thứ 7', 8: 'Chủ Nhật' };
  const DAYS_ORDER = [2, 3, 4, 5, 6, 7, 8];

  // Lookup maps
  const courseByCode = {};
  const classById = {};
  for (const c of COURSES) {
    courseByCode[c.code] = c;
    for (const cl of c.classes) classById[cl.id] = cl;
  }

  // Application state
  const state = {
    selected: {},       // { [courseCode]: classId }
    exams: [],          // [{ id, courseCode, date, startTime, endTime, room, note }]
    currentWeekIdx: 0,  // 0..21 (default W01: 18/01/2027)
    viewMode: 'week',   // 'week' | 'semester'
    filter: 'all',
    search: '',
    hideConflicting: false,
    expandedCourses: new Set(['PHY2304', 'PHY1440']),
    hoverClassId: null,
  };

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (saved.selected && typeof saved.selected === 'object') {
        for (const [code, cid] of Object.entries(saved.selected)) {
          if (courseByCode[code] && classById[cid]) {
            state.selected[code] = cid;
          }
        }
      }
      if (Array.isArray(saved.exams)) state.exams = saved.exams;
      if (typeof saved.currentWeekIdx === 'number' && saved.currentWeekIdx >= 0 && saved.currentWeekIdx < WEEKS.length) {
        state.currentWeekIdx = saved.currentWeekIdx;
      }
    } catch (_) {}
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        selected: state.selected,
        exams: state.exams,
        currentWeekIdx: state.currentWeekIdx,
      }));
    } catch (_) {}
  }

  // --- CONFLICT DETECTION ENGINE ---
  // Checks whether `candidateClass` overlaps in day & time with ANY OTHER currently registered course
  function findConflict(candidateClass) {
    for (const [selCode, selClassId] of Object.entries(state.selected)) {
      if (selCode === candidateClass.courseCode) continue; // Same course can switch classes
      const selClass = classById[selClassId];
      if (!selClass) continue;
      for (const sA of candidateClass.sessions) {
        for (const sB of selClass.sessions) {
          if (sA.day === sB.day && sA.startMin < sB.endMin && sB.startMin < sA.endMin) {
            const overlapStart = Math.max(sA.startP, sB.startP);
            const overlapEnd = Math.min(sA.endP, sB.endP);
            const pStart = PERIODS.find(p => p.p === overlapStart);
            const pEnd = PERIODS.find(p => p.p === overlapEnd);
            return {
              withCourse: courseByCode[selCode],
              withClass: selClass,
              dayLabel: sA.dayLabel,
              overlapPeriods: overlapStart === overlapEnd ? `${overlapStart}` : `${overlapStart}-${overlapEnd}`,
              overlapClock: `${pStart.start}–${pEnd.end}`,
            };
          }
        }
      }
    }
    return null;
  }

  // Helpers
  function formatHours(totalMinutes) {
    const h = Math.floor(totalMinutes / 60);
    const m = totalMinutes % 60;
    if (h === 0 && m === 0) return '0g';
    if (m === 0) return `${h}g`;
    return `${h}g${String(m).padStart(2, '0')}`;
  }

  function addDaysIso(isoDate, days) {
    const d = new Date(isoDate + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
  }

  function formatDM(isoDate) {
    const [y, m, d] = isoDate.split('-');
    return `${d}/${m}`;
  }

  function formatDMY(isoDate) {
    const [y, m, d] = isoDate.split('-');
    return `${d}/${m}/${y}`;
  }

  function timeStrToMin(t) {
    const [h, m] = t.split(':').map(Number);
    return h * 60 + m;
  }

  function escHtml(s) {
    return String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  let toastTimer = null;
  function showToast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add('hidden'), 2800);
  }

  // Compute active events for a given week index (0..21)
  function getWeekEvents(weekIdx) {
    const week = WEEKS[weekIdx];
    const events = [];

    if (week.phase === 'study' || week.phase === 'buffer') {
      for (const [code, cid] of Object.entries(state.selected)) {
        const course = courseByCode[code];
        const cls = classById[cid];
        if (!course || !cls) continue;

        if (code === 'HUS1012') {
          if (week.knbtStage === 0) continue; // KNBT starts W02 (25/01)
          if (!cls.knbt.activeStages.includes(week.knbtStage)) continue; // BS only active stage 1
          const skillName = cls.knbt.skills[week.knbtStage - 1];
          const stageLabel = week.knbtStage === 1 ? '5 tuần đầu' : week.knbtStage === 2 ? '5 tuần giữa' : '5 tuần cuối';
          for (const s of cls.sessions) {
            events.push({
              kind: 'class',
              course,
              cls,
              session: s,
              title: `[TH ${cls.knbt.combo}] ${skillName}`,
              subtitle: stageLabel,
              dimmed: false,
            });
          }
        } else {
          // Regular 15-week course: active in study weeks (W01-W02, W05-W17); dimmed in buffer week W18
          for (const s of cls.sessions) {
            events.push({
              kind: 'class',
              course,
              cls,
              session: s,
              title: course.name,
              subtitle: week.phase === 'buffer' ? 'Tuần dự trữ / học bù' : '',
              dimmed: week.phase === 'buffer',
            });
          }
        }
      }
    }

    // Add any custom KTHP exams falling in this week
    for (const ex of state.exams) {
      if (ex.date >= week.startDate && ex.date <= week.endDate) {
        const d = new Date(ex.date + 'T00:00:00Z');
        const jsDay = d.getUTCDay(); // 0=Sun..6=Sat
        const day = jsDay === 0 ? 8 : jsDay + 1;
        const startMin = Math.max(START_MIN, timeStrToMin(ex.startTime));
        const endMin = Math.min(END_MIN, timeStrToMin(ex.endTime));
        events.push({
          kind: 'exam',
          exam: ex,
          course: courseByCode[ex.courseCode],
          day,
          startMin,
          endMin: Math.max(startMin + 40, endMin),
        });
      }
    }

    return events;
  }

  // --- ACTIONS ---
  function registerClass(classId) {
    const cls = classById[classId];
    if (!cls) return;
    const conflict = findConflict(cls);
    if (conflict) {
      showToast(`Không thể đăng ký: trùng ${conflict.dayLabel} tiết ${conflict.overlapPeriods} với ${conflict.withClass.classCode}`);
      return;
    }
    const prev = state.selected[cls.courseCode];
    state.selected[cls.courseCode] = cls.id;
    state.hoverClassId = null;
    saveState();
    renderAll();
    if (prev && prev !== cls.id) {
      showToast(`Đã đổi ${cls.courseCode} sang lớp ${cls.classCode}`);
    } else {
      showToast(`Đã đăng ký ${cls.classCode} (${courseByCode[cls.courseCode].name})`);
    }
  }

  function unregisterCourse(courseCode) {
    const cid = state.selected[courseCode];
    if (!cid) return;
    const cls = classById[cid];
    delete state.selected[courseCode];
    state.hoverClassId = null;
    saveState();
    renderAll();
    showToast(`Đã hủy đăng ký ${cls ? cls.classCode : courseCode}`);
  }

  // --- RENDER: TOPBAR & SEMESTER STRIP ---
  function renderTopbarAndStrip() {
    const w = WEEKS[state.currentWeekIdx];
    document.getElementById('weekTitle').textContent = `Tuần ${w.weekNo}/22 · ${w.rangeLabel}`;
    const badge = document.getElementById('weekPhaseBadge');
    badge.textContent = w.phaseLabel;
    badge.className = `phase-badge phase-${w.phase}`;

    document.getElementById('btnPrevWeek').disabled = state.currentWeekIdx === 0;
    document.getElementById('btnNextWeek').disabled = state.currentWeekIdx === WEEKS.length - 1;

    document.getElementById('tabWeekView').classList.toggle('active', state.viewMode === 'week');
    document.getElementById('tabSemesterView').classList.toggle('active', state.viewMode === 'semester');
    document.getElementById('weekViewContainer').classList.toggle('hidden', state.viewMode !== 'week');
    document.getElementById('semesterViewContainer').classList.toggle('hidden', state.viewMode !== 'semester');

    // Build 5-phase 22-week strip matching HUS slide
    const groups = [
      { cls: 'pg-study',  title: 'HK2 · 2 tuần đầu', range: '18/01–31/01', weeks: WEEKS.slice(0, 2) },
      { cls: 'pg-tet',    title: 'Nghỉ Tết',         range: '01/02–14/02', weeks: WEEKS.slice(2, 4) },
      { cls: 'pg-study',  title: 'HK2 · 13 tuần',    range: '15/02–16/05', weeks: WEEKS.slice(4, 17) },
      { cls: 'pg-buffer', title: 'Dự trữ',           range: '17/05–23/05', weeks: WEEKS.slice(17, 18) },
      { cls: 'pg-exam',   title: 'Thi KTHP · 4 tuần',range: '24/05–20/06', weeks: WEEKS.slice(18, 22) },
    ];
    const strip = document.getElementById('semesterStrip');
    strip.innerHTML = groups.map(g => `
      <div class="phase-group ${g.cls}">
        <div class="phase-group-title"><span>${g.title}</span><span style="opacity:.75;font-weight:500">${g.range}</span></div>
        <div class="phase-chips">
          ${g.weeks.map(wk => {
            const hasExam = state.exams.some(ex => ex.date >= wk.startDate && ex.date <= wk.endDate);
            const active = wk.index === state.currentWeekIdx ? 'active' : '';
            return `<button class="week-chip wc-${wk.phase} ${active}" data-wk="${wk.index}" title="${wk.phaseLabel} (${wk.rangeLabel})">${wk.shortLabel}${hasExam ? '<span class="exam-dot"></span>' : ''}</button>`;
          }).join('')}
        </div>
      </div>
    `).join('');

    strip.querySelectorAll('.week-chip').forEach(btn => {
      btn.addEventListener('click', () => {
        state.currentWeekIdx = Number(btn.dataset.wk);
        if (state.viewMode !== 'week') state.viewMode = 'week';
        saveState();
        renderAll();
      });
    });
  }

  // --- RENDER: KPIs ---
  function renderKPIs() {
    const selectedEntries = Object.entries(state.selected);
    let gpaCredits = 0;
    let knbtCredits = 0;
    let totalPeriods = 0;
    let totalActualMins = 0;

    for (const [code, cid] of selectedEntries) {
      const course = courseByCode[code];
      const cls = classById[cid];
      if (!course || !cls) continue;
      if (course.isGpa) gpaCredits += cls.stc;
      else knbtCredits += cls.stc;
      for (const s of cls.sessions) {
        totalPeriods += s.periodCount;
        totalActualMins += (s.endMin - s.startMin);
      }
    }

    document.getElementById('kpiCourses').textContent = selectedEntries.length;
    document.getElementById('kpiGpaCredits').textContent = gpaCredits;
    document.getElementById('kpiKnbtCredits').textContent = knbtCredits;
    document.getElementById('kpiWeeklyHours').textContent =
      totalPeriods > 0 ? `${totalPeriods}t (${formatHours(totalActualMins)})` : '0g';
  }

  // --- RENDER: LEFT SIDEBAR COURSES ---
  function renderCourseList() {
    const listEl = document.getElementById('courseList');
    const q = state.search.trim().toLowerCase();

    const filteredCourses = COURSES.filter(c => {
      if (state.filter === 'selected' && !state.selected[c.code]) return false;
      if (state.filter === 'major' && c.category !== 'major') return false;
      if (state.filter === 'general' && c.category !== 'general') return false;
      if (state.filter === 'knbt' && c.category !== 'knbt') return false;
      if (state.filter === 'available') {
        if (state.selected[c.code]) return false;
        const hasFree = c.classes.some(cl => !findConflict(cl));
        if (!hasFree) return false;
      }
      if (!q) return true;
      if (c.code.toLowerCase().includes(q) || c.name.toLowerCase().includes(q) || c.khoi.toLowerCase().includes(q)) return true;
      return c.classes.some(cl => {
        if (cl.classCode.toLowerCase().includes(q) || cl.displayCode.toLowerCase().includes(q) || cl.nganh.toLowerCase().includes(q)) return true;
        if (cl.knbt && cl.knbt.skills.some(sk => sk.toLowerCase().includes(q))) return true;
        return cl.sessions.some(s =>
          s.room.toLowerCase().includes(q) ||
          s.dayLabel.toLowerCase().includes(q) ||
          `t${s.day}`.includes(q) ||
          s.tiet.includes(q)
        );
      });
    });

    if (filteredCourses.length === 0) {
      listEl.innerHTML = `<div style="text-align:center;color:var(--text-muted);padding:28px 12px;">Không có học phần nào khớp bộ lọc hiện tại.</div>`;
      return;
    }

    listEl.innerHTML = filteredCourses.map(c => {
      const regClassId = state.selected[c.code];
      const regClass = regClassId ? classById[regClassId] : null;
      const expanded = state.expandedCourses.has(c.code) || q.length > 0;

      const classStatuses = c.classes.map(cl => ({
        cl,
        isSel: cl.id === regClassId,
        conflict: findConflict(cl),
      }));
      const freeCount = classStatuses.filter(x => !x.conflict).length;

      let statusHtml;
      if (regClass) {
        statusHtml = `<span class="status-chip status-registered" style="background:${c.color.solid}">✓ ${escHtml(regClass.classCode)}</span>`;
      } else if (freeCount === 0) {
        statusHtml = `<span class="status-chip status-all-blocked">Trùng hết (${c.classes.length} lớp)</span>`;
      } else {
        statusHtml = `<span class="status-chip status-open">Rảnh ${freeCount}/${c.classes.length} lớp</span>`;
      }

      const visibleClasses = state.hideConflicting
        ? classStatuses.filter(x => x.isSel || !x.conflict)
        : classStatuses;

      const classesHtml = visibleClasses.length === 0
        ? `<div class="conflict-banner">Tất cả ${c.classes.length} lớp của môn này đều trùng lịch với môn đã chọn.</div>`
        : visibleClasses.map(({ cl, isSel, conflict }) => {
            let btnHtml;
            if (isSel) {
              btnHtml = `<button class="btn-reg btn-reg-remove" data-action="unreg" data-course="${c.code}">Hủy ĐK</button>`;
            } else if (conflict) {
              btnHtml = `<button class="btn-reg btn-reg-locked" disabled title="Trùng giờ học – không thể đăng ký">🔒 Trùng giờ</button>`;
            } else if (regClass) {
              btnHtml = `<button class="btn-reg btn-reg-switch" data-action="reg" data-class="${escHtml(cl.id)}">Đổi lớp</button>`;
            } else {
              btnHtml = `<button class="btn-reg btn-reg-add" data-action="reg" data-class="${escHtml(cl.id)}">Đăng ký</button>`;
            }

            const sessionsHtml = cl.sessions.map(s => `
              <div class="session-line">
                <span class="type-pill type-${s.type === 'LT/BT' ? 'LT' : s.type}">${escHtml(s.type)}</span>
                <strong>${s.dayLabel}</strong>
                <span>Tiết ${s.tiet}</span>
                <span class="session-clock">(${s.startTime}–${s.endTime})</span>
                <span class="session-room">${escHtml(s.room)}</span>
              </div>
            `).join('');

            const knbtHtml = cl.knbt ? `
              <div class="knbt-skills-box ${cl.knbt.isBS ? 'is-bs' : ''}">
                ${cl.knbt.isBS
                  ? `<div><strong>5 tuần đầu (25/01–13/03):</strong> ${escHtml(cl.knbt.skills[0])}</div>`
                  : `<div><strong>Đợt 1 (25/01–13/03):</strong> ${escHtml(cl.knbt.skills[0])}</div>
                     <div><strong>Đợt 2 (15/03–17/04):</strong> ${escHtml(cl.knbt.skills[1])}</div>
                     <div><strong>Đợt 3 (19/04–22/05):</strong> ${escHtml(cl.knbt.skills[2])}</div>`
                }
              </div>
            ` : '';

            const conflictHtml = conflict ? `
              <div class="conflict-banner">
                <span>⛔</span>
                <span>Trùng <strong>${conflict.dayLabel}</strong> tiết ${conflict.overlapPeriods} (${conflict.overlapClock}) với <strong>${escHtml(conflict.withClass.classCode)}</strong></span>
              </div>
            ` : '';

            const warnHtml = cl.warning ? `<div class="warn-inline">⚠ ${escHtml(cl.warning)}</div>` : '';

            return `
              <div class="class-item ${isSel ? 'is-selected' : ''} ${conflict ? 'is-conflict' : ''}"
                   data-hover-class="${!conflict && !isSel ? escHtml(cl.id) : ''}"
                   style="${isSel ? `border-color:${c.color.border};background:${c.color.bg}` : ''}">
                <div class="class-top">
                  <div>
                    <div class="class-code-title">${escHtml(cl.displayCode)}</div>
                    <div class="class-sub">${cl.khoa ? `K${escHtml(cl.khoa)} · ` : ''}${escHtml(cl.nganh)}${cl.ctdt ? ` (${escHtml(cl.ctdt)})` : ''} · Chỗ: ${escHtml(cl.seats)}</div>
                  </div>
                  ${btnHtml}
                </div>
                <div class="session-lines">${sessionsHtml}</div>
                ${knbtHtml}
                ${warnHtml}
                ${conflictHtml}
              </div>
            `;
          }).join('');

      return `
        <div class="course-card ${expanded ? 'expanded' : ''} ${regClass ? 'is-registered' : ''}"
             style="--course-border:${c.color.border}">
          <div class="course-header" data-toggle-course="${c.code}">
            <div class="course-color-bar" style="background:${c.color.solid}"></div>
            <div class="course-head-main">
              <div class="course-head-top">
                <span class="course-code">${c.code}</span>
                <span class="stc-tag">${c.code === 'HUS1012' ? '3 TC / BS 1 TC' : `${c.stc} TC`}</span>
                ${c.isAlreadyHK1 ? '<span class="badge-warn-mini">Đã ĐK HK1</span>' : ''}
                ${c.isRedInSource ? '<span class="badge-red-mini">Bôi đỏ TKB</span>' : ''}
                ${!c.isGpa ? '<span class="badge-green-mini">Không tính GPA</span>' : ''}
              </div>
              <div class="course-name">${escHtml(c.name)}</div>
              <div class="course-meta-row">
                <span>${escHtml(c.khoi)}</span>
                ${statusHtml}
              </div>
            </div>
            <svg class="chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="6 9 12 15 18 9"/></svg>
          </div>
          <div class="course-classes">
            <div class="course-note-box">${escHtml(c.summaryNote)}</div>
            ${classesHtml}
          </div>
        </div>
      `;
    }).join('');

    // Wire events
    listEl.querySelectorAll('[data-toggle-course]').forEach(hdr => {
      hdr.addEventListener('click', () => {
        const code = hdr.dataset.toggleCourse;
        if (state.expandedCourses.has(code)) state.expandedCourses.delete(code);
        else state.expandedCourses.add(code);
        renderCourseList();
      });
    });

    listEl.querySelectorAll('[data-action="reg"]').forEach(btn => {
      btn.addEventListener('click', e => {
        e.stopPropagation();
        registerClass(btn.dataset.class);
      });
    });

    listEl.querySelectorAll('[data-action="unreg"]').forEach(btn => {
      btn.addEventListener('click', e => {
        e.stopPropagation();
        unregisterCourse(btn.dataset.course);
      });
    });

    // Live ghost preview on calendar when hovering an available class
    listEl.querySelectorAll('.class-item[data-hover-class]').forEach(card => {
      const cid = card.dataset.hoverClass;
      if (!cid) return;
      card.addEventListener('mouseenter', () => {
        if (state.hoverClassId !== cid) {
          state.hoverClassId = cid;
          renderGhostPreview();
        }
      });
      card.addEventListener('mouseleave', () => {
        if (state.hoverClassId === cid) {
          state.hoverClassId = null;
          renderGhostPreview();
        }
      });
    });
  }

  // --- RENDER: GOOGLE CALENDAR WEEKLY VIEW ---
  function renderWeekView() {
    const w = WEEKS[state.currentWeekIdx];
    const events = getWeekEvents(state.currentWeekIdx);

    // Context Banner
    const banner = document.getElementById('weekContextBanner');
    let bannerCls = '';
    let bannerHtml = '';

    if (w.phase === 'tet') {
      bannerCls = 'banner-tet';
      bannerHtml = `<span>🏮 <strong>${w.phaseLabel}</strong> (${w.rangeLabel}) — Nghỉ Tết theo lịch trình đào tạo HUS 2026–2027.</span>
        <button class="btn btn-outline btn-sm" id="btnJumpAfterTet">Tới Tuần học 3 (15/02) →</button>`;
    } else if (w.phase === 'buffer') {
      bannerCls = 'banner-buffer';
      bannerHtml = `<span>📌 <strong>Tuần dự trữ (17/05 – 22/05/2027):</strong> Các môn chính đã xong 15 tuần (hiển thị mờ để dự phòng học bù). Lớp KNBT 3 TC học tuần cuối đến 22/05.</span>
        <button class="btn btn-outline btn-sm" id="btnJumpExam">Xem 4 tuần Thi KTHP →</button>`;
    } else if (w.phase === 'exam') {
      bannerCls = 'banner-exam';
      bannerHtml = `<span>📝 <strong>${w.phaseLabel}</strong> (${w.rangeLabel}) — Giai đoạn thi kết thúc học phần HK2 (24/05 – 19/06/2027). Bạn có thể gắn ngày thi từng môn trực tiếp lên lịch.</span>
        <button class="btn btn-primary btn-sm" id="btnOpenAddExam">+ Thêm lịch thi KTHP</button>`;
    } else {
      // Study week contextual notes (e.g., KNBT stage status)
      const knbtCid = state.selected.HUS1012;
      if (knbtCid) {
        const knbtCls = classById[knbtCid];
        if (w.weekNo === 1) {
          bannerCls = 'banner-info';
          bannerHtml = `<span>ℹ️ <strong>Tuần học 1/15:</strong> Học phần Kỹ năng bổ trợ (<strong>${escHtml(knbtCls.classCode)}</strong>) sẽ bắt đầu học từ <strong>Tuần 2 (25/01/2027)</strong> theo Công văn 4999.</span>
            <button class="btn btn-outline btn-sm" id="btnJumpW2">Xem Tuần 2 (25/01) →</button>`;
        } else if (knbtCls.knbt.isBS && w.knbtStage >= 2) {
          bannerCls = 'banner-info';
          bannerHtml = `<span>✅ Lớp bổ sung <strong>HUS1012 BS (1TC)</strong> đã hoàn thành sau 5 tuần đầu (kết thúc ngày 13/03/2027).</span>`;
        } else if (w.knbtStage > 0) {
          const stName = w.knbtStage === 1 ? 'Đợt 1 (25/01–13/03)' : w.knbtStage === 2 ? 'Đợt 2 (15/03–17/04)' : 'Đợt 3 (19/04–22/05)';
          bannerCls = 'banner-info';
          bannerHtml = `<span>🎓 <strong>KNBT ${escHtml(knbtCls.classCode)} · ${stName}:</strong> Đang học <em>${escHtml(knbtCls.knbt.skills[w.knbtStage - 1])}</em>.</span>`;
        }
      }
    }

    if (bannerHtml) {
      banner.className = `week-context-banner ${bannerCls}`;
      banner.innerHTML = bannerHtml;
      banner.querySelector('#btnJumpAfterTet')?.addEventListener('click', () => { state.currentWeekIdx = 4; saveState(); renderAll(); });
      banner.querySelector('#btnJumpExam')?.addEventListener('click', () => { state.currentWeekIdx = 18; saveState(); renderAll(); });
      banner.querySelector('#btnJumpW2')?.addEventListener('click', () => { state.currentWeekIdx = 1; saveState(); renderAll(); });
      banner.querySelector('#btnOpenAddExam')?.addEventListener('click', openExamModal);
    } else {
      banner.className = 'week-context-banner hidden';
      banner.innerHTML = '';
    }

    // Header Row (T2 - CN with exact dates + per-day class hours)
    const headerRow = document.getElementById('calHeaderRow');
    const dayTotals = {};
    for (const d of DAYS_ORDER) dayTotals[d] = { mins: 0, periods: 0, count: 0 };
    for (const ev of events) {
      if (ev.kind === 'class' && !ev.dimmed) {
        dayTotals[ev.session.day].mins += (ev.session.endMin - ev.session.startMin);
        dayTotals[ev.session.day].periods += ev.session.periodCount;
        dayTotals[ev.session.day].count += 1;
      } else if (ev.kind === 'exam') {
        dayTotals[ev.day].mins += (ev.endMin - ev.startMin);
        dayTotals[ev.day].count += 1;
      }
    }

    const totalWeekMins = Object.values(dayTotals).reduce((a, b) => a + b.mins, 0);
    const totalWeekPeriods = Object.values(dayTotals).reduce((a, b) => a + b.periods, 0);

    headerRow.innerHTML = `
      <div class="cal-gutter-head">
        <span>Giờ / Tiết</span>
        <span style="color:var(--blue);font-size:10px;margin-top:2px">${totalWeekPeriods ? `${totalWeekPeriods}t · ${formatHours(totalWeekMins)}` : 'GMT+7'}</span>
      </div>
      ${DAYS_ORDER.map((day, idx) => {
        const dateIso = addDaysIso(w.startDate, idx);
        const dt = dayTotals[day];
        const isWknd = day >= 7;
        return `
          <div class="cal-day-head ${isWknd ? 'is-weekend' : ''} ${dt.count > 0 ? 'has-classes' : ''}">
            <div class="cal-day-name">${DAY_NAMES[day]}</div>
            <div class="cal-day-date">${formatDM(dateIso)}</div>
            <div class="cal-day-hours">${dt.count > 0 ? (dt.periods > 0 ? `${dt.periods} tiết · ${formatHours(dt.mins)}` : `Thi · ${formatHours(dt.mins)}`) : '—'}</div>
          </div>
        `;
      }).join('')}
    `;

    // Main Time Grid Body
    const body = document.getElementById('calGridBody');
    body.style.height = `${GRID_HEIGHT}px`;

    // Time Gutter Labels (exact HUS period start times + period number)
    const gutterLabelsHtml = PERIODS.map(p => {
      const top = (p.startMin - START_MIN) * PX_PER_MIN;
      return `
        <div class="time-slot-label" style="top:${top}px">
          <span class="t-clock">${p.start}</span>
          <span class="t-period">Tiết ${p.p}</span>
        </div>
      `;
    }).join('') + `
      <div class="time-slot-label" style="top:${(1110 - START_MIN) * PX_PER_MIN - 14}px">
        <span class="t-clock">18:30</span>
      </div>
    `;

    // Horizontal lines & lunch band (12:30 - 13:00 = 750..780)
    const periodLinesHtml = PERIODS.map(p => {
      const top = (p.startMin - START_MIN) * PX_PER_MIN;
      return `<div class="grid-hour-line" style="top:${top}px"></div>`;
    }).join('');
    const lunchTop = (750 - START_MIN) * PX_PER_MIN;
    const lunchHeight = (780 - 750) * PX_PER_MIN;

    const colsHtml = DAYS_ORDER.map(day => {
      const dayEvents = events.filter(ev => (ev.kind === 'class' ? ev.session.day : ev.day) === day);
      const eventsHtml = dayEvents.map(ev => {
        if (ev.kind === 'exam') {
          const top = (ev.startMin - START_MIN) * PX_PER_MIN;
          const height = Math.max(36, (ev.endMin - ev.startMin) * PX_PER_MIN - 2);
          return `
            <div class="cal-event is-exam" style="top:${top}px;height:${height}px" data-exam-id="${escHtml(ev.exam.id)}">
              <div class="ev-top">
                <span class="ev-code">📝 THI · ${escHtml(ev.exam.courseCode)}</span>
                <span class="ev-type">KTHP</span>
              </div>
              <div class="ev-title">${escHtml(ev.course ? ev.course.name : ev.exam.courseCode)}</div>
              <div class="ev-meta">
                <span>${escHtml(ev.exam.startTime)}–${escHtml(ev.exam.endTime)}</span>
                <span class="ev-room">${escHtml(ev.exam.room)}</span>
              </div>
            </div>
          `;
        }
        const s = ev.session;
        const c = ev.course;
        const top = (s.startMin - START_MIN) * PX_PER_MIN;
        const height = Math.max(38, (s.endMin - s.startMin) * PX_PER_MIN - 2);
        return `
          <div class="cal-event ${ev.dimmed ? 'is-dimmed' : ''}"
               data-event-class="${escHtml(ev.cls.id)}"
               style="top:${top}px;height:${height}px;background:${c.color.bg};border-left-color:${c.color.border};color:${c.color.text}">
            <div class="ev-top">
              <span class="ev-code">${escHtml(ev.cls.classCode)}</span>
              <span class="ev-type">${escHtml(s.type)}</span>
            </div>
            <div class="ev-title">${escHtml(ev.title)}</div>
            <div class="ev-meta">
              <span>${s.startTime}–${s.endTime} · T${s.tiet}</span>
              <span class="ev-room">${escHtml(s.room)}</span>
            </div>
          </div>
        `;
      }).join('');

      return `
        <div class="day-col ${day >= 7 ? 'is-weekend' : ''}" data-day-col="${day}">
          ${periodLinesHtml}
          <div class="grid-lunch-band" style="top:${lunchTop}px;height:${lunchHeight}px">${day === 4 ? 'Nghỉ trưa · 12:30 – 13:00 (30 phút)' : ''}</div>
          ${eventsHtml}
        </div>
      `;
    }).join('');

    const tetOverlayHtml = w.phase === 'tet' ? `
      <div class="tet-overlay">
        <div style="font-size:38px">🧧</div>
        <h3>Nghỉ Tết Nguyên Đán 2027</h3>
        <p><strong>${w.phaseLabel}</strong> (${w.rangeLabel}). Lịch học HK2 sẽ tiếp tục trở lại từ <strong>Thứ 2, ngày 15/02/2027 (Tuần học 3/15)</strong>.</p>
        <button class="btn btn-primary" id="btnOverlayAfterTet">Chuyển sang Tuần học 3 (15/02/2027) →</button>
      </div>
    ` : '';

    body.innerHTML = `<div class="time-gutter">${gutterLabelsHtml}</div>${colsHtml}${tetOverlayHtml}`;

    body.querySelector('#btnOverlayAfterTet')?.addEventListener('click', () => {
      state.currentWeekIdx = 4;
      saveState();
      renderAll();
    });

    body.querySelectorAll('.cal-event[data-event-class]').forEach(el => {
      el.addEventListener('click', () => openClassDetailModal(el.dataset.eventClass));
    });
    body.querySelectorAll('.cal-event[data-exam-id]').forEach(el => {
      el.addEventListener('click', () => openExamDetailModal(el.dataset.examId));
    });

    renderGhostPreview();
  }

  function renderGhostPreview() {
    document.querySelectorAll('.cal-event.is-ghost').forEach(el => el.remove());
    if (state.viewMode !== 'week' || !state.hoverClassId) return;
    const w = WEEKS[state.currentWeekIdx];
    if (w.phase === 'tet' || w.phase === 'exam') return;

    const cls = classById[state.hoverClassId];
    if (!cls) return;
    const course = courseByCode[cls.courseCode];

    for (const s of cls.sessions) {
      const col = document.querySelector(`.day-col[data-day-col="${s.day}"]`);
      if (!col) continue;
      const top = (s.startMin - START_MIN) * PX_PER_MIN;
      const height = Math.max(38, (s.endMin - s.startMin) * PX_PER_MIN - 2);
      const ghost = document.createElement('div');
      ghost.className = 'cal-event is-ghost';
      ghost.style.top = `${top}px`;
      ghost.style.height = `${height}px`;
      ghost.innerHTML = `
        <div class="ev-top">
          <span class="ev-code">👁 ${escHtml(cls.classCode)}</span>
          <span class="ev-type">${escHtml(s.type)}</span>
        </div>
        <div class="ev-title">${escHtml(course.name)}</div>
        <div class="ev-meta">
          <span>${s.startTime}–${s.endTime} · T${s.tiet}</span>
          <span class="ev-room">${escHtml(s.room)}</span>
        </div>
      `;
      col.appendChild(ghost);
    }
  }

  // --- RENDER: FULL SEMESTER ROADMAP VIEW (18/01 -> 20/06) ---
  function renderSemesterView() {
    const container = document.getElementById('semesterRoadmap');
    const selectedEntries = Object.entries(state.selected);

    const rowsHtml = selectedEntries.length === 0
      ? `<tr><td colspan="23" style="padding:28px;color:var(--text-muted)">Chưa đăng ký học phần nào. Hãy chọn môn học ở thanh bên trái để xem lộ trình toàn kỳ nối liền tới kỳ thi KTHP.</td></tr>`
      : selectedEntries.map(([code, cid]) => {
          const course = courseByCode[code];
          const cls = classById[cid];
          const cells = WEEKS.map(wk => {
            if (wk.phase === 'tet') return `<td style="background:#fffbeb;color:#d97706;font-size:10px">Tết</td>`;
            if (wk.phase === 'exam') {
              const ex = state.exams.find(e => e.courseCode === code && e.date >= wk.startDate && e.date <= wk.endDate);
              if (ex) {
                return `<td style="background:#fef2f2"><div class="gantt-bar" style="background:#dc2626" title="Thi ${formatDMY(ex.date)} ${ex.startTime}–${ex.endTime} (${ex.room})">THI</div></td>`;
              }
              return `<td style="background:#fff5f5;color:#fca5a5;font-size:10px">·</td>`;
            }
            if (code === 'HUS1012') {
              if (wk.knbtStage === 0 || !cls.knbt.activeStages.includes(wk.knbtStage)) {
                return `<td class="gantt-empty">—</td>`;
              }
              const stageColors = { 1: '#059669', 2: '#0d9488', 3: '#0284c7' };
              return `<td><div class="gantt-bar" style="background:${stageColors[wk.knbtStage]}" title="${escHtml(cls.knbt.skills[wk.knbtStage - 1])}">KN${wk.knbtStage}</div></td>`;
            }
            if (wk.phase === 'buffer') {
              return `<td style="background:#f5f3ff;color:#8b5cf6;font-size:10px" title="Tuần dự trữ / học bù">DT</td>`;
            }
            return `<td><div class="gantt-bar" style="background:${course.color.solid}">${wk.studyWeek}</div></td>`;
          }).join('');

          return `
            <tr>
              <td class="col-course">
                <strong style="color:${course.color.text}">${escHtml(cls.classCode)}</strong> · ${cls.stc} TC
                <div style="font-size:10.5px;color:var(--text-muted)">${escHtml(course.name)}</div>
              </td>
              ${cells}
            </tr>
          `;
        }).join('');

    const summaryCardsHtml = selectedEntries.map(([code, cid]) => {
      const c = courseByCode[code];
      const cl = classById[cid];
      const exList = state.exams.filter(e => e.courseCode === code);
      return `
        <div class="reg-summary-item" style="border-left-color:${c.color.border}">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px">
            <strong>${escHtml(cl.classCode)} · ${escHtml(c.name)}</strong>
            <span class="stc-tag">${cl.stc} TC</span>
          </div>
          <div style="margin-top:6px;display:flex;flex-direction:column;gap:3px">
            ${cl.sessions.map(s => `<div style="font-size:11.5px;color:#334155"><strong>${s.dayLabel}</strong> · Tiết ${s.tiet} (${s.startTime}–${s.endTime}) · Phòng <strong>${escHtml(s.room)}</strong> [${escHtml(s.type)}]</div>`).join('')}
          </div>
          ${cl.knbt ? `<div style="margin-top:6px;font-size:11px;color:#065f46">Tổ hợp <strong>${cl.knbt.combo}</strong>: ${cl.knbt.isBS ? cl.knbt.skills[0] + ' (5 tuần đầu)' : cl.knbt.skills.join(' → ')}</div>` : ''}
          ${exList.length ? `<div style="margin-top:6px;font-size:11px;color:#b91c1c;font-weight:600">📝 Lịch thi KTHP: ${exList.map(e => `${formatDMY(e.date)} (${e.startTime}–${e.endTime}, ${e.room})`).join('; ')}</div>` : ''}
        </div>
      `;
    }).join('');

    container.innerHTML = `
      <div class="roadmap-card">
        <h3>
          <span>📅 Lộ trình toàn học kỳ II (2026–2027): 18/01/2027 → 20/06/2027 (22 tuần nối liền đến hết Thi KTHP)</span>
          <button class="btn btn-primary btn-sm" id="btnRoadmapAddExam">+ Gắn lịch thi KTHP</button>
        </h3>
        <div class="gantt-wrap">
          <table class="gantt-table">
            <thead>
              <tr>
                <th rowspan="2" class="col-course">Học phần đã đăng ký</th>
                <th colspan="2" class="gantt-phase-study">HK2 · 2 tuần đầu<br/><span style="font-weight:500">18/01 – 31/01</span></th>
                <th colspan="2" class="gantt-phase-tet">Nghỉ Tết<br/><span style="font-weight:500">01/02 – 14/02</span></th>
                <th colspan="13" class="gantt-phase-study">Học kỳ 2 · 13 tuần học<br/><span style="font-weight:500">15/02 – 16/05/2027</span></th>
                <th colspan="1" class="gantt-phase-buffer">Dự trữ<br/><span style="font-weight:500">17–23/05</span></th>
                <th colspan="4" class="gantt-phase-exam">Thi KTHP · 4 tuần<br/><span style="font-weight:500">24/05 – 20/06/2027</span></th>
              </tr>
              <tr>
                ${WEEKS.map(wk => `<th><button class="gantt-wk-btn" data-jump-wk="${wk.index}" title="${wk.rangeLabel}">${wk.shortLabel}</button></th>`).join('')}
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>
        </div>
        <div style="margin-top:8px;font-size:11.5px;color:var(--text-muted)">
          Mẹo: Bấm vào bất kỳ nhãn tuần nào (<code>T1</code>..<code>Thi 4</code>) để nhảy thẳng sang lịch tuần Google Calendar của tuần đó. Riêng <strong>HUS1012</strong> tự động chia đúng 3 đợt 5 tuần (<code>KN1</code>: 25/01–13/03, <code>KN2</code>: 15/03–17/04, <code>KN3</code>: 19/04–22/05).
        </div>
      </div>

      <div class="roadmap-card">
        <h3>📋 Tổng hợp các lớp đã đăng ký (${selectedEntries.length} học phần)</h3>
        ${selectedEntries.length === 0
          ? `<div style="color:var(--text-muted);font-size:12.5px">Chưa có môn nào được chọn.</div>`
          : `<div class="reg-summary-grid">${summaryCardsHtml}</div>`
        }
      </div>
    `;

    container.querySelectorAll('[data-jump-wk]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.currentWeekIdx = Number(btn.dataset.jumpWk);
        state.viewMode = 'week';
        saveState();
        renderAll();
      });
    });
    container.querySelector('#btnRoadmapAddExam')?.addEventListener('click', openExamModal);
  }

  // --- MODALS ---
  function openClassDetailModal(classId) {
    const cls = classById[classId];
    if (!cls) return;
    const course = courseByCode[cls.courseCode];
    document.getElementById('modalColorDot').style.background = course.color.solid;
    document.getElementById('modalTitle').textContent = `${cls.classCode} — ${course.name}`;
    document.getElementById('modalSub').textContent = `${course.code} · ${cls.stc} tín chỉ · ${course.khoi}`;

    const sessionsList = cls.sessions.map(s =>
      `<div>• <strong>${DAY_NAMES[s.day]}</strong> · Tiết ${s.tiet} (<strong>${s.startTime}–${s.endTime}</strong>) · Phòng <strong>${escHtml(s.room)}</strong> · Loại: ${escHtml(s.type)} (STT ${s.stt})</div>`
    ).join('');

    const knbtSection = cls.knbt ? `
      <div class="detail-row">
        <div class="detail-label">Tổ hợp KNBT</div>
        <div class="detail-val">
          Tổ hợp <strong>${cls.knbt.combo}</strong> (${cls.knbt.isBS ? '1 TC · 5 tuần đầu' : '3 TC · 15 tuần'})<br/>
          ${cls.knbt.isBS
            ? `• 5 tuần đầu (25/01–13/03): ${escHtml(cls.knbt.skills[0])}`
            : `• 5 tuần đầu (25/01–13/03): ${escHtml(cls.knbt.skills[0])}<br/>• 5 tuần giữa (15/03–17/04): ${escHtml(cls.knbt.skills[1])}<br/>• 5 tuần cuối (19/04–22/05): ${escHtml(cls.knbt.skills[2])}`
          }
        </div>
      </div>
    ` : '';

    document.getElementById('modalBody').innerHTML = `
      <div class="detail-row"><div class="detail-label">Lịch học / tuần</div><div class="detail-val">${sessionsList}</div></div>
      <div class="detail-row"><div class="detail-label">Khóa / Ngành</div><div class="detail-val">${cls.khoa ? `K${escHtml(cls.khoa)} · ` : ''}${escHtml(cls.nganh)} (${escHtml(cls.ctdt)})</div></div>
      <div class="detail-row"><div class="detail-label">Số chỗ mở</div><div class="detail-val">${escHtml(cls.seats)} · Ngôn ngữ: ${escHtml(cls.lang)}</div></div>
      <div class="detail-row"><div class="detail-label">Giai đoạn học</div><div class="detail-val">${cls.knbt ? (cls.knbt.isBS ? '25/01 – 13/03/2027 (5 tuần, trừ 2 tuần Tết)' : '25/01 – 22/05/2027 (15 tuần, trừ 2 tuần Tết)') : '18/01 – 15/05/2027 (15 tuần học, nghỉ Tết 01/02–14/02)'}</div></div>
      ${knbtSection}
      ${cls.warning ? `<div class="warn-inline">⚠ ${escHtml(cls.warning)}</div>` : ''}
      <div class="course-note-box">${escHtml(course.summaryNote)}</div>
    `;

    document.getElementById('modalFooter').innerHTML = `
      <button class="btn btn-ghost-danger" id="btnModalUnreg">Hủy đăng ký môn này</button>
      <button class="btn btn-outline" id="btnModalCloseBtn">Đóng</button>
    `;
    document.getElementById('btnModalUnreg').addEventListener('click', () => {
      unregisterCourse(course.code);
      closeModal('eventModal');
    });
    document.getElementById('btnModalCloseBtn').addEventListener('click', () => closeModal('eventModal'));
    document.getElementById('eventModal').classList.remove('hidden');
  }

  function openExamDetailModal(examId) {
    const ex = state.exams.find(e => e.id === examId);
    if (!ex) return;
    const course = courseByCode[ex.courseCode];
    document.getElementById('modalColorDot').style.background = '#dc2626';
    document.getElementById('modalTitle').textContent = `Thi KTHP · ${ex.courseCode} (${course ? course.name : ''})`;
    document.getElementById('modalSub').textContent = `Ngày thi: ${formatDMY(ex.date)}`;
    document.getElementById('modalBody').innerHTML = `
      <div class="detail-row"><div class="detail-label">Thời gian</div><div class="detail-val">${escHtml(ex.startTime)} – ${escHtml(ex.endTime)}</div></div>
      <div class="detail-row"><div class="detail-label">Phòng thi</div><div class="detail-val">${escHtml(ex.room)}</div></div>
      <div class="detail-row"><div class="detail-label">Ghi chú</div><div class="detail-val">${escHtml(ex.note || '—')}</div></div>
    `;
    document.getElementById('modalFooter').innerHTML = `
      <button class="btn btn-ghost-danger" id="btnDelExam">Xóa lịch thi này</button>
      <button class="btn btn-outline" id="btnModalCloseBtn">Đóng</button>
    `;
    document.getElementById('btnDelExam').addEventListener('click', () => {
      state.exams = state.exams.filter(e => e.id !== examId);
      saveState();
      renderAll();
      closeModal('eventModal');
      showToast('Đã xóa lịch thi KTHP');
    });
    document.getElementById('btnModalCloseBtn').addEventListener('click', () => closeModal('eventModal'));
    document.getElementById('eventModal').classList.remove('hidden');
  }

  function openExamModal() {
    const select = document.getElementById('examCourseSelect');
    const regCodes = Object.keys(state.selected);
    const list = regCodes.length > 0 ? regCodes.map(c => courseByCode[c]) : COURSES;
    select.innerHTML = list.map(c => `<option value="${c.code}">${c.code} — ${escHtml(c.name)}</option>`).join('');
    document.getElementById('examModal').classList.remove('hidden');
  }

  function openInfoModal() {
    document.getElementById('infoModalBody').innerHTML = `
      <h4 style="font-size:13.5px;color:#0f172a">1. Lịch 4 đợt đăng ký học phần HK2 (2026–2027)</h4>
      <table class="info-table">
        <thead><tr><th>Đợt</th><th>Bắt đầu</th><th>Kết thúc</th></tr></thead>
        <tbody>
          ${REG_WINDOWS.map(r => `<tr><td><strong>${r.dot}</strong></td><td>${r.start}</td><td>${r.end}</td></tr>`).join('')}
        </tbody>
      </table>
      <h4 style="font-size:13.5px;color:#0f172a;margin-top:6px">2. Khung giờ 12 tiết học chuẩn HUS (50 phút/tiết, nghỉ trưa 30 phút)</h4>
      <table class="info-table">
        <thead><tr><th>Buổi</th><th>Tiết</th><th>Giờ học</th><th>Nghỉ sau tiết</th></tr></thead>
        <tbody>
          ${PERIODS.map(p => `<tr><td>${p.buoi}</td><td><strong>Tiết ${p.p}</strong></td><td>${p.start} – ${p.end}</td><td>${p.breakAfter > 0 ? `${p.breakAfter} phút` : 'Kết thúc ca'}</td></tr>`).join('')}
        </tbody>
      </table>
      <h4 style="font-size:13.5px;color:#0f172a;margin-top:6px">3. Mốc lịch trình đào tạo HK2 (2026–2027)</h4>
      <div style="font-size:12.2px;color:#334155;line-height:1.6">
        • <strong>2 tuần đầu HK2:</strong> 18/01/2027 – 31/01/2027 (KNBT bắt đầu từ 25/01)<br/>
        • <strong>Nghỉ Tết Nguyên Đán (2 tuần):</strong> 01/02/2027 – 14/02/2027<br/>
        • <strong>13 tuần học tiếp theo:</strong> 15/02/2027 – 15/05/2027 (đủ 15 tuần học)<br/>
        • <strong>Tuần dự trữ (1 tuần):</strong> 17/05/2027 – 22/05/2027 (KNBT 3 TC học tuần cuối)<br/>
        • <strong>Thi kết thúc học phần (4 tuần):</strong> 24/05/2027 – 19/06/2027
      </div>
    `;
    document.getElementById('infoModal').classList.remove('hidden');
  }

  function closeModal(id) {
    document.getElementById(id).classList.add('hidden');
  }

  // --- EXPORT .ICS FOR REAL GOOGLE CALENDAR ---
  function exportIcs() {
    const selectedEntries = Object.entries(state.selected);
    if (selectedEntries.length === 0 && state.exams.length === 0) {
      showToast('Hãy đăng ký ít nhất 1 môn học trước khi xuất file .ics!');
      return;
    }

    const lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//HUS Calendar HK2 2026-2027//VI',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      'X-WR-CALNAME:TKB HUS HK2 (2026-2027)',
      'X-WR-TIMEZONE:Asia/Ho_Chi_Minh',
    ];

    const fmtDt = (isoDate, hhmm) => isoDate.replace(/-/g, '') + 'T' + hhmm.replace(':', '') + '00';
    let uidCounter = 1;

    for (const wk of WEEKS) {
      const evs = getWeekEvents(wk.index);
      for (const ev of evs) {
        if (ev.kind === 'class' && !ev.dimmed) {
          const dayOffset = ev.session.day - 2; // 2->0 (Mon) .. 8->6 (Sun)
          const dateIso = addDaysIso(wk.startDate, dayOffset);
          lines.push('BEGIN:VEVENT');
          lines.push(`UID:hus-hk2-2027-${uidCounter++}@local`);
          lines.push(`DTSTART;TZID=Asia/Ho_Chi_Minh:${fmtDt(dateIso, ev.session.startTime)}`);
          lines.push(`DTEND;TZID=Asia/Ho_Chi_Minh:${fmtDt(dateIso, ev.session.endTime)}`);
          lines.push(`SUMMARY:${ev.cls.classCode} [${ev.session.type}] - ${ev.title}`);
          lines.push(`LOCATION:${ev.session.room} - 334 Nguyễn Trãi`);
          lines.push(`DESCRIPTION:MHP: ${ev.course.code} (${ev.cls.stc} TC) | Tiết ${ev.session.tiet} | ${wk.phaseLabel}`);
          lines.push('END:VEVENT');
        } else if (ev.kind === 'exam') {
          lines.push('BEGIN:VEVENT');
          lines.push(`UID:hus-hk2-2027-exam-${uidCounter++}@local`);
          lines.push(`DTSTART;TZID=Asia/Ho_Chi_Minh:${fmtDt(ev.exam.date, ev.exam.startTime)}`);
          lines.push(`DTEND;TZID=Asia/Ho_Chi_Minh:${fmtDt(ev.exam.date, ev.exam.endTime)}`);
          lines.push(`SUMMARY:[THI KTHP] ${ev.exam.courseCode} - ${ev.course ? ev.course.name : ''}`);
          lines.push(`LOCATION:${ev.exam.room}`);
          lines.push(`DESCRIPTION:${ev.exam.note || 'Thi kết thúc học phần HK2 2026-2027'}`);
          lines.push('END:VEVENT');
        }
      }
    }

    // Add all-day milestone markers for Tết & Thi KTHP
    lines.push('BEGIN:VEVENT', 'UID:hus-hk2-2027-tet@local', 'DTSTART;VALUE=DATE:20270201', 'DTEND;VALUE=DATE:20270215', 'SUMMARY:Nghỉ Tết Nguyên Đán HUS (2 tuần)', 'END:VEVENT');
    lines.push('BEGIN:VEVENT', 'UID:hus-hk2-2027-kthp-window@local', 'DTSTART;VALUE=DATE:20270524', 'DTEND;VALUE=DATE:20270620', 'SUMMARY:Giai đoạn Thi KTHP HK2 HUS (4 tuần)', 'END:VEVENT');
    lines.push('END:VCALENDAR');

    const blob = new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'TKB_HUS_HK2_2026_2027.ics';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast('Đã xuất file TKB_HUS_HK2_2026_2027.ics (nhập trực tiếp vào Google Calendar)!');
  }

  function renderAll() {
    renderTopbarAndStrip();
    renderKPIs();
    renderCourseList();
    if (state.viewMode === 'week') renderWeekView();
    else renderSemesterView();
  }

  // --- INIT LISTENERS ---
  function init() {
    loadState();

    document.getElementById('btnToggleSidebar').addEventListener('click', () => {
      document.getElementById('sidebar').classList.toggle('collapsed');
    });
    document.getElementById('btnJumpStart').addEventListener('click', () => {
      state.currentWeekIdx = 0;
      state.viewMode = 'week';
      saveState();
      renderAll();
    });
    document.getElementById('btnPrevWeek').addEventListener('click', () => {
      if (state.currentWeekIdx > 0) {
        state.currentWeekIdx--;
        saveState();
        renderAll();
      }
    });
    document.getElementById('btnNextWeek').addEventListener('click', () => {
      if (state.currentWeekIdx < WEEKS.length - 1) {
        state.currentWeekIdx++;
        saveState();
        renderAll();
      }
    });
    document.getElementById('tabWeekView').addEventListener('click', () => {
      state.viewMode = 'week';
      renderAll();
    });
    document.getElementById('tabSemesterView').addEventListener('click', () => {
      state.viewMode = 'semester';
      renderAll();
    });
    document.getElementById('btnRegInfo').addEventListener('click', openInfoModal);
    document.getElementById('btnExportIcs').addEventListener('click', exportIcs);
    document.getElementById('btnResetAll').addEventListener('click', () => {
      if (Object.keys(state.selected).length === 0 && state.exams.length === 0) return;
      state.selected = {};
      state.exams = [];
      saveState();
      renderAll();
      showToast('Đã xóa toàn bộ môn đã chọn');
    });

    const searchInput = document.getElementById('searchInput');
    const clearBtn = document.getElementById('btnClearSearch');
    searchInput.addEventListener('input', () => {
      state.search = searchInput.value;
      clearBtn.classList.toggle('hidden', !state.search);
      renderCourseList();
    });
    clearBtn.addEventListener('click', () => {
      searchInput.value = '';
      state.search = '';
      clearBtn.classList.add('hidden');
      renderCourseList();
    });

    document.querySelectorAll('#filterPills .pill').forEach(pill => {
      pill.addEventListener('click', () => {
        document.querySelectorAll('#filterPills .pill').forEach(p => p.classList.remove('active'));
        pill.classList.add('active');
        state.filter = pill.dataset.filter;
        renderCourseList();
      });
    });

    document.getElementById('chkHideConflicting').addEventListener('change', e => {
      state.hideConflicting = e.target.checked;
      renderCourseList();
    });

    // Modals close
    document.getElementById('btnCloseEventModal').addEventListener('click', () => closeModal('eventModal'));
    document.getElementById('btnCloseExamModal').addEventListener('click', () => closeModal('examModal'));
    document.getElementById('btnCancelExam').addEventListener('click', () => closeModal('examModal'));
    document.getElementById('btnCloseInfoModal').addEventListener('click', () => closeModal('infoModal'));
    document.getElementById('btnOkInfoModal').addEventListener('click', () => closeModal('infoModal'));
    ['eventModal', 'examModal', 'infoModal'].forEach(id => {
      document.getElementById(id).addEventListener('click', e => {
        if (e.target.id === id) closeModal(id);
      });
    });

    // Exam form submit
    document.getElementById('examForm').addEventListener('submit', e => {
      e.preventDefault();
      const courseCode = document.getElementById('examCourseSelect').value;
      const date = document.getElementById('examDateInput').value;
      const startTime = document.getElementById('examStartInput').value;
      const endTime = document.getElementById('examEndInput').value;
      const room = document.getElementById('examRoomInput').value.trim() || 'Chưa công bố';
      const note = document.getElementById('examNoteInput').value.trim();

      if (timeStrToMin(endTime) <= timeStrToMin(startTime)) {
        showToast('Giờ kết thúc thi phải sau giờ bắt đầu!');
        return;
      }

      state.exams.push({
        id: 'ex_' + Date.now(),
        courseCode,
        date,
        startTime,
        endTime,
        room,
        note,
      });

      // Jump calendar to the week of that exam
      const wkIdx = WEEKS.findIndex(wk => date >= wk.startDate && date <= wk.endDate);
      if (wkIdx >= 0) state.currentWeekIdx = wkIdx;

      saveState();
      closeModal('examModal');
      renderAll();
      showToast(`Đã thêm lịch thi KTHP ${courseCode} ngày ${formatDMY(date)}`);
    });

    renderAll();
  }

  document.addEventListener('DOMContentLoaded', init);
})();
