/* 列车贪吃派对 · 本地离线版 — 界面逻辑
 * 所有对局均在浏览器本地进行，不联网、不登录、不包含 AI 对话。
 */
(function () {
  'use strict';

  const DATA = window.TP_DATA;
  const ENGINE = window.TP_ENGINE;

  // In the standalone single-file build, window.TP_ASSET_URL resolves a bundled
  // asset path to its data: URL.  In the regular multi-file build it is absent,
  // so the original relative path is used unchanged.
  function assetUrl(path) {
    if (typeof window !== 'undefined' && typeof window.TP_ASSET_URL === 'function') {
      return window.TP_ASSET_URL(path);
    }
    return path;
  }

  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.prototype.slice.call((root || document).querySelectorAll(sel));
  const SETTINGS_KEY = 'train-party-local-v1';
  const APP_VERSION = '1.5.8';
  const REPLAY_DB_NAME = 'train_party_replays';
  const REPLAY_DB_VERSION = 1;
  const REPLAY_LIMIT = 20;
  const TRACKS = {
    main: 'assets/audio/bgm_main.mp3',
    final: 'assets/audio/bgm_final.mp3'
  };

  const state = {
    screen: 'start',
    selectedHeroes: [],
    boxKinds: ['eat', 'guard', 'cake'],
    gender: 'female',
    muted: false,
    playConfirm: true,
    bgm: null,
    audioStarted: false,
    currentTrack: '',
    game: null,
    selectedRef: null,
    targetSet: new Set(),
    uiBusy: false,
    prompt: null,
    modal: null,
    result: null,
    appPaused: false,
    replayRecording: false,
    replayRecorder: null,
    replayView: null,
    replayReturnScreen: 'result',
    replayArchived: false,
    replayArchivePromise: null,
    replayArchiveQueue: Promise.resolve(),
    replayList: [],
    playedCard: null,
    cardPopSeq: 0,
    cardPopTimer: null,
    skillFlashes: [],
    skillFlashSeq: 0,
    skillFlashTimers: new Set(),
    handStacked: false
  };

  const els = {};

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }

  function heroFull(id) {
    // 官方活动素材没有长夜月的 Q 版全身立绘，使用官方 Q 版头像作为变身立绘。
    if (id === 'evernight') return assetUrl('assets/img/portrait_evernight.png');
    return assetUrl('assets/img/full_' + id + '.png');
  }
  function showScreen(name) {
    const ids = { start: 'screen-start', pick: 'screen-pick', replays: 'screen-replays', battle: 'screen-battle', result: 'screen-result', replay: 'screen-replay' };
    $$('.screen').forEach((s) => s.classList.add('hidden'));
    const target = document.getElementById(ids[name]);
    if (target) target.classList.remove('hidden');
    state.screen = name;
    updateBgm();
  }

  function uiSleep(ms) {
    // 当玩家在查看规则 / 角色详情 / 战报等自定义弹窗时，暂停本地对手的行动。
    // 完整保留引擎设定的思考/结算时间，不再把它压缩到 120ms。
    const testSpeed = (typeof window.__TP_TEST_SPEED__ === 'number' && window.__TP_TEST_SPEED__ > 0)
      ? window.__TP_TEST_SPEED__ : 1;
    let remaining = Math.max(0, (Number(ms) || 0) * testSpeed);
    let last = Date.now();
    return new Promise(function (resolve) {
      const tick = function () {
        const now = Date.now();
        const paused = state.appPaused || document.hidden || (state.screen === 'battle' && state.modal && state.modal.type === 'custom');
        if (paused) {
          last = now;
          window.setTimeout(tick, 80);
          return;
        }
        remaining -= Math.max(0, now - last);
        last = now;
        if (remaining <= 0) {
          resolve();
          return;
        }
        window.setTimeout(tick, Math.min(remaining, 100));
      };
      tick();
    });
  }

  /* ---------- toast ---------- */

  function toast(message, tone, duration) {
    const root = els.toastRoot;
    if (!root) return;
    const el = document.createElement('div');
    el.className = 'toast ' + (tone || '');
    el.textContent = message;
    while (root.children.length >= 3) root.removeChild(root.firstChild);
    root.appendChild(el);
    window.setTimeout(function () {
      el.classList.add('out');
      window.setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 240);
    }, duration || 2200);
  }

  /* ---------- settings ---------- */

  function loadSettings() {
    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      if (!raw) return;
      const d = JSON.parse(raw);
      if (Array.isArray(d.heroes)) {
        const seen = new Set();
        state.selectedHeroes = d.heroes.filter((id) => {
          if (!DATA.HEROES[id] || seen.has(id)) return false;
          seen.add(id);
          return true;
        }).slice(0, 5);
      }
      if (Array.isArray(d.box)) {
        const seen = new Set();
        const box = d.box.filter((k) => {
          if (!DATA.CARDS[k] || !DATA.BOX_CARD_IDS.includes(k) || seen.has(k)) return false;
          seen.add(k);
          return true;
        }).slice(0, 3);
        if (box.length || d.box.length === 0) state.boxKinds = box;
      }
      if (d.gender === 'male' || d.gender === 'female') state.gender = d.gender;
      if (typeof d.muted === 'boolean') state.muted = d.muted;
      if (typeof d.playConfirm === 'boolean') state.playConfirm = d.playConfirm;
    } catch (e) { /* localStorage 不可用时忽略 */ }
  }

  function saveSettings() {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify({
        heroes: state.selectedHeroes,
        box: state.boxKinds,
        gender: state.gender,
        muted: state.muted,
        playConfirm: state.playConfirm
      }));
    } catch (e) { /* ignore */ }
  }

  /* ---------- audio ---------- */

  function updateSoundLabels() {
    $$('.sound-toggle').forEach(function (btn) {
      btn.textContent = state.muted ? '音乐：关' : '音乐：开';
    });
  }

  function ensureAudio() {
    state.audioStarted = true;
    if (!state.bgm) state.bgm = document.getElementById('bgm');
  }

  function setTrack(track) {
    state.currentTrack = track;
    if (!state.audioStarted || state.muted) return;
    const bgm = state.bgm || document.getElementById('bgm');
    if (!bgm) return;
    if (bgm.dataset.track === track && !bgm.paused) return;
    bgm.dataset.track = track;
    bgm.src = assetUrl(TRACKS[track] || TRACKS.main);
    bgm.loop = true;
    bgm.volume = 0.32;
    const p = bgm.play();
    if (p && typeof p.catch === 'function') p.catch(function () {});
  }

  function updateBgm() {
    if (!state.audioStarted) return;
    if (state.muted) {
      const bgm = state.bgm || document.getElementById('bgm');
      if (bgm) bgm.pause();
      return;
    }
    const g = state.game;
    const finalFight = state.screen === 'battle' && g && !g.over && g.alivePlayers().length <= 2;
    setTrack(finalFight ? 'final' : 'main');
  }

  function toggleSound() {
    state.muted = !state.muted;
    if (state.muted) {
      const bgm = state.bgm || document.getElementById('bgm');
      if (bgm) bgm.pause();
    } else {
      ensureAudio();
      updateBgm();
    }
    saveSettings();
    updateSoundLabels();
  }

  /* ---------- modal framework ---------- */

  function openModalHtml(html, opts) {
    opts = opts || {};
    const prev = els.modalRoot.querySelector('.modal-card');
    const scrollTop = opts.preserveScroll && prev ? prev.scrollTop : 0;
    els.modalRoot.innerHTML = '<div class="modal-backdrop" data-modal-backdrop="1">' +
      '<div class="modal-card ' + (opts.className || '') + '" role="dialog" aria-modal="true">' + html + '</div></div>';
    els.modalRoot.classList.remove('hidden');
    state.modal = { type: opts.type || 'custom', name: opts.name || 'generic', data: opts.data || null };
    const next = els.modalRoot.querySelector('.modal-card');
    if (next && scrollTop) next.scrollTop = scrollTop;
  }

  function closeModal() {
    els.modalRoot.classList.add('hidden');
    els.modalRoot.innerHTML = '';
    state.modal = null;
    if (state.screen === 'battle' && state.game) renderBattle();
  }

  function modalIsOpen() {
    return !!state.modal;
  }

  function modalHead(eyebrow, title, options) {
    options = options || {};
    return '<div class="modal-head"><div>' +
      (eyebrow ? '<div class="modal-eyebrow">' + esc(eyebrow) + '</div>' : '') +
      '<div class="modal-title">' + esc(title) + '</div></div>' +
      (options.close === false ? '' : '<button type="button" class="modal-close" data-modal-close="1" aria-label="关闭">×</button>') +
      '</div>';
  }

  /* ---------- pick screen ---------- */

  function heroSkillSummary(h) {
    if (!h.skills || !h.skills.length) return '';
    return h.skills[0].name + (h.skills.length > 1 ? ' 等' : '');
  }

  function renderPick() {
    if (!state.selectedHeroes) state.selectedHeroes = [];
    const grid = els.heroGrid;
    const roster = $('.pick-roster');
    const rosterTop = roster ? roster.scrollTop : 0;
    grid.innerHTML = DATA.HERO_LIST.map(function (h) {
      const selected = state.selectedHeroes.includes(h.id);
      return '<div class="hero-card' + (selected ? ' selected' : '') + '" data-hero="' + h.id + '" role="button" tabindex="0">' +
        '<div class="hero-check">✓</div>' +
        '<button type="button" class="hero-info" data-hero-info="' + h.id + '" aria-label="查看 ' + esc(h.name) + ' 的详细信息">?</button>' +
        '<div class="hero-art"><img src="' + heroFull(h.id) + '" alt="' + esc(h.name) + '" draggable="false"></div>' +
        '<div class="hero-name">' + esc(h.name) + '</div>' +
        '<div class="hero-skill">' + esc(heroSkillSummary(h)) + '</div>' +
        '</div>';
    }).join('');
    if (roster) roster.scrollTop = rosterTop;

    const slots = [];
    for (let i = 0; i < 5; i++) {
      const id = state.selectedHeroes[i];
      if (id) {
        const h = DATA.HEROES[id];
        const allyName = h.ally ? h.ally.name : '无';
        slots.push('<div class="team-slot filled" data-team-remove="' + id + '" title="点击移除 ' + esc(h.name) + ' · ' + esc(allyName) + '">' +
          '<img src="' + esc(assetUrl('assets/img/portrait_' + id + '.png')) + '" alt="">' +
          '<div class="slot-name">' + esc(h.name) + '</div>' +
          '</div>');
      } else {
        slots.push('<div class="team-slot">待邀请</div>');
      }
    }
    els.teamSlots.innerHTML = slots.join('');

    const boxChips = [];
    for (let i = 0; i < 3; i++) {
      const kind = state.boxKinds[i];
      if (kind && DATA.CARDS[kind]) {
        const c = DATA.CARDS[kind];
        boxChips.push('<div class="box-chip" title="' + esc(c.name) + '"><img src="' + c.image + '" alt=""></div>');
      } else {
        boxChips.push('<div class="box-chip empty"></div>');
      }
    }
    els.boxChips.innerHTML = boxChips.join('');
    els.boxCount.textContent = state.boxKinds.length + '/3';

    const count = state.selectedHeroes.length;
    els.pickCount.textContent = '已邀请 ' + count + '/5';
    els.pickCountSide.textContent = count + '/5';
    els.btnEnter.disabled = count !== 5;
    els.btnEnter.textContent = count === 5 ? '进入对局' : '还需邀请 ' + (5 - count) + ' 位伙伴';

    $$('.gender-btn').forEach(function (b) {
      b.classList.toggle('active', b.dataset.gender === state.gender);
    });
  }

  function toggleHero(heroId) {
    if (!DATA.HEROES[heroId]) return;
    const i = state.selectedHeroes.indexOf(heroId);
    if (i >= 0) {
      state.selectedHeroes.splice(i, 1);
    } else {
      if (state.selectedHeroes.length >= 5) {
        toast('最多只能邀请 5 位伙伴');
        return;
      }
      state.selectedHeroes.push(heroId);
    }
    saveSettings();
    renderPick();
  }

  function randomPick() {
    const pool = DATA.HERO_LIST.map((h) => h.id);
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const t = pool[i]; pool[i] = pool[j]; pool[j] = t;
    }
    state.selectedHeroes = pool.slice(0, 5);
    saveSettings();
    renderPick();
    toast('已随机邀请 5 位伙伴', 'good');
  }

  function openHeroDetail(heroId) {
    const h = DATA.HEROES[heroId];
    if (!h) return;
    const humanHero = !!(state.game && state.game.human && state.game.human.heroId === heroId);
    const ownText = function (text) {
      return humanHero ? String(text || '') : thirdPersonSkillText(text, h.name);
    };
    const skillHtml = (h.skills || []).map(function (s) {
      return '<div class="skill-box"><div class="s-name">' + esc(s.name) +
        ' <span class="s-type">' + esc(s.type) + '</span></div><div class="s-desc">' + esc(ownText(s.desc)) + '</div></div>';
    }).join('');
    const ally = h.ally || {};
    const active = state.game && state.game.players.find(function (p) { return p.heroId === heroId; });
    const hpText = String(active ? active.maxHp : (h.maxHp || 4));
    const html = modalHead('PARTNER', h.name) +
      '<div class="hero-detail">' +
      '<div class="hero-detail-art"><img src="' + heroFull(h.id) + '" alt="' + esc(h.name) + '"></div>' +
      '<div>' +
      '<p class="hero-bio">' + esc(h.bio) + '</p>' +
      '<p class="hero-hp">初始小点心：' + esc(hpText) + '</p>' +
      '<h4>角色技能</h4>' + skillHtml +
      '<h4>搭伙技</h4>' +
      '<div class="skill-box ally-box"><div class="s-name">' + esc(ally.name || '无') + '</div><div class="s-desc">' + esc(ownText(ally.desc || '')) + '</div></div>' +
      '</div></div>';
    openModalHtml(html, { type: 'custom', name: 'hero' });
  }

  function openDuelSkillModal() {
    const g = state.game;
    if (!g || !g.human) return;
    const skill = (g.human.hero && g.human.hero.duelSkill) || {
      name: '决战兵器',
      desc: '一次出牌结算后，若你在最终对决中被对方吃掉小点心，随机获得对方的 1 张手牌。'
    };
    const html = modalHead('FINAL DUEL', '最终对决技能') +
      '<p class="modal-message">场上只剩两人，所有搭伙关系解除。你的搭伙技已变为【' + esc(skill.name) + '】。</p>' +
      '<div class="skill-box ally-box">' +
      '<div class="s-name">' + esc(skill.name) + ' <span class="s-type">最终对决</span></div>' +
      '<div class="s-desc">' + esc(skill.desc) + '</div></div>' +
      '<p class="modal-message" style="margin-top:10px;">这个技能会在对手的出牌结算结束后自动触发，不需要主动使用。</p>';
    openModalHtml(html, { type: 'custom', name: 'duelSkill' });
  }

  function openBoxModal() {
    const selected = state.boxKinds.slice(0, 3);
    openModalHtml(buildBoxModalHtml(selected), {
      type: 'custom', name: 'box', className: 'wide', data: { selected: selected }
    });
  }

  function buildBoxModalHtml(selected) {
    const cards = DATA.BOX_CARD_IDS.map(function (kind) {
      const c = DATA.CARDS[kind];
      const active = selected.includes(kind);
      return '<button type="button" class="option-card' + (active ? ' selected' : '') + '" data-box-card="' + kind + '">' +
        '<img src="' + c.image + '" alt="">' +
        '<div class="opt-name">' + esc(c.name) + '</div>' +
        '<div class="opt-desc">' + esc(c.desc) + '</div>' +
        '<span class="opt-check">✓</span>' +
        '</button>';
    }).join('');
    return modalHead('LOADOUT', '妙妙盒') +
      '<p class="modal-message">选择最多 3 张牌带入对局。妙妙盒中的牌不计入手牌，使用或打出后消耗；你每次对其他角色造成小点心损失，都会向妙妙盒补充 1 张牌。</p>' +
      '<div class="option-grid">' + cards + '</div>' +
      '<div class="modal-actions"><span class="count">已选 ' + selected.length + '/3</span>' +
      '<button type="button" class="btn btn-ghost small" data-box-cancel="1">取消</button>' +
      '<button type="button" class="btn btn-primary small" data-box-confirm="1">确认修改</button></div>';
  }

  function renderBoxModal() {
    if (!state.modal || state.modal.name !== 'box') return;
    openModalHtml(buildBoxModalHtml(state.modal.data.selected), {
      type: 'custom', name: 'box', className: 'wide', preserveScroll: true,
      data: { selected: state.modal.data.selected }
    });
  }

  /* ---------- game ---------- */

  function startGame() {
    if (state.selectedHeroes.length !== 5) {
      toast('请先邀请 5 位伙伴');
      return;
    }
    closeModal();
    const box = state.boxKinds.filter(function (k) { return !!DATA.CARDS[k]; }).slice(0, 3);
    state.boxKinds = box;
    saveSettings();
    const game = new ENGINE.Game({
      heroIds: state.selectedHeroes.slice(),
      boxKinds: box.slice(),
      humanName: '你',
      humanGender: state.gender,
      hooks: { choose: humanChoose },
      sleep: uiSleep
    });
    if (state.replayView) stopReplayPlayback();
    state.game = game;
    state.result = null;
    state.selectedRef = null;
    state.targetSet = new Set();
    state.uiBusy = false;
    state.prompt = null;
    state.replayView = null;
    state.replayRecording = true;
    state.replayRecorder = { frames: [], logs: [], lastLogId: 0, lastSig: '' };
    state.replayArchived = false;
    state.replayArchivePromise = null;
    clearTransientVisuals();
    ensureAudio();
    game.on('change', function (g) {
      if (state.game === g && state.screen === 'battle') renderBattle();
    });
    game.on('over', function (result, g) {
      if (state.game === g) onGameOver(result);
    });
    game.on('judgment', function (info) {
      if (state.game !== game || !info) return;
      toast('判定牌：【' + info.cardName + '】', 'judgment', 1800);
    });
    game.on('cardPlayed', function (info) {
      if (state.game !== game || !info) return;
      showPlayedCard(info);
    });
    game.on('skillApplied', function (info) {
      if (state.game !== game || !info) return;
      showSkillApplied(info);
    });
    showScreen('battle');
    renderBattle();
    game.start().catch(function (err) {
      console.error(err);
      if (state.game === game) {
        state.game = null;
        toast('对局启动失败：' + (err && err.message ? err.message : err), 'bad');
        showStart();
      }
    });
  }

  function onGameOver(result) {
    if (state.screen === 'result') return;
    state.result = result;
    state.uiBusy = false;
    state.prompt = null;
    state.selectedRef = null;
    if (state.screen === 'battle') {
      renderBattle();
      captureReplayFrame(false);
    }
    state.replayRecording = false;
    closeModal();
    renderResult(result);
    showScreen('result');
    beginReplayArchive(result);
  }

  /* ---------- human decisions (called by engine) ---------- */

  function defaultChoice(request) {
    switch (request.type) {
      case 'response': return { ref: request.autoRef || null };
      case 'cards': {
        const refs = Array.isArray(request.autoRefs)
          ? request.autoRefs.slice()
          : (request.options || []).slice(0, request.count || 0).map((o) => o.ref);
        return { refs: refs };
      }
      case 'choice': return { id: request.autoId || (request.options && request.options[0] && request.options[0].id) || null };
      case 'target': return { targetId: request.autoTarget || (request.candidates && request.candidates[0] && request.candidates[0].id) || null };
      default: return null;
    }
  }

  function humanChoose(request, game) {
    if (!game || game !== state.game || state.screen !== 'battle' || game.over || !game.started) {
      return Promise.resolve(defaultChoice(request));
    }
    return new Promise(function (resolve) {
      state.selectedRef = null;
      state.targetSet = new Set();
      if (state.screen === 'battle') renderBattle();
      state.prompt = {
        request: request,
        resolve: resolve,
        selectedRef: null,
        selectedRefs: [],
        selectedTargetId: null
      };
      renderPromptModal(false);
    });
  }

  function resolvePrompt(result) {
    const prompt = state.prompt;
    if (!prompt) return;
    state.prompt = null;
    closeModal();
    if (state.screen === 'battle') renderBattle();
    prompt.resolve(result);
  }

  function renderPromptModal(keepScroll) {
    const prompt = state.prompt;
    if (!prompt) return;
    const req = prompt.request;
    let body = '';
    let className = 'wide';

    if (req.type === 'response') {
      const selected = prompt.selectedRef;
      const selectedOption = (req.options || []).find((o) => o.ref === selected);
      const options = (req.options || []).map(function (o) {
        return optionCardHtml(o, selected === o.ref);
      }).join('');
      const desc = selectedOption
        ? '<div class="selected-desc"><b>【' + esc(selectedOption.name) + '】</b> ' + esc(selectedOption.desc) + '</div>'
        : '<div class="selected-desc">选择一张牌后点击「打出」；也可以直接放弃。</div>';
      const confirmLabel = selectedOption
        ? (req.kind === 'cake' ? '使用【糕】' : '打出')
        : '打出';
      body = modalHead('需要你的选择', req.title, { close: false }) +
        '<p class="modal-message">' + esc(req.message) + '</p>' +
        '<div class="option-grid">' + options + '</div>' + desc +
        '<div class="modal-actions">' +
        '<button type="button" class="btn btn-ghost small" data-prompt-action="pass">' + esc(req.passLabel || '不出') + '</button>' +
        '<button type="button" class="btn btn-primary small" data-prompt-action="confirm" ' + (selected ? '' : 'disabled') + '>' + esc(confirmLabel) + '</button>' +
        '</div>';
    } else if (req.type === 'cards') {
      const selected = prompt.selectedRefs || [];
      const options = (req.options || []).map(function (o) {
        return optionCardHtml(o, selected.includes(o.ref));
      }).join('');
      const names = selected.map(function (ref) {
        const o = (req.options || []).find((x) => x.ref === ref);
        return o ? o.name : '';
      }).filter(Boolean);
      const desc = names.length
        ? '<div class="selected-desc">已选：' + esc(names.join('、')) + '</div>'
        : '<div class="selected-desc">' + (req.count > 1 ? '请选择 ' + req.count + ' 张牌。' : '请选择 1 张牌。') + '</div>';
      body = modalHead('需要你的选择', req.title, { close: false }) +
        '<p class="modal-message">' + esc(req.message) + '</p>' +
        '<div class="option-grid">' + options + '</div>' + desc +
        '<div class="modal-actions">' +
        (req.cancellable ? '<button type="button" class="btn btn-ghost small" data-prompt-action="cancel">取消</button>' : '') +
        '<span class="spacer"></span><span class="count">已选 ' + selected.length + '/' + req.count + '</span>' +
        '<button type="button" class="btn btn-primary small" data-prompt-action="confirm" ' + (selected.length === req.count ? '' : 'disabled') + '>' + esc(req.confirmLabel || '确认') + '</button>' +
        '</div>';
    } else if (req.type === 'choice') {
      const list = (req.options || []).map(function (o) {
        return '<button type="button" class="choice-option tone-' + esc(o.tone || '') + '" data-prompt-choice="' + esc(o.id) + '">' +
          '<span class="choice-label">' + esc(o.label) + '</span>' +
          (o.desc ? '<span class="choice-desc">' + esc(o.desc) + '</span>' : '') + '</button>';
      }).join('');
      body = modalHead('需要你的选择', req.title, { close: false }) +
        '<p class="modal-message">' + esc(req.message) + '</p>' +
        '<div class="choice-list">' + list + '</div>' +
        (req.cancellable ? '<div class="modal-actions"><button type="button" class="btn btn-ghost small" data-prompt-action="cancel">取消</button></div>' : '');
    } else if (req.type === 'target') {
      const selectedTarget = prompt.selectedTargetId
        ? (req.candidates || []).find(function (c) { return c.id === prompt.selectedTargetId; })
        : null;
      const list = (req.candidates || []).map(function (c) {
        return '<button type="button" class="target-option' + (prompt.selectedTargetId === c.id ? ' selected' : '') + '" data-prompt-target="' + esc(c.id) + '">' +
          '<img src="' + esc(c.portrait) + '" alt="">' +
          '<span>' + esc(c.name) + '</span>' +
          '<span class="target-hp">小点心 ' + c.hp + '/' + c.maxHp + '</span>' +
          (c.id === (state.game && state.game.human.id) ? '<span class="target-tag">你</span>' : '') +
          '</button>';
      }).join('');
      const required = !!req.confirmLabel;
      const targetFooter = (selectedTarget
        ? '<span class="count">已选：' + esc(selectedTarget.name) + '</span><span class="spacer"></span>'
        : '<span class="spacer"></span>') +
        (req.cancellable ? '<button type="button" class="btn btn-ghost small" data-prompt-action="cancel">取消</button>' : '') +
        (required
          ? '<button type="button" class="btn btn-primary small" data-prompt-action="confirm" ' + (selectedTarget ? '' : 'disabled') + '>' + esc(req.confirmLabel) + '</button>'
          : '');
      body = modalHead(req.eyebrow || '选择目标', req.title, { close: false }) +
        '<p class="modal-message">' + esc(req.message) + '</p>' +
        '<div class="target-grid">' + list + '</div>' +
        ((required || req.cancellable)
          ? '<div class="modal-actions">' + targetFooter + '</div>'
          : '');
    } else if (req.type === 'notice') {
      body = modalHead('提示', req.title || '提示', { close: false }) +
        '<p class="modal-message notice-message">' + esc(req.message || '') + '</p>' +
        '<div class="modal-actions"><button type="button" class="btn btn-primary small" data-prompt-action="notice">' + esc(req.confirmLabel || '知道了') + '</button></div>';
    } else {
      body = modalHead('提示', req.title || '提示') + '<p class="modal-message">' + esc(req.message || '') + '</p>';
    }
    openModalHtml(body, { type: 'prompt', name: 'prompt', className: className, preserveScroll: !!keepScroll });
  }

  function optionCardHtml(o, selected, withDesc) {
    const zone = o.zone === 'box' ? '<span class="opt-zone">妙妙盒</span>' : '';
    const desc = withDesc ? '<div class="opt-desc">' + esc(o.desc) + '</div>' : '';
    return '<button type="button" class="option-card' + (selected ? ' selected' : '') + '" data-prompt-card="' + esc(o.ref) + '">' +
      zone + '<span class="opt-check">✓</span>' +
      '<img src="' + esc(o.image) + '" alt="">' +
      '<div class="opt-name">' + esc(o.name) + '</div>' + desc +
      '</button>';
  }

  /* ---------- modal click dispatch ---------- */

  function onModalClick(e) {
    if (!state.modal) return;
    if (state.modal.type === 'prompt') {
      const prompt = state.prompt;
      if (!prompt) return;
      const req = prompt.request;
      const cardBtn = e.target.closest('[data-prompt-card]');
      if (cardBtn) {
        const ref = cardBtn.dataset.promptCard;
        if (req.type === 'response') {
          prompt.selectedRef = prompt.selectedRef === ref ? null : ref;
        } else if (req.type === 'cards') {
          const selected = prompt.selectedRefs || [];
          const i = selected.indexOf(ref);
          if (i >= 0) selected.splice(i, 1);
          else if (selected.length >= req.count) {
            toast('最多选择 ' + req.count + ' 张牌');
            return;
          } else selected.push(ref);
          prompt.selectedRefs = selected;
        }
        renderPromptModal(true);
        return;
      }
      const actionBtn = e.target.closest('[data-prompt-action]');
      if (actionBtn) {
        const action = actionBtn.dataset.promptAction;
        if (action === 'pass') {
          resolvePrompt({ ref: null });
        } else if (action === 'cancel') {
          resolvePrompt({ cancelled: true, ref: null });
        } else if (action === 'confirm') {
          if (req.type === 'response') {
            if (!prompt.selectedRef) return;
            resolvePrompt({ ref: prompt.selectedRef });
          } else if (req.type === 'cards') {
            if (!prompt.selectedRefs || prompt.selectedRefs.length !== req.count) return;
            resolvePrompt({ refs: prompt.selectedRefs.slice() });
          } else if (req.type === 'target') {
            if (!prompt.selectedTargetId) return;
            resolvePrompt({ targetId: prompt.selectedTargetId });
          }
        } else if (action === 'notice') {
          resolvePrompt({ ok: true });
        }
        return;
      }
      const choiceBtn = e.target.closest('[data-prompt-choice]');
      if (choiceBtn) {
        resolvePrompt({ id: choiceBtn.dataset.promptChoice });
        return;
      }
      const targetBtn = e.target.closest('[data-prompt-target]');
      if (targetBtn) {
        if (req.confirmLabel) {
          prompt.selectedTargetId = targetBtn.dataset.promptTarget;
          renderPromptModal(true);
        } else {
          resolvePrompt({ targetId: targetBtn.dataset.promptTarget });
        }
        return;
      }
      return;
    }

    // 自定义弹窗
    const closeBtn = e.target.closest('[data-modal-close]');
    if (closeBtn) { closeModal(); return; }
    const insideCard = e.target.closest('.modal-card');
    if (!insideCard) { closeModal(); return; }

    const modal = state.modal;
    if (!modal) return;

    if (modal.name === 'box') {
      const boxCard = e.target.closest('[data-box-card]');
      if (boxCard) {
        const kind = boxCard.dataset.boxCard;
        const selected = modal.data.selected || (modal.data.selected = []);
        const i = selected.indexOf(kind);
        if (i >= 0) selected.splice(i, 1);
        else if (selected.length >= 3) { toast('妙妙盒最多带入 3 张牌'); return; }
        else selected.push(kind);
        renderBoxModal();
        return;
      }
      if (e.target.closest('[data-box-cancel]')) { closeModal(); return; }
      if (e.target.closest('[data-box-confirm]')) {
        state.boxKinds = (modal.data.selected || []).slice(0, 3);
        closeModal();
        saveSettings();
        renderPick();
        toast('妙妙盒已更新', 'good');
        return;
      }
      return;
    }

    if (modal.name === 'rules') {
      const tabBtn = e.target.closest('[data-rules-tab]');
      if (tabBtn) {
        const tab = tabBtn.dataset.rulesTab;
        renderRulesModal(tab);
        return;
      }
      const confirmToggle = e.target.closest('[data-play-confirm-setting]');
      if (confirmToggle) {
        state.playConfirm = !!confirmToggle.checked;
        saveSettings();
        toast(state.playConfirm ? '主动出牌确认已开启' : '主动出牌确认已关闭', 'good');
        return;
      }
      return;
    }

    if (modal.name === 'invite') {
      const inviteBtn = e.target.closest('[data-invite-target]');
      if (inviteBtn) {
        const id = inviteBtn.dataset.inviteTarget;
        closeModal();
        inviteNow(id);
        return;
      }
      return;
    }

    if (modal.name === 'quit') {
      if (e.target.closest('[data-quit-confirm]')) {
        closeModal();
        const game = state.game;
        state.game = null;
        state.selectedRef = null;
        state.prompt = null;
        if (game) game.abort();
        showStart();
        return;
      }
      if (e.target.closest('[data-quit-cancel]')) { closeModal(); return; }
      return;
    }

    if (modal.name === 'release') {
      if (e.target.closest('[data-release-confirm]')) {
        closeModal();
        const res = state.game ? state.game.releaseHumanPartner() : { ok: false, reason: '现在不能解除搭伙' };
        if (res && res.ok) toast('已解除搭伙', 'good');
        else if (res && res.reason) toast(res.reason, 'warn');
        if (state.screen === 'battle') renderBattle();
        return;
      }
      return;
    }

    if (modal.name === 'play') {
      if (e.target.closest('[data-play-confirm]')) {
        const data = modal.data || {};
        const skipBox = els.modalRoot.querySelector('#play-confirm-skip');
        if (skipBox && skipBox.checked) {
          state.playConfirm = false;
          saveSettings();
          toast('已关闭出牌确认；可在「规则-操作」中重新开启', 'info', 3200);
        }
        closeModal();
        doPlayCard(data.ref, data.targetId);
        return;
      }
      if (e.target.closest('[data-play-cancel]')) { closeModal(); return; }
      return;
    }

    if (modal.name === 'end') {
      if (e.target.closest('[data-end-confirm]')) {
        closeModal();
        doEndTurn();
        return;
      }
      if (e.target.closest('[data-end-cancel]')) { closeModal(); return; }
      return;
    }

    if (modal.name === 'replayRename') {
      if (e.target.closest('[data-replay-rename-confirm]')) {
        const input = document.getElementById('replay-rename-input');
        const name = input ? input.value.trim().slice(0, 40) : '';
        if (!name) { toast('名称不能为空', 'warn'); return; }
        const id = modal.data && modal.data.id;
        closeModal();
        renameStoredReplay(id, name);
        return;
      }
      if (e.target.closest('[data-replay-rename-cancel]')) { closeModal(); return; }
      return;
    }

    if (modal.name === 'replayDelete') {
      if (e.target.closest('[data-replay-delete-confirm]')) {
        const id = modal.data && modal.data.id;
        closeModal();
        deleteStoredReplay(id);
        return;
      }
      if (e.target.closest('[data-replay-delete-cancel]')) { closeModal(); return; }
      return;
    }

    if (modal.name === 'replayClear') {
      if (e.target.closest('[data-replay-clear-confirm]')) {
        closeModal();
        clearStoredReplays();
        return;
      }
      if (e.target.closest('[data-replay-clear-cancel]')) { closeModal(); return; }
      return;
    }
  }

  /* ---------- rules ---------- */

  function openRulesModal(tab) {
    renderRulesModal(tab || 'rules');
  }

  function rulesContent(tab) {
    if (tab === 'cards') {
      const basic = DATA.CARD_LIST.filter((c) => c.category === 'basic');
      const events = DATA.CARD_LIST.filter((c) => c.category === 'event');
      function gallery(list) {
        return list.map(function (c) {
          return '<div class="gallery-card"><img src="' + c.image + '" alt="">' +
            '<div class="g-name">' + esc(c.name) + '</div><div class="g-type">' + esc(c.typeText) + '</div>' +
            '<div class="g-desc">' + esc(c.desc) + '</div></div>';
        }).join('');
      }
      return '<div class="card-gallery">' +
        '<div class="gallery-group-title">基础卡</div>' + gallery(basic) +
        '<div class="gallery-group-title">事件卡 / 响应卡</div>' + gallery(events) +
        '</div>';
    }
    if (tab === 'ui') {
      return '<div class="rules-content">' +
        '<div class="rule-card"><h3>操作方式</h3>' +
        '<ul>' +
        '<li>点击手牌或妙妙盒中的牌可查看说明并选中。需要目标的牌会高亮可选择的角色；不需要目标的牌点击「使用」。选定后还会弹出出牌确认框，确认后才会真正出牌；可在确认框勾选「不再提示」，也可在下方的设置中重新开启。</li>' +
        '<li>手牌过多、排不下时会按原版样式重叠堆叠：每张牌露出左侧牌名条，点击露出的牌条即可选择；悬停或选中的牌会升起并显示完整卡面。手牌减少后自动恢复普通展开。</li>' +
        '<li>出牌阶段结束前点击「结束回合」。若确实还有可用的牌，会先确认一次；没有可用牌则直接结束回合。</li>' +
        '<li>右侧战报面板按原版对话回顾的位置和样式展示本局记录；点击顶部「战报」可展开完整战报。</li>' +
        '<li>回合结束时，若手牌数超过当前小点心数量，按提示弃牌。妙妙盒中的牌不计算在内。</li>' +
        '<li>遭遇普通攻击时按提示打出【护】；【吃货对决】与【饼从天降】需要打出【吃】，【暴风吸入】需要打出【护】。事件卡可以被【萌混过关】抵消。</li>' +
        '<li>【糕】在出牌阶段只能对自己使用；其他角色濒死时，所有玩家可以打出【糕】救援，濒死角色会先获得自救机会。</li>' +
        '<li>事件卡生效前，如果场上有玩家持有【萌混过关】，该事件的目标会先得到保护机会；若目标没有响应，其他玩家也可以打出【萌混过关】保护自己或该目标。别人打出【萌混过关】后，任何其他持有者仍可继续打出【萌混过关】抵消上一张，直到无人响应。</li>' +
        '<li>点击伙伴席位可以查看角色技能。你可以随时邀请或解除搭伙；AI 也会在自己的行动中主动邀请、更换或解除。搭伙双方都会获得对方的搭伙技。</li>' +
        '<li>角色旁边的圆形数字是当前行动顺序，1 为本轮首位行动者；首位用金色强调。被淘汰的角色不再显示数字。</li>' +
        '<li>你被淘汰后会进入观战，不会立刻结算；等到只剩最后一人时再显示最终名次。</li>' +
        '<li>每回合包含判定阶段；抽到需要的判定牌时会显示在顶部并写入战报。归寂的【前方掉骰】在主动使用手牌（搭伙技可含妙妙盒）和被指定为掉点牌效果对象时翻开判定牌；被替换的牌沿用原使用者和原目标，且不会再次触发该技能。</li>' +
        '<li>场上有火花时，开局花火会顶替一名其他角色。被顶替者首轮不会失去小点心且仍使用原技能；首轮结束后进入指认阶段，每名存活玩家限猜一次。猜对者各摸 2 张牌，之后被顶替者变为花火，并获得【花火娃娃】与搭伙技【意外保险】。若最终对决在指认环节前到来，花火直接现身，不再进行指认。</li>' +
        '<li>三月七首次只剩最后 1 点小点心时会立即变身为长夜月，并选择至多 3 名其他角色依次视为使用基础【吃】；她还能弃置 2 张手牌，让其他玩家刚结算完的手牌视作再次使用一次。</li>' +
        '<li>结算页可以打开当前「对局回放」：画面模式支持播放/暂停、逐帧、速度与进度条，时间线模式可按战报记录跳转。结算后会自动保存到本机回放库（最近 20 局）；首页「对局回放」可播放、改名、删除、清空，回放只保存在本机。</li>' +
        '<li>场上只剩两人时进入最终对决，开拓者的搭伙技变为【决战兵器】；被对手吃掉小点心后，结算结束会自动随机拿走对方 1 张手牌。</li>' +
        '</ul>' +
        '<label class="rule-pref"><input type="checkbox" data-play-confirm-setting="1"' + (state.playConfirm !== false ? ' checked' : '') + '> <span>主动出牌前弹出确认框</span></label>' +
        '<p class="rule-pref-note">取消勾选则直接出牌；在出牌确认框里勾选“不再提示”也会关闭此项。可随时回来重新开启。</p>' +
        '</div>' +
        '<div class="rule-card"><h3>离线版说明</h3>' +
        '<p>本作是粉丝制作的纯本地离线复刻，不联网、不登录、不排队，不包含原活动的 AI 对话与 AI 生成话术。角色行为由本地规则策略控制。</p>' +
        '<p>卡牌、角色技能与结算按公开页面说明实现，部分机制做了简化。非官方作品，素材版权归米哈游所有；仅供个人学习交流，请勿用于商业用途。</p>' +
        '</div>' +
        '</div>';
    }
    return DATA.RULE_SECTIONS.map(function (s) {
      return '<div class="rule-card"><h3>' + esc(s.title) + '</h3>' + s.html + '</div>';
    }).join('');
  }

  function renderRulesModal(tab) {
    const current = tab || (state.modal && state.modal.name === 'rules' && state.modal.data && state.modal.data.tab) || 'rules';
    const tabs = [['rules', '玩法'], ['cards', '卡牌'], ['ui', '操作']].map(function (t) {
      return '<button type="button" class="tab-btn' + (current === t[0] ? ' active' : '') + '" data-rules-tab="' + t[0] + '">' + t[1] + '</button>';
    }).join('');
    const html = modalHead('LOCAL GUIDE', '规则说明') +
      '<div class="tabs">' + tabs + '</div>' +
      '<div class="rules-content">' + rulesContent(current) + '</div>';
    openModalHtml(html, { type: 'custom', name: 'rules', className: 'wide', data: { tab: current } });
  }

  /* ---------- log modal ---------- */

  function logEntriesHtml(logs) {
    return (logs || []).map(function (l) {
      return '<div class="log-entry tone-' + esc(l.tone || 'info') + '">' + esc(l.text) + '</div>';
    }).join('');
  }

  function openLogModal() {
    if (!state.game) return;
    const logs = state.game.logs || [];
    const html = modalHead('BATTLE LOG', '本局战报') +
      '<div class="log-modal-list">' + (logs.length ? logEntriesHtml(logs) : '<div class="log-entry">暂无记录</div>') + '</div>';
    openModalHtml(html, { type: 'custom', name: 'log', className: 'wide' });
    window.requestAnimationFrame(function () {
      const list = els.modalRoot.querySelector('.log-modal-list');
      if (list) list.scrollTop = list.scrollHeight;
    });
  }

  /* ---------- invite / quit / confirmations ---------- */

  function canHumanActNow() {
    const g = state.game;
    return !!(g && g.humanCanAct && !g.busy && !state.uiBusy && !state.prompt && !state.modal && !g.over);
  }

  function canHumanSocialNow() {
    const g = state.game;
    return !!(g && state.screen === 'battle' && g.started && g.human && g.human.alive
      && !g.over && !g.busy && !state.uiBusy && !state.prompt && !state.modal
      && !(g.finalDuelActive && g.finalDuelActive()));
  }

  function openInviteModal() {
    const g = state.game;
    if (!canHumanSocialNow() || !g) return;
    const human = g.human;
    const candidates = g.players.filter((p) => p.alive && p.id !== human.id && p.id !== human.partnerId);
    if (!candidates.length) { toast('没有可邀请的对象'); return; }
    const currentPartner = human.partnerId ? g.byId[human.partnerId] : null;
    const anyonePaired = candidates.some((p) => p.partnerId);
    let warning;
    if (currentPartner) {
      warning = '你已有搭伙对象（' + currentPartner.name + '）。若邀请成功，会先解除当前搭伙关系。';
    } else if (anyonePaired) {
      warning = '任意时刻都可以邀请搭伙；若对方已有搭子，成功后也会先解除对方当前搭伙。搭伙后你将获得对方的搭伙技。';
    } else {
      warning = '任意时刻都可以邀请搭伙；对方是否接受由本局局势和角色决定。搭伙后你将获得对方的搭伙技。';
    }
    const rows = candidates.map(function (p) {
      const hero = p.hero;
      const ally = hero.ally || { name: '无', desc: '' };
      const partner = p.partnerId ? g.byId[p.partnerId] : null;
      const status = partner ? '已有搭子：' + partner.name : '单身';
      return '<div class="invite-row">' +
        '<img src="' + g.portraitOf(p) + '" alt="">' +
        '<div class="invite-info"><div class="invite-name">' + esc(p.name) + ' <span class="target-tag">' + status + '</span></div>' +
        '<div class="invite-skill" title="' + esc(ally.desc) + '">' + esc(ally.name) + '：' + esc(ally.desc) + '</div></div>' +
        '<button type="button" class="btn btn-primary small" data-invite-target="' + p.id + '">邀请</button>' +
        '</div>';
    }).join('');
    const html = modalHead('ALLIANCE', '邀请搭伙') +
      '<p class="modal-message">' + esc(warning) + '</p>' +
      '<div class="invite-list">' + rows + '</div>';
    openModalHtml(html, { type: 'custom', name: 'invite' });
  }

  async function inviteNow(targetId) {
    const g = state.game;
    if (!g || !g.byId[targetId]) return;
    if (state.uiBusy) return;
    state.uiBusy = true;
    const target = g.byId[targetId];
    const res = await g.inviteHuman(targetId);
    state.uiBusy = false;
    if (!res || !res.ok) {
      toast((res && res.reason) || '现在不能邀请搭伙', 'warn');
    } else if (res.accepted) {
      const partner = g.byId[targetId];
      const allyName = partner && partner.hero && partner.hero.ally ? partner.hero.ally.name : '';
      toast('搭伙成功' + (allyName ? ' · 获得【' + allyName + '】' : ''), 'good');
    } else {
      toast(target.name + ' 婉拒了你的搭伙邀请', 'warn');
    }
    if (state.screen === 'battle') renderBattle();
  }

  function openReleaseConfirm() {
    const g = state.game;
    if (!canHumanSocialNow() || !g || !g.human.partnerId) return;
    const partner = g.byId[g.human.partnerId];
    const html = modalHead('ALLIANCE', '解除搭伙') +
      '<p class="modal-message">当前搭伙对象：' + esc(partner.name) + '。解除后你将失去对方的搭伙技。</p>' +
      '<div class="modal-actions"><button type="button" class="btn btn-ghost small" data-modal-close="1">再想想</button>' +
      '<button type="button" class="btn btn-primary small" data-release-confirm="1">解除搭伙</button></div>';
    openModalHtml(html, { type: 'custom', name: 'release' });
  }

  function openQuitModal() {
    const html = modalHead('EXIT', '退出对局') +
      '<p class="modal-message">确认退出当前对局？本局进度不会保留，返回首页后可以重新开始。</p>' +
      '<div class="modal-actions"><button type="button" class="btn btn-ghost small" data-quit-cancel="1">继续游戏</button>' +
      '<button type="button" class="btn btn-primary small" data-quit-confirm="1">退出对局</button></div>';
    openModalHtml(html, { type: 'custom', name: 'quit' });
  }

  function openPlayConfirm(ref, targetId) {
    const g = state.game;
    if (!g || !g.humanCanAct || g.busy || g.over) return;
    const found = g.findCardByRef(g.human, ref);
    if (!found) return;
    const meta = DATA.CARDS[found.card.kind];
    if (!meta) return;
    if (meta.id === 'cake') {
      if (g.human.hp >= g.human.maxHp) return;
      if (targetId && targetId !== g.human.id) return;
      targetId = g.human.id;
    }
    const target = targetId ? g.byId[targetId] : null;
    if (meta.target === 'other' || meta.target === 'selfOrOther') {
      if (!targetId) return;
      if (!g.legalTargetsFor(g.human, found.card.kind).includes(targetId)) return;
    }
    if (!g.canPlayRef(ref)) return;
    if (state.playConfirm === false) {
      doPlayCard(ref, targetId);
      return;
    }
    const harmful = !!meta.eatType || meta.id === 'foodie_duel' || meta.id === 'grab';
    const partnerWarning = !!(target && g.human.partnerId === target.id && harmful);
    const zoneHtml = ref.indexOf('box:') === 0 ? '<span class="play-confirm-zone">妙妙盒</span>' : '';
    const targetText = target
      ? '目标：' + target.name + '（小点心 ' + target.hp + '/' + target.maxHp + '）'
      : '无需选择目标';
    const html = modalHead('CONFIRM', '确认出牌') +
      '<div class="play-confirm">' +
      '<div class="play-confirm-art"><img src="' + esc(meta.image) + '" alt="' + esc(meta.name) + '"></div>' +
      '<div class="play-confirm-info">' +
      '<div class="play-confirm-name">【' + esc(meta.name) + '】' + zoneHtml +
      '<span class="play-confirm-type">' + esc(meta.typeText) + '</span></div>' +
      '<div class="play-confirm-target">' + esc(targetText) + '</div>' +
      '<div class="play-confirm-desc">' + esc(meta.desc) + '</div>' +
      (partnerWarning
        ? '<div class="play-confirm-warning">对方是你的搭伙对象：出牌后会立即解除搭伙关系。</div>'
        : '') +
      '</div></div>' +
      '<label class="play-confirm-skip"><input type="checkbox" id="play-confirm-skip"> <span>不再提示出牌确认</span></label>' +
      '<div class="modal-actions">' +
      '<button type="button" class="btn btn-ghost small" data-play-cancel="1">取消</button>' +
      '<button type="button" class="btn btn-primary small" data-play-confirm="1">确认出牌</button>' +
      '</div>';
    openModalHtml(html, { type: 'custom', name: 'play', className: 'narrow', data: { ref: ref, targetId: targetId } });
  }

  function openEndConfirm() {
    const html = modalHead('CONFIRM', '结束回合？') +
      '<p class="modal-message">你还有可以使用的牌。确定现在结束出牌阶段吗？</p>' +
      '<div class="modal-actions"><button type="button" class="btn btn-ghost small" data-end-cancel="1">继续出牌</button>' +
      '<button type="button" class="btn btn-primary small" data-end-confirm="1">结束回合</button></div>';
    openModalHtml(html, { type: 'custom', name: 'end' });
  }

  /* ---------- battle rendering ---------- */

  function hpDotsMarkup(p) {
    let html = '';
    const n = Math.max(0, p.maxHp || 4);
    for (let i = 0; i < n; i++) html += '<span class="hp-dot' + (i < p.hp ? '' : ' empty') + '"></span>';
    return html;
  }

  function actionOrderMap(g) {
    const map = new Map();
    if (!g || !Array.isArray(g.players) || !g.players.length) return map;
    const n = g.players.length;
    let anchor = g.roundAnchorId ? g.byId[g.roundAnchorId] : null;
    if (anchor && !anchor.alive) {
      let next = null;
      for (let k = 1; k <= n; k++) {
        const cand = g.players[(anchor.index + k) % n];
        if (cand && cand.alive) { next = cand; break; }
      }
      anchor = next;
    }
    if (!anchor) anchor = g.players.find((p) => p.alive) || null;
    if (!anchor) return map;
    let rank = 0;
    for (let k = 0; k < n; k++) {
      const p = g.players[(anchor.index + k) % n];
      if (p && p.alive) map.set(p.id, ++rank);
    }
    return map;
  }

  function orderBadgeMarkup(orderNo, className) {
    if (!orderNo) return '';
    return '<span class="' + className + (orderNo === 1 ? ' first' : '') + '" title="行动顺序：第 ' +
      orderNo + ' 位' + (orderNo === 1 ? '（首位行动）' : '') + '">' + orderNo + '</span>';
  }

  function thirdPersonSkillText(text, subject) {
    return String(text || '').split(/(【[^】]*】)/).map(function (part, index) {
      return index % 2 ? part : part.replace(/你/g, subject);
    }).join('');
  }

  function skillMarksFor(p, g) {
    const marks = [];
    if (!p || !p.alive || !g) return marks;
    if (p.compulsion) {
      const source = g.byId[p.compulsion.by];
      const victim = g.byId[p.compulsion.attackTargetId];
      marks.push({
        key: 'kafka_word', name: '听我说', sourceId: source ? source.id : null,
        sourceName: source ? source.name : '',
        title: (source ? source.name + ' ' : '') + '的【听我说】：' + p.name +
          ' 将跳过下个出牌阶段并对 ' + (victim ? victim.name : '目标') + ' 使用【吃】。'
      });
    }
    if (g.globals && g.globals.rule && g.globals.rule.sourceId !== p.id) {
      const source = g.byId[g.globals.rule.sourceId];
      if (source && source.alive) {
        marks.push({
          key: 'sunday_decree', name: '开始吟唱', sourceId: source.id, sourceName: source.name,
          title: source.name + ' 的【开始吟唱】：' + p.name + ' 使用' +
            (g.globals.rule.type === 'eat' ? '【吃】类牌' : '主动事件卡') + '时需额外弃置 1 张手牌。'
        });
      }
    }
    state.skillFlashes.forEach(function (flash) {
      if (flash.targetId !== p.id) return;
      marks.push({
        key: flash.key + ':' + flash.token, name: flash.skillName, sourceId: flash.sourceId,
        sourceName: flash.sourceName,
        title: flash.sourceName + ' 对 ' + p.name + ' 使用【' + flash.skillName + '】',
        flash: true
      });
    });
    return marks;
  }

  function skillMarkBadgeMarkup(mark) {
    return '<span class="badge badge-skill' + (mark.flash ? ' badge-skill-flash' : '') +
      '" title="' + esc(mark.title) + '">✦ ' + esc(mark.name) + '</span>';
  }

  function skillMarksBadgeHtml(p, g) {
    return skillMarksFor(p, g).map(skillMarkBadgeMarkup).join('');
  }

  function playedCardMarkup(pc) {
    if (!pc) return '';
    const meta = DATA.CARDS[pc.cardKind];
    if (!meta) return '';
    const asMeta = pc.asKind && pc.asKind !== pc.cardKind ? DATA.CARDS[pc.asKind] : null;
    const actionVerb = pc.response ? '打出' : '使用';
    const zoneText = pc.zone === 'box' ? '妙妙盒 · ' : '';
    const cardLabel = '【' + meta.name + '】' + (asMeta ? ' → 【' + asMeta.name + '】' : '');
    let targetText = '';
    if (!pc.response) {
      if (pc.targetName) targetText = '目标：' + pc.targetName;
      else if (meta.target === 'allOthers') targetText = meta.targetText;
      else if (meta.target === 'selfOrOther') targetText = meta.targetText;
      else if (meta.target === 'self') targetText = '自身';
    }
    return '<div class="played-card-inner">' +
      '<img class="played-card-img" src="' + meta.image + '" alt="">' +
      '<div class="played-card-text">' +
        '<div class="played-card-actor">' + esc(pc.actorName || '') + ' · ' + esc(zoneText) + actionVerb + '</div>' +
        '<div class="played-card-name">' + esc(cardLabel) + '</div>' +
        (targetText ? '<div class="played-card-target">' + esc(targetText) + '</div>' : '') +
      '</div>' +
      '</div>';
  }

  function syncPlayedCardElement() {
    const el = els.playedCard;
    if (!el) return;
    const pc = state.playedCard;
    if (!pc) {
      if (!el.classList.contains('hidden')) {
        el.innerHTML = '';
        el.dataset.token = '';
        el.classList.add('hidden');
      }
      return;
    }
    if (el.dataset.token === String(pc.token)) return;
    el.innerHTML = playedCardMarkup(pc);
    el.dataset.token = String(pc.token);
    el.classList.remove('hidden');
  }

  function showPlayedCard(info) {
    if (!info || !state.game || state.screen !== 'battle') return;
    if (!DATA.CARDS[info.cardKind]) return;
    if (state.cardPopTimer) {
      clearTimeout(state.cardPopTimer);
      state.cardPopTimer = null;
    }
    const played = {
      token: ++state.cardPopSeq,
      actorId: info.actorId, actorName: info.actorName || '',
      cardKind: info.cardKind, zone: info.zone || 'hand',
      targetId: info.targetId || null, targetName: info.targetName || null,
      asKind: info.asKind || null, response: !!info.response
    };
    state.playedCard = played;
    renderBattle();
    state.cardPopTimer = setTimeout(function () {
      state.cardPopTimer = null;
      if (state.playedCard !== played) return;
      state.playedCard = null;
      if (state.screen === 'battle') renderBattle();
    }, 2300);
  }

  function showSkillApplied(info) {
    if (!info || !Array.isArray(info.targetIds) || !info.targetIds.length || state.screen !== 'battle') return;
    info.targetIds.forEach(function (targetId) {
      const token = ++state.skillFlashSeq;
      state.skillFlashes = state.skillFlashes.filter(function (flash) {
        return !(flash.targetId === targetId && flash.key === info.key && flash.sourceId === info.sourceId);
      });
      const flash = {
        token: token, targetId: targetId, sourceId: info.sourceId,
        sourceName: info.sourceName || '', skillName: info.skillName || '', key: info.key || 'skill'
      };
      state.skillFlashes.push(flash);
      const timer = setTimeout(function () {
        state.skillFlashTimers.delete(timer);
        const index = state.skillFlashes.findIndex(function (item) { return item.token === token; });
        if (index < 0) return;
        state.skillFlashes.splice(index, 1);
        if (state.screen === 'battle') renderBattle();
      }, 2800);
      state.skillFlashTimers.add(timer);
    });
    renderBattle();
  }

  function clearTransientVisuals() {
    if (state.cardPopTimer) {
      clearTimeout(state.cardPopTimer);
      state.cardPopTimer = null;
    }
    state.playedCard = null;
    state.skillFlashTimers.forEach(function (timer) { clearTimeout(timer); });
    state.skillFlashTimers.clear();
    state.skillFlashes = [];
  }

  function partnerAllyName(p, g) {
    if (!p || !p.partnerId || !p.allySkill) return '';
    const partner = g.byId[p.partnerId];
    const ally = partner && partner.hero && partner.hero.ally;
    if (!ally || ally.id !== p.allySkill) return '';
    return String(ally.name || '').replace(/^搭伙技[•·]?/, '');
  }

  function dollBadge(g, p) {
    if (!g || !g.globals || g.globals.sparkleDollHolderId !== p.id || !p.alive) return '';
    return '<span class="badge badge-doll" title="花火娃娃：摸牌阶段开始时翻开 1 张判定牌；若为【惊喜盲盒】失去 3 点小点心，否则传给下一位角色">花火娃娃</span>';
  }

  function seatMarkup(p, g, orderMap) {


    const classes = ['seat'];
    const isCurrent = !g.over && g.currentPlayer && g.currentPlayer.id === p.id;
    if (isCurrent) classes.push('active');
    if (p.dying) classes.push('dying');
    if (!p.alive) classes.push('dead');
    if (state.targetSet.has(p.id)) classes.push('targetable');
    const badges = [];
    const marksHtml = skillMarksBadgeHtml(p, g);
    if (marksHtml) badges.push(marksHtml);
    const dollHtml = dollBadge(g, p);
    if (dollHtml) badges.push(dollHtml);
    if (p.partnerId) badges.push('<span class="badge badge-partner">搭伙</span>');
    const gainedAlly = p.alive ? partnerAllyName(p, g) : '';
    if (gainedAlly) badges.push('<span class="badge badge-ally" title="获得搭伙技：' + esc(gainedAlly) + '">技·' + esc(gainedAlly) + '</span>');
    if (p.dying) badges.push('<span class="badge badge-dying">濒死</span>');
    if (!p.alive) badges.push('<span class="badge badge-dead">已离场</span>');
    return '<div class="' + classes.join(' ') + '" data-seat="' + p.id + '">' +
      orderBadgeMarkup(orderMap ? orderMap.get(p.id) : 0, 'seat-order') +
      '<div class="seat-top">' +
      '<div class="seat-avatar"><img src="' + g.portraitOf(p) + '" alt=""></div>' +
      '<div class="seat-name">' + esc(p.name) + '</div>' +
      '<div class="seat-hand" title="手牌数"><img src="assets/img/card_back.png" alt="">' + p.hand.length + '</div>' +
      '</div>' +
      '<div class="seat-hp">' + hpDotsMarkup(p) + '<span class="hp-number">' + p.hp + '/' + p.maxHp + '</span></div>' +
      '<div class="seat-badges">' + badges.join('') + '</div>' +
      (p.alive ? '' : '<div class="seat-wait">已离场</div>') +
      '</div>';
  }

  function playerCardMarkup(human, g, orderMap) {
    const partner = human.partnerId ? g.byId[human.partnerId] : null;
    const alive = !!human.alive;
    const finalDuelForHuman = alive && g.finalDuelActive ? g.finalDuelActive() : false;
    const duelSkill = (human.hero && human.hero.duelSkill) || { name: '决战兵器', desc: '' };
    const allyName = partner && partner.hero && partner.hero.ally ? partner.hero.ally.name : '';
    let allyText;
    if (!alive) allyText = '已离场 · ' + (g.humanRank ? '第 ' + g.humanRank + ' 名 · ' : '') + '观战中';
    else if (finalDuelForHuman) allyText = '搭伙技 · ' + duelSkill.name;
    else if (partner) allyText = '搭伙：' + partner.name + (allyName ? ' · ' + allyName : '');
    else allyText = '未搭伙 · 还没有搭伙技';
    const canSocial = canHumanSocialNow();
    const targetable = state.targetSet.has(human.id);
    const inviteDisabled = !canSocial;
    const releaseDisabled = !canSocial || !partner;
    const heroName = human.hero && human.hero.name ? human.hero.name : '开拓者';
    const marksHtml = skillMarksBadgeHtml(human, g);
    const dollHtml = dollBadge(g, human);
    const marksMarkup = (marksHtml || dollHtml) ? '<div class="player-skill-marks">' + marksHtml + dollHtml + '</div>' : '';
    const allyMarkup = finalDuelForHuman
      ? '<button type="button" class="player-ally player-ally-button duel-skill" data-player-action="duel-skill" title="' + esc(duelSkill.desc) + '">' + esc(allyText) + '</button>'
      : '<div class="player-ally' + (alive ? '' : ' player-ally-dead') + '">' + esc(allyText) + '</div>';
    const buttonsMarkup = (!alive || finalDuelForHuman)
      ? ''
      : '<div class="player-buttons">' +
        '<button type="button" class="btn btn-primary small" data-player-action="invite" ' + (inviteDisabled ? 'disabled' : '') + '>邀请搭伙</button>' +
        '<button type="button" class="btn btn-ghost small" data-player-action="release" ' + (releaseDisabled ? 'disabled' : '') + '>解除</button>' +
        '</div>';
    return '<div class="player-head">' +
      '<div class="player-avatar"><img src="' + g.portraitOf(human) + '" alt=""></div>' +
      '<div class="player-name-wrap"><div class="player-name">' + orderBadgeMarkup(orderMap ? orderMap.get(human.id) : 0, 'player-order') + '你</div><div class="player-sub">' + esc(heroName) + ' · 妙妙盒 ' + human.box.length + '/3</div></div>' +
      '</div>' +
      '<div class="player-hp">' + hpDotsMarkup(human) + '<span class="hp-number">' + human.hp + '/' + human.maxHp + '</span></div>' +
      marksMarkup +
      allyMarkup +
      buttonsMarkup +
      '<img class="player-watermark" src="' + g.fullOf(human) + '" alt="" aria-hidden="true" draggable="false">';
  }

  function phaseLabel(g) {
    if (!g) return '';
    if (g.over) return '对局结束';
    if (g.phase === 'identify') {
      const pre = (g.human && !g.human.alive) ? '观战 · ' : '';
      return pre + '花火指认阶段';
    }
    const names = { turnStart: '回合开始', judgment: '判定阶段', draw: '摸牌阶段', play: '出牌阶段', discard: '弃牌阶段', end: '回合结束' };
    const phase = names[g.phase] || '准备';
    const p = g.currentPlayer;
    if (!p) return phase;
    if (p.isHuman) return '你 · ' + phase;
    const pre = (g.human && !g.human.alive) ? '观战 · ' : '';
    if (p.compulsion && g.phase === 'play') return pre + p.name + ' · 被言灵指定';
    return pre + p.name + ' · ' + phase;
  }

  function lastActionLog(g) {
    if (!g || !g.logs) return '';
    for (let i = g.logs.length - 1; i >= 0; i--) {
      const l = g.logs[i];
      if (l.tone !== 'turn' && l.tone !== 'system') return l.text;
    }
    return '';
  }

  function getSelectedInfo() {
    const g = state.game;
    if (!g || !state.selectedRef) return null;
    const human = g.human;
    const found = g.findCardByRef(human, state.selectedRef);
    if (!found) { state.selectedRef = null; return null; }
    const meta = DATA.CARDS[found.card.kind];
    const playable = g.canPlayRef(state.selectedRef) && !state.uiBusy && !state.prompt && !state.modal;
    // 出牌阶段的【糕】自动对自己使用，不再要求选目标；他人濒死时走救援响应。
    const targetable = playable && (meta.target === 'other' || (meta.target === 'selfOrOther' && meta.id !== 'cake'));
    const targets = targetable ? g.legalTargetsFor(human, found.card.kind) : [];
    let reason = '';
    if (!playable) {
      if (g.over) reason = '对局已结束';
      else if (!g.humanCanAct) reason = '还没轮到你行动';
      else if (g.busy || state.uiBusy) reason = '正在结算中…';
      else if (meta.response) reason = '这张牌只能在响应时使用';
      else if (meta.eatType && !human.flags.unlimitedEat && human.flags.eatUsed >= human.flags.eatLimit) reason = '本回合已经使用过【吃】类牌';
      else if (meta.id === 'cake' && human.hp >= human.maxHp) reason = '你的小点心已经满了';
      else if (!g.canPayRuleCost(human, found.card, found.zone)) reason = '开始吟唱：需要额外弃置 1 张手牌';
      else if (targetable && targets.length === 0) reason = '没有合法目标';
      else reason = '现在不能使用';
    }
    return {
      ref: state.selectedRef, card: found.card, zone: found.zone, meta: meta,
      playable: playable, targetable: targetable, targets: targets, reason: reason
    };
  }

  function layoutHandStack(handList, handScroll) {
    if (!handList || !handScroll || handScroll.clientWidth <= 0) return false;
    const cards = handList.querySelectorAll('.hand-card');
    const n = cards.length;
    if (n < 2) return false;
    if (handList.scrollWidth <= handScroll.clientWidth + 1) return false;
    const cardW = cards[0].offsetWidth;
    if (!cardW) return false;
    const available = handScroll.clientWidth - 4;
    const minStep = Math.max(22, Math.min(32, Math.round(cardW * 0.3)));
    const preferredStep = Math.max(minStep, Math.min(40, Math.round(cardW * 0.42)));
    const fitStep = (available - cardW) / (n - 1);
    const step = Math.max(minStep, Math.min(preferredStep, fitStep));
    handList.classList.add('stacked');
    handList.style.setProperty('--hand-overlap', (step - cardW) + 'px');
    return true;
  }

  function renderBattle() {
    const g = state.game;
    if (!g) return;
    const human = g.human;

    if (!human.alive) {
      state.selectedRef = null;
      state.targetSet = new Set();
    } else if (state.selectedRef) {
      const found = g.findCardByRef(human, state.selectedRef);
      if (!found) state.selectedRef = null;
    }
    const info = human.alive ? getSelectedInfo() : null;
    state.targetSet = new Set(info && info.playable && info.targetable ? info.targets : []);
    els.battleScreen.classList.toggle('spectating', !human.alive);

    els.roundLabel.textContent = '第 ' + g.round + ' 轮';
    els.phaseLabel.textContent = phaseLabel(g);

    const rule = g.globals.rule;
    if (rule && g.byId[rule.sourceId] && g.byId[rule.sourceId].alive) {
      els.ruleBadge.textContent = rule.type === 'eat'
        ? '星期日的规则：使用【吃】类牌需额外弃 1 张手牌'
        : '星期日的规则：主动使用事件卡需额外弃 1 张手牌';
      els.ruleBadge.classList.remove('hidden');
    } else {
      els.ruleBadge.classList.add('hidden');
    }

    const orderMap = actionOrderMap(g);
    els.seats.innerHTML = g.players.filter((p) => !p.isHuman).map((p) => seatMarkup(p, g, orderMap)).join('');
    els.playerCard.innerHTML = playerCardMarkup(human, g, orderMap);
    els.playerCard.classList.toggle('targetable', state.targetSet.has(human.id));
    els.playerCard.classList.toggle('turn-active', !g.over && g.currentPlayer && g.currentPlayer.isHuman);
    els.playerCard.classList.toggle('dead', !human.alive);

    // center
    const finalDuel = g.finalDuelActive ? g.finalDuelActive() : false;
    const spectating = !human.alive && !g.over;
    const identifying = g.phase === 'identify';
    const turnTitle = g.over ? '对局结束'
      : identifying ? (spectating ? '观战 · 花火指认阶段' : '花火指认阶段')
      : spectating ? '观战中'
        : g.humanCanAct ? '轮到你了'
          : (g.currentPlayer && g.currentPlayer.isHuman ? '你的回合' : (g.currentPlayer ? g.currentPlayer.name + ' 的回合' : '准备'));
    els.centerTitle.textContent = (!g.over && finalDuel ? '最终对决 · ' : '') + turnTitle;
    let sub = lastActionLog(g);
    if (!sub) sub = g.over ? '' : (spectating ? '你已离场，正在继续观战。' : (g.humanCanAct ? '点击手牌出牌，或结束回合。' : '等待其他角色行动…'));
    els.centerSub.textContent = sub;
    els.deckInfo.textContent = '牌堆 ' + g.deck.length + ' · 弃牌 ' + g.discard.length;
    syncPlayedCardElement();

    // hand / box
    const handScroll = els.handScroll;
    const handLeft = handScroll ? handScroll.scrollLeft : 0;
    const canAct = g.humanCanAct && !g.busy && !state.uiBusy;
    function fullHandMarkup() {
      return human.hand.map(function (c) {
        const ref = g.refOf(c, 'hand');
        const meta = DATA.CARDS[c.kind];
        const playable = canAct && g.canPlayRef(ref);
        const cls = ['hand-card'];
        if (state.selectedRef === ref) cls.push('selected');
        if (!playable) cls.push('not-playable');
        return '<button type="button" class="' + cls.join(' ') + '" data-ref="' + esc(ref) + '" title="' + esc(meta.desc) + '" aria-label="' + esc(meta.name) + '">' +
          '<span class="hand-card-name">' + esc(meta.name) + '</span>' +
          '<img src="' + meta.image + '" alt="' + esc(meta.name) + '" draggable="false"></button>';
      }).join('');
    }
    els.handList.classList.remove('stacked');
    els.handList.style.removeProperty('--hand-overlap');
    state.handStacked = false;
    if (!human.hand.length) {
      els.handList.innerHTML = '<div class="hand-empty">' + (human.alive ? '没有手牌' : '已离场 · 观战中') + '</div>';
      if (handScroll) handScroll.scrollLeft = 0;
    } else {
      els.handList.innerHTML = fullHandMarkup();
      state.handStacked = layoutHandStack(els.handList, handScroll);
      if (handScroll) handScroll.scrollLeft = state.handStacked ? 0 : handLeft;
    }

    const boxHtml = [];
    for (let i = 0; i < 3; i++) {
      const c = human.box[i];
      if (c) {
        const ref = g.refOf(c, 'box');
        const meta = DATA.CARDS[c.kind];
        const playable = canAct && g.canPlayRef(ref);
        boxHtml.push('<button type="button" class="box-card' + (state.selectedRef === ref ? ' selected' : '') + (playable ? '' : ' not-playable') +
          '" data-ref="' + esc(ref) + '" title="' + esc(meta.desc) + '"><img src="' + meta.image + '" alt="' + esc(meta.name) + '" draggable="false"></button>');
      } else {
        boxHtml.push('<div class="box-slot-empty"></div>');
      }
    }
    els.boxList.innerHTML = boxHtml.join('');

    // action bar
    if (!human.alive && !g.over) {
      els.actionInfo.textContent = '你已离场' + (g.humanRank ? '，获得第 ' + g.humanRank + ' 名' : '') + '；正在观战。';
    } else if (info) {
      const desc = info.meta.desc;
      let hint = '';
      if (info.playable) {
        hint = info.targetable ? ' · 请点击高亮目标' : ' · 点击“使用”';
      } else if (info.reason) {
        hint = ' · ' + info.reason;
      }
      const zone = info.zone === 'box' ? '妙妙盒 · ' : '';
      els.actionInfo.innerHTML = '<b>' + zone + '【' + esc(info.meta.name) + '】</b>' + esc(desc) + '<span>' + esc(hint) + '</span>';
    } else if (g.humanCanAct) {
      els.actionInfo.innerHTML = '点击手牌出牌，选择目标后结算；也可以邀请搭伙或结束回合。';
    } else if (g.over) {
      els.actionInfo.textContent = '对局结束';
    } else {
      els.actionInfo.textContent = '等待 ' + (g.currentPlayer ? g.currentPlayer.name : '其他角色') + ' 行动…';
    }

    const currentCanAct = canHumanActNow();
    els.btnUse.classList.toggle('hidden', !(info && info.playable && !info.targetable));
    if (info && info.playable && !info.targetable) {
      els.btnUse.disabled = !currentCanAct;
    }
    els.btnCancelCard.classList.toggle('hidden', !info);
    els.btnCancelCard.disabled = state.uiBusy;
    els.btnEnd.disabled = !currentCanAct;
    els.btnEnd.textContent = (!human.alive && !g.over) ? '观战中' : '结束回合';

    // logs
    const logs = (g.logs || []).slice(-120);
    els.logList.innerHTML = logEntriesHtml(logs);
    els.logList.scrollTop = els.logList.scrollHeight;

    updateBgm();
    captureReplayFrame(false);
  }

  /* ---------- replay ---------- */

  const REPLAY_MAX_FRAMES = 600;
  const REPLAY_SPEEDS = [0.5, 1, 2, 4];

  function replaySignature(g) {
    return [
      g.logSeq || 0,
      g.round || 0,
      g.currentId || '',
      g.phase || '',
      g.humanCanAct ? 1 : 0,
      g.over ? 1 : 0,
      g.roundAnchorId || '',
      state.uiBusy ? 1 : 0
    ].join('|');
  }

  function compactReplayFrames(rec) {
    const old = rec.frames;
    if (old.length < 2) return;
    const keep = new Set();
    for (let i = 0; i < old.length; i++) {
      if (i % 2 === 0 || i === old.length - 1) keep.add(i);
    }
    const toNew = new Array(old.length).fill(-1);
    let newIdx = 0;
    for (let i = 0; i < old.length; i++) {
      if (keep.has(i)) toNew[i] = newIdx++;
    }
    let next = null;
    for (let i = old.length - 1; i >= 0; i--) {
      if (toNew[i] >= 0) next = toNew[i];
      else toNew[i] = next == null ? Math.max(0, newIdx - 1) : next;
    }
    rec.frames = old.filter((f, i) => keep.has(i));
    rec.logs.forEach((l) => {
      if (l.frameIndex != null && toNew[l.frameIndex] != null) l.frameIndex = toNew[l.frameIndex];
    });
  }

  function replayFrameHtml() {
    const reverse = window.TP_ASSET_REVERSE;
    if (!reverse) return els.battleScreen.innerHTML;
    const clone = els.battleScreen.cloneNode(true);
    const images = clone.querySelectorAll('img');
    for (let i = 0; i < images.length; i++) {
      const src = images[i].getAttribute('src');
      const path = reverse[src];
      if (!path) continue;
      // Remove the data URL first.  Assigning the relative path directly to a
      // detached clone would make the browser try to fetch that file while the
      // frame is being serialized.  Instead store the path in a data attribute,
      // serialize the now-small DOM, then turn it back into a normal src.
      images[i].removeAttribute('src');
      images[i].setAttribute('data-replay-src', path);
    }
    return clone.innerHTML.replace(/<img\b[^>]*>/gi, function (tag) {
      const match = tag.match(/\bdata-replay-src="([^"]+)"/i);
      if (!match) return tag;
      const withoutAttribute = tag.replace(/\sdata-replay-src="[^"]*"/i, '');
      return withoutAttribute.replace(/^<img\b/i, '<img src="' + match[1] + '"');
    });
  }

  function expandReplayAssetUrls(html) {
    const map = window.TP_ASSET_MAP;
    if (!map) return html;
    return String(html).replace(/(\bsrc=)(["'])(assets\/img\/[^"']+)\2/g, function (match, prefix, quote, path) {
      const resolved = map[path];
      return resolved ? prefix + quote + resolved + quote : match;
    });
  }

  function captureReplayFrame(force) {
    const g = state.game;
    const rec = state.replayRecorder;
    if (!state.replayRecording || !g || !rec || state.screen !== 'battle') return;
    if (!g.currentId && !g.over) return;
    const sig = replaySignature(g);
    if (!force && sig === rec.lastSig) return;
    if (force && sig === rec.lastSig) return;
    if (rec.frames.length >= REPLAY_MAX_FRAMES) compactReplayFrames(rec);
    const frameIndex = rec.frames.length;
    if (g.logs && g.logs.length) {
      for (const l of g.logs) {
        if (l.id > rec.lastLogId) {
          rec.logs.push({ id: l.id, text: l.text, tone: l.tone || 'info', frameIndex: frameIndex });
          rec.lastLogId = l.id;
        }
      }
    }
    rec.lastSig = sig;
    rec.frames.push({
      sig: sig,
      html: replayFrameHtml(),
      meta: '第 ' + g.round + ' 轮 · ' + phaseLabel(g),
      at: Date.now()
    });
  }

  function sanitizeReplayHtml(html) {
    const cleaned = String(html || '').replace(/\sid="[^"]*"/g, '');
    return expandReplayAssetUrls(cleaned);
  }

  function renderReplayTimeline() {
    const rec = state.replayRecorder;
    if (!els.replayTimeline) return;
    if (!rec || !rec.logs.length) {
      els.replayTimeline.innerHTML = '<div class="replay-empty">本局暂无战报记录。</div>';
      return;
    }
    els.replayTimeline.innerHTML = rec.logs.map(function (l) {
      return '<button type="button" class="replay-log tone-' + esc(l.tone || 'info') +
        '" data-replay-frame="' + l.frameIndex + '">' + esc(l.text) + '</button>';
    }).join('');
  }

  function formatReplaySpeed(speed) {
    return (speed === 0.5 ? '0.5' : String(speed)) + '×';
  }

  function renderReplay() {
    const rv = state.replayView;
    const rec = state.replayRecorder;
    if (!rv || !rec || !rec.frames.length) return;
    const frames = rec.frames;
    rv.index = Math.max(0, Math.min(frames.length - 1, rv.index | 0));
    const visual = rv.mode !== 'timeline';
    const f = frames[rv.index];
    if (visual) {
      els.replayFrame.innerHTML = sanitizeReplayHtml(f.html);
    }
    els.replayFrame.classList.toggle('hidden', !visual);
    els.replayTimeline.classList.toggle('hidden', visual);
    els.replayPlayback.classList.toggle('hidden', !visual);
    els.replayTimelineHint.classList.toggle('hidden', visual);
    els.replayModeVisual.classList.toggle('active', visual);
    els.replayModeTimeline.classList.toggle('active', !visual);
    els.replayMeta.textContent = f.meta || '';
    els.replayCounter.textContent = visual
      ? ((rv.index + 1) + ' / ' + frames.length)
      : (rec.logs.length + ' 条记录');
    els.replaySlider.max = String(Math.max(0, frames.length - 1));
    els.replaySlider.value = String(rv.index);
    els.replayPlay.textContent = rv.playing ? '❚❚' : '▶';
    els.replaySpeed.textContent = formatReplaySpeed(rv.speed);
  }

  function stopReplayPlayback() {
    const rv = state.replayView;
    if (!rv) return;
    if (rv.timer) {
      window.clearTimeout(rv.timer);
      rv.timer = null;
    }
    rv.playing = false;
  }

  function scheduleReplayNext() {
    const rv = state.replayView;
    const rec = state.replayRecorder;
    if (!rv || !rec || !rv.playing || rv.mode !== 'visual') return;
    const frames = rec.frames;
    if (rv.index >= frames.length - 1) {
      rv.playing = false;
      renderReplay();
      return;
    }
    if (rv.timer) { window.clearTimeout(rv.timer); rv.timer = null; }
    const a = frames[rv.index];
    const b = frames[rv.index + 1];
    const base = Math.max(150, Math.min(1500, (b.at - a.at) || 600));
    const delay = Math.max(70, base / (rv.speed || 1));
    rv.timer = window.setTimeout(function () {
      rv.timer = null;
      if (state.replayView !== rv || !rv.playing) return;
      rv.index++;
      renderReplay();
      scheduleReplayNext();
    }, delay);
  }

  function updateReplayPlaybackControls() {
    const rv = state.replayView;
    if (!rv) return;
    els.replayPlay.textContent = rv.playing ? '❚❚' : '▶';
    els.replaySpeed.textContent = formatReplaySpeed(rv.speed);
  }

  function startReplaySession(rec, returnScreen) {
    if (!rec || !rec.frames.length) {
      toast('暂无可回放的画面', 'warn');
      return false;
    }
    stopReplayPlayback();
    state.replayRecorder = rec;
    state.replayView = { index: 0, playing: true, speed: 1, mode: 'visual', timer: null };
    state.replayReturnScreen = returnScreen || 'result';
    els.replayClose.textContent = state.replayReturnScreen === 'replays' ? '返回回放库' : '返回结算';
    showScreen('replay');
    renderReplayTimeline();
    renderReplay();
    scheduleReplayNext();
    return true;
  }

  function openReplay() {
    return startReplaySession(state.replayRecorder, 'result');
  }

  function closeReplay() {
    const target = state.replayReturnScreen === 'replays' ? 'replays' : 'result';
    stopReplayPlayback();
    state.replayView = null;
    showScreen(target);
  }

  /* ---------- replay library ---------- */

  let replayDbPromise = null;

  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  function replayDateText(ts) {
    const d = new Date(Number(ts) || Date.now());
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' +
      pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  function replayResultLabel(meta) {
    const r = (meta && meta.result) || {};
    if (r.humanWon) return '胜利';
    if (r.humanRank) return '第 ' + r.humanRank + ' 名';
    return '对局结束';
  }

  function replayDefaultName(meta) {
    return '对局 · ' + replayDateText(meta && meta.createdAt);
  }

  function replayDisplayName(meta) {
    const name = meta && meta.name ? String(meta.name).trim() : '';
    return name || replayDefaultName(meta);
  }

  function formatBytes(n) {
    n = Number(n) || 0;
    if (n < 1024) return Math.max(0, Math.round(n)) + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
    return (n / (1024 * 1024)).toFixed(1) + ' MB';
  }

  function openReplayDb() {
    if (replayDbPromise) return replayDbPromise;
    replayDbPromise = new Promise(function (resolve, reject) {
      if (!window.indexedDB) {
        reject(new Error('当前环境不支持本机回放库'));
        return;
      }
      let req;
      try { req = window.indexedDB.open(REPLAY_DB_NAME, REPLAY_DB_VERSION); }
      catch (err) { reject(err); return; }
      req.onupgradeneeded = function () {
        const db = req.result;
        if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('data')) db.createObjectStore('data', { keyPath: 'id' });
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error || new Error('无法打开本机回放库')); };
      req.onblocked = function () { reject(new Error('回放库被其他页面占用')); };
    });
    return replayDbPromise;
  }

  function replayDbGetMetas() {
    return openReplayDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        const tx = db.transaction('meta', 'readonly');
        const req = tx.objectStore('meta').getAll();
        req.onsuccess = function () {
          const metas = (req.result || []).slice().sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
          resolve(metas);
        };
        req.onerror = function () { reject(req.error || new Error('无法读取回放列表')); };
      });
    });
  }

  function replayDbGetRecord(id) {
    return openReplayDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        const tx = db.transaction(['meta', 'data'], 'readonly');
        const metaReq = tx.objectStore('meta').get(id);
        const dataReq = tx.objectStore('data').get(id);
        tx.oncomplete = function () {
          if (!metaReq.result || !dataReq.result) resolve(null);
          else resolve({ meta: metaReq.result, data: dataReq.result });
        };
        tx.onerror = function () { reject(tx.error || new Error('无法读取回放')); };
        tx.onabort = function () { reject(tx.error || new Error('无法读取回放')); };
      });
    });
  }

  function replayDbPut(meta, data) {
    return openReplayDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        const tx = db.transaction(['meta', 'data'], 'readwrite');
        try {
          tx.objectStore('meta').put(meta);
          tx.objectStore('data').put(data);
        } catch (err) {
          try { tx.abort(); } catch (e) { /* ignore */ }
          reject(err);
          return;
        }
        tx.oncomplete = function () { resolve(); };
        tx.onerror = function () { reject(tx.error || new Error('无法保存回放')); };
        tx.onabort = function () { reject(tx.error || new Error('回放保存失败')); };
      });
    });
  }

  function replayDbPutMeta(meta) {
    return openReplayDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        const tx = db.transaction('meta', 'readwrite');
        tx.objectStore('meta').put(meta);
        tx.oncomplete = function () { resolve(); };
        tx.onerror = function () { reject(tx.error || new Error('无法更新回放')); };
        tx.onabort = function () { reject(tx.error || new Error('无法更新回放')); };
      });
    });
  }

  function replayDbDelete(id) {
    return openReplayDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        const tx = db.transaction(['meta', 'data'], 'readwrite');
        tx.objectStore('meta').delete(id);
        tx.objectStore('data').delete(id);
        tx.oncomplete = function () { resolve(); };
        tx.onerror = function () { reject(tx.error || new Error('无法删除回放')); };
        tx.onabort = function () { reject(tx.error || new Error('无法删除回放')); };
      });
    });
  }

  function replayDbClear() {
    return openReplayDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        const tx = db.transaction(['meta', 'data'], 'readwrite');
        tx.objectStore('meta').clear();
        tx.objectStore('data').clear();
        tx.oncomplete = function () { resolve(); };
        tx.onerror = function () { reject(tx.error || new Error('无法清空回放库')); };
        tx.onabort = function () { reject(tx.error || new Error('无法清空回放库')); };
      });
    });
  }

  async function replayDbPrune() {
    try {
      const metas = await replayDbGetMetas();
      for (const old of metas.slice(REPLAY_LIMIT)) await replayDbDelete(old.id);
    } catch (err) {
      console.warn('replay prune failed', err);
    }
  }

  function isReplayQuotaError(err) {
    if (!err) return false;
    const text = String(err.name || '') + ' ' + String(err.message || '');
    return /quota|exceeded|disk|storage/i.test(text) || err.name === 'UnknownError';
  }

  async function saveReplayRecordWithRetry(meta, data) {
    let attempts = 0;
    for (;;) {
      try {
        await replayDbPut(meta, data);
        await replayDbPrune();
        return;
      } catch (err) {
        if (!isReplayQuotaError(err) || attempts >= 6) throw err;
        attempts++;
        const metas = await replayDbGetMetas();
        const victim = metas.filter(function (m) { return m.id !== meta.id; }).slice(-1)[0];
        if (!victim) throw err;
        await replayDbDelete(victim.id);
      }
    }
  }

  function buildReplayMeta(result, rec) {
    const now = Date.now();
    const frames = rec.frames || [];
    const logs = rec.logs || [];
    let chars = 0;
    for (const f of frames) chars += String(f.html || '').length;
    for (const l of logs) chars += String(l.text || '').length;
    const r = result || {};
    return {
      id: 'r' + now.toString(36) + '-' + Math.random().toString(36).slice(2, 8),
      createdAt: now,
      updatedAt: now,
      name: '',
      appVersion: APP_VERSION,
      heroIds: (state.selectedHeroes || []).slice(),
      boxKinds: (state.boxKinds || []).slice(),
      gender: state.gender,
      result: {
        type: r.type || 'over',
        humanWon: !!r.humanWon,
        humanRank: r.humanRank,
        winnerName: r.winnerName || null,
        winnerId: r.winnerId || null,
        rounds: r.rounds || 0,
        turns: r.turns || 0,
        reason: r.reason || '',
        stats: r.stats ? {
          damageDealt: r.stats.damageDealt || 0,
          cardsPlayed: r.stats.cardsPlayed || 0,
          turns: r.stats.turns || 0
        } : {}
      },
      frameCount: frames.length,
      logCount: logs.length,
      durationMs: frames.length > 1 ? Math.max(0, (frames[frames.length - 1].at || 0) - (frames[0].at || 0)) : 0,
      approxBytes: Math.round(chars * 2)
    };
  }

  function setResultSaveNote(result, text) {
    if (state.result !== result) return;
    const note = document.getElementById('result-save-note');
    if (note) note.textContent = text;
  }

  function beginReplayArchive(result) {
    if (state.replayArchived) return;
    state.replayArchived = true;
    const rec = state.replayRecorder;
    if (!rec || !rec.frames || !rec.frames.length) {
      setResultSaveNote(result, '本局没有可保存的回放画面。');
      return;
    }
    const meta = buildReplayMeta(result, rec);
    const data = { id: meta.id, frames: rec.frames, logs: rec.logs || [] };
    setResultSaveNote(result, '正在保存到回放库…');
    const task = state.replayArchiveQueue.then(function () {
      return saveReplayRecordWithRetry(meta, data);
    }).then(function () {
      setResultSaveNote(result, '已保存到回放库 · 返回首页后可在「对局回放」播放、改名或删除。');
      return meta;
    }).catch(function (err) {
      console.warn('archive replay failed', err);
      setResultSaveNote(result, '回放库保存失败：' + (err && err.message ? err.message : '本机存储不可用') + '。本页仍可回放本局。');
      return null;
    });
    state.replayArchiveQueue = task.then(function () {}, function () {});
    state.replayArchivePromise = task;
  }

  function replayItemHtml(meta) {
    const r = meta.result || {};
    const won = !!r.humanWon;
    const heroes = (meta.heroIds || []).map(function (id) {
      const h = DATA.HEROES[id];
      return h ? h.name : '';
    }).filter(Boolean).join(' / ');
    const winner = !won && r.winnerName ? ' · 赢家：' + r.winnerName : '';
    const size = formatBytes(meta.approxBytes || 0);
    return '<article class="replay-item" data-replay-id="' + esc(meta.id) + '">' +
      '<div class="replay-item-main">' +
        '<div class="replay-item-title">' +
          '<span class="replay-item-name">' + esc(replayDisplayName(meta)) + '</span>' +
          '<span class="replay-result-tag' + (won ? ' win' : '') + '">' + esc(replayResultLabel(meta)) + '</span>' +
        '</div>' +
        '<div class="replay-item-meta">' + esc(replayDateText(meta.createdAt)) + ' · ' + (r.rounds || 0) +
          ' 轮 · ' + (meta.frameCount || 0) + ' 帧 · ' + (meta.logCount || 0) + ' 条战报 · 约 ' + esc(size) + esc(winner) + '</div>' +
        '<div class="replay-item-lineup">阵容：' + esc(heroes || '未知') + '</div>' +
      '</div>' +
      '<div class="replay-item-actions">' +
        '<button type="button" class="btn btn-primary tiny" data-library-action="play">播放</button>' +
        '<button type="button" class="btn btn-ghost tiny" data-library-action="rename">改名</button>' +
        '<button type="button" class="btn btn-ghost tiny" data-library-action="delete">删除</button>' +
      '</div>' +
    '</article>';
  }

  function renderReplayLibrary(metas, error) {
    state.replayList = metas || [];
    const total = state.replayList.reduce(function (sum, m) { return sum + (Number(m.approxBytes) || 0); }, 0);
    if (els.btnLibraryClear) els.btnLibraryClear.disabled = !state.replayList.length;
    if (els.replayLibrarySub) {
      els.replayLibrarySub.textContent = error
        ? '回放库读取失败'
        : ('最近 ' + REPLAY_LIMIT + ' 局 · 已保存 ' + state.replayList.length + ' 局' +
          (total ? ' · 约 ' + formatBytes(total) : '') + ' · 本机保存');
    }
    if (error) {
      els.replayLibraryList.innerHTML = '<div class="library-empty"><b>回放库暂时无法读取</b><br>' +
        esc(error.message || String(error)) + '</div>';
      return;
    }
    if (!state.replayList.length) {
      els.replayLibraryList.innerHTML = '<div class="library-empty"><b>还没有保存的对局</b><br>' +
        '完成一局后会自动保存到本机，最多保留最近 ' + REPLAY_LIMIT + ' 局。<br>' +
        '这里可以播放、改名、删除。</div>';
      return;
    }
    els.replayLibraryList.innerHTML = state.replayList.map(replayItemHtml).join('');
  }

  async function reloadReplayLibrary() {
    try {
      await state.replayArchiveQueue;
      const metas = await replayDbGetMetas();
      renderReplayLibrary(metas, null);
    } catch (err) {
      renderReplayLibrary([], err);
    }
  }

  async function openReplayLibrary() {
    showScreen('replays');
    if (els.replayLibrarySub) els.replayLibrarySub.textContent = '最近 ' + REPLAY_LIMIT + ' 局 · 本机保存';
    if (els.btnLibraryClear) els.btnLibraryClear.disabled = true;
    els.replayLibraryList.innerHTML = '<div class="library-loading">正在读取本机回放库…</div>';
    await reloadReplayLibrary();
  }

  async function playStoredReplay(id) {
    try {
      const rec = await replayDbGetRecord(id);
      if (!rec || !rec.data || !rec.data.frames || !rec.data.frames.length) {
        toast('这条回放没有画面数据', 'warn');
        return;
      }
      startReplaySession({ frames: rec.data.frames, logs: rec.data.logs || [] }, 'replays');
    } catch (err) {
      toast('读取回放失败：' + (err && err.message ? err.message : '未知错误'), 'bad');
    }
  }

  function openRenameReplayModal(id) {
    const meta = state.replayList.find(function (m) { return m.id === id; });
    if (!meta) return;
    const initial = meta.name || replayDefaultName(meta);
    const html = modalHead('RENAME', '重命名对局') +
      '<p class="modal-message">给这条回放起一个容易认出的名字（最多 40 字）。</p>' +
      '<input id="replay-rename-input" class="replay-name-input" type="text" maxlength="40" value="' + esc(initial) + '">' +
      '<div class="modal-actions">' +
        '<button type="button" class="btn btn-ghost small" data-replay-rename-cancel="1">取消</button>' +
        '<button type="button" class="btn btn-primary small" data-replay-rename-confirm="1">保存</button>' +
      '</div>';
    openModalHtml(html, { type: 'custom', name: 'replayRename', data: { id: id } });
    window.requestAnimationFrame(function () {
      const input = document.getElementById('replay-rename-input');
      if (input) { input.focus(); input.select(); }
    });
  }

  function openDeleteReplayModal(id) {
    const meta = state.replayList.find(function (m) { return m.id === id; });
    if (!meta) return;
    const html = modalHead('DELETE', '删除这条回放？') +
      '<p class="modal-message">将删除「' + esc(replayDisplayName(meta)) + '」的画面帧与战报，无法恢复。</p>' +
      '<div class="modal-actions">' +
        '<button type="button" class="btn btn-ghost small" data-replay-delete-cancel="1">取消</button>' +
        '<button type="button" class="btn btn-primary small" data-replay-delete-confirm="1">删除</button>' +
      '</div>';
    openModalHtml(html, { type: 'custom', name: 'replayDelete', data: { id: id } });
  }

  function openClearReplaysModal() {
    if (!state.replayList.length) return;
    const html = modalHead('CLEAR', '清空全部回放？') +
      '<p class="modal-message">将删除本机保存的 ' + state.replayList.length + ' 条回放，无法恢复。</p>' +
      '<div class="modal-actions">' +
        '<button type="button" class="btn btn-ghost small" data-replay-clear-cancel="1">取消</button>' +
        '<button type="button" class="btn btn-primary small" data-replay-clear-confirm="1">清空全部</button>' +
      '</div>';
    openModalHtml(html, { type: 'custom', name: 'replayClear' });
  }

  async function renameStoredReplay(id, name) {
    try {
      const meta = state.replayList.find(function (m) { return m.id === id; });
      if (!meta) throw new Error('回放不存在');
      meta.name = String(name || '').trim().slice(0, 40);
      meta.updatedAt = Date.now();
      await replayDbPutMeta(meta);
      await reloadReplayLibrary();
      toast('回放已改名', 'good');
    } catch (err) {
      toast('改名失败：' + (err && err.message ? err.message : '未知错误'), 'bad');
      await reloadReplayLibrary();
    }
  }

  async function deleteStoredReplay(id) {
    try {
      await replayDbDelete(id);
      await reloadReplayLibrary();
      toast('回放已删除', 'good');
    } catch (err) {
      toast('删除失败：' + (err && err.message ? err.message : '未知错误'), 'bad');
      await reloadReplayLibrary();
    }
  }

  async function clearStoredReplays() {
    try {
      await replayDbClear();
      await reloadReplayLibrary();
      toast('回放库已清空', 'good');
    } catch (err) {
      toast('清空失败：' + (err && err.message ? err.message : '未知错误'), 'bad');
      await reloadReplayLibrary();
    }
  }

  function onReplayLibraryClick(e) {
    const btn = e.target.closest('[data-library-action]');
    if (!btn) return;
    const item = btn.closest('[data-replay-id]');
    if (!item) return;
    const id = item.dataset.replayId;
    const action = btn.dataset.libraryAction;
    if (action === 'play') playStoredReplay(id);
    else if (action === 'rename') openRenameReplayModal(id);
    else if (action === 'delete') openDeleteReplayModal(id);
  }

  /* ---------- battle interactions ---------- */

  function onBattleClick(e) {
    if (state.screen !== 'battle' || !state.game) return;
    const g = state.game;

    const playerAction = e.target.closest('[data-player-action]');
    if (playerAction) {
      handlePlayerAction(playerAction.dataset.playerAction);
      return;
    }

    const cardEl = e.target.closest('[data-ref]');
    if (cardEl) {
      if (state.uiBusy || g.busy || !g.human.alive) return;
      const ref = cardEl.dataset.ref;
      if (!g.findCardByRef(g.human, ref)) return;
      state.selectedRef = state.selectedRef === ref ? null : ref;
      renderBattle();
      return;
    }

    const seatEl = e.target.closest('[data-seat]');
    if (seatEl) {
      onSeatClick(seatEl.dataset.seat);
      return;
    }

    const playerCard = e.target.closest('#player-card');
    if (playerCard) {
      if (e.target.closest('button')) return;
      if (state.selectedRef && state.targetSet.has(g.human.id)) {
        attemptTarget(g.human.id);
      }
      return;
    }

    const boxEl = e.target.closest('[data-box-ref]');
    if (boxEl) {
      if (!g.human.alive) return;
    }
  }

  function onSeatClick(seatId) {
    const g = state.game;
    const p = g && g.byId[seatId];
    if (!p) return;
    if (state.selectedRef) {
      const info = getSelectedInfo();
      if (info && info.playable && info.targetable) {
        if (info.targets.includes(seatId)) attemptTarget(seatId);
        else toast('这个目标不合法');
        return;
      }
    }
    openHeroDetail(p.heroId);
  }

  function handlePlayerAction(action) {
    if (action === 'invite') {
      if (!canHumanSocialNow()) return;
      openInviteModal();
    } else if (action === 'release') {
      if (!canHumanSocialNow()) return;
      openReleaseConfirm();
    } else if (action === 'duel-skill') {
      openDuelSkillModal();
    }
  }

  function attemptTarget(targetId) {
    const g = state.game;
    const info = getSelectedInfo();
    if (!g || !info || !info.playable || !info.targetable) return;
    if (!info.targets.includes(targetId)) { toast('这个目标不合法'); return; }
    openPlayConfirm(info.ref, targetId);
  }

  async function doPlayCard(ref, targetId) {
    const g = state.game;
    if (!g || state.uiBusy || g.busy) return;
    if (!g.humanCanAct) { toast('还没轮到你行动'); return; }
    if (!g.findCardByRef(g.human, ref)) return;
    state.uiBusy = true;
    state.selectedRef = null;
    state.targetSet = new Set();
    if (state.screen === 'battle') renderBattle();
    const result = await g.playHumanCard(ref, targetId);
    state.uiBusy = false;
    if (result && !result.ok && result.reason && result.reason !== '已取消') {
      toast(result.reason, 'warn');
    }
    if (state.screen === 'battle') renderBattle();
  }

  function endTurnFlow() {
    const g = state.game;
    if (!canHumanActNow() || !g) return;
    if (g.hasPlayableCard()) {
      openEndConfirm();
    } else {
      doEndTurn();
    }
  }

  async function doEndTurn() {
    const g = state.game;
    if (!g || state.uiBusy || g.busy) return;
    if (!g.humanCanAct) return;
    state.uiBusy = true;
    state.selectedRef = null;
    state.targetSet = new Set();
    if (state.screen === 'battle') renderBattle();
    const res = await g.endHumanTurn();
    state.uiBusy = false;
    if (res && !res.ok && res.reason) toast(res.reason, 'warn');
    if (state.screen === 'battle') renderBattle();
  }

  /* ---------- result ---------- */

  function renderResult(result) {
    const won = !!result.humanWon;
    const title = won ? '最后的赢家' : (result.humanRank ? '第 ' + result.humanRank + ' 名' : '对局结束');
    let sub;
    if (won) sub = result.reason || '你留到了最后。';
    else if (result.winnerName) sub = '最终赢家：' + result.winnerName;
    else sub = result.reason || '本局到此结束。';
    const humanPortrait = state.gender === 'male'
      ? 'assets/img/portrait_trailblazer_male.png'
      : 'assets/img/portrait_trailblazer_female.png';
    const lineup = state.selectedHeroes.map(function (id) {
      const h = DATA.HEROES[id];
      if (!h) return '';
      return '<span class="lineup-item"><img src="' + esc(assetUrl('assets/img/portrait_' + id + '.png')) + '" alt="">' + esc(h.name) + '</span>';
    }).join('');
    const html = '<div class="result-card">' +
      '<div class="result-kicker">列车贪吃派对 · 本地版</div>' +
      '<div class="result-title">' + esc(title) + '</div>' +
      '<div class="result-sub">' + esc(sub) + '</div>' +
      '<div class="result-avatars">' +
      '<img src="' + humanPortrait + '" alt="你的角色">' +
      '<span class="result-vs">' + (won ? '✦' : '×') + '</span>' +
      '</div>' +
      '<div class="result-stats">' +
      '<div class="result-stat"><div class="num">#' + result.humanRank + '</div><div class="label">最终名次</div></div>' +
      '<div class="result-stat"><div class="num">' + (result.stats ? result.stats.damageDealt : 0) + '</div><div class="label">造成伤害</div></div>' +
      '<div class="result-stat"><div class="num">' + (result.stats ? result.stats.cardsPlayed : 0) + '</div><div class="label">使用卡牌</div></div>' +
      '<div class="result-stat"><div class="num">' + (result.rounds || 0) + '</div><div class="label">对局轮数</div></div>' +
      '</div>' +
      '<div class="result-lineup"><span class="lineup-title">本局搭档</span>' + lineup + '</div>' +
      '<div class="result-actions">' +
      '<button type="button" class="btn btn-primary" data-result-action="again">再来一局</button>' +
      (state.replayRecorder && state.replayRecorder.frames.length
        ? '<button type="button" class="btn btn-ghost" data-result-action="replay">对局回放</button>'
        : '') +
      '<button type="button" class="btn btn-ghost" data-result-action="pick">更换搭档</button>' +
      '<button type="button" class="btn btn-ghost" data-result-action="home">返回首页</button>' +
      '</div>' +
      '<div class="result-save-note" id="result-save-note"></div>' +
      '</div>';
    els.resultContent.innerHTML = html;
  }

  function onResultClick(e) {
    const btn = e.target.closest('[data-result-action]');
    if (!btn) return;
    const action = btn.dataset.resultAction;
    if (action === 'again') {
      startGame();
    } else if (action === 'replay') {
      openReplay();
    } else if (action === 'pick') {
      showPick();
    } else if (action === 'home') {
      showStart();
    }
  }

  /* ---------- navigation ---------- */

  function showStart() {
    stopReplayPlayback();
    if (state.game && !state.game.over) state.game.abort();
    state.game = null;
    state.selectedRef = null;
    state.targetSet = new Set();
    state.prompt = null;
    state.uiBusy = false;
    state.replayRecording = false;
    state.replayRecorder = null;
    state.replayView = null;
    clearTransientVisuals();
    closeModal();
    showScreen('start');
  }

  function showPick() {
    stopReplayPlayback();
    if (state.game && !state.game.over) state.game.abort();
    state.game = null;
    state.selectedRef = null;
    state.targetSet = new Set();
    state.prompt = null;
    state.uiBusy = false;
    state.replayRecording = false;
    state.replayRecorder = null;
    state.replayView = null;
    clearTransientVisuals();
    closeModal();
    showScreen('pick');
    renderPick();
  }

  /* ---------- Android back ---------- */

  window.__TP_PAUSE__ = function () {
    state.appPaused = true;
    if (state.bgm) state.bgm.pause();
  };

  window.__TP_RESUME__ = function () {
    state.appPaused = false;
    if (state.audioStarted && !state.muted) updateBgm();
  };

  window.__TP_BACK__ = function () {
    if (state.modal) {
      if (state.modal.type === 'prompt') return true;
      closeModal();
      return true;
    }
    if (state.screen === 'battle') {
      if (state.game && !state.game.over) openQuitModal();
      else showStart();
      return true;
    }
    if (state.screen === 'replay') {
      closeReplay();
      return true;
    }
    if (state.screen === 'replays' || state.screen === 'pick' || state.screen === 'result') {
      showStart();
      return true;
    }
    return false;
  };

  /* ---------- init ---------- */

  function bindEvents() {
    els.btnStart.addEventListener('click', function () {
      ensureAudio();
      updateBgm();
      showPick();
    });
    els.btnStartRules.addEventListener('click', function () { openRulesModal('rules'); });
    els.btnReplays.addEventListener('click', function () { openReplayLibrary(); });
    els.btnLibraryHome.addEventListener('click', showStart);
    els.btnLibraryClear.addEventListener('click', openClearReplaysModal);
    els.replayLibraryList.addEventListener('click', onReplayLibraryClick);

    $$('.sound-toggle').forEach(function (btn) {
      btn.addEventListener('click', toggleSound);
    });

    els.btnPickHome.addEventListener('click', showStart);
    els.btnRandom.addEventListener('click', randomPick);
    els.btnBox.addEventListener('click', openBoxModal);
    els.boxChips.addEventListener('click', openBoxModal);
    els.btnEnter.addEventListener('click', startGame);

    els.heroGrid.addEventListener('click', function (e) {
      const infoBtn = e.target.closest('[data-hero-info]');
      if (infoBtn) { openHeroDetail(infoBtn.dataset.heroInfo); return; }
      const card = e.target.closest('[data-hero]');
      if (card) toggleHero(card.dataset.hero);
    });
    els.teamSlots.addEventListener('click', function (e) {
      const slot = e.target.closest('[data-team-remove]');
      if (!slot) return;
      toggleHero(slot.dataset.teamRemove);
    });
    $$('.gender-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.gender = btn.dataset.gender === 'male' ? 'male' : 'female';
        saveSettings();
        renderPick();
      });
    });

    els.btnRules.addEventListener('click', function () { openRulesModal('rules'); });
    els.btnLog.addEventListener('click', openLogModal);
    els.btnQuit.addEventListener('click', openQuitModal);
    els.btnUse.addEventListener('click', function () {
      const info = getSelectedInfo();
      if (info && info.playable && !info.targetable) openPlayConfirm(info.ref, null);
    });
    els.btnCancelCard.addEventListener('click', function () {
      if (state.uiBusy) return;
      state.selectedRef = null;
      state.targetSet = new Set();
      renderBattle();
    });
    els.btnEnd.addEventListener('click', endTurnFlow);

    els.battleScreen.addEventListener('click', onBattleClick);
    els.resultScreen.addEventListener('click', onResultClick);
    els.modalRoot.addEventListener('click', onModalClick);

    $$('[data-replay-mode]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const rv = state.replayView;
        if (!rv || rv.mode === btn.dataset.replayMode) return;
        stopReplayPlayback();
        rv.mode = btn.dataset.replayMode;
        renderReplay();
      });
    });
    els.replayPrev.addEventListener('click', function () {
      const rv = state.replayView;
      if (!rv) return;
      stopReplayPlayback();
      rv.index = Math.max(0, rv.index - 1);
      renderReplay();
    });
    els.replayNext.addEventListener('click', function () {
      const rv = state.replayView;
      if (!rv) return;
      stopReplayPlayback();
      rv.index = Math.min((state.replayRecorder ? state.replayRecorder.frames.length - 1 : 0), rv.index + 1);
      renderReplay();
    });
    els.replayPlay.addEventListener('click', function () {
      const rv = state.replayView;
      if (!rv) return;
      if (rv.playing) {
        stopReplayPlayback();
        renderReplay();
      } else {
        if (rv.index >= state.replayRecorder.frames.length - 1) rv.index = 0;
        rv.playing = true;
        renderReplay();
        scheduleReplayNext();
      }
    });
    els.replaySpeed.addEventListener('click', function () {
      const rv = state.replayView;
      if (!rv) return;
      const wasPlaying = rv.playing;
      let i = REPLAY_SPEEDS.indexOf(rv.speed);
      if (i < 0) i = 1;
      rv.speed = REPLAY_SPEEDS[(i + 1) % REPLAY_SPEEDS.length];
      if (rv.timer) { window.clearTimeout(rv.timer); rv.timer = null; }
      updateReplayPlaybackControls();
      if (wasPlaying) {
        rv.playing = true;
        scheduleReplayNext();
      }
    });
    els.replaySlider.addEventListener('input', function () {
      const rv = state.replayView;
      if (!rv || !state.replayRecorder) return;
      stopReplayPlayback();
      rv.index = Math.max(0, Math.min(state.replayRecorder.frames.length - 1, Number(els.replaySlider.value) || 0));
      renderReplay();
    });
    els.replayClose.addEventListener('click', closeReplay);
    els.replayTimeline.addEventListener('click', function (e) {
      const row = e.target.closest('[data-replay-frame]');
      const rv = state.replayView;
      if (!row || !rv || !state.replayRecorder) return;
      const idx = Number(row.dataset.replayFrame);
      if (!Number.isFinite(idx)) return;
      stopReplayPlayback();
      rv.mode = 'visual';
      rv.index = Math.max(0, Math.min(state.replayRecorder.frames.length - 1, idx));
      renderReplay();
    });

    document.addEventListener('visibilitychange', function () {
      if (!state.bgm) return;
      if (document.hidden) {
        state.bgm.pause();
      } else if (state.audioStarted && !state.muted) {
        updateBgm();
      }
    });

    document.addEventListener('pointerdown', function firstPointer() {
      ensureAudio();
      updateBgm();
    }, { once: true });
  }

  function preloadImages() {
    DATA.CARD_LIST.forEach(function (c) { const img = new Image(); img.src = c.image; });
    DATA.HERO_LIST.forEach(function (h) {
      const img = new Image(); img.src = heroFull(h.id);
      const p = new Image(); p.src = assetUrl('assets/img/portrait_' + h.id + '.png');
    });
  }

  // Keep the 1280x720 design readable on tablets and very high-resolution
  // devices by scaling the whole UI, while compact phones keep 1x and use
  // the responsive CSS layout above.
  function updateViewportScale() {
    const viewportScale = Math.min(window.innerWidth / 1280, window.innerHeight / 720);
    const scale = Math.max(1, Math.min(1.6, viewportScale));
    document.documentElement.style.zoom = scale > 1.001 ? scale.toFixed(3) : '';
  }

  function init() {
    updateViewportScale();
    els.startScreen = document.getElementById('screen-start');
    els.pickScreen = document.getElementById('screen-pick');
    els.replaysScreen = document.getElementById('screen-replays');
    els.battleScreen = document.getElementById('screen-battle');
    els.resultScreen = document.getElementById('screen-result');
    els.btnReplays = document.getElementById('btn-replays');
    els.btnLibraryHome = document.getElementById('btn-library-home');
    els.btnLibraryClear = document.getElementById('btn-library-clear');
    els.replayLibrarySub = document.getElementById('replay-library-sub');
    els.replayLibraryList = document.getElementById('replay-library-list');
    els.modalRoot = document.getElementById('modal-root');
    els.toastRoot = document.getElementById('toast-root');
    els.bgm = document.getElementById('bgm');
    window.addEventListener('resize', function () {
      updateViewportScale();
      if (state.screen === 'battle' && state.game) renderBattle();
    });

    els.heroGrid = document.getElementById('hero-grid');
    els.teamSlots = document.getElementById('team-slots');
    els.boxChips = document.getElementById('box-chips');
    els.boxCount = document.getElementById('box-count');
    els.pickCount = document.getElementById('pick-count');
    els.pickCountSide = document.getElementById('pick-count-side');
    els.btnStart = document.getElementById('btn-start');
    els.btnStartRules = document.getElementById('btn-start-rules');
    els.btnPickHome = document.getElementById('btn-pick-home');
    els.btnRandom = document.getElementById('btn-random');
    els.btnBox = document.getElementById('btn-box');
    els.btnEnter = document.getElementById('btn-enter');
    els.btnRules = document.getElementById('btn-rules');
    els.btnLog = document.getElementById('btn-log');
    els.btnQuit = document.getElementById('btn-quit');
    els.btnUse = document.getElementById('btn-use');
    els.btnCancelCard = document.getElementById('btn-cancel-card');
    els.btnEnd = document.getElementById('btn-end');
    els.seats = document.getElementById('seats');
    els.playerCard = document.getElementById('player-card');
    els.actionInfo = document.getElementById('action-info');
    els.roundLabel = document.getElementById('round-label');
    els.phaseLabel = document.getElementById('phase-label');
    els.centerTitle = document.getElementById('center-title');
    els.centerSub = document.getElementById('center-sub');
    els.playedCard = document.getElementById('played-card');
    els.deckInfo = document.getElementById('deck-info');
    els.ruleBadge = document.getElementById('rule-badge');
    els.logList = document.getElementById('log-list');
    els.boxList = document.getElementById('box-list');
    els.handList = document.getElementById('hand-list');
    els.handScroll = document.getElementById('hand-scroll');
    els.resultContent = document.getElementById('result-content');
    els.replayScreen = document.getElementById('screen-replay');
    els.replayMeta = document.getElementById('replay-meta');
    els.replayModeVisual = document.getElementById('replay-mode-visual');
    els.replayModeTimeline = document.getElementById('replay-mode-timeline');
    els.replayPlayback = document.getElementById('replay-playback');
    els.replayPrev = document.getElementById('replay-prev');
    els.replayPlay = document.getElementById('replay-play');
    els.replayNext = document.getElementById('replay-next');
    els.replaySpeed = document.getElementById('replay-speed');
    els.replayCounter = document.getElementById('replay-counter');
    els.replaySlider = document.getElementById('replay-slider');
    els.replayTimelineHint = document.getElementById('replay-timeline-hint');
    els.replayClose = document.getElementById('replay-close');
    els.replayFrame = document.getElementById('replay-frame');
    els.replayTimeline = document.getElementById('replay-timeline');

    loadSettings();
    state.bgm = els.bgm;
    updateSoundLabels();
    bindEvents();
    preloadImages();
    renderPick();
    showScreen('start');
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
