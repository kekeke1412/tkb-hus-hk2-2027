(() => {
  const { PERIODS, WEEKS, COURSES, REG_WINDOWS, MEMBERS } = window.HUS_DATA;

  const STORAGE_KEY_V3 = 'hus_tkb_hk2_2026_2027_2x18_v3';
  const STORAGE_KEY_V2 = 'hus_tkb_hk2_2026_2027_2x18_v2';
  const STORAGE_KEY_V1 = 'hus_tkb_hk2_2026_2027_v1';
  const CLOUD_SYNCED_FLAG = 'hus_tkb_2x18_cloud_migrated_v1';

  const SUPABASE_URL = 'https://wkhunkozrvlkbofhwnco.supabase.co';
  const SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6IndraHVua296cnZsa2JvZmh3bmNvIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTg0NjU2MzksImV4cCI6MjExNDA0MTYzOX0.9fvlh2wLtMS5ZMFl5rjLLSad8pCwbjpozqGRf8L54RM';
  const sb = window.supabase ? window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY) : null;

  const DEFAULT_2X18_SELECTED = {
    PHY2304: 'PHY2304__PHY2304 7__K70_KHVL',
    PHY2206: 'PHY2206__PHY2206 2__K70_KHVL',
    PHY1440: 'PHY1440__PHY1440 3__K70',
    PHY1341: 'PHY1341__PHY1341__906',
  };
  const START_MIN = 420; // 07:00
  const END_MIN = 1110;  // 18:30
  const PX_PER_MIN = 1.2;
  const GRID_HEIGHT = (END_MIN - START_MIN) * PX_PER_MIN; // 828px

  const DAY_NAMES = { 2: 'Thứ 2', 3: 'Thứ 3', 4: 'Thứ 4', 5: 'Thứ 5', 6: 'Thứ 6', 7: 'Thứ 7', 8: 'Chủ Nhật' };
  const DAYS_ORDER = [2, 3, 4, 5, 6, 7, 8];

  // Distinct pastel avatar palettes for each of the 16 members of 2X18
  const AVATAR_PALETTES = [
    { bg: '#DBEAFE', fg: '#1D4ED8' }, { bg: '#FCE7F3', fg: '#BE185D' },
    { bg: '#D1FAE5', fg: '#047857' }, { bg: '#FEF3C7', fg: '#B45309' },
    { bg: '#EDE9FE', fg: '#6D28D9' }, { bg: '#CFFAFE', fg: '#0E7490' },
    { bg: '#FFE4E6', fg: '#BE123C' }, { bg: '#E0E7FF', fg: '#4338CA' },
    { bg: '#DCFCE7', fg: '#15803D' }, { bg: '#FFEDD5', fg: '#C2410C' },
    { bg: '#F3E8FF', fg: '#7E22CE' }, { bg: '#CCFBF1', fg: '#0F766E' },
    { bg: '#FEE2E2', fg: '#B91C1C' }, { bg: '#E0F2FE', fg: '#0369A1' },
    { bg: '#FEF9C3', fg: '#A16207' }, { bg: '#ECFCCB', fg: '#4D7C0F' },
  ];
  function getAvatarPalette(memberId) {
    const idx = MEMBERS.findIndex(m => m.id === memberId);
    return AVATAR_PALETTES[(idx >= 0 ? idx : 0) % AVATAR_PALETTES.length];
  }

  // Lookup maps
  const courseByCode = {};
  const classById = {};
  const memberById = {};
  for (const c of COURSES) {
    courseByCode[c.code] = c;
    for (const cl of c.classes) classById[cl.id] = cl;
  }
  for (const m of MEMBERS) memberById[m.id] = m;

  function makeEmptyMemberData() {
    return { selected: { ...DEFAULT_2X18_SELECTED }, exams: [] };
  }

  // Application state
  const state = {
    activeMemberId: 'm06', // Default to Phạm Bá Hưng (owner)
    membersData: {},       // { [memberId]: { selected: { [courseCode]: classId }, exams: [] } }
    currentWeekIdx: 0,     // 0..21 (default W01: 18/01/2027)
    viewMode: 'week',      // 'week' | 'semester' | 'dashboard'
    filter: 'all',
    search: '',
    hideConflicting: false,
    expandedCourses: new Set(['PHY2304', 'PHY1440']),
    hoverClassId: null,
    dashFilter: 'all',     // 'all' | 'active' | 'shared'
    dashSearch: '',
  };

  for (const m of MEMBERS) state.membersData[m.id] = makeEmptyMemberData();

  function getActiveMember() {
    return memberById[state.activeMemberId] || MEMBERS[0];
  }

  function getMemberData(memberId = state.activeMemberId) {
    if (!state.membersData[memberId]) state.membersData[memberId] = makeEmptyMemberData();
    return state.membersData[memberId];
  }

  function sanitizeSelected(obj) {
    const out = {};
    if (obj && typeof obj === 'object') {
      for (const [code, cid] of Object.entries(obj)) {
        if (courseByCode[code] && classById[cid]) out[code] = cid;
      }
    }
    return out;
  }

  function loadState() {
    try {
      const rawV3 = localStorage.getItem(STORAGE_KEY_V3);
      if (rawV3) {
        const saved = JSON.parse(rawV3);
        if (saved.activeMemberId && memberById[saved.activeMemberId]) {
          state.activeMemberId = saved.activeMemberId;
        }
        if (saved.membersData && typeof saved.membersData === 'object') {
          for (const m of MEMBERS) {
            const md = saved.membersData[m.id];
            if (md) {
              state.membersData[m.id] = {
                selected: sanitizeSelected(md.selected),
                exams: Array.isArray(md.exams) ? md.exams : [],
              };
            }
          }
        }
        if (typeof saved.currentWeekIdx === 'number' && saved.currentWeekIdx >= 0 && saved.currentWeekIdx < WEEKS.length) {
          state.currentWeekIdx = saved.currentWeekIdx;
        }
        return;
      }

      // Migrate from v2 (or v1) and apply the 4 common 2X18 courses to all 16 members
      const rawPrev = localStorage.getItem(STORAGE_KEY_V2) || localStorage.getItem(STORAGE_KEY_V1);
      if (rawPrev) {
        const saved = JSON.parse(rawPrev);
        if (saved.activeMemberId && memberById[saved.activeMemberId]) {
          state.activeMemberId = saved.activeMemberId;
        }
        if (saved.membersData && typeof saved.membersData === 'object') {
          for (const m of MEMBERS) {
            const md = saved.membersData[m.id];
            const prevSel = md ? sanitizeSelected(md.selected) : {};
            state.membersData[m.id] = {
              selected: { ...prevSel, ...DEFAULT_2X18_SELECTED },
              exams: md && Array.isArray(md.exams) ? md.exams : [],
            };
          }
        } else if (saved.selected) {
          state.membersData.m06 = {
            selected: { ...sanitizeSelected(saved.selected), ...DEFAULT_2X18_SELECTED },
            exams: Array.isArray(saved.exams) ? saved.exams : [],
          };
        }
        if (typeof saved.currentWeekIdx === 'number' && saved.currentWeekIdx >= 0 && saved.currentWeekIdx < WEEKS.length) {
          state.currentWeekIdx = saved.currentWeekIdx;
        }
      }
      saveState();
    } catch (_) {}
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY_V3, JSON.stringify({
        activeMemberId: state.activeMemberId,
        membersData: state.membersData,
        currentWeekIdx: state.currentWeekIdx,
      }));
    } catch (_) {}
  }

  function setSyncStatus(mode, text) {
    const btn = document.getElementById('btnSyncStatus');
    const lbl = document.getElementById('syncStatusText');
    if (!btn || !lbl) return;
    btn.className = `sync-pill is-${mode}`;
    lbl.textContent = text;
  }

  function hasCustomLocalData() {
    const defEntries = Object.entries(DEFAULT_2X18_SELECTED);
    for (const m of MEMBERS) {
      const md = getMemberData(m.id);
      if (md.exams && md.exams.length > 0) return true;
      const sel = md.selected || {};
      const keys = Object.keys(sel);
      if (keys.length !== defEntries.length) return true;
      for (const [k, v] of defEntries) {
        if (sel[k] !== v) return true;
      }
    }
    return false;
  }

  async function syncMemberToCloud(memberId) {
    if (!sb) return;
    const m = memberById[memberId];
    const md = getMemberData(memberId);
    if (!m) return;
    setSyncStatus('syncing', 'Đang lưu...');
    try {
      const { error } = await sb
        .from('tkb_2x18_members')
        .upsert({
          member_id: m.id,
          member_name: m.name,
          selected: md.selected || {},
          exams: md.exams || [],
          updated_at: new Date().toISOString(),
        }, { onConflict: 'member_id' });
      if (error) throw error;
      localStorage.setItem(CLOUD_SYNCED_FLAG, '1');
      setSyncStatus('online', 'Đã đồng bộ Cloud');
    } catch (_) {
      setSyncStatus('offline', 'Lỗi đồng bộ');
      showToast('Chưa lưu được lên Cloud (vẫn đã lưu tạm trên máy).');
    }
  }

  async function syncAllToCloud() {
    if (!sb) return;
    setSyncStatus('syncing', 'Đang đẩy lên Cloud...');
    try {
      const rows = MEMBERS.map(m => {
        const md = getMemberData(m.id);
        return {
          member_id: m.id,
          member_name: m.name,
          selected: md.selected || {},
          exams: md.exams || [],
          updated_at: new Date().toISOString(),
        };
      });
      const { error } = await sb
        .from('tkb_2x18_members')
        .upsert(rows, { onConflict: 'member_id' });
      if (error) throw error;
      localStorage.setItem(CLOUD_SYNCED_FLAG, '1');
      document.getElementById('cloudMigrationBanner')?.classList.add('hidden');
      setSyncStatus('online', 'Đã đồng bộ Cloud');
      showToast('Đã cập nhật dữ liệu của bạn lên Cloud cho cả 16 thành viên 2X18!');
    } catch (_) {
      setSyncStatus('offline', 'Lỗi đồng bộ');
      showToast('Không thể đẩy dữ liệu lên Cloud — hãy kiểm tra mạng!');
    }
  }

  function applyCloudRows(rows) {
    if (!Array.isArray(rows) || rows.length === 0) return;
    for (const row of rows) {
      if (row.member_id && memberById[row.member_id]) {
        state.membersData[row.member_id] = {
          selected: sanitizeSelected(row.selected),
          exams: Array.isArray(row.exams) ? row.exams : [],
        };
      }
    }
    saveState();
    renderAll();
  }

  async function fetchCloudAll(showNotice = false) {
    if (!sb) {
      setSyncStatus('offline', 'Chế độ Offline');
      return null;
    }
    setSyncStatus('syncing', 'Đang tải Cloud...');
    try {
      const { data, error } = await sb
        .from('tkb_2x18_members')
        .select('member_id, member_name, selected, exams, updated_at')
        .order('member_id');
      if (error) throw error;
      setSyncStatus('online', 'Đã đồng bộ Cloud');
      if (showNotice) showToast('Đã tải dữ liệu mới nhất từ Cloud 2X18');
      return data;
    } catch (_) {
      setSyncStatus('offline', 'Offline (dùng bản máy)');
      return null;
    }
  }

  function initRealtimeSync() {
    if (!sb) return;
    sb.channel('tkb-2x18-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tkb_2x18_members' }, payload => {
        const row = payload.new;
        if (row && row.member_id && memberById[row.member_id]) {
          state.membersData[row.member_id] = {
            selected: sanitizeSelected(row.selected),
            exams: Array.isArray(row.exams) ? row.exams : [],
          };
          saveState();
          renderAll();
          setSyncStatus('online', 'Đã đồng bộ Cloud');
        }
      })
      .subscribe();
  }

  // --- CONFLICT DETECTION ENGINE (per active member) ---
  function findConflict(candidateClass, memberId = state.activeMemberId) {
    const selected = getMemberData(memberId).selected;
    for (const [selCode, selClassId] of Object.entries(selected)) {
      if (selCode === candidateClass.courseCode) continue;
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

  // Count how many 2X18 members registered each classId
  function getClassMembersMap() {
    const map = {};
    for (const m of MEMBERS) {
      const sel = getMemberData(m.id).selected;
      for (const cid of Object.values(sel)) {
        if (!map[cid]) map[cid] = [];
        map[cid].push(m);
      }
    }
    return map;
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
    const [, m, d] = isoDate.split('-');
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

  function getMemberStats(memberId) {
    const md = getMemberData(memberId);
    const entries = Object.entries(md.selected);
    let gpaCredits = 0;
    let knbtCredits = 0;
    let totalPeriods = 0;
    let totalActualMins = 0;
    for (const [code, cid] of entries) {
      const c = courseByCode[code];
      const cl = classById[cid];
      if (!c || !cl) continue;
      if (c.isGpa) gpaCredits += cl.stc;
      else knbtCredits += cl.stc;
      for (const s of cl.sessions) {
        totalPeriods += s.periodCount;
        totalActualMins += (s.endMin - s.startMin);
      }
    }
    return {
      courseCount: entries.length,
      gpaCredits,
      knbtCredits,
      totalPeriods,
      totalActualMins,
    };
  }

  // Compute active events for a given week index (0..21) for the active member
  function getWeekEvents(weekIdx, memberId = state.activeMemberId) {
    const week = WEEKS[weekIdx];
    const md = getMemberData(memberId);
    const events = [];

    if (week.phase === 'study' || week.phase === 'buffer') {
      for (const [code, cid] of Object.entries(md.selected)) {
        const course = courseByCode[code];
        const cls = classById[cid];
        if (!course || !cls) continue;

        if (code === 'HUS1012') {
          if (week.knbtStage === 0) continue;
          if (!cls.knbt.activeStages.includes(week.knbtStage)) continue;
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

    for (const ex of md.exams) {
      if (ex.date >= week.startDate && ex.date <= week.endDate) {
        const d = new Date(ex.date + 'T00:00:00Z');
        const jsDay = d.getUTCDay();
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
  function switchMember(memberId, targetView = null) {
    if (!memberById[memberId]) return;
    state.activeMemberId = memberId;
    state.hoverClassId = null;
    if (targetView) state.viewMode = targetView;
    saveState();
    renderAll();
  }

  function registerClass(classId) {
    const cls = classById[classId];
    if (!cls) return;
    const conflict = findConflict(cls);
    if (conflict) {
      showToast(`Không thể đăng ký: trùng ${conflict.dayLabel} tiết ${conflict.overlapPeriods} với ${conflict.withClass.classCode}`);
      return;
    }
    const md = getMemberData();
    const prev = md.selected[cls.courseCode];
    md.selected[cls.courseCode] = cls.id;
    state.hoverClassId = null;
    saveState();
    renderAll();
    syncMemberToCloud(state.activeMemberId);
    const me = getActiveMember();
    if (prev && prev !== cls.id) {
      showToast(`[${me.short}] Đã đổi ${cls.courseCode} → ${cls.classCode}`);
    } else {
      showToast(`[${me.short}] Đã đăng ký ${cls.classCode}`);
    }
  }

  function unregisterCourse(courseCode) {
    const md = getMemberData();
    const cid = md.selected[courseCode];
    if (!cid) return;
    const cls = classById[cid];
    delete md.selected[courseCode];
    state.hoverClassId = null;
    saveState();
    renderAll();
    syncMemberToCloud(state.activeMemberId);
    showToast(`[${getActiveMember().short}] Đã hủy ${cls ? cls.classCode : courseCode}`);
  }

  // --- EXPORT / IMPORT ALL 2X18 DATA (JSON) ---
  function exportGroupJson() {
    const exportObj = {
      group: '2X18',
      semester: 'HK2 2026-2027',
      exportedAt: new Date().toISOString(),
      membersData: state.membersData,
    };
    const blob = new Blob([JSON.stringify(exportObj, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'TKB_2X18_HK2_2026_2027.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast('Đã xuất dữ liệu toàn nhóm 2X18 (.json)');
  }

  function importGroupJson(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        const src = parsed.membersData || parsed;
        let importedCount = 0;
        for (const m of MEMBERS) {
          if (src[m.id] && typeof src[m.id] === 'object') {
            state.membersData[m.id] = {
              selected: sanitizeSelected(src[m.id].selected),
              exams: Array.isArray(src[m.id].exams) ? src[m.id].exams : [],
            };
            importedCount++;
          }
        }
        if (importedCount === 0) {
          showToast('File JSON không đúng định dạng 2X18!');
          return;
        }
        saveState();
        renderAll();
        syncAllToCloud();
        showToast(`Đã nhập & đồng bộ dữ liệu cho ${importedCount} thành viên 2X18!`);
      } catch (_) {
        showToast('Không đọc được file JSON!');
      }
    };
    reader.readAsText(file, 'utf-8');
  }

  // --- RENDER: TOPBAR, MEMBER STRIP & SEMESTER STRIP ---
  function renderTopbarAndStrips() {
    const me = getActiveMember();
    document.getElementById('activeMemberSubtitle').textContent = `HK2 (2026–2027) · Đang xem: ${me.name}`;

    const w = WEEKS[state.currentWeekIdx];
    document.getElementById('weekTitle').textContent = `Tuần ${w.weekNo}/22 · ${w.rangeLabel}`;
    const badge = document.getElementById('weekPhaseBadge');
    badge.textContent = w.phaseLabel;
    badge.className = `phase-badge phase-${w.phase}`;

    document.getElementById('btnPrevWeek').disabled = state.currentWeekIdx === 0;
    document.getElementById('btnNextWeek').disabled = state.currentWeekIdx === WEEKS.length - 1;

    document.getElementById('tabWeekView').classList.toggle('active', state.viewMode === 'week');
    document.getElementById('tabSemesterView').classList.toggle('active', state.viewMode === 'semester');
    document.getElementById('tabDashboardView').classList.toggle('active', state.viewMode === 'dashboard');

    document.getElementById('weekViewContainer').classList.toggle('hidden', state.viewMode !== 'week');
    document.getElementById('semesterViewContainer').classList.toggle('hidden', state.viewMode !== 'semester');
    document.getElementById('dashboardViewContainer').classList.toggle('hidden', state.viewMode !== 'dashboard');
    document.getElementById('semesterStripWrapper').classList.toggle('hidden', state.viewMode === 'dashboard');

    // Member Switcher Bar (16 compact colorful chips in 1 clean row)
    let filledMembers = 0;
    const memberStrip = document.getElementById('memberStrip');
    memberStrip.innerHTML = MEMBERS.map(m => {
      const cnt = Object.keys(getMemberData(m.id).selected).length;
      if (cnt > 0) filledMembers++;
      const isActive = m.id === state.activeMemberId;
      const pal = getAvatarPalette(m.id);
      return `
        <button class="member-chip ${isActive ? 'active' : ''}" data-member="${m.id}" title="${escHtml(m.name)} (${cnt} môn đã đăng ký)">
          <span class="member-avatar" style="background:${pal.bg};color:${pal.fg}">${escHtml(m.initials)}</span>
          <span>${escHtml(m.short)}</span>
          <span class="member-count ${cnt > 0 ? 'has-data' : ''}">${cnt}</span>
        </button>
      `;
    }).join('');
    document.getElementById('memberStripProgress').textContent = `${filledMembers}/16`;
    memberStrip.querySelectorAll('.member-chip').forEach(btn => {
      btn.addEventListener('click', () => switchMember(btn.dataset.member));
    });

    // Update sidebar active profile header
    const mePal = getAvatarPalette(me.id);
    const avEl = document.getElementById('profileAvatar');
    avEl.textContent = me.initials;
    avEl.style.background = mePal.bg;
    avEl.style.color = mePal.fg;
    document.getElementById('profileName').textContent = me.name;

    // 22-week semester strip (compact inline groups)
    const md = getMemberData();
    const groups = [
      { cls: 'pg-study',  title: 'HK2 Đầu', weeks: WEEKS.slice(0, 2) },
      { cls: 'pg-tet',    title: 'Tết',     weeks: WEEKS.slice(2, 4) },
      { cls: 'pg-study',  title: '13 Tuần', weeks: WEEKS.slice(4, 17) },
      { cls: 'pg-buffer', title: 'Dự trữ',  weeks: WEEKS.slice(17, 18) },
      { cls: 'pg-exam',   title: 'Thi KTHP',weeks: WEEKS.slice(18, 22) },
    ];
    const strip = document.getElementById('semesterStrip');
    strip.innerHTML = groups.map(g => `
      <div class="phase-group ${g.cls}">
        <div class="phase-group-title">${g.title}</div>
        <div class="phase-chips">
          ${g.weeks.map(wk => {
            const hasExam = md.exams.some(ex => ex.date >= wk.startDate && ex.date <= wk.endDate);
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
    const st = getMemberStats(state.activeMemberId);
    document.getElementById('kpiCourses').textContent = st.courseCount;
    document.getElementById('kpiGpaCredits').textContent = st.gpaCredits;
    document.getElementById('kpiKnbtCredits').textContent = st.knbtCredits;
    document.getElementById('kpiWeeklyHours').textContent =
      st.totalPeriods > 0 ? `${st.totalPeriods}t` : '0g';
    document.getElementById('profileMeta').textContent =
      st.courseCount > 0
        ? `${st.courseCount} môn · ${st.gpaCredits} TC GPA${st.knbtCredits ? ` + ${st.knbtCredits} KNBT` : ''} · ${formatHours(st.totalActualMins)}/tuần`
        : 'Chưa chọn môn học nào';
  }

  // --- RENDER: LEFT SIDEBAR COURSES ---
  function renderCourseList() {
    const listEl = document.getElementById('courseList');
    const q = state.search.trim().toLowerCase();
    const md = getMemberData();
    const classMembersMap = getClassMembersMap();

    const filteredCourses = COURSES.filter(c => {
      if (state.filter === 'selected' && !md.selected[c.code]) return false;
      if (state.filter === 'major' && c.category !== 'major') return false;
      if (state.filter === 'general' && c.category !== 'general') return false;
      if (state.filter === 'knbt' && c.category !== 'knbt') return false;
      if (state.filter === 'available') {
        if (md.selected[c.code]) return false;
        const hasFree = c.classes.some(cl => !findConflict(cl));
        if (!hasFree) return false;
      }
      if (!q) return true;
      if (c.code.toLowerCase().includes(q) || c.name.toLowerCase().includes(q) || c.khoi.toLowerCase().includes(q)) return true;
      return c.classes.some(cl => {
        if (cl.classCode.toLowerCase().includes(q) || cl.displayCode.toLowerCase().includes(q) || cl.nganh.toLowerCase().includes(q)) return true;
        if (cl.knbt && cl.knbt.skills.some(sk => sk.toLowerCase().includes(q))) return true;
        const mates = (classMembersMap[cl.id] || []).map(m => m.name.toLowerCase());
        if (mates.some(nm => nm.includes(q))) return true;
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
      const regClassId = md.selected[c.code];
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

            const otherMates = (classMembersMap[cl.id] || []).filter(m => m.id !== state.activeMemberId);
            const matesHtml = otherMates.length > 0 ? `
              <div class="classmate-inline" title="${escHtml(otherMates.map(m => m.name).join(', '))}">
                <span>👥 ${otherMates.length} bạn 2X18 cùng lớp:</span>
                <span style="font-weight:500">${escHtml(otherMates.map(m => m.short).join(', '))}</span>
              </div>
            ` : '';

            const conflictHtml = conflict ? `
              <div class="conflict-banner">
                <span>⛔</span>
                <span>Trùng <strong>${conflict.dayLabel}</strong> tiết ${conflict.overlapPeriods} (${conflict.overlapClock}) với <strong>${escHtml(conflict.withClass.classCode)}</strong></span>
              </div>
            ` : '';

            const warnHtml = cl.warning ? `<div class="warn-inline">⚠ ${escHtml(cl.warning)}</div>` : '';

            const hasSeatStats = typeof cl.maxSeats === 'number' && typeof cl.remaining === 'number';
            const isFull = hasSeatStats && cl.remaining <= 0;
            const isLowSeats = hasSeatStats && cl.remaining > 0 && cl.remaining <= 10;
            const seatBadgeHtml = hasSeatStats
              ? (isFull
                  ? `<span class="seat-badge is-full">HẾT CHỖ (${cl.enrolled}/${cl.maxSeats})</span>`
                  : `<span class="seat-badge ${isLowSeats ? 'is-low' : 'is-ok'}">Còn ${cl.remaining}/${cl.maxSeats} chỗ</span>`)
              : `<span>Chỗ: ${escHtml(cl.seats)}</span>`;

            return `
              <div class="class-item ${isSel ? 'is-selected' : ''} ${conflict ? 'is-conflict' : ''} ${isFull ? 'is-full' : ''}"
                   data-hover-class="${!conflict && !isSel ? escHtml(cl.id) : ''}"
                   style="${isSel ? `border-color:${c.color.border};background:${c.color.bg}` : ''}">
                <div class="class-top">
                  <div>
                    <div class="class-code-title">${escHtml(cl.displayCode)}</div>
                    <div class="class-sub">${cl.khoa ? `K${escHtml(cl.khoa)} · ` : ''}${escHtml(cl.nganh)}${cl.ctdt ? ` (${escHtml(cl.ctdt)})` : ''} ${seatBadgeHtml}</div>
                  </div>
                  ${btnHtml}
                </div>
                <div class="session-lines">${sessionsHtml}</div>
                ${knbtHtml}
                ${matesHtml}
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
    const md = getMemberData();
    const classMembersMap = getClassMembersMap();

    const banner = document.getElementById('weekContextBanner');
    let bannerCls = '';
    let bannerHtml = '';

    if (w.phase === 'tet') {
      bannerCls = 'banner-tet';
      bannerHtml = `<span>🏮 <strong>${w.phaseLabel}</strong> (${w.rangeLabel}) — Nghỉ Tết theo lịch trình đào tạo HUS 2026–2027.</span>
        <button class="btn btn-outline btn-sm" id="btnJumpAfterTet">Tới Tuần học 3 (15/02) →</button>`;
    } else if (w.phase === 'buffer') {
      bannerCls = 'banner-buffer';
      bannerHtml = `<span>📌 <strong>Tuần dự trữ (17/05 – 22/05/2027):</strong> Các môn chính đã xong 15 tuần (hiển thị mờ dự phòng học bù). Lớp KNBT 3 TC học tuần cuối đến 22/05.</span>
        <button class="btn btn-outline btn-sm" id="btnJumpExam">Xem 4 tuần Thi KTHP →</button>`;
    } else if (w.phase === 'exam') {
      bannerCls = 'banner-exam';
      bannerHtml = `<span>📝 <strong>${w.phaseLabel}</strong> (${w.rangeLabel}) — Thi kết thúc học phần HK2 (24/05 – 19/06/2027) · ${escHtml(getActiveMember().name)}.</span>
        <button class="btn btn-primary btn-sm" id="btnOpenAddExam">+ Thêm lịch thi KTHP</button>`;
    } else {
      const knbtCid = md.selected.HUS1012;
      if (knbtCid) {
        const knbtCls = classById[knbtCid];
        if (w.weekNo === 1) {
          bannerCls = 'banner-info';
          bannerHtml = `<span>ℹ️ <strong>Tuần học 1/15:</strong> Học phần Kỹ năng bổ trợ (<strong>${escHtml(knbtCls.classCode)}</strong>) bắt đầu từ <strong>Tuần 2 (25/01/2027)</strong> theo Công văn 4999.</span>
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

    const body = document.getElementById('calGridBody');
    body.style.height = `${GRID_HEIGHT}px`;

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
        const matesCount = (classMembersMap[ev.cls.id] || []).length;
        const top = (s.startMin - START_MIN) * PX_PER_MIN;
        const height = Math.max(38, (s.endMin - s.startMin) * PX_PER_MIN - 2);
        return `
          <div class="cal-event ${ev.dimmed ? 'is-dimmed' : ''}"
               data-event-class="${escHtml(ev.cls.id)}"
               style="top:${top}px;height:${height}px;background:${c.color.bg};border-left-color:${c.color.border};color:${c.color.text}">
            <div class="ev-top">
              <span class="ev-code">${escHtml(ev.cls.classCode)}${matesCount >= 2 ? ` · 👥${matesCount}` : ''}</span>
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

    const emptyHintHtml = (w.phase === 'study' && events.length === 0) ? `
      <div class="empty-cal-hint">
        <div class="hint-emoji">📅</div>
        <h4>Chưa có môn học nào cho ${escHtml(getActiveMember().name)}</h4>
        <p>Chọn môn ở danh sách bên trái rồi bấm <strong>Đăng ký</strong>. Các lớp bị trùng giờ sẽ tự động khóa, và lịch học sẽ hiện ngay trên lưới theo giờ chuẩn HUS.</p>
      </div>
    ` : '';

    body.innerHTML = `<div class="time-gutter">${gutterLabelsHtml}</div>${colsHtml}${tetOverlayHtml}${emptyHintHtml}`;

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
    const me = getActiveMember();
    const md = getMemberData();
    const selectedEntries = Object.entries(md.selected);

    const rowsHtml = selectedEntries.length === 0
      ? `<tr><td colspan="23" style="padding:28px;color:var(--text-muted)"><strong>${escHtml(me.name)}</strong> chưa đăng ký học phần nào. Hãy chọn môn học ở thanh bên trái.</td></tr>`
      : selectedEntries.map(([code, cid]) => {
          const course = courseByCode[code];
          const cls = classById[cid];
          const cells = WEEKS.map(wk => {
            if (wk.phase === 'tet') return `<td style="background:#fffbeb;color:#d97706;font-size:10px">Tết</td>`;
            if (wk.phase === 'exam') {
              const ex = md.exams.find(e => e.courseCode === code && e.date >= wk.startDate && e.date <= wk.endDate);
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
      const exList = md.exams.filter(e => e.courseCode === code);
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
          <span>📅 Lộ trình toàn kỳ II (2026–2027) của ${escHtml(me.name)}: 18/01 → 20/06/2027</span>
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
      </div>

      <div class="roadmap-card">
        <h3>📋 Tổng hợp các lớp đã đăng ký — ${escHtml(me.name)} (${selectedEntries.length} học phần)</h3>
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

  // --- RENDER: DASHBOARD 2X18 ---
  function renderDashboardView() {
    const container = document.getElementById('dashboardContent');
    const me = getActiveMember();
    const myClassIds = new Set(Object.values(getMemberData(me.id).selected));
    const classMembersMap = getClassMembersMap();
    const q = state.dashSearch.trim().toLowerCase();

    // Global stats across all 16 members
    let membersWithPlan = 0;
    let totalEnrollments = 0;
    let largestClass = null;

    for (const m of MEMBERS) {
      const cnt = Object.keys(getMemberData(m.id).selected).length;
      if (cnt > 0) membersWithPlan++;
      totalEnrollments += cnt;
    }

    const activeCoursesCount = COURSES.filter(c =>
      c.classes.some(cl => (classMembersMap[cl.id] || []).length > 0)
    ).length;

    let sharedClassCount = 0;
    for (const [cid, list] of Object.entries(classMembersMap)) {
      if (list.length >= 2) sharedClassCount++;
      if (!largestClass || list.length > largestClass.count) {
        largestClass = { cls: classById[cid], count: list.length };
      }
    }

    // Course breakdown cards
    const filteredCourses = COURSES.filter(c => {
      const classesWithStudents = c.classes.filter(cl => (classMembersMap[cl.id] || []).length > 0);
      const hasShared = classesWithStudents.some(cl => (classMembersMap[cl.id] || []).length >= 2);
      if (state.dashFilter === 'active' && classesWithStudents.length === 0) return false;
      if (state.dashFilter === 'shared' && !hasShared) return false;
      if (!q) return true;
      if (c.code.toLowerCase().includes(q) || c.name.toLowerCase().includes(q)) return true;
      return classesWithStudents.some(cl =>
        cl.classCode.toLowerCase().includes(q) ||
        (classMembersMap[cl.id] || []).some(m => m.name.toLowerCase().includes(q))
      );
    });

    const courseCardsHtml = filteredCourses.length === 0
      ? `<div style="padding:24px;text-align:center;color:var(--text-muted);background:#fff;border:1px solid var(--border);border-radius:12px;">Không có môn học / lớp nào khớp bộ lọc hiện tại.</div>`
      : `<div class="dash-course-grid">${filteredCourses.map(c => {
          const enrolledUnique = new Set();
          const activeClasses = [];
          for (const cl of c.classes) {
            const ms = classMembersMap[cl.id] || [];
            if (ms.length > 0) {
              ms.forEach(m => enrolledUnique.add(m.id));
              activeClasses.push({ cl, ms });
            }
          }
          activeClasses.sort((a, b) => b.ms.length - a.ms.length);

          const classesHtml = activeClasses.length === 0
            ? `<div style="font-size:12px;color:var(--text-subtle);font-style:italic">Chưa có thành viên 2X18 nào đăng ký môn này.</div>`
            : activeClasses
                .filter(({ cl, ms }) => {
                  if (state.dashFilter === 'shared' && ms.length < 2) return false;
                  if (!q) return true;
                  return c.code.toLowerCase().includes(q) || c.name.toLowerCase().includes(q) ||
                    cl.classCode.toLowerCase().includes(q) ||
                    ms.some(m => m.name.toLowerCase().includes(q));
                })
                .map(({ cl, ms }) => {
                  const isShared = ms.length >= 2;
                  const timeDesc = cl.sessions.map(s => `${s.dayLabel} T${s.tiet} (${s.startTime}–${s.endTime}) · ${s.room}`).join(' | ');
                  return `
                    <div class="dash-class-box ${isShared ? 'is-shared' : ''}">
                      <div class="dash-class-top">
                        <div>
                          <div class="dash-class-code">${escHtml(cl.displayCode)}</div>
                          <div class="dash-class-time">${escHtml(timeDesc)}</div>
                        </div>
                        <span class="dash-count-pill ${isShared ? 'is-shared' : ''}">${isShared ? `👥 ${ms.length} bạn cùng lớp` : `1 người`}</span>
                      </div>
                      <div class="dash-member-pills">
                        ${ms.map(m => `<button class="dash-member-pill ${m.id === me.id ? 'is-me' : ''}" data-open-member="${m.id}" title="Xem TKB của ${escHtml(m.name)}">${escHtml(m.name)}</button>`).join('')}
                      </div>
                    </div>
                  `;
                }).join('');

          return `
            <div class="dash-course-card" style="border-top-color:${c.color.solid}">
              <div class="dash-course-head">
                <div>
                  <div class="dash-course-title">${c.code} · ${escHtml(c.name)}</div>
                  <div class="dash-course-meta">${c.code === 'HUS1012' ? '3 TC / BS 1 TC' : `${c.stc} TC`} · ${escHtml(c.khoi)} · ${activeClasses.length}/${c.classes.length} lớp có SV</div>
                </div>
                <span class="dash-student-badge" style="background:${c.color.bg};color:${c.color.text}">${enrolledUnique.size}/16 bạn</span>
              </div>
              <div class="dash-class-list">${classesHtml}</div>
            </div>
          `;
        }).join('')}</div>`;

    // 16-member table
    const memberRowsHtml = MEMBERS
      .filter(m => !q || m.name.toLowerCase().includes(q) || Object.values(getMemberData(m.id).selected).some(cid => classById[cid]?.classCode.toLowerCase().includes(q) || classById[cid]?.courseCode.toLowerCase().includes(q)))
      .map((m, idx) => {
        const md = getMemberData(m.id);
        const st = getMemberStats(m.id);
        const selEntries = Object.entries(md.selected);
        const isMe = m.id === me.id;
        let sameCount = 0;
        if (!isMe) {
          for (const cid of Object.values(md.selected)) {
            if (myClassIds.has(cid)) sameCount++;
          }
        }
        const chipsHtml = selEntries.length === 0
          ? `<span style="color:var(--text-subtle);font-style:italic">Chưa chọn môn</span>`
          : selEntries.map(([code, cid]) => {
              const c = courseByCode[code];
              const cl = classById[cid];
              return `<span class="dash-cls-chip" style="background:${c.color.bg};color:${c.color.text};border:1px solid ${c.color.border}40">${escHtml(cl.classCode)}</span>`;
            }).join('');

        return `
          <tr class="${isMe ? 'is-active-member' : ''}">
            <td style="text-align:center;color:var(--text-muted)">${idx + 1}</td>
            <td><strong>${escHtml(m.name)}</strong>${isMe ? ` <span class="stc-tag" style="background:#dbeafe;color:#1d4ed8">Đang xem</span>` : ''}</td>
            <td style="text-align:center;font-weight:700">${st.courseCount}</td>
            <td style="text-align:center;color:var(--blue);font-weight:700">${st.gpaCredits}</td>
            <td style="text-align:center;color:var(--green);font-weight:700">${st.knbtCredits}</td>
            <td style="text-align:center">${st.totalPeriods > 0 ? `${st.totalPeriods}t (${formatHours(st.totalActualMins)})` : '—'}</td>
            <td style="text-align:center">${isMe ? '—' : `<span class="shared-badge ${sameCount > 0 ? '' : 'none'}">${sameCount > 0 ? `👥 ${sameCount} lớp` : '0'}</span>`}</td>
            <td>${chipsHtml}</td>
            <td style="text-align:right;white-space:nowrap"><button class="btn btn-outline btn-sm" data-open-member="${m.id}">Xem TKB</button></td>
          </tr>
        `;
      }).join('');

    container.innerHTML = `
      <div class="dash-kpi-row">
        <div class="dash-kpi-card">
          <div class="dash-kpi-label">Thành viên 2X18</div>
          <div class="dash-kpi-value">${membersWithPlan}/16</div>
          <div class="dash-kpi-sub">đã có thời khóa biểu</div>
        </div>
        <div class="dash-kpi-card">
          <div class="dash-kpi-label">Tổng lượt đăng ký</div>
          <div class="dash-kpi-value" style="color:var(--blue)">${totalEnrollments}</div>
          <div class="dash-kpi-sub">trên ${activeCoursesCount}/${COURSES.length} môn có người học</div>
        </div>
        <div class="dash-kpi-card">
          <div class="dash-kpi-label">Lớp học chung (≥ 2 bạn)</div>
          <div class="dash-kpi-value" style="color:var(--green)">${sharedClassCount}</div>
          <div class="dash-kpi-sub">lớp trùng nhau giữa các TV</div>
        </div>
        <div class="dash-kpi-card">
          <div class="dash-kpi-label">Lớp đông nhất nhóm</div>
          <div class="dash-kpi-value" style="color:#d97706;font-size:18px">${largestClass ? `${largestClass.cls.classCode} (${largestClass.count})` : '—'}</div>
          <div class="dash-kpi-sub">${largestClass ? escHtml(courseByCode[largestClass.cls.courseCode].name) : 'Chưa có dữ liệu'}</div>
        </div>
      </div>

      <div class="roadmap-card">
        <h3>
          <span>📊 Tổng hợp theo môn học & từng lớp (ai học chung · bao nhiêu người)</span>
        </h3>
        <div class="dash-toolbar" style="margin-bottom:12px">
          <div class="dash-toolbar-left">
            <input id="dashSearchInput" class="dash-search" type="text" placeholder="Tìm tên thành viên, mã môn, lớp..." value="${escHtml(state.dashSearch)}" />
            <div class="filter-pills">
              <button class="pill ${state.dashFilter === 'all' ? 'active' : ''}" data-dash-filter="all">Tất cả môn (${COURSES.length})</button>
              <button class="pill ${state.dashFilter === 'active' ? 'active' : ''}" data-dash-filter="active">Có người học (${activeCoursesCount})</button>
              <button class="pill ${state.dashFilter === 'shared' ? 'active' : ''}" data-dash-filter="shared">Học chung ≥ 2 người (${sharedClassCount} lớp)</button>
            </div>
          </div>
          <div class="dash-toolbar-right">
            <button id="btnExportJson" class="btn btn-outline btn-sm" title="Lưu toàn bộ 16 TKB ra file .json">⬇ Xuất JSON 2X18</button>
            <button id="btnImportJson" class="btn btn-primary btn-sm" title="Khôi phục / chia sẻ toàn bộ 16 TKB từ file .json">⬆ Nhập JSON</button>
          </div>
        </div>
        ${courseCardsHtml}
      </div>

      <div class="roadmap-card">
        <h3>
          <span>👥 Danh sách 16 thành viên 2X18 · So sánh lớp học chung với <strong style="color:var(--blue)">${escHtml(me.name)}</strong></span>
        </h3>
        <div class="dash-table-wrap">
          <table class="dash-table">
            <thead>
              <tr>
                <th style="width:38px;text-align:center">#</th>
                <th>Thành viên</th>
                <th style="text-align:center">Số môn</th>
                <th style="text-align:center">TC GPA</th>
                <th style="text-align:center">TC KNBT</th>
                <th style="text-align:center">Giờ / tuần</th>
                <th style="text-align:center">Chung với ${escHtml(me.short)}</th>
                <th>Các lớp đã đăng ký</th>
                <th style="text-align:right">TKB</th>
              </tr>
            </thead>
            <tbody>${memberRowsHtml}</tbody>
          </table>
        </div>
      </div>
    `;

    // Wire Dashboard events
    const dSearch = container.querySelector('#dashSearchInput');
    if (dSearch) {
      dSearch.addEventListener('input', () => {
        state.dashSearch = dSearch.value;
        const pos = dSearch.selectionStart;
        renderDashboardView();
        const nextInput = container.querySelector('#dashSearchInput');
        if (nextInput) {
          nextInput.focus();
          nextInput.setSelectionRange(pos, pos);
        }
      });
    }
    container.querySelectorAll('[data-dash-filter]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.dashFilter = btn.dataset.dashFilter;
        renderDashboardView();
      });
    });
    container.querySelectorAll('[data-open-member]').forEach(btn => {
      btn.addEventListener('click', () => switchMember(btn.dataset.openMember, 'week'));
    });
    container.querySelector('#btnExportJson')?.addEventListener('click', exportGroupJson);
    container.querySelector('#btnImportJson')?.addEventListener('click', () => {
      document.getElementById('importJsonInput').click();
    });
  }

  // --- MODALS ---
  function openClassDetailModal(classId) {
    const cls = classById[classId];
    if (!cls) return;
    const course = courseByCode[cls.courseCode];
    const mates = getClassMembersMap()[cls.id] || [];
    document.getElementById('modalColorDot').style.background = course.color.solid;
    document.getElementById('modalTitle').textContent = `${cls.classCode} — ${course.name}`;
    document.getElementById('modalSub').textContent = `${course.code} · ${cls.stc} tín chỉ · ${getActiveMember().name}`;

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
      <div class="detail-row"><div class="detail-label">2X18 cùng lớp</div><div class="detail-val">${mates.length ? `<strong>${mates.length} người:</strong> ${escHtml(mates.map(m => m.name).join(', '))}` : 'Chỉ mình bạn'}</div></div>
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
    const md = getMemberData();
    const ex = md.exams.find(e => e.id === examId);
    if (!ex) return;
    const course = courseByCode[ex.courseCode];
    document.getElementById('modalColorDot').style.background = '#dc2626';
    document.getElementById('modalTitle').textContent = `Thi KTHP · ${ex.courseCode} (${course ? course.name : ''})`;
    document.getElementById('modalSub').textContent = `Ngày thi: ${formatDMY(ex.date)} · ${getActiveMember().name}`;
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
      md.exams = md.exams.filter(e => e.id !== examId);
      saveState();
      renderAll();
      syncMemberToCloud(state.activeMemberId);
      closeModal('eventModal');
      showToast('Đã xóa lịch thi KTHP');
    });
    document.getElementById('btnModalCloseBtn').addEventListener('click', () => closeModal('eventModal'));
    document.getElementById('eventModal').classList.remove('hidden');
  }

  function openExamModal() {
    const select = document.getElementById('examCourseSelect');
    const regCodes = Object.keys(getMemberData().selected);
    const list = regCodes.length > 0 ? regCodes.map(c => courseByCode[c]) : COURSES;
    select.innerHTML = list.map(c => `<option value="${c.code}">${c.code} — ${escHtml(c.name)}</option>`).join('');
    document.getElementById('examModal').classList.remove('hidden');
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  async function saveCloudSnapshot(label) {
    if (!sb) {
      showToast('Chưa kết nối được Cloud để lưu mốc!');
      return false;
    }
    const cleanLabel = (label || '').trim() || `Mốc lưu lúc ${new Date().toLocaleString('vi-VN')}`;
    const payload = {};
    for (const m of MEMBERS) {
      const md = getMemberData(m.id);
      payload[m.id] = {
        selected: { ...(md.selected || {}) },
        exams: Array.isArray(md.exams) ? [...md.exams] : [],
      };
    }
    const { error } = await sb
      .from('tkb_2x18_snapshots')
      .insert({ label: cleanLabel, members_data: payload });
    if (error) {
      showToast('Lỗi khi lưu mốc lịch lên Cloud!');
      return false;
    }
    return true;
  }

  async function fetchCloudSnapshots() {
    if (!sb) return [];
    const { data, error } = await sb
      .from('tkb_2x18_snapshots')
      .select('id, label, members_data, created_at')
      .order('created_at', { ascending: false })
      .limit(25);
    if (error || !Array.isArray(data)) return [];
    return data;
  }

  async function deleteCloudSnapshot(id) {
    if (!sb) {
      showToast('Chưa kết nối được Cloud để xóa mốc!');
      return false;
    }
    const { error } = await sb
      .from('tkb_2x18_snapshots')
      .delete()
      .eq('id', id);
    if (error) {
      showToast('Lỗi khi xóa mốc lịch trên Cloud!');
      return false;
    }
    return true;
  }

  async function applyBulkMembersData(newMembersData, backupLabel) {
    await saveCloudSnapshot(backupLabel || `Tự động sao lưu trước khôi phục (${new Date().toLocaleTimeString('vi-VN')})`);
    for (const m of MEMBERS) {
      const incoming = newMembersData && newMembersData[m.id];
      state.membersData[m.id] = incoming
        ? {
            selected: sanitizeSelected(incoming.selected),
            exams: Array.isArray(incoming.exams) ? incoming.exams : [],
          }
        : makeEmptyMemberData();
    }
    saveState();
    renderAll();
    await syncAllToCloud();
  }

  async function renderSnapshotModalList() {
    const listEl = document.getElementById('snapshotListWrap');
    if (!listEl) return;
    listEl.innerHTML = '<div class="snapshot-empty">Đang tải danh sách mốc đã lưu...</div>';
    const snaps = await fetchCloudSnapshots();
    if (snaps.length === 0) {
      listEl.innerHTML = '<div class="snapshot-empty">Chưa có mốc nào được lưu trên Cloud. Hãy bấm "Lưu mốc hiện tại" ở trên để tạo điểm khôi phục!</div>';
      return;
    }
    listEl.innerHTML = snaps.map(s => {
      const timeStr = new Date(s.created_at).toLocaleString('vi-VN');
      const countCourses = MEMBERS.reduce((acc, m) => {
        const md = s.members_data && s.members_data[m.id];
        return acc + (md && md.selected ? Object.keys(md.selected).length : 0);
      }, 0);
      return `
        <div class="snapshot-item">
          <div class="snapshot-item-info">
            <div class="snapshot-item-title">${escapeHtml(s.label)}</div>
            <div class="snapshot-item-meta">${escapeHtml(timeStr)} · Tổng ${countCourses} lượt môn của 16 người</div>
          </div>
          <div class="snapshot-item-actions">
            <button class="btn btn-primary btn-sm btn-restore-snap" data-snap-id="${s.id}">Khôi phục mốc này</button>
            <button class="btn btn-danger-outline btn-sm btn-delete-snap" data-snap-id="${s.id}" title="Xóa mốc này">Xóa</button>
          </div>
        </div>
      `;
    }).join('');

    listEl.querySelectorAll('.btn-restore-snap').forEach(btn => {
      btn.addEventListener('click', async () => {
        const id = Number(btn.dataset.snapId);
        const snap = snaps.find(x => x.id === id);
        if (!snap) return;
        btn.disabled = true;
        btn.textContent = 'Đang khôi phục...';
        await applyBulkMembersData(snap.members_data, `Tự động lưu trước khi về "${snap.label}"`);
        showToast(`Đã khôi phục toàn bộ 2X18 về mốc "${snap.label}"!`);
        await renderSnapshotModalList();
      });
    });

    listEl.querySelectorAll('.btn-delete-snap').forEach(btn => {
      btn.addEventListener('click', async () => {
        const id = Number(btn.dataset.snapId);
        const snap = snaps.find(x => x.id === id);
        if (!snap) return;
        btn.disabled = true;
        btn.textContent = 'Đang xóa...';
        const ok = await deleteCloudSnapshot(id);
        if (ok) {
          showToast(`Đã xóa mốc "${snap.label}"`);
          await renderSnapshotModalList();
        } else {
          btn.disabled = false;
          btn.textContent = 'Xóa';
        }
      });
    });
  }

  async function openSnapshotModal() {
    const body = document.getElementById('snapshotModalBody');
    body.innerHTML = `
      <div class="snapshot-save-row">
        <input id="snapshotLabelInput" type="text" placeholder="Đặt tên mốc (VD: Lịch chuẩn 2X18 tối 28/12)" />
        <button id="btnSaveSnapshotNow" class="btn btn-primary btn-sm">Lưu mốc hiện tại</button>
      </div>
      <div id="snapshotListWrap" class="snapshot-list"></div>
    `;
    document.getElementById('snapshotModal').classList.remove('hidden');

    document.getElementById('btnSaveSnapshotNow').addEventListener('click', async e => {
      const btn = e.currentTarget;
      const input = document.getElementById('snapshotLabelInput');
      btn.disabled = true;
      const prevText = btn.textContent;
      btn.textContent = 'Đang lưu...';
      const ok = await saveCloudSnapshot(input.value);
      btn.disabled = false;
      btn.textContent = prevText;
      if (ok) {
        input.value = '';
        showToast('Đã lưu mốc lịch 2X18 lên Cloud!');
        await renderSnapshotModalList();
      }
    });

    await renderSnapshotModalList();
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

  // --- COPY CLASS CODES FOR ACTIVE MEMBER ---
  async function copyRegisteredCodes() {
    const me = getActiveMember();
    const md = getMemberData();
    const entries = Object.entries(md.selected);
    if (entries.length === 0) {
      showToast(`[${me.short}] Chưa đăng ký môn nào để copy!`);
      return;
    }

    const codes = entries.map(([, cid]) => classById[cid]?.classCode).filter(Boolean);
    const text = codes.join('\n');

    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      }
      showToast(`Đã copy ${codes.length} mã lớp (${me.short}): ${codes.join(', ')}`);
    } catch (_) {
      showToast('Không thể truy cập clipboard — hãy thử lại!');
    }
  }

  // --- EXPORT .ICS FOR ACTIVE MEMBER ---
  function exportIcs() {
    const me = getActiveMember();
    const md = getMemberData();
    if (Object.keys(md.selected).length === 0 && md.exams.length === 0) {
      showToast(`[${me.short}] Hãy đăng ký ít nhất 1 môn trước khi xuất .ics!`);
      return;
    }

    const lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//HUS Calendar 2X18 HK2 2026-2027//VI',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      `X-WR-CALNAME:TKB HUS HK2 - ${me.name}`,
      'X-WR-TIMEZONE:Asia/Ho_Chi_Minh',
    ];

    const fmtDt = (isoDate, hhmm) => isoDate.replace(/-/g, '') + 'T' + hhmm.replace(':', '') + '00';
    let uidCounter = 1;

    for (const wk of WEEKS) {
      const evs = getWeekEvents(wk.index);
      for (const ev of evs) {
        if (ev.kind === 'class' && !ev.dimmed) {
          const dayOffset = ev.session.day - 2;
          const dateIso = addDaysIso(wk.startDate, dayOffset);
          lines.push('BEGIN:VEVENT');
          lines.push(`UID:hus-hk2-2027-${me.id}-${uidCounter++}@local`);
          lines.push(`DTSTART;TZID=Asia/Ho_Chi_Minh:${fmtDt(dateIso, ev.session.startTime)}`);
          lines.push(`DTEND;TZID=Asia/Ho_Chi_Minh:${fmtDt(dateIso, ev.session.endTime)}`);
          lines.push(`SUMMARY:${ev.cls.classCode} [${ev.session.type}] - ${ev.title}`);
          lines.push(`LOCATION:${ev.session.room} - 334 Nguyễn Trãi`);
          lines.push(`DESCRIPTION:SV: ${me.name} | MHP: ${ev.course.code} (${ev.cls.stc} TC) | Tiết ${ev.session.tiet} | ${wk.phaseLabel}`);
          lines.push('END:VEVENT');
        } else if (ev.kind === 'exam') {
          lines.push('BEGIN:VEVENT');
          lines.push(`UID:hus-hk2-2027-${me.id}-exam-${uidCounter++}@local`);
          lines.push(`DTSTART;TZID=Asia/Ho_Chi_Minh:${fmtDt(ev.exam.date, ev.exam.startTime)}`);
          lines.push(`DTEND;TZID=Asia/Ho_Chi_Minh:${fmtDt(ev.exam.date, ev.exam.endTime)}`);
          lines.push(`SUMMARY:[THI KTHP] ${ev.exam.courseCode} - ${ev.course ? ev.course.name : ''}`);
          lines.push(`LOCATION:${ev.exam.room}`);
          lines.push(`DESCRIPTION:${ev.exam.note || 'Thi kết thúc học phần HK2 2026-2027'}`);
          lines.push('END:VEVENT');
        }
      }
    }

    lines.push('BEGIN:VEVENT', `UID:hus-hk2-2027-${me.id}-tet@local`, 'DTSTART;VALUE=DATE:20270201', 'DTEND;VALUE=DATE:20270215', 'SUMMARY:Nghỉ Tết Nguyên Đán HUS (2 tuần)', 'END:VEVENT');
    lines.push('BEGIN:VEVENT', `UID:hus-hk2-2027-${me.id}-kthp-window@local`, 'DTSTART;VALUE=DATE:20270524', 'DTEND;VALUE=DATE:20270620', 'SUMMARY:Giai đoạn Thi KTHP HK2 HUS (4 tuần)', 'END:VEVENT');
    lines.push('END:VCALENDAR');

    const slug = me.short.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, '_');
    const blob = new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `TKB_2X18_${slug}_HK2_2026_2027.ics`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast(`Đã xuất file .ics cho ${me.name}!`);
  }

  function renderAll() {
    renderTopbarAndStrips();
    renderKPIs();
    renderCourseList();
    if (state.viewMode === 'week') renderWeekView();
    else if (state.viewMode === 'semester') renderSemesterView();
    else renderDashboardView();
  }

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
    document.getElementById('tabDashboardView').addEventListener('click', () => {
      state.viewMode = 'dashboard';
      renderAll();
    });
    document.getElementById('btnRegInfo').addEventListener('click', openInfoModal);
    document.getElementById('btnSnapshots').addEventListener('click', openSnapshotModal);
    document.getElementById('btnSyncStatus').addEventListener('click', async () => {
      const rows = await fetchCloudAll(true);
      if (rows) applyCloudRows(rows);
    });
    document.getElementById('btnCopyCodes').addEventListener('click', copyRegisteredCodes);
    document.getElementById('btnExportIcs').addEventListener('click', exportIcs);
    document.getElementById('btnResetAll').addEventListener('click', () => {
      const me = getActiveMember();
      const md = getMemberData();
      if (Object.keys(md.selected).length === 0 && md.exams.length === 0) return;
      md.selected = {};
      md.exams = [];
      saveState();
      renderAll();
      syncMemberToCloud(me.id);
      showToast(`Đã xóa toàn bộ môn đã chọn của ${me.name}`);
    });

    document.getElementById('importJsonInput').addEventListener('change', e => {
      const file = e.target.files?.[0];
      if (file) importGroupJson(file);
      e.target.value = '';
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

    document.getElementById('btnCloseEventModal').addEventListener('click', () => closeModal('eventModal'));
    document.getElementById('btnCloseExamModal').addEventListener('click', () => closeModal('examModal'));
    document.getElementById('btnCancelExam').addEventListener('click', () => closeModal('examModal'));
    document.getElementById('btnCloseInfoModal').addEventListener('click', () => closeModal('infoModal'));
    document.getElementById('btnOkInfoModal').addEventListener('click', () => closeModal('infoModal'));
    document.getElementById('btnCloseSnapshotModal').addEventListener('click', () => closeModal('snapshotModal'));
    document.getElementById('btnOkSnapshotModal').addEventListener('click', () => closeModal('snapshotModal'));
    ['eventModal', 'examModal', 'infoModal', 'snapshotModal'].forEach(id => {
      document.getElementById(id).addEventListener('click', e => {
        if (e.target.id === id) closeModal(id);
      });
    });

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

      getMemberData().exams.push({
        id: 'ex_' + Date.now(),
        courseCode,
        date,
        startTime,
        endTime,
        room,
        note,
      });

      const wkIdx = WEEKS.findIndex(wk => date >= wk.startDate && date <= wk.endDate);
      if (wkIdx >= 0) state.currentWeekIdx = wkIdx;

      saveState();
      closeModal('examModal');
      renderAll();
      syncMemberToCloud(state.activeMemberId);
      showToast(`[${getActiveMember().short}] Đã thêm lịch thi KTHP ${courseCode} ngày ${formatDMY(date)}`);
    });

    renderAll();

    // Cloud Sync Boot: always load live Cloud as source of truth, never overwrite Cloud on boot
    (async () => {
      const cloudRows = await fetchCloudAll(false);
      initRealtimeSync();
      if (!cloudRows) return;
      localStorage.setItem(CLOUD_SYNCED_FLAG, '1');
      applyCloudRows(cloudRows);
    })();
  }

  document.addEventListener('DOMContentLoaded', init);
})();
