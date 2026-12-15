/*
 * scoop me 프로토타입 앱 로직.
 * 구조
 *  1. 상태와 저장소 (localStorage)
 *  2. 공통 유틸 (토스트, 모달, 확인 창)
 *  3. 화면 라우팅 (탭, 전체 화면, 하위 메뉴)
 *  4. 화면별 렌더링 (온보딩, 홈, 컬렉션, 스쿱, MY 및 하위 메뉴)
 *  5. 기능 (카메라, 색 추출, 저장, 로그인, 탈퇴, 로그아웃)
 *
 * 로그인은 시뮬레이션입니다. 실제 Google/Apple 로그인과 서버 저장은 연결되어 있지 않습니다.
 */
(function () {
  'use strict';

  const C = window.CONTENT;
  const STORAGE_KEY = 'scoopme_proto_v2';

  /* ---------- 1. 상태와 저장소 ---------- */

  function defaultDb() {
    return {
      user: null,            // { nick, provider } 또는 null (게스트)
      started: false,        // 온보딩을 넘겼는지
      colors: [],            // 수집 기록
      nextNudge: 3,          // 다음 로그인 유도 기준 수집 개수
      support: [],           // 1:1 문의 기록 (기기 로컬)
      homeNudgeClosed: false,
      settings: { daily: true, marketing: false, lang: 'system' }
    };
  }

  function loadDb() {
    try {
      return Object.assign(defaultDb(), JSON.parse(localStorage.getItem(STORAGE_KEY)) || {});
    } catch (e) {
      return defaultDb();
    }
  }

  let db = loadDb();

  const ui = {
    tab: 'home',           // home | collect | scoop | my
    sub: null,             // MY 하위 화면: mycolors | edit | settings | support | terms
    scoop: null,           // 스쿱 진행 상태
    full: db.started ? null : 'onboarding', // onboarding | withdrawn | null
    faqOpen: -1,
    noticeOpen: -1,
    editColl: false,
    lastWithdrawn: 0
  };

  function save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
    } catch (e) {
      toast('저장 공간이 부족해요. 일부 기록을 지워 주세요.');
    }
  }

  /* ---------- 2. 공통 유틸 ---------- */

  function $(id) { return document.getElementById(id); }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  let toastTimer = null;
  function toast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); }, 2400);
  }

  function openModal(inner) {
    $('modal').innerHTML =
      '<div class="modal" onclick="if(event.target===this)closeModal()"><div class="sheet">' + inner + '</div></div>';
  }
  function closeModal() { $('modal').innerHTML = ''; }

  // 브라우저 기본 confirm/prompt는 샌드박스 환경에서 막힐 수 있어 앱 안의 창으로 대신합니다.
  let pendingOk = null;
  function askConfirm(msg, okLabel, onOk, danger) {
    pendingOk = onOk;
    openModal(
      '<div style="font-size:17px;font-weight:700;line-height:1.5">' + esc(msg) + '</div>' +
      '<button class="btn ' + (danger ? 'danger' : '') + '" onclick="runOk()">' + esc(okLabel) + '</button>' +
      '<button class="btn ghost" onclick="closeModal()">돌아가기</button>'
    );
  }
  function runOk() {
    const f = pendingOk;
    pendingOk = null;
    closeModal();
    if (f) f();
  }

  function topHex() {
    const counts = {};
    db.colors.forEach(function (c) {
      c.palette.forEach(function (h) { counts[h] = (counts[h] || 0) + 1; });
    });
    let best = null, max = 0;
    Object.keys(counts).forEach(function (h) {
      if (counts[h] > max) { max = counts[h]; best = h; }
    });
    return best;
  }

  /* ---------- 3. 라우팅 ---------- */

  function go(tab) {
    ui.tab = tab;
    ui.sub = null;
    ui.full = null;
    leaveScoop();
    render();
  }

  function goSub(sub) {
    ui.tab = 'my';
    ui.sub = sub;
    render();
  }

  function leaveScoop() {
    if (ui.scoop && ui.scoop.stream) {
      ui.scoop.stream.getTracks().forEach(function (t) { t.stop(); });
    }
    ui.scoop = null;
  }

  function renderTabs() {
    const items = [['home', '홈'], ['collect', '컬렉션'], ['scoop', '스쿱'], ['my', 'MY']];
    $('tabs').innerHTML = items.map(function (it) {
      return '<button class="' + (ui.tab === it[0] ? 'on' : '') + '" onclick="go(\'' + it[0] + '\')">' + it[1] + '</button>';
    }).join('');
    $('tabs').classList.toggle('hidden', !!ui.full);
  }

  function render() {
    const v = $('view');
    const y = v.scrollTop;

    if (ui.full === 'onboarding') {
      v.className = 'full';
      v.innerHTML = viewOnboarding();
    } else if (ui.full === 'withdrawn') {
      v.className = 'full';
      v.innerHTML = viewWithdrawn();
    } else {
      v.className = '';
      let html;
      if (ui.tab === 'home') html = viewHome();
      else if (ui.tab === 'collect') html = viewCollect();
      else if (ui.tab === 'scoop') html = viewScoop();
      else html = ui.sub ? viewSub() : viewMy();
      v.innerHTML = html;
    }

    renderTabs();
    v.scrollTop = y;

    if (ui.tab === 'scoop' && ui.scoop && ui.scoop.step === 'record' && !ui.full) drawPicker();
    if (ui.scoop && ui.scoop.stream && $('cam')) $('cam').srcObject = ui.scoop.stream;
  }

  /* ---------- 4. 화면 ---------- */

  // S-01 시작하기
  function viewOnboarding() {
    return '<div class="eyebrow">S-01 · 시작하기</div>' +
      '<div class="illust">' + C.palette.map(function (c, i) {
        return '<div style="background:' + c + ';height:' + [120, 170, 90, 200, 140][i] + 'px"></div>';
      }).join('') + '</div>' +
      '<h1 style="margin-top:20px">일상의 색을 스쿱하고<br>기록해 보세요</h1>' +
      '<div class="muted">로그인 없이 바로 시작할 수 있어요. 나중에 계정에 백업할 수도 있어요.</div>' +
      '<div style="margin-top:20px">' +
        '<button class="btn" onclick="startGuest()">둘러보기 (로그인 없이 시작)</button>' +
        '<button class="btn ghost" onclick="login(\'google\')">Google로 로그인</button>' +
        '<button class="btn dark" onclick="login(\'apple\')">Apple로 로그인</button>' +
      '</div>' +
      '<div class="muted" style="text-align:center;margin-top:20px">' +
        '계속하면 <span class="legal" onclick="showTerms()">서비스 이용약관</span> 및 ' +
        '<span class="legal strong" onclick="showPolicy()">개인정보 처리방침</span>에 동의하는 것으로 봅니다.' +
      '</div>';
  }

  function startGuest() {
    db.started = true;
    save();
    ui.full = null;
    ui.tab = 'home';
    render();
    toast('게스트로 시작했어요');
  }

  // 탈퇴 완료
  function viewWithdrawn() {
    return '<div class="eyebrow">탈퇴 완료</div>' +
      '<h1>탈퇴가 완료되었어요</h1>' +
      '<div class="banner dark-banner">수집한 색 ' + ui.lastWithdrawn + '개와 이미지, 팔레트, 계정 정보가 삭제되었어요. 복구할 수 없어요.</div>' +
      '<div class="muted" style="margin-top:16px">그동안 scoop me를 이용해 주셔서 감사해요. 다시 시작하고 싶으면 언제든 돌아와 주세요.</div>' +
      '<button class="btn" onclick="backToStart()">처음 화면으로</button>';
  }
  function backToStart() {
    ui.full = 'onboarding';
    ui.lastWithdrawn = 0;
    render();
  }

  // H-01 홈
  function viewHome() {
    const n = db.colors.length;
    let h = '<div class="eyebrow">홈</div><h1>오늘의 색 한 조각</h1>';

    if (!db.homeNudgeClosed) {
      const hex = C.palette[new Date().getDate() % C.palette.length];
      h += '<div style="display:flex;gap:12px;align-items:center">' +
        '<div class="sw" style="width:64px;height:64px;background:' + hex + '"></div>' +
        '<div class="muted" style="flex:1">' + hex + ' · 강제 없는 영감 카드<br>' +
        '<span class="legal" onclick="closeNudgeCard()">닫기</span></div></div>';
    }

    if (n === 0) {
      return h + '<div class="muted" style="margin:24px 0">아직 수집한 색이 없어요. 첫 색을 스쿱해 볼까요?</div>' +
        '<button class="btn" onclick="go(\'scoop\')">첫 스쿱 시작하기</button>';
    }

    const counts = {};
    db.colors.forEach(function (c) {
      c.palette.forEach(function (x) { counts[x] = (counts[x] || 0) + 1; });
    });
    h += '<h2>수집 스펙트럼</h2><div style="display:flex;height:120px;border-radius:12px;overflow:hidden">' +
      Object.keys(counts).map(function (x) {
        return '<div title="' + x + '" style="flex:' + counts[x] + ';background:' + x + '"></div>';
      }).join('') + '</div>';

    h += '<h2>최근 스쿱</h2><div class="grid">' +
      db.colors.slice(-4).reverse().map(function (c) {
        return '<div class="thumb" onclick="openDetail(\'' + c.id + '\')" style="background-image:url(' + c.img + ')"></div>';
      }).join('') + '</div>';
    return h;
  }

  function closeNudgeCard() {
    db.homeNudgeClosed = true;
    save();
    render();
  }

  // C-01 컬렉션
  function viewCollect() {
    const n = db.colors.length;
    let h = '<div class="row" style="align-items:flex-end;justify-content:space-between">' +
      '<div><div class="eyebrow">컬렉션</div><h1 style="margin-bottom:0">컬렉션 (' + n + ')</h1></div>' +
      (n ? '<button class="btn ghost" style="width:auto;padding:0 14px;height:36px;margin:0" onclick="toggleEditColl()">' +
            (ui.editColl ? '완료' : '편집') + '</button>' : '') +
      '</div>';

    if (!n) return h + '<div class="muted" style="margin-top:12px">저장된 팔레트가 없어요.</div>';

    h += '<div class="muted" style="margin:8px 0 12px">' +
      (ui.editColl ? '삭제할 팔레트의 × 를 누르세요.' : '팔레트를 누르면 상세를 볼 수 있어요.') + '</div>';

    h += '<div class="grid">' + db.colors.slice().reverse().map(function (c) {
      const open = ui.editColl ? '' : ' onclick="openDetail(\'' + c.id + '\')"';
      const x = ui.editColl
        ? '<button class="xbtn" title="삭제" onclick="event.stopPropagation();deleteColor(\'' + c.id + '\')">×</button>'
        : '';
      return '<div style="cursor:pointer"><div class="thumb" style="background-image:url(' + c.img + ')"' + open + '>' + x + '</div>' +
        '<div class="muted" style="margin-top:4px">' + c.palette.join(' · ') + (c.bookmark ? ' ★' : '') + '</div></div>';
    }).join('') + '</div>';
    return h;
  }

  function toggleEditColl() {
    ui.editColl = !ui.editColl;
    render();
  }

  function openDetail(id) {
    const c = db.colors.find(function (x) { return x.id === id; });
    if (!c) return;
    openModal(
      '<div class="eyebrow">팔레트 상세</div>' +
      '<img src="' + c.img + '" alt="">' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
        c.palette.map(function (h) { return '<span class="sw" style="background:' + h + '"></span>'; }).join('') +
      '</div>' +
      '<div class="muted">' + c.palette.join(' · ') + '</div>' +
      '<div class="muted">' + (c.memo ? esc(c.memo) : '기록 없음') + '</div>' +
      '<div class="muted">' + new Date(c.date).toLocaleDateString('ko-KR') + '</div>' +
      '<button class="btn ghost" onclick="toggleBookmark(\'' + c.id + '\')">' + (c.bookmark ? '북마크 해제' : '북마크하기 ★') + '</button>' +
      '<button class="btn danger" onclick="deleteColor(\'' + c.id + '\')">이 팔레트 삭제</button>' +
      '<button class="btn link" onclick="closeModal()">닫기</button>'
    );
  }

  function toggleBookmark(id) {
    const c = db.colors.find(function (x) { return x.id === id; });
    if (c) {
      c.bookmark = !c.bookmark;
      save();
    }
    closeModal();
    render();
  }

  function deleteColor(id) {
    askConfirm('이 팔레트를 삭제할까요? 삭제하면 되돌릴 수 없어요.', '삭제', function () {
      db.colors = db.colors.filter(function (x) { return x.id !== id; });
      save();
      closeModal();
      render();
      toast('팔레트를 삭제했어요');
    }, true);
  }

  // S-02 ~ S-06 스쿱
  function viewScoop() {
    const s = ui.scoop;

    if (s && s.step === 'camera') {
      if (s.denied) {
        return '<div class="eyebrow">S-02 · 카메라 권한</div>' +
          '<h1>카메라 권한이 꺼져 있어요</h1>' +
          '<div class="banner">색을 스쿱하려면 카메라 접근을 허용해 주세요.</div>' +
          '<div class="muted" style="margin-top:12px">' +
            '· iPhone: 설정 › scoop me › 카메라를 켜 주세요<br>' +
            '· Android: 설정 › 앱 › scoop me › 권한 › 카메라를 허용해 주세요<br>' +
            '· 웹 브라우저: 주소창의 카메라 아이콘에서 허용할 수 있어요' +
          '</div>' +
          '<div class="muted" style="margin-top:8px">앱에서는 이 화면의 버튼으로 OS 설정 화면을 바로 열 수 있어요. 웹에서는 위 경로를 따라 직접 변경해 주세요.</div>' +
          '<button class="btn" onclick="openCamera()">다시 시도</button>' +
          '<label class="btn ghost">앨범에서 선택<input type="file" accept="image/*" class="hidden" onchange="pickFile(this)"></label>' +
          '<button class="btn link" onclick="scoopCancel()">취소</button>';
      }
      return '<div class="eyebrow">S-02 · 촬영</div><h1>사진 촬영</h1>' +
        '<video id="cam" class="cam" autoplay playsinline muted></video>' +
        '<button class="btn" onclick="snap()">촬영</button>' +
        '<button class="btn ghost" onclick="scoopCancel()">취소</button>';
    }

    if (!s || !s.step || s.step === 'pick') {
      return '<div class="eyebrow">스쿱</div><h1>일상의 색 스쿱</h1>' +
        '<div class="muted">사진을 촬영하거나 앨범에서 골라 주세요.</div>' +
        '<button class="btn" style="margin-top:20px" onclick="openCamera()">사진 촬영</button>' +
        '<label class="btn ghost">앨범 선택<input type="file" accept="image/*" class="hidden" onchange="pickFile(this)"></label>' +
        '<button class="btn link" onclick="previewDenied()">카메라 권한 거부 화면 미리보기</button>';
    }

    if (s.step === 'edit') {
      return '<div class="eyebrow">S-04 · 누끼 및 영역 편집</div><h1>영역 편집</h1>' +
        '<div class="muted">누끼(배경 분리)는 아직 지원하지 않아요. 피사체 인식이 안 될 때와 같이 원본 전체에서 컬러를 고르는 방식으로 진행합니다.</div>' +
        '<img class="preview-img" src="' + s.img + '" alt="">' +
        '<div class="row" style="margin-top:12px"><button class="btn ghost" onclick="scoopCancel()">취소</button>' +
        '<button class="btn" onclick="goRecord()">다음</button></div>';
    }

    if (s.step === 'record') {
      return '<div class="eyebrow">S-05 · 컬러 피킹 및 기록</div><h1>컬러 피킹</h1>' +
        '<canvas id="picker" class="picker"></canvas>' +
        '<div class="muted" style="margin-top:6px">이미지를 탭하면 그 지점의 색이 추가됩니다. 칩을 누르면 제거돼요.</div>' +
        '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px">' +
          s.picked.map(function (h, i) {
            return '<span class="sw" title="' + h + ' 제거" style="background:' + h + '" onclick="unpick(' + i + ')"></span>';
          }).join('') +
        '</div>' +
        '<div class="muted">' + (s.picked.length ? s.picked.join(' · ') : '선택한 색이 없어요') + '</div>' +
        '<textarea placeholder="오늘의 색은 어땠나요? 메모를 남겨 보세요." oninput="setMemo(this.value)">' + esc(s.memo) + '</textarea>' +
        '<button class="btn" ' + (s.picked.length ? '' : 'disabled') + ' onclick="saveScoop()">컬렉션에 저장</button>' +
        '<button class="btn ghost" onclick="scoopCancel()">취소</button>';
    }

    // S-06 저장 완료
    return '<div class="eyebrow">S-06 · 저장 완료</div><h1>저장했어요</h1>' +
      '<div class="banner dark-banner">컬렉션에 저장했어요. 홈 스펙트럼에 반영됩니다.</div>' +
      '<button class="btn" onclick="go(\'collect\')">컬렉션 보기</button>' +
      '<button class="btn ghost" onclick="go(\'home\')">홈으로</button>' +
      '<button class="btn link" onclick="scoopAgain()">한 번 더 스쿱하기</button>';
  }

  function scoopAgain() {
    ui.scoop = { step: 'pick' };
    render();
  }

  function previewDenied() {
    leaveScoop();
    ui.scoop = { step: 'camera', stream: null, denied: true };
    render();
  }

  function goRecord() {
    ui.scoop.step = 'record';
    render();
  }

  function setMemo(v) {
    ui.scoop.memo = v;
    ui.scoop.dirty = true;
  }

  // MY 메뉴
  function viewMy() {
    const m = db.user;
    let h = '<div class="eyebrow">MY</div>';

    if (!m) {
      h += '<div class="banner" style="margin-bottom:16px">데이터는 이 기기에만 저장돼요. 앱을 삭제하면 사라져요.</div>' +
        '<div style="display:flex;gap:14px;align-items:center">' +
          '<div style="width:64px;height:64px;border-radius:50%;background:#E5E7EB"></div>' +
          '<div><div style="font-size:18px;font-weight:700">게스트</div>' +
          '<div class="muted">수집 ' + db.colors.length + '색 · 이 기기에 저장됨</div></div></div>' +
        '<button class="btn" onclick="showNudge(true)">로그인하고 데이터 백업하기</button>';
    } else {
      h += '<div style="display:flex;gap:14px;align-items:center">' +
          '<div style="width:64px;height:64px;border-radius:50%;background:#E5E7EB"></div>' +
          '<div><div style="font-size:18px;font-weight:700">' + esc(m.nick) + '</div>' +
          '<div class="muted">' + (m.provider === 'google' ? 'Google' : 'Apple') + ' 계정 · 수집 ' + db.colors.length + '색</div></div></div>' +
        '<div class="link-text" style="margin-top:10px" onclick="goSub(\'edit\')">프로필 편집 ›</div>';
    }

    const top = topHex();
    h += '<div class="muted" style="margin:14px 0">대표 색상: ' + (top
      ? '<span class="sw" style="width:16px;height:16px;border-radius:4px;vertical-align:middle;background:' + top + '"></span> ' + top
      : '—') + '</div>';

    h += '<div class="list">' + [
      ['mycolors', '1. 내 색상 자산'],
      ['settings', '2. 서비스 설정'],
      ['support', '3. 고객지원'],
      ['terms', '4. 약관 및 정보']
    ].map(function (it) {
      return '<div onclick="goSub(\'' + it[0] + '\')">' + it[1] + '<span style="color:#9CA3AF">›</span></div>';
    }).join('') + '</div>';
    return h;
  }

  function viewSub() {
    const back = '<div class="link-text" style="margin-bottom:8px" onclick="goSub(null)">‹ MY</div>';
    switch (ui.sub) {
      case 'mycolors': return back + viewMyColors();
      case 'edit': return back + viewEdit();
      case 'settings': return back + viewSettings();
      case 'support': return back + viewSupport();
      case 'terms': return back + viewTerms();
    }
    return viewMy();
  }

  // 내 색상 자산
  function viewMyColors() {
    const weekAgo = Date.now() - 7 * 864e5;
    const week = db.colors.filter(function (c) { return new Date(c.date).getTime() > weekAgo; }).length;
    const bm = db.colors.filter(function (c) { return c.bookmark; }).length;
    let h = '<h1>내 색상 자산</h1>' +
      '<div class="muted">이번 주 스쿱 ' + week + '개 · 북마크 ' + bm + '개 · 대표 색 ' + (topHex() || '—') + '</div>';

    if (!db.colors.length) {
      return h + '<div class="muted" style="margin-top:16px">수집한 색이 없어요. 첫 스쿱으로 시작해 보세요.</div>';
    }
    h += '<h2>내가 스쿱한 색</h2><div style="display:flex;gap:8px;flex-wrap:wrap">' +
      db.colors.slice().reverse().map(function (c) {
        return '<span class="sw" title="' + c.palette.join(' ') + '" style="background:' + c.palette[0] + '" onclick="openDetail(\'' + c.id + '\')"></span>';
      }).join('') + '</div>';
    h += '<div class="muted" style="margin-top:12px">팔레트를 지우려면 컬렉션 탭에서 편집을 눌러 주세요.</div>';
    return h;
  }

  // 프로필 편집
  function viewEdit() {
    if (!db.user) return '<h1>프로필 편집</h1><div class="muted">로그인 후 편집할 수 있어요.</div>';
    return '<h1>프로필 편집</h1>' +
      '<div class="muted">닉네임 (2~12자, 특수문자 제외)</div>' +
      '<input id="nick" value="' + esc(db.user.nick) + '" maxlength="20">' +
      '<div class="err" id="nickErr"></div>' +
      '<button class="btn" onclick="saveNick()">저장</button>' +
      '<button class="btn ghost" onclick="goSub(null)">취소</button>';
  }

  function saveNick() {
    const v = ($('nick').value || '').trim();
    const err = $('nickErr');
    if (v.length < 2 || v.length > 12) { err.textContent = '2~12자로 입력해 주세요'; return; }
    if (!/^[가-힣A-Za-z0-9]+$/.test(v)) { err.textContent = '특수문자는 사용할 수 없어요'; return; }
    if (C.reservedNicknames.indexOf(v.toLowerCase()) !== -1) { err.textContent = '이미 사용 중인 닉네임입니다'; return; }
    db.user.nick = v;
    save();
    ui.sub = null;
    render();
    toast('프로필을 저장했어요');
  }

  // 서비스 설정
  function viewSettings() {
    const s = db.settings;
    let h = '<h1>서비스 설정</h1><h2>계정 관리</h2>';
    if (!db.user) {
      h += '<div class="muted">비회원은 계정 설정이 없어요. 로그인하면 백업할 수 있어요.</div>';
    } else {
      h += '<div class="list"><div>' + (db.user.provider === 'google' ? 'Google' : 'Apple') +
        ' 계정 연동<span class="muted">연결됨</span></div>' +
        '<div onclick="withdraw()" style="color:#DC2626">탈퇴하기<span>›</span></div></div>';
    }
    h += '<h2>알림 설정</h2><div class="list">' +
      '<div><span>데일리 스쿱 리마인드 (PUSH)</span><input type="checkbox" style="width:auto;margin:0" ' +
        (s.daily ? 'checked' : '') + ' onchange="setSetting(\'daily\',this.checked)"></div>' +
      '<div><span>마케팅 정보 수신 동의 (선택)</span><input type="checkbox" style="width:auto;margin:0" ' +
        (s.marketing ? 'checked' : '') + ' onchange="setSetting(\'marketing\',this.checked)"></div>' +
      '</div>' +
      '<div class="muted" style="margin-top:6px">마케팅 수신은 선택 사항이며, 동의하지 않아도 서비스를 이용할 수 있어요.</div>' +
      '<h2>언어 설정</h2><div class="list"><div><span>언어</span>' +
        '<select style="width:auto;margin:0" onchange="setSetting(\'lang\',this.value)">' +
          [['system', '시스템 기본'], ['ko', '한국어'], ['en', 'English']].map(function (o) {
            return '<option value="' + o[0] + '" ' + (s.lang === o[0] ? 'selected' : '') + '>' + o[1] + '</option>';
          }).join('') +
        '</select></div></div>' +
      '<div class="muted" style="margin-top:8px">언어 선택은 저장만 되며, 화면 번역은 아직 적용되지 않았어요.</div>';
    return h;
  }

  function setSetting(k, v) {
    db.settings[k] = v;
    save();
  }

  // 고객지원
  function viewSupport() {
    let h = '<h1>고객지원</h1><h2>공지사항</h2><div class="list">' +
      C.notices.map(function (n, i) {
        return '<div class="block" onclick="toggleNotice(' + i + ')">' +
          '<div style="display:flex;justify-content:space-between;align-items:center;padding:0;min-height:0">' + esc(n.t) +
          '<span style="color:#9CA3AF">' + (ui.noticeOpen === i ? '⌃' : '⌄') + '</span></div>' +
          (ui.noticeOpen === i ? '<div class="muted" style="margin-top:6px">' + esc(n.b) + '</div>' : '') + '</div>';
      }).join('') + '</div>';

    h += '<h2>자주 묻는 질문</h2>' + C.faqs.map(function (f, i) {
      return '<div class="faq" onclick="toggleFaq(' + i + ')">' + esc(f.q) +
        (ui.faqOpen === i ? '<div class="ans">' + esc(f.a) + '</div>' : '') + '</div>';
    }).join('');

    h += '<h2>1:1 문의하기</h2>' +
      '<div class="muted">답변을 받을 이메일과 문의 내용을 남겨 주세요.</div>' +
      '<input id="inqEmail" type="email" placeholder="이메일 주소" style="margin-top:8px">' +
      '<select id="inqType" style="margin-top:8px"><option>앱 사용 문의</option><option>오류 신고</option><option>기타</option></select>' +
      '<textarea id="inq" placeholder="문의 내용을 입력해 주세요" style="margin-top:8px"></textarea>' +
      '<div class="err" id="inqErr"></div>' +
      '<button class="btn" onclick="sendInquiry()">보내기</button>' +
      '<div class="muted" style="margin-top:8px">접수 ' + db.support.length + '건 · 프로토타입에서는 이 기기에만 저장되며 실제로 전송되지 않아요.</div>';
    return h;
  }

  function toggleNotice(i) {
    ui.noticeOpen = ui.noticeOpen === i ? -1 : i;
    render();
  }
  function toggleFaq(i) {
    ui.faqOpen = ui.faqOpen === i ? -1 : i;
    render();
  }

  function sendInquiry() {
    const email = ($('inqEmail').value || '').trim();
    const text = ($('inq').value || '').trim();
    const err = $('inqErr');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { err.textContent = '올바른 이메일 주소를 입력해 주세요'; return; }
    if (!text) { err.textContent = '문의 내용을 입력해 주세요'; return; }
    db.support.push({ email: email, type: $('inqType').value, text: text, date: new Date().toISOString() });
    save();
    toast('문의가 접수되었어요');
    render();
  }

  // 약관 및 정보
  function viewTerms() {
    let h = '<h1>약관 및 정보</h1><h2>약관</h2><div class="list">' +
      '<div class="block" onclick="showTerms()"><span>서비스 이용약관</span><span style="color:#9CA3AF">›</span></div>' +
      '<div class="block" onclick="showPolicy()"><b>개인정보 처리방침</b><span style="color:#9CA3AF">›</span></div>' +
      '</div>';
    h += '<h2>앱 정보</h2><div class="list"><div><span>앱 버전</span><span class="muted">1.0.3</span></div></div>';
    h += '<div class="muted" style="margin-top:8px">최신 버전 확인과 업데이트 안내는 스토어 연동 후 제공됩니다.</div>';
    if (db.user) {
      h += '<button class="btn ghost" onclick="logout()">로그아웃</button>' +
        '<div class="muted" style="margin-top:6px">로그아웃하면 시작 화면으로 돌아가요. 이 기기에 저장된 기록은 남아 있어요.</div>';
    }
    return h;
  }

  /* ---------- 5. 기능 ---------- */

  // 카메라
  async function openCamera() {
    leaveScoop();
    ui.scoop = { step: 'camera', stream: null, denied: false };
    render();

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      ui.scoop.denied = true;
      render();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
      if (!ui.scoop || ui.scoop.step !== 'camera') {
        stream.getTracks().forEach(function (t) { t.stop(); });
        return;
      }
      ui.scoop.stream = stream;
      render();
    } catch (e) {
      if (!ui.scoop || ui.scoop.step !== 'camera') return;
      ui.scoop.denied = true;
      render();
    }
  }

  function snap() {
    const v = $('cam');
    if (!v || !v.videoWidth) { toast('카메라를 준비하는 중이에요'); return; }
    const c = document.createElement('canvas');
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    c.getContext('2d').drawImage(v, 0, 0);
    const img = c.toDataURL('image/jpeg', 0.92);
    leaveScoop();
    ui.scoop = { step: 'edit', img: img, picked: [], memo: '', dirty: false };
    render();
  }

  function pickFile(input) {
    const file = input.files && input.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function () {
      leaveScoop();
      ui.scoop = { step: 'edit', img: reader.result, picked: [], memo: '', dirty: false };
      render();
    };
    reader.readAsDataURL(file);
  }

  // 이미지 위 탭으로 색 추출
  function drawPicker() {
    const cv = $('picker');
    if (!cv || !ui.scoop || !ui.scoop.img) return;
    const ctx = cv.getContext('2d');
    const img = new Image();
    img.onload = function () {
      const w = Math.min(img.width, 700);
      cv.width = w;
      cv.height = Math.round(img.height * (w / img.width));
      ctx.drawImage(img, 0, 0, cv.width, cv.height);
      cv.onclick = function (e) {
        const r = cv.getBoundingClientRect();
        const x = Math.min(cv.width - 1, Math.floor((e.clientX - r.left) * cv.width / r.width));
        const y = Math.min(cv.height - 1, Math.floor((e.clientY - r.top) * cv.height / r.height));
        const d = ctx.getImageData(x, y, 1, 1).data;
        const hex = '#' + [d[0], d[1], d[2]].map(function (v) {
          return v.toString(16).padStart(2, '0');
        }).join('').toUpperCase();
        ui.scoop.picked.push(hex);
        ui.scoop.dirty = true;
        render();
      };
    };
    img.src = ui.scoop.img;
  }

  function unpick(i) {
    ui.scoop.picked.splice(i, 1);
    ui.scoop.dirty = true;
    render();
  }

  function scoopCancel() {
    const s = ui.scoop;
    if (s && s.step === 'record' && (s.picked.length || (s.memo || '').trim())) {
      askConfirm('작성 중인 내용이 사라져요. 취소할까요?', '취소하기', function () {
        leaveScoop();
        render();
      }, true);
      return;
    }
    leaveScoop();
    render();
  }

  // 저장용 이미지 축소. 캔버스로 다시 그리면서 EXIF(GPS 등) 메타데이터가 제거됩니다.
  function makeThumb(src) {
    return new Promise(function (resolve) {
      const im = new Image();
      im.onload = function () {
        const s = Math.min(1, 480 / im.width);
        const c = document.createElement('canvas');
        c.width = Math.round(im.width * s);
        c.height = Math.round(im.height * s);
        c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
        resolve(c.toDataURL('image/jpeg', 0.7));
      };
      im.onerror = function () { resolve(''); };
      im.src = src;
    });
  }

  async function saveScoop() {
    const s = ui.scoop;
    if (!s || !s.picked.length) return;
    const img = await makeThumb(s.img);
    db.colors.push({
      id: Date.now().toString(36),
      img: img,
      palette: s.picked.slice(),
      memo: (s.memo || '').trim(),
      date: new Date().toISOString(),
      bookmark: false
    });
    save();
    ui.scoop = { step: 'done' };
    render();
    if (!db.user && db.colors.length >= db.nextNudge) showNudge(false);
  }

  // 로그인 (시뮬레이션)
  function showNudge(fromProfile) {
    const n = db.colors.length;
    openModal(
      '<div class="eyebrow">L-01 · 로그인</div>' +
      '<div style="font-size:20px;font-weight:700;line-height:1.4">' +
        (n ? '수집한 ' + n + '색, 잃어버리지 않게 백업할까요?' : '로그인하고 기록을 백업해 보세요') + '</div>' +
      '<div class="muted">기존 계정이 있다면 이 기기의 기록이 계정에 합쳐져요.</div>' +
      '<button class="btn ghost" onclick="login(\'google\')">Google로 로그인</button>' +
      '<button class="btn dark" onclick="login(\'apple\')">Apple로 로그인</button>' +
      '<button class="btn link" onclick="' + (fromProfile ? 'closeModal()' : 'laterNudge()') + '">나중에 하기</button>' +
      '<div class="muted" style="font-size:12px;text-align:center">로그인 시 <span class="legal" onclick="showPolicy()">개인정보 처리방침</span>에 동의하는 것으로 봅니다.</div>' +
      '<div class="muted" style="font-size:12px">프로토타입: 실제 소셜 로그인은 연결되어 있지 않아요. 선택하면 로그인 상태만 흉내 냅니다.</div>'
    );
  }

  function laterNudge() {
    db.nextNudge = db.colors.length + 3;
    save();
    closeModal();
  }

  function login(provider) {
    const merged = db.colors.length;
    db.user = { nick: 'scoop' + Math.random().toString(36).slice(2, 6), provider: provider };
    db.started = true;
    save();
    closeModal();
    ui.full = null;
    ui.tab = 'my';
    ui.sub = null;
    render();
    toast(merged ? '이 기기의 색 ' + merged + '개를 계정에 합쳤어요 (시뮬레이션)' : '로그인했어요 (시뮬레이션)');
  }

  // 탈퇴
  function withdraw() {
    askConfirm('탈퇴하면 수집한 색상, 이미지, 팔레트가 모두 삭제되며 복구할 수 없어요. 계속할까요?', '계속', askWithdrawWord, true);
  }

  function askWithdrawWord() {
    openModal(
      '<div class="eyebrow">탈퇴하기</div>' +
      '<div style="font-size:17px;font-weight:700;line-height:1.5">확인을 위해 "탈퇴"를 입력해 주세요</div>' +
      '<input id="wd" placeholder="탈퇴" autocomplete="off">' +
      '<div class="err" id="wdErr"></div>' +
      '<button class="btn danger" onclick="doWithdraw()">탈퇴 완료하기</button>' +
      '<button class="btn ghost" onclick="closeModal()">돌아가기</button>'
    );
  }

  function doWithdraw() {
    const typed = (($('wd') && $('wd').value) || '').trim();
    if (typed !== '탈퇴') {
      $('wdErr').textContent = '"탈퇴"를 정확히 입력해 주세요';
      return;
    }
    closeModal();
    ui.lastWithdrawn = db.colors.length;
    leaveScoop();
    db = defaultDb();
    save();
    ui.sub = null;
    ui.tab = 'my';
    ui.full = 'withdrawn';
    render();
  }

  // 로그아웃
  function logout() {
    askConfirm('로그아웃할까요?', '로그아웃', function () {
      db.user = null;
      db.started = false;
      save();
      leaveScoop();
      ui.sub = null;
      ui.tab = 'my';
      ui.full = 'onboarding';
      render();
      toast('로그아웃했어요');
    }, true);
  }

  // 약관, 방침 (모달)
  function showTerms() {
    openModal(
      '<div class="eyebrow">서비스 이용약관</div><h1 style="margin-top:0">서비스 이용약관</h1>' +
      '<div class="policy">' + C.terms.map(function (t) {
        return '<h3>' + t[0] + '</h3><p>' + t[1] + '</p>';
      }).join('') + '<p class="muted">시행일: [입력] · 전문은 법률 검토 후 게시합니다.</p></div>' +
      '<button class="btn" onclick="closeModal()">닫기</button>'
    );
  }

  function showPolicy() {
    openModal(
      '<div class="eyebrow">개인정보 처리방침</div><h1 style="margin-top:0">개인정보 처리방침</h1>' +
      '<div class="policy">' + C.policy.map(function (p) {
        return '<h3>' + p[0] + '</h3>' + p[1];
      }).join('') + '</div>' +
      '<div class="muted">대괄호 []로 표시된 항목은 출시 전 실제 운영 정보로 채워야 합니다.</div>' +
      '<button class="btn" onclick="closeModal()">닫기</button>'
    );
  }

  /* ---------- 전역 노출 (index.html의 onclick에서 호출) ---------- */
  Object.assign(window, {
    go: go, goSub: goSub, render: render, toast: toast,
    startGuest: startGuest, backToStart: backToStart, login: login,
    showTerms: showTerms, showPolicy: showPolicy, showNudge: showNudge, laterNudge: laterNudge,
    closeModal: closeModal, closeNudgeCard: closeNudgeCard, toggleEditColl: toggleEditColl,
    openDetail: openDetail, toggleBookmark: toggleBookmark, deleteColor: deleteColor,
    openCamera: openCamera, snap: snap, pickFile: pickFile, scoopCancel: scoopCancel,
    previewDenied: previewDenied, goRecord: goRecord, setMemo: setMemo, unpick: unpick,
    saveScoop: saveScoop, scoopAgain: scoopAgain,
    saveNick: saveNick, setSetting: setSetting,
    toggleNotice: toggleNotice, toggleFaq: toggleFaq, sendInquiry: sendInquiry,
    withdraw: withdraw, doWithdraw: doWithdraw, logout: logout, runOk: runOk
  });

  render();
})();
