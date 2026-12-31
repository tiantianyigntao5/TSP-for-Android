/* 列车贪吃派对 · 本地离线复刻 — 规则引擎
 * 仅在本地运行；不读取账号、不发起网络请求。角色由本地规则策略驱动。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./data.js'));
  } else {
    root.TP_ENGINE = factory(root.TP_DATA);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (DATA) {
  'use strict';

  function assetUrl(path) {
    if (typeof globalThis !== 'undefined' && typeof globalThis.TP_ASSET_URL === 'function') {
      return globalThis.TP_ASSET_URL(path);
    }
    return path;
  }

  const EAT_TYPES = new Set(['eat', 'selective_eat', 'hearty_eat', 'multi_eat']);
  const RESPONSE_KINDS = new Set(['guard', 'cute_escape']);
  const VALUE = {
    cake: 10, guard: 9, cute_escape: 8, surprise_box: 8, eat: 7,
    selective_eat: 7, hearty_eat: 6, multi_eat: 6, foodie_duel: 6,
    grab: 6, cookie_shower: 5, devour_storm: 5, feast: 5
  };

  // 对局节奏：模拟原模式的可读速度。界面层的 uiSleep 会完整遵守这些时长。
  const PACE = {
    start: 600,
    turn: 400,
    judgment: 220,
    draw: 300,
    playStart: 500,
    aiThink: 900,
    aiAfterAction: 350,
    aiAfterSkills: 400,
    aiEndStep: 400,
    card: 480,
    hurt: 300,
    heal: 300,
    dying: 400,
    rescue: 400,
    compulsion: 500,
    bet: 300,
    identification: 600
  };

  function shuffle(list, rng) {
    const a = list.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  function clamp(n, lo, hi) { return Math.max(lo, Math.min(hi, n)); }
  function cardValue(kind) { return VALUE[kind] || 5; }
  function escapeText(s) { return String(s == null ? '' : s); }

  class Game {
    constructor(opts) {
      opts = opts || {};
      this.opts = opts;
      this.DATA = DATA;
      this.hooks = opts.hooks || {};
      this.sleep = typeof opts.sleep === 'function' ? opts.sleep : function () { return Promise.resolve(); };
      this.rng = typeof opts.rng === 'function' ? opts.rng : Math.random;
      this.humanName = opts.humanName || '你';
      this.humanGender = opts.humanGender === 'male' ? 'male' : 'female';
      this.listeners = {};
      this.logs = [];
      this.logSeq = 0;
      this.players = [];
      this.byId = {};
      this.deck = [];
      this.discard = [];
      this.over = false;
      this.started = false;
      this.busy = false;
      this.humanCanAct = false;
      this.humanTurnResolver = null;
      this.currentIndex = 0;
      this.currentId = null;
      this.turnSerial = 0;
      this.turnCount = 0;
      this.round = 1;
      this.roundAnchorId = null;
      this.phase = 'idle';
      this.globals = { rule: null, sparkleDollHolderId: null };
      this._resolution = null;
      this._guijiSuppress = new Set();
      this.sparkleSecret = null;
      this.identificationDone = false;
      this.result = null;
      this.humanRank = null;
      this.cardSeq = 0;
      this.init();
    }

    /* ---------- setup ---------- */

    init() {
      const requested = Array.isArray(this.opts.heroIds) ? this.opts.heroIds : [];
      const seen = new Set();
      const ids = [];
      requested.forEach((id) => {
        if (DATA.HEROES[id] && !seen.has(id)) { seen.add(id); ids.push(id); }
      });
      // 补齐到 5 位搭档
      for (let i = 0; i < DATA.HERO_LIST.length && ids.length < 5; i++) {
        const id = DATA.HERO_LIST[i].id;
        if (!seen.has(id)) { seen.add(id); ids.push(id); }
      }
      this.heroIds = ids.slice(0, 5);

      this.players = [];
      this.byId = {};
      this.makePlayer({
        id: 'p0', name: this.humanName, isHuman: true, heroId: 'trailblazer'
      });
      this.heroIds.forEach((heroId, i) => {
        this.makePlayer({
          id: 'p' + (i + 1), name: DATA.HEROES[heroId].name, isHuman: false, heroId
        });
      });

      // 牌堆
      const deckKinds = [];
      DATA.DECK_LIST.forEach((k) => deckKinds.push(k));
      this.deck = shuffle(deckKinds.map((k) => this.makeCard(k)), this.rng);
      this.discard = [];

      // 初始手牌 4 张
      this.players.forEach((p) => {
        for (let i = 0; i < 4; i++) {
          const c = this.deck.pop();
          if (c) p.hand.push(c);
        }
      });

      // 开拓者的妙妙盒
      const boxKinds = Array.isArray(this.opts.boxKinds) ? this.opts.boxKinds : ['eat', 'guard', 'cake'];
      boxKinds.slice(0, 3).forEach((kind) => {
        if (DATA.CARDS[kind]) this.players[0].box.push(this.makeCard(kind));
      });

      this.setupSparkleSecret();

      this.log('列车贪吃派对 · 本地离线版', 'system');
      this.log('本局搭档：' + this.heroIds.map((id) => DATA.HEROES[id].name).join('、'), 'system');
      this.log('你没有初始阵营。活到最后的人获胜。', 'system');
    }

    setupSparkleSecret() {
      const huohua = this.players.find((p) => !p.isHuman && p.heroId === 'huohua');
      if (!huohua) return;
      const candidates = this.players.filter((p) => !p.isHuman && p.id !== huohua.id);
      if (!candidates.length) return;
      const host = candidates[Math.floor(this.rng() * candidates.length)];
      this.sparkleSecret = {
        hostId: host.id,
        originalHeroId: host.heroId,
        originalName: host.name,
        revealed: false
      };
    }

    isSparkleHidden(p) {
      return !!(p && this.sparkleSecret && !this.sparkleSecret.revealed
        && this.sparkleSecret.hostId === p.id);
    }

    makePlayer(cfg) {
      const hero = cfg.isHuman ? DATA.PLAYER_HERO : DATA.HEROES[cfg.heroId];
      const maxHp = (hero && hero.maxHp) || 4;
      const p = {
        id: cfg.id,
        index: this.players.length,
        name: cfg.name,
        isHuman: !!cfg.isHuman,
        heroId: cfg.heroId,
        hero: hero,
        hp: maxHp, maxHp: maxHp,
        alive: true,
        dying: false,
        hand: [],
        box: [],
        partnerId: null,
        allySkill: null,
        flags: {},
        compulsion: null,
        betBonus: 0,
        betSkipNextTurn: false,
        transformDrawTurn: -1,
        marchTransformed: false,
        lostYaoguangBuff: false,
        sparkleClue: null,
        stats: { damageDealt: 0, cardsPlayed: 0, turns: 0 }
      };
      this.resetTurnFlags(p);
      this.players.push(p);
      this.byId[p.id] = p;
      return p;
    }

    resetTurnFlags(p) {
      p.flags = {
        eatUsed: 0,
        eatLimit: 1,
        unlimitedEat: false,
        damageDealt: false,
        bladeActiveUsed: false,
        fireflyActiveUsed: false,
        kafkaActiveUsed: false,
        silverActiveUsed: false,
        huohuaUsed: false,
        kafkaEchoUsed: false
      };
    }

    get human() { return this.players[0]; }
    get currentPlayer() { return this.players[this.currentIndex]; }
    finalDuelActive() { return !this.over && this.alivePlayers().length === 2; }

    makeCard(kind) {
      const meta = DATA.CARDS[kind];
      if (!meta) throw new Error('未知卡牌类型：' + kind);
      return { uid: 'c' + (++this.cardSeq), kind: kind, color: meta.color };
    }

    /* ---------- events ---------- */

    on(event, fn) {
      (this.listeners[event] = this.listeners[event] || []).push(fn);
      return () => {
        const arr = this.listeners[event] || [];
        const i = arr.indexOf(fn);
        if (i >= 0) arr.splice(i, 1);
      };
    }

    emit(event, payload) {
      const arr = this.listeners[event];
      if (!arr) return;
      arr.slice().forEach((fn) => { try { fn(payload, this); } catch (e) { console.error(e); } });
    }

    bump() { this.emit('change', this); }

    log(text, tone) {
      const entry = { id: ++this.logSeq, text: escapeText(text), tone: tone || 'info' };
      this.logs.push(entry);
      if (this.logs.length > 400) this.logs.shift();
      this.emit('log', entry);
      this.bump();
      return entry;
    }

    /* ---------- card helpers ---------- */

    refOf(card, zone) { return (zone || 'hand') + ':' + card.uid; }

    findCardByRef(p, ref) {
      if (!ref || typeof ref !== 'string') return null;
      const idx = ref.indexOf(':');
      if (idx < 0) return null;
      const zone = ref.slice(0, idx);
      const uid = ref.slice(idx + 1);
      if (zone !== 'hand' && zone !== 'box') return null;
      const arr = zone === 'box' ? p.box : p.hand;
      const card = arr.find((c) => c.uid === uid);
      if (!card) return null;
      return { card, zone, ref };
    }

    cardOption(card, zone, extra) {
      const meta = DATA.CARDS[card.kind];
      const o = {
        ref: this.refOf(card, zone),
        card,
        meta,
        kind: card.kind,
        name: meta.name,
        desc: meta.desc,
        image: meta.image,
        color: meta.color,
        zone,
        transformed: false,
        asKind: null
      };
      if (extra) Object.assign(o, extra);
      return o;
    }

    publicOption(o) {
      return {
        ref: o.ref, kind: o.kind, name: o.name, desc: o.desc, image: o.image,
        color: o.color, zone: o.zone, transformed: !!o.transformed, asKind: o.asKind || null
      };
    }

    publicPlayer(p) {
      return {
        id: p.id, name: p.name, isHuman: p.isHuman, heroId: p.heroId,
        hp: p.hp, maxHp: p.maxHp, handCount: p.hand.length, boxCount: p.box.length,
        alive: p.alive, dying: p.dying, partnerId: p.partnerId,
        allySkill: p.allySkill, portrait: this.portraitOf(p)
      };
    }

    portraitOf(p) {
      if (p.isHuman) {
        return p.hero['portrait' + (this.humanGender === 'male' ? 'Male' : 'Female')];
      }
      return assetUrl('assets/img/portrait_' + p.heroId + '.png');
    }

    fullOf(p) {
      if (p.isHuman) {
        return p.hero['full' + (this.humanGender === 'male' ? 'Male' : 'Female')];
      }
      if (p.heroId === 'evernight') return assetUrl('assets/img/portrait_evernight.png');
      return assetUrl('assets/img/full_' + p.heroId + '.png');
    }

    alivePlayers() { return this.players.filter((p) => p.alive); }

    removeCard(p, card, zone, destination) {
      const arr = zone === 'box' ? p.box : p.hand;
      const idx = arr.findIndex((c) => c.uid === card.uid);
      if (idx >= 0) arr.splice(idx, 1);
      if (destination === 'discard') this.discard.push(card);
      return card;
    }

    consumeCard(p, card, zone) {
      return this.removeCard(p, card, zone, zone === 'box' ? 'consume' : 'discard');
    }

    drawFromDeck() {
      if (this.deck.length === 0 && this.discard.length > 0) {
        this.deck = shuffle(this.discard, this.rng);
        this.discard = [];
        this.log('牌堆耗尽，弃牌堆洗回牌堆。', 'system');
      }
      return this.deck.pop() || null;
    }

    drawCards(p, n, reason) {
      let count = 0;
      for (let i = 0; i < n; i++) {
        const card = this.drawFromDeck();
        if (!card) break;
        p.hand.push(card);
        count++;
      }
      if (count > 0) {
        const why = reason === 'surprise_box' ? '（惊喜盲盒）' : reason === 'skill' ? '（技能）' : '';
        this.log(`${p.name} 摸了 ${count} 张牌${why}`, 'info');
      } else if (n > 0) {
        this.log('牌堆已空，无法摸牌。', 'warn');
      }
      this.bump();
      return count;
    }

    refillBox(p) {
      if (!p.isHuman) return null;
      if (p.box.length >= 3) return null;
      const card = this.drawFromDeck();
      if (!card) return null;
      p.box.push(card);
      this.log(`带资进组：妙妙盒补充了【${DATA.CARDS[card.kind].name}】`, 'good');
      this.bump();
      return card;
    }

    /* ---------- requests to the human ---------- */

    async askHuman(request) {
      if (typeof this.hooks.choose === 'function') {
        return await this.hooks.choose(request, this);
      }
      // 无 UI 时（自动测试）按预设自动选择
      switch (request.type) {
        case 'response':
          return { ref: request.autoRef || null };
        case 'cards':
          return {
            refs: Array.isArray(request.autoRefs)
              ? request.autoRefs
              : (request.options || []).slice(0, request.count || 0).map((o) => o.ref)
          };
        case 'choice':
          return { id: request.autoId || (request.options && request.options[0] && request.options[0].id) || null };
        case 'target':
          return { targetId: request.autoTarget || (request.candidates && request.candidates[0] && request.candidates[0].id) || null };
        default:
          return null;
      }
    }

    async promptResponse(player, payload, options, autoRef) {
      if (!options || !options.length) return null;
      const request = {
        type: 'response',
        playerId: player.id,
        title: payload.title || '请响应',
        message: payload.message || '',
        kind: payload.kind || '',
        options: options.map((o) => this.publicOption(o)),
        autoRef: autoRef || null,
        passLabel: payload.passLabel || '不出',
        allowPass: payload.allowPass !== false,
        context: payload.context || {}
      };
      let ref = null;
      if (player.isHuman) {
        const res = await this.askHuman(request);
        ref = res && res.ref ? res.ref : null;
      } else {
        ref = autoRef || null;
      }
      if (!ref) return null;
      return options.find((o) => o.ref === ref) || null;
    }

    async promptCards(player, payload, options, count, autoRefs) {
      if (!count || count <= 0) return [];
      const request = {
        type: 'cards',
        playerId: player.id,
        title: payload.title || '选择卡牌',
        message: payload.message || '',
        count: count,
        options: options.map((o) => this.publicOption(o)),
        autoRefs: Array.isArray(autoRefs) ? autoRefs.slice() : null,
        cancellable: !!payload.cancellable,
        confirmLabel: payload.confirmLabel || '确认',
        context: payload.context || {}
      };
      let refs = null;
      if (player.isHuman) {
        const res = await this.askHuman(request);
        if (!res) return null;
        if (res.cancelled) return null;
        refs = Array.isArray(res.refs) ? res.refs.slice() : [];
      } else {
        refs = Array.isArray(autoRefs) ? autoRefs.slice() : [];
      }
      const picked = [];
      if (refs) {
        refs.forEach((ref) => {
          const o = options.find((x) => x.ref === ref);
          if (o && !picked.includes(o)) picked.push(o);
        });
      }
      if (picked.length < count) {
        // 容错：不足时用自动选择补齐
        const fallback = Array.isArray(autoRefs) && autoRefs.length ? autoRefs : options.map((o) => o.ref);
        for (let i = 0; i < fallback.length && picked.length < count; i++) {
          const o = options.find((x) => x.ref === fallback[i]);
          if (o && !picked.includes(o)) picked.push(o);
        }
      }
      return picked.slice(0, count);
    }

    async promptChoice(player, payload, options, autoId) {
      const request = {
        type: 'choice',
        playerId: player.id,
        title: payload.title || '请选择',
        message: payload.message || '',
        options: options,
        autoId: autoId || (options[0] && options[0].id) || null,
        cancellable: !!payload.cancellable,
        context: payload.context || {}
      };
      let id = null;
      if (player.isHuman) {
        const res = await this.askHuman(request);
        id = res && res.id ? res.id : null;
      } else {
        id = autoId || null;
      }
      if (!id || !options.some((o) => o.id === id)) {
        id = autoId || (options[0] && options[0].id) || null;
      }
      return id;
    }

    async promptTarget(player, payload, candidateIds, autoId) {
      const candidates = candidateIds.map((id) => this.publicPlayer(this.byId[id])).filter(Boolean);
      if (!candidates.length) return null;
      const request = {
        type: 'target',
        playerId: player.id,
        eyebrow: payload.eyebrow || '选择目标',
        title: payload.title || '请选择目标',
        message: payload.message || '',
        candidates: candidates,
        autoTarget: autoId || candidates[0].id,
        cancellable: !!payload.cancellable,
        confirmLabel: payload.confirmLabel || '',
        context: payload.context || {}
      };
      let id = null;
      if (player.isHuman) {
        const res = await this.askHuman(request);
        id = res && res.targetId ? res.targetId : null;
      } else {
        id = autoId || null;
      }
      if (!id || !candidateIds.includes(id)) {
        id = autoId || candidates[0].id;
      }
      return id;
    }

    async promptNotice(player, payload) {
      if (!player || !player.isHuman) return;
      await this.askHuman({
        type: 'notice',
        playerId: player.id,
        title: payload.title || '提示',
        message: payload.message || '',
        confirmLabel: payload.confirmLabel || '知道了',
        context: payload.context || {}
      });
    }

    /* ---------- rule / cost helpers ---------- */

    ruleApplies(meta) {
      const rule = this.globals.rule;
      if (!rule) return null;
      const src = this.byId[rule.sourceId];
      if (!src || !src.alive) { this.globals.rule = null; return null; }
      if (rule.type === 'eat' && EAT_TYPES.has(meta.id)) return 'eat';
      if (rule.type === 'trick' && meta.event) return 'trick';
      return null;
    }

    isRuleExempt(p) {
      return p.allySkill === 'decreeExemption';
    }

    canPayRuleCost(p, card, zone) {
      const meta = DATA.CARDS[card.kind];
      if (!this.ruleApplies(meta)) return true;
      if (this.isRuleExempt(p)) return true;
      return p.hand.some((c) => (zone === 'hand' ? c.uid !== card.uid : true));
    }

    async payRuleCost(p, card, zone) {
      const meta = DATA.CARDS[card.kind];
      if (!this.ruleApplies(meta) || this.isRuleExempt(p)) return true;
      const options = p.hand
        .filter((c) => (zone === 'hand' ? c.uid !== card.uid : true))
        .map((c) => this.cardOption(c, 'hand', { reason: 'decree' }));
      if (!options.length) return false;
      const autoRefs = this.aiPickLowValue(p, options, 1);
      const picked = await this.promptCards(p, {
        title: '开始吟唱',
        message: `星期日的规则生效：使用【${meta.name}】需要额外弃置 1 张手牌。`,
        cancellable: p.isHuman,
        confirmLabel: '弃置并继续'
      }, options, 1, autoRefs);
      if (!picked || !picked.length) return false;
      const opt = picked[0];
      this.consumeCard(p, opt.card, 'hand');
      this.log(`${p.name} 受【开始吟唱】影响，弃置了 1 张手牌。`, 'info');
      this.bump();
      return true;
    }

    /* ---------- start / loop ---------- */

    async start() {
      if (this.started) return this.result;
      this.started = true;
      this.currentIndex = Math.floor(this.rng() * this.players.length);
      this.round = 1;
      this.roundAnchorId = this.players[this.currentIndex].id;
      this.phase = 'turnStart';
      const first = this.players[this.currentIndex];
      this.log(`先手：${first.name}`, 'turn');
      if (this.sparkleSecret) {
        this.log('火花发动【花火，整个花活】：花火顶替了场上一名角色。第一轮结束后进入指认阶段。', 'warn');
      }
      this.bump();
      await this.sleep(PACE.start);
      let safety = 0;
      while (!this.over && safety++ < 1200) {
        const p = this.players[this.currentIndex];
        if (!p.alive) { this.advanceTurn(); continue; }
        await this.runTurn(p);
        if (this.over) break;
        if (this.sparkleSecret && !this.identificationDone && this.willRoundEndAfterCurrent()) {
          await this.identificationPhase();
          if (this.over) break;
        }
        this.advanceTurn();
      }
      if (!this.over) {
        const alive = this.alivePlayers().slice().sort((a, b) => b.hp - a.hp);
        const winner = alive[0] || this.players[0];
        this.finishGame({
          type: winner.isHuman ? 'win' : 'timeout',
          winnerId: winner.id,
          reason: '对局结束'
        });
      }
      return this.result;
    }

    abort() {
      if (this.over) return;
      this.over = true;
      this.humanCanAct = false;
      this.phase = 'over';
      this.log('对局已中止。', 'system');
      if (this.humanTurnResolver) {
        const resolve = this.humanTurnResolver;
        this.humanTurnResolver = null;
        resolve();
      }
      this.emit('abort', this);
      this.bump();
    }

    advanceTurn() {
      const old = this.currentIndex;
      let i = old;
      let guard = 0;
      do {
        i = (i + 1) % this.players.length;
        guard++;
      } while (!this.players[i].alive && guard < 20);
      if (this.roundAnchorId && this.players[i].id === this.roundAnchorId) this.round++;
      this.currentIndex = i;
    }

    nextAliveAfter(fromIndex) {
      let i = fromIndex;
      const n = this.players.length;
      for (let guard = 0; guard < n; guard++) {
        i = (i + 1) % n;
        if (this.players[i].alive) return this.players[i];
      }
      return null;
    }

    willRoundEndAfterCurrent() {
      if (!this.roundAnchorId) return false;
      const next = this.nextAliveAfter(this.currentIndex);
      return !!next && next.id === this.roundAnchorId;
    }

    async identificationPhase() {
      if (this.identificationDone || !this.sparkleSecret || this.over) return;
      this.identificationDone = true;
      const secret = this.sparkleSecret;
      const host = this.byId[secret.hostId];
      if (!host || !host.alive) {
        this.log('火花的替身已经离场，本局不再进行指认。', 'warn');
        this.phase = 'identify';
        this.bump();
        return;
      }

      this.phase = 'identify';
      this.bump();
      this.log('第一轮结束，进入花火身份指认阶段。', 'warn');
      await this.sleep(PACE.identification);

      const candidates = this.alivePlayers()
        .filter((p) => !p.isHuman && p.heroId !== 'huohua');
      const candidateIds = candidates.map((p) => p.id);
      const guesses = [];

      if (this.human.alive && candidateIds.length) {
        const guess = await this.promptTarget(this.human, {
          eyebrow: '花火身份指认',
          title: '花火，整个花活',
          message: '第一轮结束。请选择你认为被花火顶替的角色；点击后再确认，每人只有一次指认机会。',
          confirmLabel: '确认指认',
          cancellable: false
        }, candidateIds, null);
        if (guess) {
          const target = this.byId[guess];
          guesses.push({
            byId: this.human.id,
            byName: '你',
            targetId: guess,
            targetName: target ? target.name : '',
            correct: guess === host.id
          });
        }
      }

      // 所有存活角色各指认一次；AI 只能根据自己受到过的掉点线索判断。
      for (const p of this.alivePlayers()) {
        if (p.isHuman) continue;
        const pool = this.alivePlayers()
          .filter((q) => !q.isHuman && q.id !== p.id && q.heroId !== 'huohua');
        if (!pool.length) continue;
        let chosenId = null;
        if (p.sparkleClue && pool.some((q) => q.id === p.sparkleClue)) {
          chosenId = p.sparkleClue;
        } else {
          chosenId = pool[Math.floor(this.rng() * pool.length)].id;
        }
        const target = this.byId[chosenId];
        guesses.push({
          byId: p.id,
          byName: p.name,
          targetId: chosenId,
          targetName: target ? target.name : '',
          correct: chosenId === host.id
        });
      }

      const originalName = secret.originalName;
      this.revealSparkleHost(host);

      const correct = guesses.filter((g) => g.correct);
      for (const g of correct) {
        const guesser = this.byId[g.byId];
        if (!guesser || !guesser.alive) continue;
        this.drawCards(guesser, 2, 'skill');
        this.log(`${guesser.isHuman ? '你' : guesser.name} 因指认正确摸了 2 张牌。`, 'good');
      }

      const lines = [];
      lines.push(`花火顶替的是【${originalName}】，现已揭示为【花火】。`);
      lines.push('');
      lines.push('大家的选择：');
      if (guesses.length) {
        guesses.forEach((g) => {
          lines.push(`${g.byName} → ${g.targetName}${g.correct ? '（正确）' : ''}`);
        });
      } else {
        lines.push('无人完成指认。');
      }
      lines.push('');
      if (correct.length) {
        lines.push(`正确指认：${correct.map((g) => g.byName).join('、')}，各摸 2 张牌。`);
      } else {
        lines.push('本阶段无人指认正确。');
      }
      this.log('指认结果：' + (guesses.length
        ? guesses.map((g) => `${g.byName}→${g.targetName}${g.correct ? '（正确）' : ''}`).join('；')
        : '无人完成指认'), 'info');
      this.bump();

      if (!this.over) {
        await this.promptNotice(this.human, {
          title: '指认结果',
          message: lines.join('\n'),
          confirmLabel: '知道了'
        });
      }
      this.bump();
    }

    revealSparkleAtFinalDuel() {
      if (!this.sparkleSecret || this.sparkleSecret.revealed || this.identificationDone) return false;
      const host = this.byId[this.sparkleSecret.hostId];
      if (!host || !host.alive) return false;
      // 最终对决早于首轮结束的指认阶段时，花火不再等待指认，直接现身。
      this.identificationDone = true;
      this.log('最终对决在指认前开始，花火直接现身！', 'warn');
      this.revealSparkleHost(host);
      return true;
    }

    revealSparkleHost(host) {
      if (!host || !this.sparkleSecret) return;
      const secret = this.sparkleSecret;
      const oldHeroId = host.heroId;
      const oldName = host.name;
      host.heroId = 'sparkle';
      host.hero = DATA.HEROES.sparkle;
      host.name = DATA.HEROES.sparkle.name;
      host.maxHp = DATA.HEROES.sparkle.maxHp || host.maxHp;
      if (host.hp > host.maxHp) host.hp = host.maxHp;

      if (oldHeroId === 'sunday' && this.globals.rule
        && this.globals.rule.sourceId === host.id) {
        this.globals.rule = null;
        this.log('星期日被花火顶替，【开始吟唱】的效果结束。', 'info');
      }
      if (host.partnerId) {
        const partner = this.byId[host.partnerId];
        if (partner) {
          partner.allySkill = host.hero.ally ? host.hero.ally.id : null;
          host.allySkill = partner.hero && partner.hero.ally ? partner.hero.ally.id : null;
          if (partner.allySkill && host.hero.ally) {
            this.log(`${partner.name} 的搭伙技变为【${host.hero.ally.name}】。`, 'good');
          }
        }
      }

      secret.revealed = true;
      this.globals.sparkleDollHolderId = host.id;
      this.log(`花火揭露身份：${oldName} 原来是花火！`, 'warn');
      this.emit('skillApplied', {
        sourceId: host.id,
        sourceName: '花火',
        targetIds: [host.id],
        skillName: '花火娃娃',
        key: 'sparkle_doll'
      });
      this.bump();
    }

    async runTurn(p) {
      this.turnSerial++;
      this.turnCount++;
      this.currentId = p.id;
      p.stats.turns++;
      this.humanCanAct = false;
      this.resetTurnFlags(p);
      this.phase = 'turnStart';
      this.log(`—— ${p.name} 的回合 ——`, 'turn');
      this.bump();
      await this.sleep(PACE.turn);
      if (this.over || !p.alive) return;

      await this.handleTurnStart(p);
      if (this.over || !p.alive) return;

      this.phase = 'judgment';
      this.bump();
      await this.judgmentPhase(p);
      if (this.over || !p.alive) return;

      this.phase = 'draw';
      this.bump();
      await this.drawPhase(p);
      if (this.over || !p.alive) return;

      this.phase = 'play';
      this.bump();
      if (p.compulsion) {
        await this.executeCompulsion(p);
      } else {
        await this.playPhase(p);
      }
      if (this.over || !p.alive) return;

      this.phase = 'discard';
      this.bump();
      await this.discardPhase(p);
      if (this.over || !p.alive) return;

      this.phase = 'end';
      this.bump();
      await this.endTurn(p);
    }

    async handleTurnStart(p) {
      if (p.heroId === 'sunday') {
        await this.chooseSundayRule(p);
      }
    }

    async judgmentPhase(p) {
      // 判定阶段记录阶段时序；归寂与花火娃娃在各自触发时即时翻开判定牌。
      await this.sleep(PACE.judgment);
    }

    drawJudgment(actor, reason) {
      const card = this.drawFromDeck();
      if (!card) {
        this.log(`${actor.name} 的【${reason || '判定'}】没有翻出判定牌。`, 'info');
        return null;
      }
      const meta = DATA.CARDS[card.kind];
      this.log(`判定牌：【${meta.name}】（${actor.name} · ${reason || '判定'}）`, 'judgment');
      this.emit('judgment', {
        playerId: actor.id, playerName: actor.name,
        cardKind: card.kind, cardName: meta.name,
        reason: reason || '判定'
      });
      return card;
    }

    async resolveJudgmentCard(actor, card, options) {
      options = options || {};
      if (!actor || !actor.alive || !card) return;
      const meta = DATA.CARDS[card.kind];
      if (!meta) return;
      if (meta.response) {
        this.log(`判定牌【${meta.name}】是响应牌，主动生效时没有效果。`, 'info');
        return;
      }
      let targetId = null;
      if (options.forcedTargetId) {
        targetId = options.forcedTargetId;
      } else if (meta.target === 'other' || meta.target === 'selfOrOther') {
        targetId = await this.chooseTargetForReplacement(actor, card);
      }
      await this.resolveActiveEffect(actor, card, targetId, { fromJudgment: true });
    }

    async tryGuijiDefense(target, source, card, amount, cause) {
      if (!target || !target.alive || !this.shouldGuijiReplace(target, card, null, 'defense')) return false;
      if (this._guijiSuppress.has(target.id)) return false;
      if (this.over) return false;
      const judgeCard = this.drawJudgment(target, '前方掉骰');
      if (!judgeCard) return false;
      const originalName = card && DATA.CARDS[card.kind] ? DATA.CARDS[card.kind].name : '本次效果';
      this.log(`${target.name} 的【前方掉骰】：判定牌【${DATA.CARDS[judgeCard.kind].name}】代替【${originalName}】生效，仍按原使用者和原目标结算。`, 'warn');
      const outerResolution = this._resolution;
      this._resolution = null;
      this._guijiSuppress.add(target.id);
      try {
        const actor = (source && source.alive) ? source : target;
        await this.resolveJudgmentCard(actor, judgeCard, { forcedTargetId: target.id });
        this.discard.push(judgeCard);
      } finally {
        this._guijiSuppress.delete(target.id);
        this._resolution = outerResolution;
      }
      this.bump();
      return true;
    }

    async chooseSundayRule(p) {
      const eatCount = p.hand.filter((c) => EAT_TYPES.has(c.kind)).length;
      const eventCount = p.hand.filter((c) => {
        const m = DATA.CARDS[c.kind];
        return m.event && !m.response;
      }).length;
      const autoType = eatCount <= eventCount ? 'eat' : 'trick';
      const options = [
        { id: 'eat', label: '限制【吃】类牌', desc: '所有玩家使用【吃】类牌时，需要额外弃置 1 张手牌。', tone: 'red' },
        { id: 'trick', label: '限制事件卡', desc: '所有玩家主动使用事件卡时，需要额外弃置 1 张手牌。', tone: 'blue' }
      ];
      const id = await this.promptChoice(p, {
        title: '开始吟唱',
        message: `选择一项效果，对所有玩家生效，直至${p.isHuman ? '你' : p.name}的下个回合开始。`
      }, options, autoType);
      const type = id === 'trick' ? 'trick' : 'eat';
      const prev = this.globals.rule;
      this.globals.rule = { type: type, sourceId: p.id };
      if (prev) this.log('星期日重新发布了【开始吟唱】。', 'warn');
      this.log(type === 'eat'
        ? '星期日发动【开始吟唱】：使用【吃】类牌需额外弃置 1 张手牌。'
        : '星期日发动【开始吟唱】：主动使用事件卡需额外弃置 1 张手牌。', 'warn');
      this.bump();
    }

    async drawPhase(p) {
      await this.resolveSparkleDoll(p);
      if (this.over || !p.alive) return;
      let count = 2;
      const yaoguangAlive = this.players.some((q) => q.alive && q.heroId === 'yaoguang');
      let extra = 0;
      if (yaoguangAlive && !p.lostYaoguangBuff) extra++;
      if (p.allySkill === 'extraDraw') extra++;
      count += extra;
      if (p.betBonus) { count += p.betBonus; p.betBonus = 0; }
      this.drawCards(p, count, 'draw');
      await this.sleep(PACE.draw);
    }

    async resolveSparkleDoll(p) {
      if (!this.globals || this.globals.sparkleDollHolderId !== p.id) return;
      const dollCard = this.drawJudgment(p, '花火娃娃');
      if (!dollCard) {
        this.transferSparkleDoll(p, '牌堆没有翻出判定牌');
        return;
      }
      const meta = DATA.CARDS[dollCard.kind];
      this.discard.push(dollCard);
      if (dollCard.kind === 'surprise_box') {
        this.globals.sparkleDollHolderId = null;
        this.log(`花火娃娃在 ${p.name} 身边爆炸了！`, 'bad');
        this.bump();
        await this.loseHp(p, 3, { source: null, kind: 'skill', eatType: false });
        return;
      }
      this.log(`花火娃娃的判定牌是【${meta.name}】，没有爆炸。`, 'info');
      this.transferSparkleDoll(p, '');
    }

    transferSparkleDoll(from, reason) {
      const next = this.nextAliveAfter(from.index);
      if (!next) {
        this.globals.sparkleDollHolderId = null;
        return;
      }
      this.globals.sparkleDollHolderId = next.id;
      this.log(`花火娃娃传递给了 ${next.name}${reason ? '（' + reason + '）' : ''}。`, 'info');
      this.bump();
    }

    async playPhase(p) {
      if (p.isHuman && typeof this.hooks.choose === 'function') {
        this.humanCanAct = true;
        this.bump();
        await new Promise((resolve) => { this.humanTurnResolver = resolve; });
        this.humanTurnResolver = null;
        this.humanCanAct = false;
        this.bump();
        return;
      }
      await this.aiPlayPhase(p);
    }

    async discardPhase(p) {
      const marchRest = p.heroId === 'march7th' || p.heroId === 'evernight' || p.allySkill === 'marchRest';
      if (marchRest && !p.flags.damageDealt) {
        this.log(`${p.name} 的【少吃碳水化合物】生效：跳过弃牌阶段并摸 1 张牌。`, 'good');
        this.drawCards(p, 1, 'skill');
        return;
      }
      const excess = p.hand.length - p.hp;
      if (excess <= 0) return;
      const options = p.hand.map((c) => this.cardOption(c, 'hand', { reason: 'discard' }));
      const autoRefs = this.aiPickLowValue(p, options, excess);
      const picked = await this.promptCards(p, {
        title: '弃牌阶段',
        message: `你的手牌上限为 ${p.hp}，请弃置 ${excess} 张手牌。`,
        cancellable: false,
        confirmLabel: '弃置'
      }, options, excess, autoRefs);
      if (picked && picked.length) {
        picked.forEach((o) => this.consumeCard(p, o.card, 'hand'));
        this.log(`${p.name} 弃置了 ${picked.length} 张手牌。`, 'info');
        this.bump();
      }
    }

    async endTurn(p) {
      // 回合结束时的持续效果目前没有额外结算
    }

    /* ---------- human actions ---------- */

    async endHumanTurn() {
      if (this.over) return { ok: false, reason: '对局已结束' };
      if (!this.humanCanAct || this.busy || !this.humanTurnResolver) {
        return { ok: false, reason: '现在不能结束回合' };
      }
      this.humanCanAct = false;
      const resolve = this.humanTurnResolver;
      this.humanTurnResolver = null;
      this.bump();
      resolve();
      return { ok: true };
    }

    humanCardOptions() {
      const p = this.human;
      if (!p) return [];
      return p.hand.map((c) => this.cardOption(c, 'hand', { playable: false }))
        .concat(p.box.map((c) => this.cardOption(c, 'box', { playable: false })));
    }

    legalTargetsFor(p, kind) {
      const meta = DATA.CARDS[kind];
      if (!meta) return [];
      const all = this.players.filter((q) => q.alive && q.id !== p.id);
      if (meta.target === 'other') {
        return all.filter((t) => {
          if (EAT_TYPES.has(kind)) {
            if ((t.heroId === 'aventurine' || t.allySkill === 'emptyHandGuard') && t.hand.length === 0) {
              return false;
            }
          }
          // 【拿来吧你】对没有手牌的角色没有实际效果，不应算作“有牌可出”。
          if (kind === 'grab' && t.hand.length === 0) return false;
          return true;
        }).map((t) => t.id);
      }
      if (meta.target === 'selfOrOther') {
        // 【糕】在出牌阶段只能对自己使用；其他角色濒死时的救援走 handleDying 的响应流程。
        if (meta.id === 'cake') return p.hp < p.maxHp ? [p.id] : [];
        return this.players.filter((t) => t.alive && t.hp < t.maxHp).map((t) => t.id);
      }
      return [];
    }

    canPlayRef(ref) {
      if (this.over || this.busy || !this.humanCanAct) return false;
      const p = this.human;
      const found = this.findCardByRef(p, ref);
      if (!found) return false;
      const meta = DATA.CARDS[found.card.kind];
      if (!meta || meta.response) return false;
      if (EAT_TYPES.has(found.card.kind) && !p.flags.unlimitedEat && p.flags.eatUsed >= p.flags.eatLimit) return false;
      if (!this.canPayRuleCost(p, found.card, found.zone)) return false;
      // 已处于【敞开肚皮】状态时再打一张没有任何效果。
      if (found.card.kind === 'feast' && p.flags.unlimitedEat) return false;
      // 牌堆和弃牌堆同时为空时，【惊喜盲盒】无法摸牌，也不应触发“还有牌可出”的提示。
      if (found.card.kind === 'surprise_box' && this.deck.length === 0 && this.discard.length === 0) return false;
      if (meta.target === 'other' || meta.target === 'selfOrOther') {
        return this.legalTargetsFor(p, found.card.kind).length > 0;
      }
      return true;
    }

    hasPlayableCard() {
      const p = this.human;
      if (!p || !p.alive || !this.humanCanAct) return false;
      return p.hand.some((c) => this.canPlayRef(this.refOf(c, 'hand')))
        || p.box.some((c) => this.canPlayRef(this.refOf(c, 'box')));
    }

    async playHumanCard(ref, targetId) {
      if (this.over) return { ok: false, reason: '对局已结束' };
      if (!this.humanCanAct || this.busy) return { ok: false, reason: '现在不是你的出牌阶段' };
      const p = this.human;
      if (!p || !p.alive) return { ok: false, reason: '你已离场' };
      const found = this.findCardByRef(p, ref);
      if (!found) return { ok: false, reason: '找不到这张牌' };
      const meta = DATA.CARDS[found.card.kind];
      if (!meta || meta.response) return { ok: false, reason: '这张牌只能在响应时使用' };
      if (EAT_TYPES.has(found.card.kind) && !p.flags.unlimitedEat && p.flags.eatUsed >= p.flags.eatLimit) {
        return { ok: false, reason: '本回合已经使用过【吃】类牌' };
      }
      if (meta.id === 'feast' && p.flags.unlimitedEat) {
        return { ok: false, reason: '本回合已经发动过【敞开肚皮】' };
      }
      if (meta.id === 'surprise_box' && this.deck.length === 0 && this.discard.length === 0) {
        return { ok: false, reason: '牌堆已空，无法使用【惊喜盲盒】' };
      }
      if (!this.canPayRuleCost(p, found.card, found.zone)) {
        return { ok: false, reason: '需要额外弃置 1 张手牌才能使用' };
      }
      if (meta.id === 'cake') {
        if (p.hp >= p.maxHp) return { ok: false, reason: '你的小点心已经满了' };
        if (targetId && targetId !== p.id) {
          return { ok: false, reason: '【糕】在出牌阶段只能对自己使用；其他角色濒死时可以救援' };
        }
        targetId = p.id;
      }
      const needsTarget = meta.target === 'other' || meta.target === 'selfOrOther';
      if (needsTarget) {
        const legal = this.legalTargetsFor(p, found.card.kind);
        if (!targetId || !legal.includes(targetId)) {
          return { ok: false, reason: '请选择合法目标' };
        }
      }
      this.busy = true;
      this.bump();
      try {
        const paid = await this.payRuleCost(p, found.card, found.zone);
        if (!paid) return { ok: false, reason: '已取消' };
        await this.useActiveCard(p, found.card, found.zone, needsTarget ? targetId : null, {});
        return { ok: true };
      } finally {
        this.busy = false;
        this.bump();
        if (!p.alive) this.maybeReleaseDeadHumanTurn();
      }
    }

    async inviteHuman(targetId) {
      if (this.over || this.busy || !this.started) return { ok: false, reason: '现在不能邀请搭伙' };
      const p = this.human;
      if (!p || !p.alive) return { ok: false, reason: '你已离场' };
      if (this.finalDuelActive()) return { ok: false, reason: '最终对决中不能搭伙' };
      const target = this.byId[targetId];
      if (!target || !target.alive || target.id === p.id) return { ok: false, reason: '目标无效' };
      if (p.partnerId === target.id) return { ok: false, reason: '已经和对方搭伙' };
      this.busy = true;
      this.bump();
      try {
        const chance = this.inviteAcceptChance(target, p);
        const accepted = this.rng() < chance;
        if (accepted) {
          this.setPartner(p, target);
        } else {
          this.log(`${target.name} 婉拒了你的搭伙邀请。`, 'info');
        }
        this.bump();
        return { ok: true, accepted };
      } finally {
        this.busy = false;
        this.bump();
      }
    }

    releaseHumanPartner() {
      if (this.over || this.busy) return { ok: false, reason: '现在不能解除搭伙' };
      const p = this.human;
      if (!p || !p.alive) return { ok: false, reason: '你已离场' };
      if (!p.partnerId) return { ok: false, reason: '当前没有搭伙对象' };
      this.breakPartner(p);
      return { ok: true };
    }

    /* ---------- core card use ---------- */

    async useActiveCard(p, card, zone, targetId, opts) {
      if (!p.alive) return;
      const meta = DATA.CARDS[card.kind];
      this.removeCard(p, card, zone, zone === 'box' ? 'consume' : 'discard');
      const countKind = opts && opts.asKind ? opts.asKind : card.kind;
      if (EAT_TYPES.has(countKind)) {
        p.flags.eatUsed++;
      }
      p.stats.cardsPlayed++;
      const target = targetId ? this.byId[targetId] : null;
      const targetText = target ? `，目标：${target.name}` : '';
      const useName = opts && opts.asKind
        ? `${meta.name}】（当作【${DATA.CARDS[opts.asKind].name}】）`
        : meta.name + '】';
      this.emit('cardPlayed', {
        actorId: p.id, actorName: p.name, isHuman: !!p.isHuman,
        cardKind: card.kind, zone: zone || 'hand', targetId: target ? target.id : null,
        targetName: target ? target.name : null, asKind: opts && opts.asKind ? opts.asKind : null,
        response: false
      });
      this.log(`${p.name} 使用【${useName}${targetText}`, 'card');
      this._resolution = { actorId: p.id, damagedOpponents: new Set(), finalDuelAtStart: this.finalDuelActive() };
      this.bump();
      await this.sleep(PACE.card);
      if (!p.alive || this.over) { this._resolution = null; return; }
      // 目标可能在提示期间死亡
      let effectiveTarget = targetId;
      if (target && !target.alive) effectiveTarget = null;

      let effectKind = opts && opts.asKind ? opts.asKind : card.kind;
      let effectCard = opts && opts.asKind ? Object.assign({}, card, { kind: effectKind }) : card;
      let replaced = false;

      if (this.shouldGuijiReplace(p, card, zone, 'active')) {
        const top = this.drawJudgment(p, '前方掉骰');
        if (top) {
          replaced = true;
          effectKind = top.kind;
          effectCard = top;
          const newMeta = DATA.CARDS[top.kind];
          this.log(`归寂的【前方掉骰】：【${meta.name}】被替换为【${newMeta.name}】`, 'warn');
          if (!newMeta.response && (newMeta.target === 'other' || newMeta.target === 'selfOrOther')) {
            effectiveTarget = await this.chooseTargetForReplacement(p, top);
          } else {
            effectiveTarget = null;
          }
        } else {
          this.log('牌堆中没有可翻出的牌。', 'info');
        }
      }

      if (effectCard) {
        const effMeta = DATA.CARDS[effectKind];
        if (effMeta.response) {
          this.log(`【${effMeta.name}】是响应牌，主动使用时没有效果。`, 'info');
        } else {
          await this.resolveActiveEffect(p, effectCard, effectiveTarget, {
            originalMeta: meta,
            replaced: replaced
          });
        }
        if (replaced) this.discard.push(effectCard);
      }

      if (p.alive && !this.over) {
        await this.finishCardResolution(p, meta, this._resolution, opts || {});
        if (opts && opts.transformed) await this.maybeDanhengTransformDraw(p);
      }
      this._resolution = null;
      this.bump();
      if (zone === 'hand' && p.alive && !this.over) {
        await this.maybeMarchReplay(p, card, targetId, opts);
      }
    }

    async maybeMarchReplay(actor, card, targetId, opts) {
      if (this.over || !actor || !actor.alive || !card) return;
      if (this.phase !== 'play' || this.currentId !== actor.id) return;
      const march = this.players.find((q) => q.alive && q.id !== actor.id
        && (q.heroId === 'march7th' || q.heroId === 'evernight'));
      if (!march || march.hand.length < 2) return;
      const kind = opts && opts.asKind ? opts.asKind : card.kind;
      if (!this.marchReplayAllowed(actor, march, kind, targetId)) return;
      const meta = DATA.CARDS[kind];
      // 三月七的 AI 给开拓者或自己的搭子续杯，且不会重放会直接伤及自己/搭子的牌。
      const picks = march.hand.slice()
        .sort((a, b) => cardValue(a.kind) - cardValue(b.kind))
        .slice(0, 2);
      picks.forEach((c) => this.removeCard(march, c, 'hand', 'discard'));
      this.log(`${march.name} 的【师父，请续杯】：弃置 2 张手牌，令 ${actor.name} 视作再次使用【${meta.name}】。`, 'skill');
      this.emit('skillApplied', {
        sourceId: march.id, sourceName: march.name, targetIds: [actor.id],
        skillName: '师父，请续杯', key: 'march_replay'
      });
      this.bump();
      await this.replayActiveCard(actor, kind, targetId);
    }

    marchReplayAllowed(actor, march, kind, targetId) {
      const meta = DATA.CARDS[kind];
      if (!meta || meta.response) return false;
      if (!(actor.isHuman || actor.id === march.partnerId)) return false;
      if (kind === 'feast') return false;
      if (kind === 'cake' && actor.hp >= actor.maxHp) return false;
      if (kind === 'surprise_box' && this.deck.length === 0 && this.discard.length === 0) return false;
      const needsTarget = meta.target === 'other' || meta.target === 'selfOrOther';
      const target = targetId ? this.byId[targetId] : null;
      if (needsTarget) {
        if (!target || !target.alive) return false;
        if (target.id === march.id) return false;
        if (march.partnerId && target.id === march.partnerId) return false;
        if (kind === 'grab' && target.hand.length === 0) return false;
        if (EAT_TYPES.has(kind)
          && (target.heroId === 'aventurine' || target.allySkill === 'emptyHandGuard')
          && target.hand.length === 0) return false;
      }
      return true;
    }

    async replayActiveCard(actor, kind, targetId) {
      if (this.over || !actor || !actor.alive) return;
      const meta = DATA.CARDS[kind];
      if (!meta) return;
      const target = targetId ? this.byId[targetId] : null;
      if ((meta.target === 'other' || meta.target === 'selfOrOther') && (!target || !target.alive)) return;
      const replayCard = { kind: kind, color: meta.color };
      const targetText = target ? `，目标：${target.name}` : '';
      this.emit('cardPlayed', {
        actorId: actor.id, actorName: actor.name, isHuman: !!actor.isHuman,
        cardKind: kind, zone: 'hand', targetId: target ? target.id : null,
        targetName: target ? target.name : null, asKind: null,
        response: false, replay: true
      });
      this.log(`${actor.name} 视作再次使用【${meta.name}】${targetText}。`, 'card');
      this._resolution = { actorId: actor.id, damagedOpponents: new Set(), finalDuelAtStart: this.finalDuelActive() };
      this.bump();
      await this.sleep(PACE.card);
      if (actor.alive && !this.over) {
        await this.resolveActiveEffect(actor, replayCard, targetId, { replay: true });
        if (actor.alive && !this.over) {
          await this.finishCardResolution(actor, meta, this._resolution, { replay: true });
        }
      }
      this._resolution = null;
      this.bump();
    }

    shouldGuijiReplace(p, card, zone, mode) {
      if (!p) return false;
      if (mode === 'defense') {
        return p.heroId === 'guiji' || p.allySkill === 'guijiReplacement';
      }
      if (p.allySkill === 'guijiReplacement') return zone === 'hand' || zone === 'box';
      return p.heroId === 'guiji' && zone === 'hand';
    }

    async chooseTargetForReplacement(p, card) {
      const meta = DATA.CARDS[card.kind];
      // 替换出【糕】时自动对自己结算：出牌阶段不能主动治疗其他角色。
      if (card.kind === 'cake') return p.id;
      if (meta.target !== 'other' && meta.target !== 'selfOrOther') return null;
      const legal = this.legalTargetsFor(p, card.kind);
      if (!legal.length) return null;
      const autoId = this.aiChooseTarget(p, card.kind);
      if (!p.isHuman) return autoId;
      return await this.promptTarget(p, {
        title: '归寂的骰子',
        message: `翻出了【${meta.name}】，请选择目标。`,
        cancellable: false
      }, legal, autoId || legal[0]);
    }

    async resolveActiveEffect(p, card, targetId, opts) {
      if (this.over) return;
      const kind = card.kind;
      if (EAT_TYPES.has(kind)) {
        await this.resolveEatCard(p, card, targetId);
      } else if (kind === 'foodie_duel') {
        await this.resolveFoodieDuel(p, card, targetId);
      } else if (kind === 'grab') {
        await this.resolveGrab(p, card, targetId);
      } else if (kind === 'cookie_shower' || kind === 'devour_storm') {
        await this.resolveAoe(p, card);
      } else if (kind === 'cake') {
        // 出牌阶段使用【糕】只能回复自己的小点心；他人濒死时在 handleDying 中救援。
        if (p.alive) await this.heal(p, 1, p);
      } else if (kind === 'surprise_box') {
        const canceled = await this.tryCuteEscape(p, p, DATA.CARDS.surprise_box);
        if (canceled) return;
        this.drawCards(p, 2, 'surprise_box');
      } else if (kind === 'feast') {
        const canceled = await this.tryCuteEscape(p, p, DATA.CARDS.feast);
        if (canceled) return;
        p.flags.unlimitedEat = true;
        this.log(`${p.name} 敞开肚皮：本回合可以使用任意张【吃】类牌。`, 'good');
        this.bump();
      } else {
        // 响应牌被翻出时的空效果
      }
    }

    async finishCardResolution(p, meta, resolution, opts) {
      if (!p.alive) return;
      // 银狼 / 搭伙技•薅羊毛：使用事件卡后摸 1 张
      if (meta.event && (p.heroId === 'silverwolf' || p.allySkill === 'trickDraw')) {
        this.log(`${p.name} 的【薅羊毛】：使用事件卡后摸 1 张牌。`, 'good');
        this.drawCards(p, 1, 'skill');
      }
      // 搭伙技•连麦奖励（连麦奖励是火花的搭伙技，不是基础技能）
      const triggerKind = opts && opts.asKind ? opts.asKind : null;
      const originalKind = meta.id;
      const huohuaTrigger = EAT_TYPES.has(originalKind) || originalKind === 'foodie_duel'
        || (triggerKind && (EAT_TYPES.has(triggerKind) || triggerKind === 'foodie_duel'));
      if (huohuaTrigger && p.allySkill === 'trickInsight') {
        if (!p.flags.huohuaUsed && resolution && resolution.damagedOpponents.size === 0) {
          p.flags.huohuaUsed = true;
          this.log(`${p.name} 的【连麦奖励】：本回合首次没有吃到点心，摸 1 张牌。`, 'good');
          this.drawCards(p, 1, 'skill');
        }
      }
      if (this.over) return;
      // 开拓者【决战兵器】：最终对决中，一次出牌结算后若被对方吃掉小点心，随机夺取其1张手牌。
      this.maybeTrailblazerDuelSteal(p, resolution);
    }

    maybeTrailblazerDuelSteal(actor, resolution) {
      if (this.over || !resolution) return;
      if (!actor || actor.isHuman || !actor.alive) return;
      const human = this.human;
      if (!human || !human.alive) return;
      if (!this.finalDuelActive()) return;
      if (!resolution.damagedOpponents || !resolution.damagedOpponents.has(human.id)) return;
      if (!actor.hand || !actor.hand.length) {
        this.log('你的【决战兵器】：对方没有手牌，无法获得。', 'info');
        return;
      }
      const idx = Math.floor(this.rng() * actor.hand.length);
      const stolen = actor.hand.splice(idx, 1)[0];
      human.hand.push(stolen);
      this.log(`你的【决战兵器】：被 ${actor.name} 吃掉小点心后，随机获得其 1 张手牌【${DATA.CARDS[stolen.kind].name}】。`, 'good');
      this.bump();
    }

    /* ---------- healing / damage / dying ---------- */

    async heal(target, amount, source) {
      if (!target.alive || amount <= 0) return 0;
      const actual = Math.min(amount, target.maxHp - target.hp);
      if (actual <= 0) {
        this.log(`${target.name} 的小点心已满，没有回复。`, 'info');
        return 0;
      }
      target.hp += actual;
      this.log(`${target.name} 回复了 ${actual} 点小点心（${target.hp}/${target.maxHp}）。`, 'good');
      this.bump();
      await this.sleep(PACE.heal);
      return actual;
    }

    async loseHp(target, amount, cause) {
      if (!target || !target.alive || amount <= 0 || this.over) return 0;
      cause = cause || {};
      const source = cause.source || null;
      if (this.isSparkleHidden(target)) {
        if (source && source.id !== target.id && !source.isHuman) {
          source.sparkleClue = target.id;
        }
        this.log(`${target.name} 没有失去小点心。`, 'info');
        this.bump();
        return 0;
      }
      const before = target.hp;
      target.hp = Math.max(0, target.hp - amount);
      const lost = before - target.hp;
      if (lost <= 0) return 0;
      this.log(`${target.name} 失去了 ${lost} 点小点心（剩余 ${target.hp}）。`, 'bad');
      if (this._resolution && target.id !== this._resolution.actorId) {
        this._resolution.damagedOpponents.add(target.id);
      }
      if (source && source.id !== target.id) {
        source.flags.damageDealt = true;
        if (source.stats) source.stats.damageDealt += lost;
      }
      // 刃 / 搭伙技•吃亏是芝麻糊
      if (target.heroId === 'blade' || target.allySkill === 'hpLossDraw') {
        this.log(`${target.name} 的【吃亏是芝麻糊】：每失去 1 点小点心，摸 2 张牌。`, 'good');
        target.hand.length; // no-op
        this.drawCards(target, 2 * lost, 'skill');
      }
      // 开拓者妙妙盒补充
      if (source && source.isHuman && source.id !== target.id) {
        for (let i = 0; i < lost; i++) this.refillBox(source);
      }
      // 爻光：吃掉爻光小点心的人失去全场摸牌增益，爻光摸 1 张
      if (target.heroId === 'yaoguang' && cause.eatType && source) {
        source.lostYaoguangBuff = true;
        this.log(`${source.name} 吃掉了爻光的小点心，失去爻光的摸牌增益。`, 'info');
        this.drawCards(target, 1, 'skill');
      }
      // 卡芙卡搭伙技•也听我说
      if (source && source.allySkill === 'wordSpiritEcho'
        && cause.eatType && !source.flags.kafkaEchoUsed) {
        source.flags.kafkaEchoUsed = true;
        if (target.hand.length > 0) {
          const idx = Math.floor(this.rng() * target.hand.length);
          const card = target.hand.splice(idx, 1)[0];
          this.discard.push(card);
          this.emit('skillApplied', {
            sourceId: source.id, sourceName: source.name, targetIds: [target.id],
            skillName: '也听我说', key: 'kafka_echo'
          });
          this.log(`${source.name} 的【也听我说】：${target.name} 随机弃置了 1 张手牌。`, 'info');
        }
      }
      // 花火 / 搭伙技•意外保险
      if (target.hp > 0 && target.allySkill === 'surpriseReturn'
        && source && source.id !== target.id && source.alive
        && target.sparkleInsuranceTurn !== this.turnSerial) {
        await this.resolveSparkleInsurance(target, source);
      }
      this.bump();
      await this.sleep(PACE.hurt);
      if (target.alive && target.hp === 1) {
        await this.maybeTransformMarch7th(target);
      }
      if (target.hp <= 0) {
        await this.handleDying(target);
      }
      return lost;
    }

    chooseMarchTransformTargets(p) {
      const chosen = [];
      const excluded = [];
      if (p.partnerId) excluded.push(p.partnerId);
      for (let i = 0; i < 3; i++) {
        const targetId = this.aiChooseTarget(p, 'eat', { excludeIds: excluded });
        if (!targetId) break;
        chosen.push(targetId);
        excluded.push(targetId);
      }
      return chosen;
    }

    async maybeTransformMarch7th(p) {
      if (this.over || !p || !p.alive || p.heroId !== 'march7th'
        || p.marchTransformed || p.hp !== 1) return false;
      const evernight = DATA.HEROES.evernight;
      if (!evernight) return false;
      p.marchTransformed = true;
      const oldName = p.name;
      p.heroId = evernight.id;
      p.hero = evernight;
      p.name = evernight.name;
      this.log(`${oldName} 只剩最后 1 点小点心，变身为【长夜月】，发动登场技！`, 'warn');
      this.emit('skillApplied', {
        sourceId: p.id, sourceName: p.name, targetIds: [p.id],
        skillName: '长夜月', key: 'evernight_transform'
      });
      this.bump();
      const targets = this.chooseMarchTransformTargets(p);
      const outerResolution = this._resolution;
      this._resolution = null;
      try {
        for (const targetId of targets) {
          if (this.over || !p.alive) break;
          const target = this.byId[targetId];
          if (!target || !target.alive) continue;
          this.log(`${p.name} 的登场技：视为对 ${target.name} 使用一张基础【吃】。`, 'warn');
          this.emit('skillApplied', {
            sourceId: p.id, sourceName: p.name, targetIds: [targetId],
            skillName: '长夜月', key: 'evernight_entry'
          });
          await this.resolveEatCard(p, { kind: 'eat' }, targetId);
        }
      } finally {
        this._resolution = outerResolution;
      }
      this.bump();
      return true;
    }

    async resolveSparkleInsurance(target, source) {
      target.sparkleInsuranceTurn = this.turnSerial;
      const card = this.drawFromDeck();
      if (!card) {
        this.log(`${target.name} 的【意外保险】没有翻出牌。`, 'info');
        return;
      }
      const meta = DATA.CARDS[card.kind];
      this.emit('skillApplied', {
        sourceId: target.id,
        sourceName: target.name,
        targetIds: [source.id],
        skillName: '意外保险',
        key: 'sparkle_insurance'
      });
      this.log(`${target.name} 的【意外保险】翻出了【${meta.name}】。`, 'info');
      if (meta.event) {
        this.discard.push(card);
        this.log(`${target.name} 的【意外保险】：【${meta.name}】是事件卡，弃置并令 ${source.name} 失去 1 点小点心。`, 'warn');
        await this.loseHp(source, 1, { source: target, kind: 'skill', eatType: false });
      } else {
        target.hand.push(card);
        this.log(`${target.name} 的【意外保险】：获得【${meta.name}】。`, 'good');
      }
      this.bump();
    }

    async tryGuard(target, source, meta) {
      if (!target.alive) return null;
      if (source && source.alive && meta && EAT_TYPES.has(meta.id)) {
        const hasPeck = source.heroId === 'danheng' || source.allySkill === 'dragonPeck';
        if (hasPeck && target.hp >= source.hp) {
          this.emit('skillApplied', {
            sourceId: source.id, sourceName: source.name, targetIds: [target.id],
            skillName: '苍龙啄食', key: 'dragon_peck'
          });
          this.log(`${target.name} 被【苍龙啄食】压制，无法打出【护】。`, 'warn');
          return null;
        }
      }
      const options = this.responseOptionsFor(target, 'guard');
      if (!options.length) return null;
      const auto = this.aiChooseResponseOption(target, 'guard', options);
      const option = await this.promptResponse(target, {
        title: '需要响应',
        message: `${source ? source.name : '对手'} 使用了【${meta.name}】，是否打出【护】？`,
        kind: 'guard',
        passLabel: '不出'
      }, options, auto);
      if (!option) return null;
      this.consumeResponseOption(target, option);
      if (option.transformed) {
        this.log(`${target.name} 发动【洞天幻化】，将【${option.meta.name}】当作【护】打出。`, 'good');
      } else {
        this.log(`${target.name} 打出【${option.meta.name}】抵消了攻击。`, 'good');
      }
      if (option.transformed) await this.maybeDanhengTransformDraw(target);
      return option;
    }

    /**
     * 萌混过关：事件卡即将生效时，由该效果的目标开始，其他玩家依次响应。
     * 每位有【萌混过关】的玩家都可以选择保护当前目标（自己或其他人）。
     * 返回是否成功抵消该目标受到的事件效果。
     */
    async tryCuteEscape(subject, source, meta) {
      if (!subject || !subject.alive || !meta) return false;
      let active = true; // 事件效果当前是否生效
      let chain = 0; // 已打出的萌混过关数量
      let lastUser = source; // 上一张反制牌（最开始的上一张就是原事件）
      const sourceText = source.isHuman ? source.name : `${source.name} `;
      const eventDesc = subject.id === source.id
        ? `${sourceText}的【${meta.name}】`
        : `${sourceText}对 ${subject.name} 的【${meta.name}】`;

      // 只要还有人能打出萌混过关，反制链就继续；每打一张翻转一次事件是否生效。
      while (chain < 20 && !this.over && subject.alive) {
        const responders = this.cuteEscapeResponders(subject, lastUser);
        let played = null;
        for (const responder of responders) {
          if (this.over || !subject.alive) break;
          const options = this.responseOptionsFor(responder, 'cuteEscape');
          if (!options.length) continue;
          let option = null;
          if (responder.isHuman) {
            let message;
            if (chain === 0) {
              message = `${eventDesc}即将生效。是否打出【萌混过关】？`;
            } else if (active) {
              message = `${eventDesc}当前生效中。是否打出【萌混过关】抵消 ${lastUser.name} 的【萌混过关】，使其再次失效？`;
            } else {
              message = `${eventDesc}当前已失效。是否打出【萌混过关】抵消 ${lastUser.name} 的【萌混过关】，使其重新生效？`;
            }
            option = await this.promptResponse(responder, {
              title: '轮到你响应',
              message,
              kind: 'cuteEscape',
              passLabel: '不出',
              context: {
                chain: chain,
                active: active,
                eventId: meta.id,
                originalSourceId: source.id,
                subjectId: subject.id,
                lastUserId: lastUser.id
              }
            }, options, null);
          } else {
            option = this.aiChooseCuteEscape(responder, subject, source, meta, options, active);
          }
          if (!option) continue;
          played = { responder, option };
          break;
        }
        if (!played) break;

        const { responder } = played;
        this.consumeResponseOption(responder, played.option);
        if (chain === 0) {
          this.log(`${responder.name} 打出【萌混过关】，抵消了 ${eventDesc}。`, 'good');
        } else {
          this.log(`${responder.name} 打出【萌混过关】，抵消了 ${lastUser.name} 的【萌混过关】。`, 'good');
        }
        // 萌混过关本身是事件卡，触发银狼的【薅羊毛】
        if (responder.heroId === 'silverwolf' || responder.allySkill === 'trickDraw') {
          this.log(`${responder.name} 的【薅羊毛】：打出事件卡后摸 1 张牌。`, 'good');
          this.drawCards(responder, 1, 'skill');
        }
        active = !active;
        lastUser = responder;
        chain++;
        this.bump();
      }

      if (chain > 0) {
        this.log(`【反制链】${eventDesc}${active ? '恢复生效' : '被抵消'}。`, active ? 'info' : 'good');
      }
      return !active;
    }

    cuteEscapeResponders(subject, source) {
      const list = [];
      const seen = new Set();
      const add = (p) => {
        if (!p || !p.alive || !source || p.id === source.id || seen.has(p.id)) return;
        seen.add(p.id);
        list.push(p);
      };
      // 受影响的角色先得到保护自己的机会。
      if (subject && subject.id !== (source && source.id)) add(subject);
      const n = this.players.length;
      const start = source ? source.index : 0;
      for (let k = 1; k <= n; k++) {
        add(this.players[(start + k) % n]);
      }
      return list;
    }

    aiChooseCuteEscape(responder, subject, source, meta, options, active) {
      if (!options || !options.length) return null;
      const isSubject = subject.id === responder.id;
      const isSource = !!(source && source.id === responder.id);
      const isSubjectPartner = !!(responder.partnerId && subject.id === responder.partnerId);
      const isSourcePartner = !!(source && responder.partnerId && source.id === responder.partnerId);
      const beneficial = meta.id === 'surprise_box' || meta.id === 'feast';

      let wantActive = null;
      let chance = 0;
      if (beneficial) {
        if (isSource || isSourcePartner) {
          wantActive = true;
          chance = isSource ? 1 : 0.65;
        } else {
          // 与来源无关的角色通常不希望别人白拿收益，偶尔打断。
          wantActive = false;
          chance = 0.18;
        }
      } else {
        // 有损失的牌：来源一方保留效果，目标一方抵消效果。
        if (isSubject) {
          wantActive = false;
          chance = 1;
        } else if (isSource) {
          wantActive = true;
          chance = 1;
        } else if (isSubjectPartner) {
          wantActive = false;
          chance = 0.65;
        } else if (isSourcePartner) {
          wantActive = true;
          chance = 0.65;
        }
      }

      if (wantActive === null) return null;
      // 当前状态已经符合偏好，就不浪费萌混过关。
      if (active === wantActive) return null;
      return this.rng() < chance ? options[0] : null;
    }

    consumeResponseOption(p, option) {
      this.emit('cardPlayed', {
        actorId: p.id, actorName: p.name, isHuman: !!p.isHuman,
        cardKind: option.card.kind, zone: option.zone || 'hand', targetId: null, targetName: null,
        asKind: option.asKind || null, response: true
      });
      this.removeCard(p, option.card, option.zone, option.zone === 'box' ? 'consume' : 'discard');
    }

    responseOptionsFor(p, required) {
      const zones = [['hand', p.hand], ['box', p.box]];
      const list = [];
      zones.forEach(([zone, arr]) => {
        arr.forEach((card) => {
          const meta = DATA.CARDS[card.kind];
          if (required === 'guard') {
            if (card.kind === 'guard') list.push(this.cardOption(card, zone, { transformed: false, asKind: 'guard' }));
            else if (p.heroId === 'danheng' && EAT_TYPES.has(card.kind)) {
              list.push(this.cardOption(card, zone, { transformed: true, asKind: 'guard' }));
            }
          } else if (required === 'eat') {
            if (EAT_TYPES.has(card.kind)) list.push(this.cardOption(card, zone, { transformed: false, asKind: 'eat' }));
            else if (p.heroId === 'danheng' && card.kind === 'guard') {
              list.push(this.cardOption(card, zone, { transformed: true, asKind: 'eat' }));
            }
          } else if (required === 'cuteEscape') {
            if (card.kind === 'cute_escape') list.push(this.cardOption(card, zone, { transformed: false, asKind: 'cute_escape' }));
          } else if (required === 'cake') {
            if (card.kind === 'cake') list.push(this.cardOption(card, zone, { transformed: false, asKind: 'cake' }));
          }
        });
      });
      // 优先展示真实牌，转化牌靠后
      list.sort((a, b) => (a.transformed === b.transformed ? 0 : a.transformed ? 1 : -1));
      return list;
    }

    aiChooseResponseOption(player, required, options, ctx) {
      if (!options || !options.length) return null;
      if (required === 'cake') {
        // 调用方一般会自行计算
        return options[0].ref;
      }
      if (required === 'guard') {
        const real = options.find((o) => !o.transformed);
        return (real || options[0]).ref;
      }
      if (required === 'eat') {
        const real = options.find((o) => !o.transformed);
        return (real || options[0]).ref;
      }
      return options[0].ref;
    }

    async maybeDanhengTransformDraw(p) {
      if (!p.alive || p.heroId !== 'danheng') return;
      if (p.transformDrawTurn === this.turnSerial) return;
      p.transformDrawTurn = this.turnSerial;
      this.log(`${p.name} 的【洞天幻化】：本回合首张转化牌结算后摸 1 张牌。`, 'good');
      this.drawCards(p, 1, 'skill');
    }

    /* ---------- specific card effects ---------- */

    fireflyBonus(source) {
      return (source.heroId === 'firefly' || source.allySkill === 'snackHunter') ? 1 : 0;
    }

    async resolveEatCard(source, card, targetId) {
      const target = this.byId[targetId];
      if (!target || !target.alive) return;
      if ((target.heroId === 'aventurine' || target.allySkill === 'emptyHandGuard')
        && target.hand.length === 0) {
        this.log(`${target.name} 处于【破产保护】，无法成为【吃】类牌的目标。`, 'warn');
        return;
      }
      if (source.partnerId === target.id) this.breakPartner(source);
      const guarded = await this.tryGuard(target, source, DATA.CARDS[card.kind]);
      if (guarded) return;
      if (card.kind === 'selective_eat' && target.hand.length > 0) {
        const autoId = (target.hand.length >= 2 && target.hp > 1) ? 'discard' : 'damage';
        const choice = await this.promptChoice(source, {
          title: '挑•吃',
          message: `是否不造成伤害，改为令 ${target.name} 随机弃置至多 2 张手牌？`
        }, [
          { id: 'damage', label: '吃掉 1 点小点心', desc: '造成伤害', tone: 'red' },
          { id: 'discard', label: '弃置其至多 2 张手牌', desc: '不造成伤害', tone: 'blue' }
        ], autoId);
        if (choice === 'discard') {
          const amount = Math.min(2, target.hand.length);
          const removed = [];
          for (let i = 0; i < amount; i++) {
            const idx = Math.floor(this.rng() * target.hand.length);
            const c = target.hand.splice(idx, 1)[0];
            this.discard.push(c);
            removed.push(DATA.CARDS[c.kind].name);
          }
          this.log(`${source.name} 的【挑•吃】：${target.name} 随机弃置了 ${removed.length} 张手牌（${removed.join('、')}）。`, 'info');
          this.bump();
          return;
        }
      }
      let base = 1;
      if (card.kind === 'hearty_eat' && target.hand.length === 0) base += 1;
      if (this.fireflyBonus(source)) base += 1;
      if (await this.tryGuijiDefense(target, source, card, base, { kind: 'eat' })) return;
      const lost = await this.loseHp(target, base, {
        source: source, kind: 'eat', eatType: true, cardKind: card.kind
      });
      if (this.over || !source.alive) return;
      if (card.kind === 'multi_eat' && lost > 0) {
        await this.maybeMultiEatExtra(source, target, card);
      }
    }

    async maybeMultiEatExtra(source, firstTarget, card) {
      const extraTargets = this.players.filter((t) =>
        t.alive && t.id !== source.id && t.id !== firstTarget.id
        && !((t.heroId === 'aventurine' || t.allySkill === 'emptyHandGuard') && t.hand.length === 0)
      );
      if (!extraTargets.length) return;
      if (source.hand.length === 0) return;
      const autoId = (source.hand.length >= 2 || this.rng() < 0.5) ? 'yes' : 'no';
      const choice = await this.promptChoice(source, {
        title: '多•吃',
        message: `是否弃置 1 张手牌，额外吃掉另一个角色 1 点小点心？`,
        options: [
          { id: 'yes', label: '追加攻击', desc: '弃置 1 张手牌，选择另一名角色', tone: 'red' },
          { id: 'no', label: '不追加', desc: '保留手牌', tone: 'grey' }
        ]
      }, [
        { id: 'yes', label: '追加攻击', desc: '弃置 1 张手牌，选择另一名角色', tone: 'red' },
        { id: 'no', label: '不追加', desc: '保留手牌', tone: 'grey' }
      ], autoId);
      if (choice !== 'yes') return;
      const handOptions = source.hand.map((c) => this.cardOption(c, 'hand', { reason: 'multi' }));
      if (!handOptions.length) return;
      const autoRefs = this.aiPickLowValue(source, handOptions, 1);
      const picked = await this.promptCards(source, {
        title: '多•吃',
        message: '选择 1 张手牌弃置，以追加攻击。',
        cancellable: false,
        confirmLabel: '弃置'
      }, handOptions, 1, autoRefs);
      if (!picked || !picked.length) return;
      this.consumeCard(source, picked[0].card, 'hand');
      this.log(`${source.name} 弃置了 1 张手牌发动【多•吃】的追加攻击。`, 'info');
      const candidateIds = extraTargets.map((t) => t.id);
      const autoTarget = this.aiChooseTarget(source, card.kind, { excludeIds: [firstTarget.id] });
      const tid = await this.promptTarget(source, {
        title: '多•吃',
        message: '请选择追加攻击的目标。',
        cancellable: false
      }, candidateIds, autoTarget || candidateIds[0]);
      if (!tid) return;
      const target = this.byId[tid];
      if (!target || !target.alive) return;
      if (source.partnerId === target.id) this.breakPartner(source);
      const guarded = await this.tryGuard(target, source, { name: '多•吃', id: 'multi_eat' });
      if (guarded) return;
      let base = 1 + this.fireflyBonus(source);
      if (await this.tryGuijiDefense(target, source, card, base, { kind: 'multi_eat' })) return;
      await this.loseHp(target, base, { source: source, kind: 'eat', eatType: true, cardKind: 'multi_eat' });
    }

    async resolveFoodieDuel(source, card, targetId) {
      const target = this.byId[targetId];
      if (!target || !target.alive) return;
      if (source.partnerId === target.id) this.breakPartner(source);
      const ce = await this.tryCuteEscape(target, source, DATA.CARDS[card.kind]);
      if (ce) return;
      let current = target;
      let other = source;
      let loopGuard = 0;
      while (!this.over && current.alive && other.alive && loopGuard++ < 30) {
        const options = this.responseOptionsFor(current, 'eat');
        let option = null;
        if (options.length) {
          const auto = this.aiChooseResponseOption(current, 'eat', options);
          option = await this.promptResponse(current, {
            title: '吃货对决',
            message: `你与 ${other.name} 正在【吃货对决】，请打出【吃】应战；也可放弃响应。`,
            kind: 'eat',
            passLabel: '放弃'
          }, options, auto);
        }
        if (!option) {
          this.log(`${current.name} 没有打出【吃】，失去 1 点小点心。`, 'bad');
          if (current.id === target.id
            && await this.tryGuijiDefense(current, other, DATA.CARDS[card.kind], 1, { kind: 'duel' })) {
            break;
          }
          await this.loseHp(current, 1, { source: other, kind: 'duel', eatType: false });
          break;
        }
        this.consumeResponseOption(current, option);
        this.log(`${current.name} 打出【${option.meta.name}】应战。`, 'info');
        if (option.transformed) await this.maybeDanhengTransformDraw(current);
        const tmp = current; current = other; other = tmp;
      }
    }

    async resolveGrab(source, card, targetId) {
      const target = this.byId[targetId];
      if (!target || !target.alive) return;
      if (source.partnerId === target.id) this.breakPartner(source);
      const ce = await this.tryCuteEscape(target, source, DATA.CARDS[card.kind]);
      if (ce) return;
      if (!target.hand.length) {
        this.log(`${target.name} 没有手牌可拿。`, 'info');
        return;
      }
      const idx = Math.floor(this.rng() * target.hand.length);
      const stolen = target.hand.splice(idx, 1)[0];
      source.hand.push(stolen);
      this.log(`${source.name} 获得 ${target.name} 的 1 张手牌。`, 'info');
      this.bump();
    }

    async resolveAoe(source, card) {
      const others = this.players.filter((p) => p.alive && p.id !== source.id);
      // 爻光的【我爻验牌】（离线简化：群体事件中保护 1 名角色）
      let yaoguangProtected = null;
      const yaoguang = others.find((p) => p.heroId === 'yaoguang');
      if (yaoguang && others.length > 1) {
        const candidates = others.slice();
        let protect = yaoguang;
        if (yaoguang.partnerId) {
          const partner = this.byId[yaoguang.partnerId];
          if (partner && partner.alive) protect = partner;
        }
        if (protect.hp <= 2 || this.rng() < 0.5) {
          yaoguangProtected = protect.id;
          this.emit('skillApplied', {
            sourceId: yaoguang.id, sourceName: yaoguang.name, targetIds: [protect.id],
            skillName: '我爻验牌', key: 'yaoguang_protect'
          });
          this.log(`${yaoguang.name} 发动【我爻验牌】，让 ${protect.name} 免受【${DATA.CARDS[card.kind].name}】影响。`, 'warn');
        }
      }
      // 群体事件按行动顺序从使用者下一位开始依次结算（与桌游规则一致）。
      const targets = [];
      const n = this.players.length;
      for (let k = 1; k <= n; k++) {
        const p = this.players[(source.index + k) % n];
        if (p.alive && p.id !== source.id) targets.push(p);
      }
      for (const t of targets) {
        if (this.over) break;
        if (!t.alive) continue;
        if (t.id === yaoguangProtected) continue;
        const ce = await this.tryCuteEscape(t, source, DATA.CARDS[card.kind]);
        if (ce) continue;
        if (card.kind === 'cookie_shower') {
          const options = this.responseOptionsFor(t, 'eat');
          let option = null;
          if (options.length) {
            const auto = this.aiChooseResponseOption(t, 'eat', options);
            option = await this.promptResponse(t, {
              title: '饼从天降',
              message: `${source.name} 使用了【饼从天降】，是否打出【吃】抵消？`,
              kind: 'eat',
              passLabel: '不出'
            }, options, auto);
          }
          if (option) {
            this.consumeResponseOption(t, option);
            this.log(`${t.name} 打出【${option.meta.name}】抵消了【饼从天降】。`, 'good');
            if (option.transformed) await this.maybeDanhengTransformDraw(t);
          } else {
            if (!(await this.tryGuijiDefense(t, source, DATA.CARDS[card.kind], 1, { kind: 'aoe' }))) {
              await this.loseHp(t, 1, { source: source, kind: 'event', eatType: false });
            }
          }
        } else {
          const guarded = await this.tryGuard(t, source, { name: '暴风吸入', id: 'devour_storm' });
          if (!guarded) {
            if (!(await this.tryGuijiDefense(t, source, DATA.CARDS[card.kind], 1, { kind: 'aoe' }))) {
              await this.loseHp(t, 1, { source: source, kind: 'event', eatType: false });
            }
          }
        }
      }
    }

    async handleDying(target) {
      if (this.over || !target.alive || target.hp > 0) return;
      target.dying = true;
      this.log(`${target.name} 的小点心降至 0，进入濒死状态！`, 'warn');
      this.bump();
      await this.sleep(PACE.dying);
      const order = [target].concat(
        this.players.filter((p) => p.alive && p.id !== target.id)
          .sort((a, b) => this.seatDistance(target, a) - this.seatDistance(target, b))
      );
      for (const p of order) {
        if (this.over || target.hp > 0 || !target.alive) break;
        if (!p.alive) continue;
        const options = this.responseOptionsFor(p, 'cake');
        if (!options.length) continue;
        let autoRef = null;
        if (p.id === target.id) {
          autoRef = options[0].ref;
        } else {
          autoRef = this.aiSaveChoice(p, target, options);
        }
        const pick = await this.promptResponse(p, {
          title: target.id === p.id ? '你濒死了' : '是否支援？',
          message: target.id === p.id
            ? '你还有【糕】吗？是否自救？'
            : `${target.name} 没有小点心了，是否打出【糕】支援？`,
          kind: 'cake',
          passLabel: p.id === target.id ? '放弃' : '不救'
        }, options, autoRef);
        if (pick) {
          this.consumeResponseOption(p, pick);
          target.hp = Math.min(target.maxHp, target.hp + 1);
          this.log(`${p.name} 打出【糕】，为 ${target.name} 补充了 1 点小点心。`, 'good');
          this.bump();
          await this.sleep(PACE.rescue);
        }
      }
      if (this.over) return;
      if (target.hp <= 0) {
        target.dying = false;
        this.eliminate(target);
      } else {
        target.dying = false;
        this.log(`${target.name} 被救了回来。`, 'good');
        this.bump();
      }
    }

    seatDistance(from, to) {
      const n = this.players.length;
      return (to.index - from.index + n) % n;
    }

    aiSaveChoice(p, target, options) {
      if (!options || !options.length) return null;
      if (p.id === target.id) return options[0].ref;
      if (p.partnerId === target.id) return options[0].ref;
      const cakeCount = p.hand.filter((c) => c.kind === 'cake').length;
      if (p.hp <= 1) return null;
      let chance = cakeCount > 1 ? 0.35 : 0.16;
      if (target.isHuman) chance += 0.12;
      if (p.hp >= 3) chance += 0.05;
      if (this.rng() < chance) return options[0].ref;
      return null;
    }

    eliminate(target) {
      if (!target.alive) return;
      const aliveBefore = this.alivePlayers().length;
      target.alive = false;
      target.hp = 0;
      target.dying = false;
      if (target.isHuman) {
        this.humanRank = aliveBefore;
        this.humanCanAct = false;
      }
      if (this.roundAnchorId === target.id) {
        let next = null;
        for (let k = 1; k <= this.players.length; k++) {
          const cand = this.players[(target.index + k) % this.players.length];
          if (cand.alive) { next = cand; break; }
        }
        this.roundAnchorId = next ? next.id : null;
      }
      this.log(`${target.name} 离场，获得第 ${aliveBefore} 名。`, 'warn');
      // 弃置所有牌
      const hand = target.hand.slice();
      const box = target.box.slice();
      target.hand = [];
      target.box = [];
      hand.forEach((c) => this.discard.push(c));
      // 解除搭伙
      if (target.partnerId) this.breakPartner(target);
      // 其他硬性清理
      target.compulsion = null;
      if (target.heroId === 'sunday' && this.globals.rule && this.globals.rule.sourceId === target.id) {
        this.globals.rule = null;
        this.log('随着星期日离场，【开始吟唱】的效果结束。', 'info');
      }
      this.bump();

      if (target.isHuman) {
        this.log('你已离场，进入观战。', 'info');
      }
      const alive = this.alivePlayers();
      if (alive.length === 1) {
        this.finishGame({
          type: alive[0].isHuman ? 'win' : 'over',
          winnerId: alive[0].id,
          reason: alive[0].name + ' 成为了最后的赢家'
        });
        return;
      }
      if (alive.length === 2) {
        this.breakAllPartners();
        this.log('最终对决开始：所有搭伙关系解除。', 'warn');
        if (this.human && this.human.alive) this.log('搭伙技已变为【决战兵器】。', 'warn');
        this.revealSparkleAtFinalDuel();
      }
      if (this.globals.sparkleDollHolderId === target.id) {
        this.globals.sparkleDollHolderId = null;
        this.transferSparkleDoll(target, '持有者离场');
      }
      if (target.isHuman) {
        // 如果人类是在自己的回合中离场，等当前出牌结算完再放行回合，避免与 AI 回合并发。
        this.maybeReleaseDeadHumanTurn();
      }
    }

    maybeReleaseDeadHumanTurn() {
      if (!this.human || this.human.alive || !this.humanTurnResolver) return;
      if (this.busy) return;
      const resolve = this.humanTurnResolver;
      this.humanTurnResolver = null;
      this.humanCanAct = false;
      resolve();
    }

    finishGame(info) {
      if (this.over) return;
      this.over = true;
      this.humanCanAct = false;
      const human = this.human;
      const winner = info.winnerId ? this.byId[info.winnerId] : null;
      const humanWon = info.type === 'win' || (winner && winner.id === human.id);
      this.result = {
        type: info.type || 'over',
        humanWon: !!humanWon,
        winnerId: info.winnerId || null,
        winnerName: winner ? winner.name : null,
        humanRank: humanWon ? 1 : (info.humanRank || this.humanRank || (this.alivePlayers().length + 1)),
        reason: info.reason || '',
        rounds: this.round,
        turns: this.turnCount,
        stats: {
          damageDealt: human.stats.damageDealt,
          cardsPlayed: human.stats.cardsPlayed,
          turns: human.stats.turns
        }
      };
      if (humanWon) this.log('你成为了最后的赢家！', 'good');
      else this.log(info.reason || '对局结束。', 'warn');
      if (this.humanTurnResolver) {
        const resolve = this.humanTurnResolver;
        this.humanTurnResolver = null;
        resolve();
      }
      this.emit('over', this.result);
      this.bump();
    }

    /* ---------- partner system ---------- */

    breakPartner(p) {
      if (!p || !p.partnerId) return;
      const other = this.byId[p.partnerId];
      p.partnerId = null;
      p.allySkill = null;
      if (other && other.partnerId === p.id) {
        other.partnerId = null;
        other.allySkill = null;
      }
      this.log(`${p.name} 与 ${other ? other.name : '对方'} 的搭伙关系解除。`, 'info');
      this.bump();
    }

    breakAllPartners() {
      this.players.forEach((p) => {
        if (p.partnerId) this.breakPartner(p);
      });
      this.human.allySkill = null;
    }

    setPartner(a, b) {
      if (!a || !b || a.id === b.id) return;
      if (a.partnerId) this.breakPartner(a);
      if (b.partnerId) this.breakPartner(b);
      a.partnerId = b.id;
      b.partnerId = a.id;
      // 搭伙双方都获得对方的搭伙技。开拓者没有可提供的搭伙技，因此与玩家搭伙的 AI 不会额外获得技能。
      a.allySkill = b.hero && b.hero.ally ? b.hero.ally.id : null;
      b.allySkill = a.hero && a.hero.ally ? a.hero.ally.id : null;
      this.log(`${a.name} 与 ${b.name} 结成搭伙。`, 'good');
      if (a.allySkill && b.hero && b.hero.ally) {
        this.log(`${a.isHuman ? '你' : a.name}获得搭伙技：${b.hero.ally.name}`, 'good');
      }
      if (b.allySkill && a.hero && a.hero.ally) {
        this.log(`${b.isHuman ? '你' : b.name}获得搭伙技：${a.hero.ally.name}`, 'good');
      }
      this.bump();
    }

    inviteAcceptChance(target, other) {
      let chance = target.hero && typeof target.hero.friendliness === 'number' ? target.hero.friendliness : 0.5;
      if (target.partnerId) chance -= 0.2;
      if (target.hp <= 2) chance += 0.08;
      if (other && other.hp <= 1) chance -= 0.08;
      if (other && other.partnerId && other.partnerId !== target.id) chance -= 0.06;
      return clamp(chance, 0.08, 0.9);
    }

    /* ---------- AI helpers ---------- */

    aiPickLowValue(p, options, count) {
      return options.slice()
        .sort((a, b) => cardValue(a.kind) - cardValue(b.kind) || (a.zone === 'box' ? 0 : 1) - (b.zone === 'box' ? 0 : 1))
        .slice(0, count)
        .map((o) => o.ref);
    }

    aiChooseTarget(player, kind, opts) {
      opts = opts || {};
      const exclude = new Set(opts.excludeIds || []);
      const meta = DATA.CARDS[kind];
      const legal = this.legalTargetsFor(player, kind).filter((id) => !exclude.has(id));
      if (!legal.length) return null;
      const candidates = legal.map((id) => this.byId[id]).filter(Boolean);
      let best = null;
      let bestScore = -Infinity;
      candidates.forEach((t) => {
        let score = (t.maxHp - t.hp) * 4;
        if (t.hp <= 1) score += 12;
        if (t.id === player.partnerId) score -= 80;
        if (t.isHuman) score -= 1;
        if (kind === 'grab') score += t.hand.length * 3;
        else score -= t.hand.length * 0.4;
        if (EAT_TYPES.has(kind)) {
          if (player.heroId === 'danheng' || player.allySkill === 'dragonPeck') {
            if (t.hp >= player.hp) score += 3;
          }
        }
        if (t.partnerId && t.partnerId !== player.id) score += 0.5;
        score += this.rng() * 2;
        if (score > bestScore) { bestScore = score; best = t.id; }
      });
      return best;
    }

    aiPlayable(p, card, zone, asKind) {
      const meta = DATA.CARDS[asKind || card.kind];
      if (!meta) return false;
      if (meta.response && !asKind) return false;
      const effectiveKind = asKind || card.kind;
      if (EAT_TYPES.has(effectiveKind) && !p.flags.unlimitedEat && p.flags.eatUsed >= p.flags.eatLimit) return false;
      if (effectiveKind === 'feast' && p.flags.unlimitedEat) return false;
      if (effectiveKind === 'surprise_box' && this.deck.length === 0 && this.discard.length === 0) return false;
      if (this.ruleApplies(meta) && !this.isRuleExempt(p)) {
        const hasSpare = p.hand.some((c) => (zone === 'hand' ? c.uid !== card.uid : true));
        if (!hasSpare) return false;
      }
      if (meta.target === 'other' || meta.target === 'selfOrOther') {
        if (!this.legalTargetsFor(p, effectiveKind).length) return false;
      }
      return true;
    }

    aiCountCards(p, filter, includeBox) {
      let n = 0;
      p.hand.forEach((c) => { if (filter(c)) n++; });
      if (includeBox) p.box.forEach((c) => { if (filter(c)) n++; });
      return n;
    }

    aiPlayPhase(p) {
      const self = this;
      return (async function () {
        if (!p.alive) return;
        // 让玩家看清“轮到谁”以及额外技能/出牌的结果。
        await self.sleep(PACE.playStart);
        await self.aiUseActiveSkills(p);
        if (self.over || !p.alive) return;
        await self.sleep(PACE.aiAfterSkills);
        let loop = 0;
        while (!self.over && p.alive && loop++ < 30) {
          const action = self.aiChoosePlayAction(p);
          if (!action) break;
          await self.sleep(PACE.aiThink);
          await self.aiExecuteAction(p, action);
          await self.sleep(PACE.aiAfterAction);
        }
        if (!self.over && p.alive) {
          await self.sleep(PACE.aiEndStep);
          await self.aiMaybeAventurine(p);
        }
        if (!self.over && p.alive) {
          await self.sleep(PACE.aiAfterAction);
          await self.aiConsiderInvite(p);
        }
      })();
    }

    async aiUseActiveSkills(p) {
      // 刃
      if (p.heroId === 'blade' && !p.flags.bladeActiveUsed && p.hp > 1) {
        const hasEat = p.hand.some((c) => EAT_TYPES.has(c.kind));
        if (hasEat) {
          p.flags.bladeActiveUsed = true;
          p.flags.eatLimit++;
          this.log(`${p.name} 发动【现吃现做刃师傅】：失去 1 点小点心，本阶段可多用 1 张【吃】类牌。`, 'warn');
          await this.loseHp(p, 1, { source: p, kind: 'skill', eatType: false });
          if (this.over || !p.alive) return;
        }
      }
      // 流萤
      if (p.heroId === 'firefly' && !p.flags.fireflyActiveUsed && p.hp < p.maxHp && p.hand.length >= 2) {
        const partner = p.partnerId ? this.byId[p.partnerId] : null;
        if (partner && partner.alive) {
          const options = p.hand.map((c) => this.cardOption(c, 'hand'));
          const picked = this.aiPickLowValue(p, options, 2);
          const cards = picked.map((ref) => this.findCardByRef(p, ref)).filter(Boolean);
          if (cards.length === 2) {
            p.flags.fireflyActiveUsed = true;
            cards.forEach((f) => {
              this.removeCard(p, f.card, 'hand', 'consume');
              partner.hand.push(f.card);
            });
            this.emit('skillApplied', {
              sourceId: p.id, sourceName: p.name, targetIds: [partner.id],
              skillName: '好伙伴，一起萤', key: 'firefly_gift'
            });
            this.log(`${p.name} 发动【好伙伴，一起萤】：交给 ${partner.name} 2 张手牌，自己回复 1 点小点心。`, 'good');
            await this.heal(p, 1, p);
            if (this.over) return;
          }
        }
      }
      // 卡芙卡
      if (p.heroId === 'kafka' && !p.flags.kafkaActiveUsed && p.hand.length >= 2) {
        const redCards = p.hand.filter((c) => DATA.CARDS[c.kind].color === 'red');
        if (redCards.length) {
          const others = this.players.filter((q) => q.alive && q.id !== p.id);
          if (others.length >= 2) {
            const lowRed = redCards.slice().sort((a, b) => cardValue(a.kind) - cardValue(b.kind))[0];
            const compelTarget = this.aiChooseKafkaTarget(p, others, null);
            const attackChoices = others.filter((q) => q.id !== compelTarget.id);
            if (attackChoices.length) {
              let attackTarget = attackChoices
                .slice()
                .sort((a, b) => {
                  const sa = (a.maxHp - a.hp) * 4 + (a.hand.length * 0.3) + (a.id === p.partnerId ? -80 : 0);
                  const sb = (b.maxHp - b.hp) * 4 + (b.hand.length * 0.3) + (b.id === p.partnerId ? -80 : 0);
                  return sb - sa;
                })[0];
              p.flags.kafkaActiveUsed = true;
              this.removeCard(p, lowRed, 'hand', 'consume');
              compelTarget.hand.push(lowRed);
              compelTarget.compulsion = { by: p.id, attackTargetId: attackTarget.id };
              this.log(`${p.name} 发动【听我说】：把【${DATA.CARDS[lowRed.kind].name}】交给 ${compelTarget.name}，其下个出牌阶段将跳过并对 ${attackTarget.name} 使用【吃】。`, 'warn');
              this.bump();
            }
          }
        }
      }
      // 银狼
      if (p.heroId === 'silverwolf' && !p.flags.silverActiveUsed) {
        const metaEvent = DATA.CARDS.surprise_box;
        const needCost = !!this.ruleApplies(metaEvent) && !this.isRuleExempt(p);
        const need = 2 + (needCost ? 1 : 0);
        if (p.hand.length >= need) {
          p.flags.silverActiveUsed = true;
          const sorted = p.hand.slice().sort((a, b) => cardValue(a.kind) - cardValue(b.kind));
          const toConvert = sorted.slice(0, 2);
          toConvert.forEach((c) => this.removeCard(p, c, 'hand', 'discard'));
          this.log(`${p.name} 发动【合成大彩蛋】：将 2 张手牌当作【惊喜盲盒】使用。`, 'warn');
          if (needCost) {
            const remaining = p.hand.slice().sort((a, b) => cardValue(a.kind) - cardValue(b.kind));
            if (remaining.length) {
              this.consumeCard(p, remaining[0], 'hand');
              this.log(`${p.name} 受【开始吟唱】影响，额外弃置了 1 张手牌。`, 'info');
            } else {
              this.log('没有可支付的手牌，事件卡未能生效。', 'warn');
              this.bump();
              return;
            }
          }
          const virtual = this.makeCard('surprise_box');
          p.hand.push(virtual);
          await this.useActiveCard(p, virtual, 'hand', null, {});
          if (this.over) return;
        }
      }
    }

    aiChooseKafkaTarget(p, others, excludeId) {
      let list = others.filter((q) => q.id !== excludeId);
      if (!list.length) return null;
      list = list.slice().sort((a, b) => {
        const sa = (a.maxHp - a.hp) * 2 + a.hand.length * 0.5 + a.hp * 0.8 + (a.id === p.partnerId ? -80 : 0) + (a.isHuman ? 0.5 : 0);
        const sb = (b.maxHp - b.hp) * 2 + b.hand.length * 0.5 + b.hp * 0.8 + (b.id === p.partnerId ? -80 : 0) + (b.isHuman ? 0.5 : 0);
        return sb - sa;
      });
      return list[0];
    }

    aiChoosePlayAction(p) {
      const actions = [];
      const handAndBox = [];
      p.hand.forEach((c) => handAndBox.push({ card: c, zone: 'hand' }));
      p.box.forEach((c) => handAndBox.push({ card: c, zone: 'box' }));
      const eatCount = handAndBox.filter((x) => EAT_TYPES.has(x.card.kind)).length;
      const cakeCount = p.hand.filter((c) => c.kind === 'cake').length;
      const partner = p.partnerId ? this.byId[p.partnerId] : null;
      const nonPartnerOpponents = this.players.filter((q) => q.alive && q.id !== p.id && q.id !== p.partnerId);

      // 吃糕
      if (p.hp < p.maxHp) {
        handAndBox.filter((x) => x.card.kind === 'cake').forEach((x) => {
          if (p.hp <= 2 || cakeCount >= 2) {
            actions.push({ card: x.card, zone: x.zone, kind: 'cake', targetId: p.id, score: 110 - p.hp * 8 });
          }
        });
      }
      // 惊喜盲盒
      handAndBox.filter((x) => x.card.kind === 'surprise_box').forEach((x) => {
        if (this.aiPlayable(p, x.card, x.zone, null)) {
          actions.push({ card: x.card, zone: x.zone, kind: 'surprise_box', targetId: null, score: 95 });
        }
      });
      // 敞开肚皮
      if (!p.flags.unlimitedEat && eatCount >= 2) {
        handAndBox.filter((x) => x.card.kind === 'feast').forEach((x) => {
          if (this.aiPlayable(p, x.card, x.zone, null)) {
            actions.push({ card: x.card, zone: x.zone, kind: 'feast', targetId: null, score: 82 });
          }
        });
      }
      // 拿来吧你
      handAndBox.filter((x) => x.card.kind === 'grab').forEach((x) => {
        if (this.aiPlayable(p, x.card, x.zone, null)) {
          const targets = p && this.legalTargetsFor(p, 'grab').filter((id) => this.byId[id].hand.length > 0);
          if (targets.length) {
            const targetId = this.aiChooseTarget(p, 'grab');
            if (targetId && this.byId[targetId].hand.length > 0) {
              actions.push({ card: x.card, zone: x.zone, kind: 'grab', targetId, score: 68 });
            }
          }
        }
      });
      // 群体事件
      ['cookie_shower', 'devour_storm'].forEach((kind) => {
        handAndBox.filter((x) => x.card.kind === kind).forEach((x) => {
          if (!this.aiPlayable(p, x.card, x.zone, null)) return;
          const opponents = this.players.filter((q) => q.alive && q.id !== p.id);
          if (opponents.length >= 2 && (!partner || partner.hp > 2)) {
            actions.push({ card: x.card, zone: x.zone, kind, targetId: null, score: 62 + (opponents.length - 2) * 2 });
          }
        });
      });
      // 吃货对决
      handAndBox.filter((x) => x.card.kind === 'foodie_duel').forEach((x) => {
        if (!this.aiPlayable(p, x.card, x.zone, null)) return;
        const targetId = this.aiChooseTarget(p, 'foodie_duel');
        if (targetId) {
          const t = this.byId[targetId];
          actions.push({
            card: x.card, zone: x.zone, kind: 'foodie_duel', targetId,
            score: (t.hand.length <= 1 || t.hp <= 2) ? 66 : 48
          });
        }
      });
      // 吃类牌
      handAndBox.filter((x) => EAT_TYPES.has(x.card.kind)).forEach((x) => {
        if (!this.aiPlayable(p, x.card, x.zone, null)) return;
        const targetId = this.aiChooseTarget(p, x.card.kind);
        if (!targetId) return;
        const t = this.byId[targetId];
        let score = 60;
        if (x.card.kind === 'hearty_eat' && t.hand.length === 0) score += 8;
        if (x.card.kind === 'selective_eat' && t.hand.length >= 2) score += 5;
        if (x.card.kind === 'multi_eat' && p.hand.length >= 1) score += 3;
        if (x.zone === 'box') score += 2;
        actions.push({ card: x.card, zone: x.zone, kind: x.card.kind, targetId, score });
      });
      // 丹恒：把手牌的【护】当【吃】使用（只在他没有其他吃类牌时）
      if (p.heroId === 'danheng') {
        const currentHasEat = handAndBox.some((x) => EAT_TYPES.has(x.card.kind));
        if (!currentHasEat) {
          handAndBox.filter((x) => x.card.kind === 'guard').forEach((x) => {
            const meta = DATA.CARDS.eat;
            if (!this.aiPlayable(p, x.card, x.zone, 'eat')) return;
            const targetId = this.aiChooseTarget(p, 'eat');
            if (targetId) {
              actions.push({ card: x.card, zone: x.zone, kind: 'guard', asKind: 'eat', targetId, score: 58 });
            }
          });
        }
      }
      if (!actions.length) return null;
      actions.sort((a, b) => b.score - a.score || cardValue(a.card.kind) - cardValue(b.card.kind));
      return actions[0];
    }

    async aiExecuteAction(p, action) {
      if (!p.alive || this.over) return;
      const meta = DATA.CARDS[action.kind];
      // 丹恒把【护】当【吃】：按【吃】支付吟唱代价
      const effectiveMeta = action.asKind ? DATA.CARDS[action.asKind] : meta;
      if (this.ruleApplies(effectiveMeta) && !this.isRuleExempt(p)) {
        const paid = await this.payRuleCost(p, action.card, action.zone);
        if (!paid) return;
      }
      await this.useActiveCard(p, action.card, action.zone, action.targetId, {
        asKind: action.asKind || null,
        transformed: action.asKind === 'eat'
      });
    }

    async aiMaybeAventurine(p) {
      if (p.heroId !== 'aventurine') return;
      if (p.betSkipNextTurn) {
        p.betSkipNextTurn = false;
        this.log(`${p.name} 本回合不能再次发动【所有，或一无所有】。`, 'info');
        return;
      }
      if (!p.hand.length) return;
      const total = p.hand.reduce((s, c) => s + cardValue(c.kind), 0);
      if (p.hand.length >= 2 || total <= 7) {
        const x = Math.min(p.hand.length, 5);
        const cards = p.hand.slice();
        p.hand = [];
        cards.forEach((c) => this.discard.push(c));
        p.betBonus = 2 * x;
        p.betSkipNextTurn = true;
        this.log(`${p.name} 发动【所有，或一无所有】：弃置全部手牌，下个摸牌阶段额外摸 ${p.betBonus} 张牌。`, 'warn');
        this.bump();
        await this.sleep(PACE.bet);
      }
    }

    async aiConsiderInvite(p) {
      if (this.over || !p.alive) return;
      if (this.alivePlayers().length <= 2) return;
      // AI 也可以在自己的回合主动解散当前搭伙，再寻找新的搭子。
      if (p.partnerId) {
        if (this.rng() < 0.08) this.breakPartner(p);
        else return;
      }
      if (this.rng() > 0.14) return;
      // 允许邀请已有搭子的人，成功后会解除对方原有关系（更换搭子）。
      const candidates = this.players.filter((q) => q.alive && q.id !== p.id);
      if (!candidates.length) return;
      // 优先邀请没有搭档的人类，其次随机角色
      let target = this.rng() < 0.32 ? candidates.find((q) => q.isHuman) : null;
      if (!target) target = candidates[Math.floor(this.rng() * candidates.length)];
      if (!target) return;
      if (target.isHuman && this.hooks.choose) {
        const currentPartner = target.partnerId ? this.byId[target.partnerId] : null;
        const changeNote = currentPartner
          ? `你已有搭伙对象（${currentPartner.name}），接受后会先解除当前搭伙并与 ${p.name} 重新搭伙。`
          : '';
        const id = await this.promptChoice(target, {
          title: '搭伙邀请',
          message: `${p.name} 想和你搭伙。${changeNote}接受后你将获得对方的搭伙技【${p.hero && p.hero.ally ? p.hero.ally.name : '未知'}】。`,
          options: [
            { id: 'accept', label: '接受', desc: currentPartner ? '更换搭子' : '结成搭伙', tone: 'good' },
            { id: 'decline', label: '婉拒', desc: '保持现状', tone: 'grey' }
          ]
        }, [
          { id: 'accept', label: '接受', desc: currentPartner ? '更换搭子' : '结成搭伙', tone: 'good' },
          { id: 'decline', label: '婉拒', desc: '保持现状', tone: 'grey' }
        ], 'accept');
        if (id === 'accept') this.setPartner(p, target);
        else this.log(`你婉拒了 ${p.name} 的搭伙邀请。`, 'info');
      } else if (target.isHuman) {
        // 自动模拟时人类接受
        this.setPartner(p, target);
      } else {
        const chance = this.inviteAcceptChance(target, p);
        if (this.rng() < chance) this.setPartner(p, target);
        else this.log(`${target.name} 婉拒了 ${p.name} 的搭伙邀请。`, 'info');
      }
    }

    /* ---------- forced actions ---------- */

    async executeCompulsion(p) {
      const comp = p.compulsion;
      p.compulsion = null;
      if (!comp) return;
      const src = this.byId[comp.by];
      const target = this.byId[comp.attackTargetId];
      if (!target || !target.alive) {
        const other = this.players.find((q) => q.alive && q.id !== p.id);
        if (!other) return;
        comp.attackTargetId = other.id;
      }
      const finalTarget = this.byId[comp.attackTargetId];
      if (!finalTarget || !finalTarget.alive) return;
      this.log(`${p.name} 因【听我说】跳过出牌阶段，并对 ${finalTarget.name} 使用 1 张【吃】。`, 'warn');
      this.bump();
      await this.sleep(PACE.compulsion);
      if (p.partnerId === finalTarget.id) this.breakPartner(p);
      const forcedResolution = {
        actorId: p.id,
        damagedOpponents: new Set(),
        finalDuelAtStart: this.finalDuelActive()
      };
      const outerResolution = this._resolution;
      this._resolution = forcedResolution;
      try {
        await this.resolveEatCard(p, { kind: 'eat' }, finalTarget.id);
      } finally {
        this._resolution = outerResolution;
      }
      this.maybeTrailblazerDuelSteal(p, forcedResolution);
    }
  }

  return { Game: Game, EAT_TYPES: EAT_TYPES };
});
