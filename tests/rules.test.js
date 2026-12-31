'use strict';
const DATA = require('../data.js');
const ENGINE = require('../engine.js');
const { Game } = ENGINE;

let passed = 0;
function assert(cond, msg) {
  if (!cond) throw new Error(msg);
  passed++;
}
function makeGame(heroIds) {
  return new Game({
    heroIds: heroIds || ['firefly', 'danheng', 'march7th', 'sunday', 'kafka'],
    boxKinds: [],
    rng: () => 0.5
  });
}
function clearHands(g) {
  g.players.forEach((p) => { p.hand = []; p.box = []; });
}
function responseHook(log, mode) {
  return async (req) => {
    log.push(req);
    if (req.type === 'response') {
      if (mode === 'pass') return { ref: null };
      if (mode === 'guard') {
        const guard = req.options.find((o) => o.kind === 'guard');
        return guard ? { ref: guard.ref } : { ref: null };
      }
      return { ref: req.options[0].ref };
    }
    if (req.type === 'target') return { targetId: req.autoTarget };
    if (req.type === 'choice') return { id: req.autoId };
    if (req.type === 'cards') return { refs: req.autoRefs || [] };
    return null;
  };
}

async function testCuteEscapeOnEvent(kind, prepare, check) {
  const g = makeGame();
  clearHands(g);
  const human = g.human;
  const source = g.players[1];
  const prompts = [];
  g.hooks.choose = responseHook(prompts, 'use');
  prepare(g, human, source);
  await g.resolveActiveEffect(source, g.makeCard(kind), kind === 'foodie_duel' || kind === 'grab' ? human.id : null, {});
  const cutePrompts = prompts.filter((p) => p.kind === 'cuteEscape');
  assert(cutePrompts.length >= 1, `${kind}: human should be asked to use 萌混过关`);
  assert(cutePrompts[0].message.indexOf(DATA.CARDS[kind].name) >= 0, `${kind}: prompt should name the event card`);
  assert(human.hand.concat(human.box).every((c) => c.kind !== 'cute_escape'), `${kind}: 萌混过关 should be consumed`);
  check(g, human, source);
}

async function testCuteEscapeAllEvents() {
  const eventKinds = ['foodie_duel', 'grab', 'cookie_shower', 'devour_storm', 'surprise_box', 'feast'];
  for (const kind of eventKinds) {
    await testCuteEscapeOnEvent(kind, (g, human) => {
      // 群体事件改成严格行动顺序后，这里只保留行动者与人类，避免人类把唯一的萌混过关用于保护前面的 AI。
      if (kind === 'cookie_shower' || kind === 'devour_storm') {
        g.players.slice(2).forEach((p) => { p.alive = false; });
      }
      human.hand.push(g.makeCard('cute_escape'));
      if (kind === 'grab') human.hand.push(g.makeCard('cake'));
    }, (g, human, source) => {
      if (kind === 'foodie_duel') assert(human.hp === 4, 'foodie_duel: hp must stay unchanged');
      if (kind === 'grab') assert(human.hand.length === 1 && human.hand[0].kind === 'cake', 'grab: hand must stay protected');
      if (kind === 'cookie_shower' || kind === 'devour_storm') assert(human.hp === 4, `${kind}: human hp must stay unchanged`);
      if (kind === 'surprise_box') assert(source.hand.length === 0, 'surprise_box: source must not draw after being countered');
      if (kind === 'feast') assert(!source.flags.unlimitedEat, 'feast: unlimited eat must be cancelled');
    });
  }
}

async function testCuteEscapeProtectOther() {
  const g = makeGame();
  clearHands(g);
  const human = g.human;
  const source = g.players[1];
  const subject = g.players[2];
  const prompts = [];
  human.hand.push(g.makeCard('cute_escape'));
  g.hooks.choose = responseHook(prompts, 'use');
  await g.resolveActiveEffect(source, g.makeCard('foodie_duel'), subject.id, {});
  assert(subject.hp === subject.maxHp, 'foodie_duel on other: target must be protected');
  assert(human.hand.length === 0, 'protect other: cute_escape consumed');
  const asks = prompts.filter((p) => p.kind === 'cuteEscape');
  assert(asks.length >= 1 && asks[0].message.indexOf(subject.name) >= 0, 'protect other: prompt should name the subject');
}

async function testCuteEscapeAiSelfProtection() {
  const g = makeGame();
  clearHands(g);
  const human = g.human;
  const source = g.players[1];
  const subject = g.players[2];
  subject.hand.push(g.makeCard('cute_escape'));
  const prompts = [];
  g.hooks.choose = responseHook(prompts, 'use');
  await g.resolveActiveEffect(source, g.makeCard('foodie_duel'), subject.id, {});
  assert(subject.hp === subject.maxHp, 'AI self protection: AI subject must be protected');
  assert(prompts.filter((p) => p.kind === 'cuteEscape').length === 0, 'AI self protection: human must not be prompted after subject counters');
}

async function testCuteEscapeSourceCannotSelfCounter() {
  const g = makeGame();
  clearHands(g);
  const human = g.human;
  human.hand.push(g.makeCard('cute_escape'));
  const prompts = [];
  g.hooks.choose = responseHook(prompts, 'use');
  await g.resolveActiveEffect(human, g.makeCard('surprise_box'), null, {});
  assert(prompts.filter((p) => p.kind === 'cuteEscape').length === 0, 'source cannot counter own event');
  assert(human.hand.length === 3, 'source should draw 2 cards after its own 惊喜盲盒');
}

async function testCuteEscapeFromBox() {
  const g = makeGame();
  clearHands(g);
  const human = g.human;
  human.box.push(g.makeCard('cute_escape'));
  const prompts = [];
  g.hooks.choose = responseHook(prompts, 'use');
  await g.resolveActiveEffect(g.players[1], g.makeCard('foodie_duel'), human.id, {});
  assert(human.box.length === 0, 'box cute_escape should be consumed');
  assert(human.hp === 4, 'box cute_escape should protect the human');
}

async function setupFinalDuel(opts) {
  const g = makeGame(opts.heroIds);
  clearHands(g);
  g.players.forEach((p, i) => {
    if (i > 1 && !(opts.extraAlive && opts.extraAlive.includes(p.id))) p.alive = false;
  });
  const human = g.human;
  const actor = g.players[1];
  human.hp = opts.humanHp || 4;
  actor.hp = 4;
  human.hand = (opts.humanHand || []).map((k) => g.makeCard(k));
  actor.hand = (opts.actorHand || []).map((k) => g.makeCard(k));
  return { g, human, actor };
}

async function testFinalDuelSteal() {
  const { g, human, actor } = await setupFinalDuel({ heroIds: ['march7th', 'firefly', 'danheng', 'sunday', 'kafka'], actorHand: ['eat', 'cake'] });
  const prompts = [];
  g.hooks.choose = responseHook(prompts, 'use');
  await g.useActiveCard(actor, actor.hand[0], 'hand', human.id, {});
  assert(human.hand.length === 1 && human.hand[0].kind === 'cake', '决战兵器: should steal one card from opponent hand');
  assert(actor.hand.length === 0, '决战兵器: opponent hand should lose the stolen card');
  assert(human.hp === 3, 'test setup: human should have lost 1 hp');
  assert(g.logs.some((l) => l.text.indexOf('决战兵器') >= 0), '决战兵器: should be logged');
}

async function testFinalDuelStealOnceForTwoDamage() {
  const { g, human, actor } = await setupFinalDuel({ actorHand: ['eat', 'cake'] });
  const prompts = [];
  g.hooks.choose = responseHook(prompts, 'use');
  await g.useActiveCard(actor, actor.hand[0], 'hand', human.id, {});
  assert(human.hp === 2, 'firefly test: eat should deal 2 damage');
  assert(human.hand.length === 1, '决战兵器: should steal exactly one card even for 2 damage');
}

async function testFinalDuelStealRequiresFinalDuel() {
  const { g, human, actor } = await setupFinalDuel({ heroIds: ['march7th', 'firefly', 'danheng', 'sunday', 'kafka'], actorHand: ['eat', 'cake'], extraAlive: ['p2'] });
  const prompts = [];
  g.hooks.choose = responseHook(prompts, 'use');
  await g.useActiveCard(actor, actor.hand[0], 'hand', human.id, {});
  assert(human.hand.length === 0, '决战兵器: must not trigger outside final duel');
  assert(actor.hand.length === 1, '决战兵器: opponent hand must remain outside final duel');
}

async function testFinalDuelStealWhenGuarded() {
  const { g, human, actor } = await setupFinalDuel({ heroIds: ['march7th', 'firefly', 'danheng', 'sunday', 'kafka'], actorHand: ['eat', 'cake'], humanHand: ['guard'] });
  const prompts = [];
  g.hooks.choose = responseHook(prompts, 'guard');
  await g.useActiveCard(actor, actor.hand[0], 'hand', human.id, {});
  assert(human.hp === 4, 'guard test: human should not lose hp');
  assert(human.hand.length === 0, 'guard test: guard was consumed');
  assert(actor.hand.length === 1, '决战兵器: must not trigger without hp loss');
}

async function testFinalDuelNoStealWhenHumanIsActor() {
  const { g, human, actor } = await setupFinalDuel({ heroIds: ['march7th', 'firefly', 'danheng', 'sunday', 'kafka'], actorHand: ['cake'], humanHand: ['eat'] });
  const prompts = [];
  g.hooks.choose = responseHook(prompts, 'use');
  await g.useActiveCard(human, human.hand[0], 'hand', actor.id, {});
  assert(actor.hp === 3, 'human attack test: opponent should lose 1 hp');
  assert(actor.hand.length === 1, '决战兵器: human must not steal when acting as the card source');
  assert(human.hand.length === 0, 'human attack test: human hand should not gain cards');
}

async function testCardAndSkillEvents() {
  const g = makeGame(['firefly', 'danheng', 'march7th', 'sunday', 'kafka']);
  clearHands(g);
  const human = g.human;
  const actor = g.players[1];
  const events = [];
  g.on('cardPlayed', (e) => events.push({ type: 'card', data: e }));
  g.on('skillApplied', (e) => events.push({ type: 'skill', data: e }));
  g.hooks.choose = responseHook([], 'pass');
  actor.hand.push(g.makeCard('eat'), g.makeCard('cake'), g.makeCard('guard'));
  human.hand = [];
  await g.useActiveCard(actor, actor.hand[0], 'hand', human.id, {});
  const activeCard = events.find((e) => e.type === 'card' && !e.data.response);
  assert(activeCard && activeCard.data.actorId === actor.id && activeCard.data.cardKind === 'eat', 'cardPlayed: active card event');
  assert(activeCard.data.targetId === human.id && activeCard.data.targetName === human.name, 'cardPlayed: active card target event');
  actor.partnerId = human.id;
  human.partnerId = actor.id;
  actor.hp = 3;
  actor.hand = [g.makeCard('cake'), g.makeCard('guard')];
  await g.aiUseActiveSkills(actor);
  const fireflyEvent = events.find((e) => e.type === 'skill' && e.data.skillName === '好伙伴，一起萤');
  assert(fireflyEvent && fireflyEvent.data.targetIds.includes(human.id), 'skillApplied: Firefly gift target event');
  const guard = g.makeCard('guard');
  human.hand = [guard];
  g.consumeResponseOption(human, { card: guard, zone: 'hand', asKind: 'guard', meta: DATA.CARDS.guard });
  const responseCard = events.find((e) => e.type === 'card' && e.data.response);
  assert(responseCard && responseCard.data.actorId === human.id && responseCard.data.cardKind === 'guard', 'cardPlayed: response card event');
  assert(human.hand.length === 0, 'cardPlayed: response card was consumed');
}

async function testFinalDuelStartsDuringDamagingCard() {
  const { g, human, actor } = await setupFinalDuel({ actorHand: ['cookie_shower', 'cake'], extraAlive: ['p2'] });
  const other = g.byId['p2'];
  other.hp = 1;
  other.hand = [];
  human.hand = [];
  g.hooks.choose = responseHook([], 'pass');
  await g.useActiveCard(actor, actor.hand[0], 'hand', null, {});
  assert(!other.alive, 'final duel transition: third player should be eliminated by AOE');
  assert(human.hp === 3, 'final duel transition: human should be damaged by the AOE');
  assert(human.hand.length === 1 && human.hand[0].kind === 'cake', '决战兵器: should trigger when final duel starts during the same damaging card');
  assert(actor.hand.length === 0, '决战兵器: transition steal should remove opponent hand card');
  assert(g.logs.some((l) => l.text.indexOf('决战兵器') >= 0), '决战兵器: transition should log the steal');
}

async function testFinalDuelForcedEatSteal() {
  const { g, human, actor } = await setupFinalDuel({ actorHand: ['cake'] });
  human.hand = [];
  actor.compulsion = { by: 'p3', attackTargetId: human.id };
  g.hooks.choose = responseHook([], 'pass');
  await g.executeCompulsion(actor);
  assert(human.hp === 2, '听我说 forced eat: firefly actor should deal 2 damage');
  assert(human.hand.length === 1 && human.hand[0].kind === 'cake', '决战兵器: forced eat should steal one card in final duel');
  assert(actor.hand.length === 0, '决战兵器: forced eat should remove the stolen hand card');
  assert(g.logs.some((l) => l.text.indexOf('决战兵器') >= 0), '决战兵器: forced eat should log the steal');
}

async function testFinalDuelStealEmptyHand() {
  const { g, human, actor } = await setupFinalDuel({ heroIds: ['march7th', 'firefly', 'danheng', 'sunday', 'kafka'], actorHand: ['eat'] });
  const prompts = [];
  g.hooks.choose = responseHook(prompts, 'use');
  await g.useActiveCard(actor, actor.hand[0], 'hand', human.id, {});
  assert(human.hand.length === 0, '决战兵器: no card when opponent has no hand');
  assert(g.logs.some((l) => l.text.indexOf('无法获得') >= 0), '决战兵器: should log an empty-hand notice');
}


async function testCakeActiveAndDying() {
  const g = makeGame();
  clearHands(g);
  g.humanCanAct = true;
  g.players.forEach((p) => { p.hp = p.maxHp; });
  g.players[1].hp = 3;
  const cake = g.makeCard('cake');
  g.human.hand = [cake];
  assert(g.legalTargetsFor(g.human, 'cake').length === 0, 'cake: full self has no active target even if others hurt');
  assert(!g.canPlayRef(g.refOf(cake, 'hand')), 'cake: no active target while full');
  g.human.hp = 3;
  assert(g.legalTargetsFor(g.human, 'cake').join(',') === g.human.id, 'cake: active target is self only');
  assert(g.canPlayRef(g.refOf(cake, 'hand')), 'cake: self-heal is playable');
  const otherTarget = await g.playHumanCard(g.refOf(cake, 'hand'), g.players[1].id);
  assert(!otherTarget.ok, 'cake: active use cannot target another character');
  const selfTarget = await g.playHumanCard(g.refOf(cake, 'hand'), null);
  assert(selfTarget.ok, 'cake: active use without explicit target heals self');
  assert(g.human.hp === 4, 'cake: self should recover 1 hp');
  assert(g.players[1].hp === 3, 'cake: another character must not be healed in play phase');

  // 濒死：有自救的玩家先自救；没有自救时其他玩家可以救援。
  const g2 = makeGame();
  clearHands(g2);
  g2.players.forEach((p) => { p.hp = p.maxHp; });
  const target = g2.players[1];
  target.hp = 0;
  target.hand = [g2.makeCard('cake')];
  g2.human.hand = [g2.makeCard('cake')];
  const prompts = [];
  g2.hooks.choose = responseHook(prompts, 'use');
  await g2.handleDying(target);
  assert(target.hp === 1, 'dying: target should self-rescue first');
  assert(target.hand.length === 0, 'dying: self-rescue cake should be consumed');
  assert(g2.human.hand.some((c) => c.kind === 'cake'), 'dying: self-rescue should stop further rescue prompts');
  assert(prompts.filter((p) => p.kind === 'cake').length === 0, 'dying: human must not be prompted after self-rescue');
  assert(g2.logs.some((l) => l.text.indexOf('进入濒死状态') >= 0), 'dying: should log dying state');

  const g3 = makeGame();
  clearHands(g3);
  g3.players.forEach((p) => { p.hp = p.maxHp; });
  const target3 = g3.players[1];
  target3.hp = 0;
  g3.human.hand = [g3.makeCard('cake')];
  const prompts3 = [];
  g3.hooks.choose = responseHook(prompts3, 'use');
  await g3.handleDying(target3);
  assert(target3.hp === 1, 'dying: other player should be able to rescue with cake');
  assert(g3.human.hand.length === 0, 'dying: rescue cake should be consumed');
  assert(prompts3.some((p) => p.kind === 'cake' && p.message.indexOf(target3.name) >= 0), 'dying: rescue prompt should name the dying target');
}

async function testCuteEscapeCounterChainSourceAI() {
  const g = makeGame();
  clearHands(g);
  g.players.forEach((p) => { p.hp = p.maxHp; });
  const human = g.human;
  const source = g.players[1];
  human.hand = [g.makeCard('cute_escape')];
  source.hand = [g.makeCard('cute_escape')];
  const prompts = [];
  g.hooks.choose = responseHook(prompts, 'use');
  await g.resolveActiveEffect(source, g.makeCard('foodie_duel'), human.id, {});
  const cutePrompts = prompts.filter((p) => p.kind === 'cuteEscape');
  assert(cutePrompts.length === 1, 'chain source AI: human should be asked once');
  assert(human.hand.length === 0 && source.hand.length === 0, 'chain source AI: both cute_escapes should be consumed');
  assert(human.hp === 3, 'chain source AI: source can counter the cute_escape and restore the duel');
  assert(g.logs.some((l) => l.text.indexOf('反制链') >= 0), 'chain source AI: final chain result should be logged');
}

async function testCuteEscapeCounterChainHumanSource() {
  const g = makeGame();
  clearHands(g);
  g.players.forEach((p) => { p.hp = p.maxHp; });
  const human = g.human;
  const opponent = g.players[1];
  human.hand = [g.makeCard('cute_escape'), g.makeCard('cute_escape')];
  opponent.hand = [g.makeCard('cute_escape'), g.makeCard('cute_escape')];
  g.rng = () => 0.01;
  const prompts = [];
  g.hooks.choose = responseHook(prompts, 'use');
  await g.resolveActiveEffect(human, g.makeCard('surprise_box'), null, {});
  const cutePrompts = prompts.filter((p) => p.kind === 'cuteEscape');
  assert(cutePrompts.length === 2, 'chain human source: human should get two restore chances');
  assert(human.hand.length === 2, 'chain human source: both cute_escapes consumed, then draw 2');
  assert(opponent.hand.length === 0, 'chain human source: opponent should consume both cute_escapes');
  assert(cutePrompts[0].context.chain === 1 && cutePrompts[1].context.chain === 3, 'chain human source: chain depths should be tracked');
  assert(g.logs.some((l) => l.text.indexOf('反制链') >= 0), 'chain human source: chain should be logged');
}

async function testDuelTargetActsFirst() {
  const g = makeGame();
  clearHands(g);
  g.players.forEach((p) => { p.hp = p.maxHp; });
  g.humanCanAct = true;
  const target = g.players[1];
  target.hand = [g.makeCard('eat')];
  const prompts = [];
  g.hooks.choose = responseHook(prompts, 'use');
  await g.resolveActiveEffect(g.human, g.makeCard('foodie_duel'), target.id, {});
  assert(g.human.hp === 3, 'duel: the target acts first; source who cannot answer loses 1 hp');
  assert(target.hp === 4, 'duel: target should survive after answering');
  assert(target.hand.length === 0, 'duel: target eat card should be consumed');
}

async function testAoeTargetOrderAndResponseTypes() {
  const g = makeGame();
  clearHands(g);
  g.players.forEach((p) => { p.hp = p.maxHp; });
  const source = g.players[1];
  const order = [];
  g.tryCuteEscape = async (subject) => { order.push(subject.index); return false; };
  await g.resolveAoe(source, g.makeCard('cookie_shower'));
  assert(order.join(',') === '2,3,4,5,0', 'aoe order: starts at the next seat after the source');
  // 群体事件所需响应牌必须正确：饼从天降要【吃】，暴风吸入要【护】。
  const g2 = makeGame();
  clearHands(g2);
  g2.players.forEach((p) => { p.hp = p.maxHp; });
  g2.players[1].hand = [g2.makeCard('guard')];
  g2.players[2].hand = [g2.makeCard('eat')];
  g2.hooks.choose = responseHook([], 'use');
  await g2.resolveActiveEffect(g2.human, g2.makeCard('cookie_shower'), null, {});
  assert(g2.players[1].hp === 3, 'cookie_shower: guard cannot answer a eat requirement');
  assert(g2.players[2].hp === g2.players[2].maxHp, 'cookie_shower: eat answers the requirement');
  const g3 = makeGame();
  clearHands(g3);
  g3.players.forEach((p) => { p.hp = p.maxHp; });
  g3.players[1].hand = [g3.makeCard('eat')];
  g3.players[2].hand = [g3.makeCard('guard')];
  g3.hooks.choose = responseHook([], 'use');
  await g3.resolveActiveEffect(g3.human, g3.makeCard('devour_storm'), null, {});
  assert(g3.players[1].hp === 3, 'devour_storm: eat cannot answer a guard requirement');
  assert(g3.players[2].hp === g3.players[2].maxHp, 'devour_storm: guard answers the requirement');
}

function testAiDoesNotWasteCakeOnPartnerOrNoEffectCards() {
  const g = makeGame();
  clearHands(g);
  const p = g.players[1];
  const partner = g.players[2];
  p.partnerId = partner.id;
  partner.partnerId = p.id;
  p.hp = 4;
  partner.hp = 1;
  p.hand = [g.makeCard('cake')];
  const action = g.aiChoosePlayAction(p);
  assert(!action || action.kind !== 'cake', 'AI cake: must not proactively heal partner outside dying');

  const g2 = makeGame();
  clearHands(g2);
  const q = g2.players[1];
  g2.deck = []; g2.discard = [];
  q.hand = [g2.makeCard('surprise_box')];
  assert(!g2.aiPlayable(q, q.hand[0], 'hand', null), 'AI surprise_box: must not play with empty deck and discard');
  q.hand = [g2.makeCard('feast')];
  q.flags.unlimitedEat = true;
  assert(!g2.aiPlayable(q, q.hand[0], 'hand', null), 'AI feast: must not play when already unlimited');
}

async function testSpectatorAfterHumanElimination() {
  const g = makeGame();
  clearHands(g);
  g.players.forEach((p) => { p.hp = p.maxHp; });
  g.human.hp = 1;
  g.eliminate(g.human);
  assert(!g.over, 'spectator: human elimination must not end the match');
  assert(g.human.alive === false, 'spectator: human should be marked eliminated');
  assert(g.humanRank === 6, 'spectator: human rank should be stored on elimination');
  assert(g.logs.some((l) => l.text.indexOf('进入观战') >= 0), 'spectator: log should announce spectating');
  const inviteDead = await g.inviteHuman(g.players[1].id);
  assert(!inviteDead.ok, 'spectator: eliminated human cannot invite');
  for (const p of [g.players[1], g.players[2], g.players[3], g.players[4]]) g.eliminate(p);
  assert(g.over, 'spectator: match should end when only one AI remains');
  assert(g.result.humanWon === false, 'spectator: human should not be the winner');
  assert(g.result.humanRank === 6, 'spectator: final result must keep the stored human rank');
  assert(g.result.winnerId === g.players[5].id, 'spectator: remaining AI should be the winner');
}

function testHumanOwnTurnEliminationRelease() {
  const g = makeGame();
  clearHands(g);
  g.players.forEach((p) => { p.hp = p.maxHp; });
  let released = false;
  g.humanCanAct = true;
  g.humanTurnResolver = () => { released = true; };
  g.busy = true;
  g.eliminate(g.human);
  assert(!released, 'spectator own turn: do not release human turn while an action is still resolving');
  g.busy = false;
  g.maybeReleaseDeadHumanTurn();
  assert(released, 'spectator own turn: release turn after resolving action completes');
}

async function testAllySkillsAndAnytimeSocial() {
  const g = makeGame();
  clearHands(g);
  g.players.forEach((p) => { p.hp = p.maxHp; });
  const firefly = g.players[1];
  const danheng = g.players[2];
  g.setPartner(firefly, danheng);
  assert(firefly.allySkill === 'dragonPeck', 'ally skill: firefly should get danheng ally skill');
  assert(danheng.allySkill === 'snackHunter', 'ally skill: danheng should get firefly ally skill');
  assert(g.fireflyBonus(danheng) === 1, 'ally skill: AI should use gained snackHunter');
  // AI firefly gained dragonPeck from danheng; use it to suppress a guard.
  const target = g.players[3];
  target.hand = [g.makeCard('guard')];
  firefly.hp = 4;
  target.hp = 4;
  const suppressed = await g.tryGuard(target, firefly, DATA.CARDS.eat);
  assert(suppressed === null, 'ally skill: AI dragonPeck should suppress guard');
  assert(target.hand.length === 1, 'ally skill: suppressed target should keep guard');
  g.breakPartner(firefly);
  assert(!firefly.allySkill && !danheng.allySkill && !firefly.partnerId, 'ally skill: breaking clears both sides');

  // Human + AI: human gets AI ally skill; AI has no ally skill to receive from the Trailblazer.
  g.setPartner(g.human, firefly);
  assert(g.human.allySkill === 'snackHunter', 'ally skill: human gains partner skill');
  assert(firefly.allySkill === null, 'ally skill: AI gains no human skill');
  g.breakPartner(g.human);

  // An AI with Sunday partner gets decree exemption.
  const sunday = g.players[4];
  g.setPartner(firefly, sunday);
  assert(g.isRuleExempt(firefly) === true, 'ally skill: AI should use decreeExemption');
  g.breakPartner(firefly);

  // A target with Aventurine ally skill should be immune to eat cards when empty-handed.
  g.players[3].allySkill = 'emptyHandGuard';
  g.players[3].hand = [];
  const legal = g.legalTargetsFor(g.human, 'eat');
  assert(!legal.includes(g.players[3].id), 'ally skill: emptyHandGuard should block eat targeting');
  g.players[3].allySkill = null;

  // Human can invite and release outside their turn.
  const g2 = makeGame();
  clearHands(g2);
  g2.players.forEach((p) => { p.hp = p.maxHp; });
  g2.started = true;
  g2.humanCanAct = false;
  g2.rng = () => 0.0001;
  const inv = await g2.inviteHuman(g2.players[1].id);
  assert(inv.ok && inv.accepted, 'anytime social: human can invite outside own turn');
  assert(g2.human.partnerId === g2.players[1].id, 'anytime social: invite should form partnership');
  const rel = g2.releaseHumanPartner();
  assert(rel.ok && !g2.human.partnerId, 'anytime social: human can release outside own turn');

  // AI can dissolve its own partnership and invite again during its own action.
  const g3 = makeGame();
  clearHands(g3);
  g3.players.forEach((p) => { p.hp = p.maxHp; });
  g3.rng = () => 0.0001;
  const aiA = g3.players[1];
  const aiB = g3.players[2];
  g3.setPartner(aiA, aiB);
  await g3.aiConsiderInvite(aiA);
  assert(aiA.partnerId === g3.human.id, 'AI social: AI should release and form a new partnership');
  assert(!aiB.partnerId && !aiB.allySkill, 'AI social: old partner should be cleared');
}

async function testJudgmentPhaseAndGuiji() {
  // Judgment phase appears in a normal turn's phase sequence.
  let phaseGame = null;
  const phases = [];
  phaseGame = new Game({
    heroIds: ['firefly', 'danheng', 'march7th', 'sunday', 'kafka'],
    boxKinds: [],
    rng: () => 0.5,
    sleep: () => { phases.push(phaseGame ? phaseGame.phase : ''); return Promise.resolve(); }
  });
  clearHands(phaseGame);
  phaseGame.players.forEach((p) => { p.hp = p.maxHp; });
  phaseGame.currentIndex = 1;
  phaseGame.currentId = phaseGame.players[1].id;
  await phaseGame.runTurn(phaseGame.players[1]);
  assert(phases.includes('judgment'), 'judgment: turn should include judgment phase');

  // Active Guiji replacement: judgment card replaces the played card.
  const g = makeGame(['guiji', 'firefly', 'danheng', 'march7th', 'sunday']);
  clearHands(g);
  g.players.forEach((p) => { p.hp = p.maxHp; });
  const guiji = g.players[1];
  guiji.hand = [g.makeCard('eat')];
  g.deck = [g.makeCard('cake'), g.makeCard('cake'), g.makeCard('surprise_box')];
  await g.useActiveCard(guiji, guiji.hand[0], 'hand', g.players[2].id, {});
  assert(guiji.hand.length === 2 && guiji.hand.every((c) => c.kind === 'cake'), 'judgment: Guiji active replacement should resolve top card');
  assert(g.players[2].hp === 4, 'judgment: replaced eat must not damage original target');
  assert(g.logs.some((l) => l.text.indexOf('判定牌：【惊喜盲盒】') >= 0), 'judgment: should log judgment card');
  assert(g.logs.some((l) => l.text.indexOf('前方掉骰') >= 0), 'judgment: should log Guiji replacement');

  // Defensive Guiji replacement: incoming eat is replaced by the judgment card.
  const g2 = makeGame(['guiji', 'firefly', 'danheng', 'march7th', 'sunday']);
  clearHands(g2);
  g2.players.forEach((p) => { p.hp = p.maxHp; });
  const guiji2 = g2.players[1];
  const attacker = g2.players[2];
  attacker.hand = [g2.makeCard('eat')];
  g2.deck = [g2.makeCard('cake'), g2.makeCard('cake'), g2.makeCard('surprise_box')];
  await g2.useActiveCard(attacker, attacker.hand[0], 'hand', guiji2.id, {});
  assert(guiji2.hp === guiji2.maxHp, 'judgment: Guiji defense should cancel incoming loss');
  assert(guiji2.hand.length === 0, 'judgment: defensive flipped surprise box should not benefit Guiji');
  assert(attacker.hand.length === 2, 'judgment: attacker should resolve the defensive flipped surprise box');
  assert(g2.logs.some((l) => l.text.indexOf('判定牌：【惊喜盲盒】') >= 0), 'judgment: defense should reveal judgment card');

  // Group event defense: Guiji is one of the effect targets of an AOE card.
  const g3 = makeGame(['guiji', 'firefly', 'danheng', 'march7th', 'sunday']);
  clearHands(g3);
  g3.players.forEach((p) => { p.hp = p.maxHp; });
  const guiji3 = g3.players[1];
  const caster = g3.players[2];
  caster.hand = [g3.makeCard('cookie_shower')];
  g3.deck = [g3.makeCard('cake'), g3.makeCard('cake'), g3.makeCard('surprise_box')];
  await g3.useActiveCard(caster, caster.hand[0], 'hand', null, {});
  assert(guiji3.hp === guiji3.maxHp, 'judgment: group event should trigger Guiji defense');
  assert(guiji3.hand.length === 0, 'judgment: group event defense should not give Guiji the flipped self-card');
  assert(caster.hand.length === 2, 'judgment: group event defense should resolve top card for its original user');

  // A flipped attack must still target Guiji and must not recursively re-trigger
  // his defensive skill; otherwise he would be effectively invincible.
  const g4 = makeGame(['guiji', 'firefly', 'danheng', 'march7th', 'sunday']);
  clearHands(g4);
  g4.players.forEach((p) => { p.hp = p.maxHp; });
  const guiji4 = g4.players[1];
  const attacker4 = g4.players[4];
  attacker4.hand = [g4.makeCard('eat')];
  g4.deck = [g4.makeCard('cake'), g4.makeCard('cake'), g4.makeCard('eat'), g4.makeCard('eat')];
  await g4.useActiveCard(attacker4, attacker4.hand[0], 'hand', guiji4.id, {});
  assert(guiji4.hp === guiji4.maxHp - 1, 'judgment: flipped attack should still hit Guiji');
  assert(g4.players[2].hp === g4.players[2].maxHp && g4.players[3].hp === g4.players[3].maxHp, 'judgment: defensive flip should not be redirected');
  assert(g4.deck.length === 3, 'judgment: defensive flip must not recursively trigger itself');

  // Hero Guiji only replaces hand cards; the ally version also allows the box.
  const g5 = makeGame(['guiji', 'firefly', 'danheng', 'march7th', 'sunday']);
  clearHands(g5);
  g5.players.forEach((p) => { p.hp = p.maxHp; });
  const guiji5 = g5.players[1];
  const target5 = g5.players[2];
  guiji5.box = [g5.makeCard('eat')];
  g5.deck = [g5.makeCard('guard'), g5.makeCard('surprise_box')];
  await g5.useActiveCard(guiji5, guiji5.box[0], 'box', target5.id, {});
  assert(target5.hp === 3, 'judgment: hero Guiji should not replace a box card');
  guiji5.hand = [g5.makeCard('eat')];
  g5.deck = [g5.makeCard('guard'), g5.makeCard('cake'), g5.makeCard('surprise_box')];
  target5.hp = 4;
  await g5.useActiveCard(guiji5, guiji5.hand[0], 'hand', target5.id, {});
  assert(guiji5.hand.length === 2, 'judgment: hero Guiji should replace a hand card');

  const g6 = makeGame(['firefly', 'danheng', 'march7th', 'sunday', 'kafka']);
  clearHands(g6);
  g6.players.forEach((p) => { p.hp = p.maxHp; });
  const ally = g6.players[1];
  const target6 = g6.players[2];
  ally.allySkill = 'guijiReplacement';
  ally.box = [g6.makeCard('eat')];
  g6.deck = [g6.makeCard('guard'), g6.makeCard('cake'), g6.makeCard('surprise_box')];
  await g6.useActiveCard(ally, ally.box[0], 'box', target6.id, {});
  assert(ally.hand.length === 2, 'judgment: ally Guiji should replace a box card');
}

async function testOriginalHeroHealth() {
  const expected = {
    firefly: 4, aventurine: 4, danheng: 3, silverwolf: 3, blade: 4, kafka: 4,
    march7th: 4, yaoguang: 3, sunday: 3, huohua: 4, guiji: 3, sparkle: 3, evernight: 4
  };
  Object.keys(expected).forEach((id) => {
    assert(DATA.HEROES[id] && DATA.HEROES[id].maxHp === expected[id],
      `hp: ${id} should have ${expected[id]} max snacks`);
  });
  assert(DATA.PLAYER_HERO.maxHp === 4, 'hp: Trailblazer should have 4 max snacks');
  const g = new Game({
    heroIds: ['danheng', 'silverwolf', 'yaoguang', 'sunday', 'guiji'],
    boxKinds: [],
    rng: () => 0.5
  });
  assert(g.players.slice(1).every((p) => p.hp === 3 && p.maxHp === 3),
    'hp: 3-snack characters should start at 3/3');
  assert(!DATA.HERO_LIST.some((h) => h.id === 'evernight'),
    'hp: 长夜月 must not be selectable');
  const revealGame = new Game({
    heroIds: ['huohua', 'firefly', 'danheng', 'march7th', 'sunday'],
    boxKinds: [],
    rng: () => 0.0001
  });
  const host = revealGame.byId[revealGame.sparkleSecret.hostId];
  host.hp = 4;
  revealGame.revealSparkleHost(host);
  assert(host.heroId === 'sparkle' && host.maxHp === 3 && host.hp === 3,
    'hp: 花火 should have a 3-snack cap after reveal');
}

async function testMarchTransformsAtLowHealth() {
  const g = makeGame();
  clearHands(g);
  const human = g.human;
  const march = g.players.find((p) => p.heroId === 'march7th');
  g.setPartner(march, human);
  g.players.forEach((p) => { p.hp = p.maxHp; });
  march.hp = 2;
  const before = Object.fromEntries(g.players.map((p) => [p.id, p.hp]));
  await g.loseHp(march, 1, { source: null, kind: 'skill', eatType: false });
  assert(march.heroId === 'evernight' && march.name === '长夜月' && march.hp === 1,
    'march: should transform into 长夜月 at 1 snack');
  assert(march.marchTransformed === true, 'march: transformation should only happen once');
  const losses = g.players.filter((p) => p.id !== march.id && p.id !== human.id)
    .reduce((sum, p) => sum + (before[p.id] - p.hp), 0);
  assert(losses === 3, 'march: Long Night Moon entrance should use 1 Eat on up to 3 targets');
  assert(g.human.hp === g.human.maxHp, 'march: her partner should not be chosen as an entrance target');
  assert(g.human.partnerId === march.id, 'march: transformation should keep partnerships');
  assert(g.logs.some((l) => l.text.indexOf('长夜月') >= 0 && l.text.indexOf('登场技') >= 0),
    'march: transformation entrance should be logged');
  march.flags.damageDealt = false;
  march.hand = [g.makeCard('eat'), g.makeCard('eat')];
  g.deck = [g.makeCard('guard')];
  await g.discardPhase(march);
  assert(march.hand.length === 3, 'march: 长夜月 should still keep 少吃碳水化合物');
}

async function testMarchReplaySkill() {
  const g = makeGame();
  clearHands(g);
  const human = g.human;
  const march = g.players.find((p) => p.heroId === 'march7th');
  g.phase = 'play';
  g.currentId = human.id;
  human.hand = [g.makeCard('surprise_box')];
  march.hand = [g.makeCard('cake'), g.makeCard('guard')];
  g.deck = Array.from({ length: 6 }, () => g.makeCard('eat'));
  await g.useActiveCard(human, human.hand[0], 'hand', null, {});
  assert(human.hand.length === 4, 'march replay: the card should resolve twice');
  assert(march.hand.length === 0, 'march replay: 三月七 should discard 2 hand cards');
  assert(g.logs.some((l) => l.text.indexOf('师父，请续杯') >= 0),
    'march replay: the skill should be logged');
  assert(g.logs.some((l) => l.text.indexOf('视作再次使用') >= 0),
    'march replay: the reused card should be logged');

  const g2 = makeGame();
  clearHands(g2);
  const human2 = g2.human;
  const march2 = g2.players.find((p) => p.heroId === 'march7th');
  g2.phase = 'play';
  g2.currentId = human2.id;
  human2.box = [g2.makeCard('surprise_box')];
  march2.hand = [g2.makeCard('cake'), g2.makeCard('guard')];
  g2.deck = Array.from({ length: 4 }, () => g2.makeCard('eat'));
  await g2.useActiveCard(human2, human2.box[0], 'box', null, {});
  assert(march2.hand.length === 2, 'march replay: box cards must not trigger the skill');
  assert(human2.hand.length === 2, 'march replay: box card should still resolve');
}

async function testSparkleHiddenRoleAndDoll() {
  assert(DATA.HEROES.sparkle && DATA.HEROES.sparkle.skills[0].name === '花火娃娃',
    'sparkle: hidden hero definition should exist');
  assert(!DATA.HERO_LIST.some((h) => h.id === 'sparkle'),
    'sparkle: 花火 must not be selectable');
  assert(DATA.HEROES.huohua.skills[0].name === '花火，整个花活',
    'huohua: hero skill should be 花火，整个花活');
  assert(DATA.HEROES.huohua.ally.id === 'trickInsight',
    'huohua: 连麦奖励 should remain the ally skill');

  const plain = makeGame(['firefly', 'danheng', 'march7th', 'sunday', 'kafka']);
  assert(!plain.sparkleSecret, 'sparkle: no secret host without 火花');

  const g = makeGame(['huohua', 'firefly', 'danheng', 'march7th', 'sunday']);
  assert(g.sparkleSecret, 'sparkle: 火花 should create a hidden host');
  const host = g.byId[g.sparkleSecret.hostId];
  assert(host && !host.isHuman && host.heroId !== 'huohua',
    'sparkle: hidden host should be another AI character');
  const originalName = host.name;
  clearHands(g);
  g.players.forEach((p) => { p.hp = p.maxHp; });
  const source = g.players.find((p) => !p.isHuman && p.id !== host.id);
  const loss = await g.loseHp(host, 1, { source, kind: 'eat', eatType: true });
  assert(loss === 0 && host.hp === 4, 'sparkle: hidden host must not lose snacks');
  assert(source.sparkleClue === host.id, 'sparkle: attacker should observe the immunity');

  g.setPartner(host, g.human);
  const prompts = [];
  g.hooks.choose = async (req) => {
    prompts.push(req);
    if (req.type === 'target') return { targetId: host.id };
    if (req.type === 'response') return { ref: null };
    if (req.type === 'choice') return { id: req.autoId };
    if (req.type === 'cards') return { refs: req.autoRefs || [] };
    return null;
  };
  await g.identificationPhase();
  const notice = prompts.find((r) => r.type === 'notice');
  assert(notice && notice.message.indexOf(originalName) >= 0,
    'sparkle: identification result should announce the original host');
  assert(host.heroId === 'sparkle' && host.name === '花火',
    'sparkle: host should become 花火 after identification');
  assert(g.globals.sparkleDollHolderId === host.id,
    'sparkle: reveal should place 花火娃娃 on the host');
  assert(g.human.hand.length === 2,
    'sparkle: correct human guess should draw 2 cards');
  assert(g.human.allySkill === 'surpriseReturn' && host.partnerId === g.human.id,
    'sparkle: the partner should gain 意外保险 after reveal');

  // Doll explosion: a 惊喜盲盒 judgment costs the holder 3 snacks.
  host.hp = 4;
  g.deck = [g.makeCard('guard'), g.makeCard('surprise_box')];
  await g.drawPhase(host);
  assert(host.hp === 1, 'sparkle doll: surprise box should cost 3 snacks');
  assert(g.globals.sparkleDollHolderId === null, 'sparkle doll: explosion should remove the doll');

  // Otherwise, the doll passes to the next living character.
  host.hp = 4;
  g.globals.sparkleDollHolderId = host.id;
  g.deck = [g.makeCard('guard'), g.makeCard('cake')];
  await g.drawPhase(host);
  assert(host.hp === 4 && g.globals.sparkleDollHolderId !== host.id,
    'sparkle doll: a non-exploding judgment should pass the doll');
}

async function testSparkleFirstRoundIdentification() {
  const g = new Game({
    heroIds: ['huohua', 'firefly', 'danheng', 'march7th', 'sunday'],
    boxKinds: [],
    rng: () => 0.2,
    sleep: () => Promise.resolve()
  });
  const host = g.byId[g.sparkleSecret.hostId];
  g.players.forEach((p) => {
    p.hp = p.maxHp;
    p.hand = [g.makeCard('cake')];
    p.box = [];
  });
  g.deck = Array.from({ length: 80 }, () => g.makeCard('cake'));
  let targetRequest = null;
  let noticeRequest = null;
  g.hooks.choose = async (req) => {
    if (req.type === 'target') {
      if (req.title === '花火，整个花活') targetRequest = req;
      return { targetId: host.id };
    }
    if (req.type === 'notice') {
      noticeRequest = req;
      g.abort();
      return null;
    }
    if (req.type === 'response') return { ref: null };
    if (req.type === 'choice') return { id: req.autoId };
    if (req.type === 'cards') return { refs: req.autoRefs || [] };
    return null;
  };
  const startPromise = g.start();
  const deadline = Date.now() + 10000;
  while (!noticeRequest && Date.now() < deadline) {
    if (g.humanCanAct) await g.endHumanTurn();
    await new Promise((r) => setTimeout(r, 1));
  }
  await startPromise;
  assert(targetRequest && targetRequest.confirmLabel === '确认指认',
    'sparkle: first-round end should ask the human to identify 花火');
  assert(targetRequest.candidates.every((c) => c.name !== '火花'),
    'sparkle: 火花 herself should not be an identification candidate');
  assert(noticeRequest, 'sparkle: first-round end should show identification results');
  assert(host.heroId === 'sparkle' && host.name === '花火',
    'sparkle: 花火 should be revealed at the end of the first round');
  assert(g.globals.sparkleDollHolderId === host.id,
    'sparkle: 花火娃娃 should be placed immediately after reveal');
}

async function testSparkleRevealsAtFinalDuelBeforeIdentification() {
  const g = new Game({
    heroIds: ['huohua', 'firefly', 'danheng', 'march7th', 'sunday'],
    boxKinds: [],
    rng: () => 0.2,
    sleep: () => Promise.resolve()
  });
  const host = g.byId[g.sparkleSecret.hostId];
  const target = g.players.find((p) => !p.isHuman && p.id !== host.id);
  g.players.forEach((p) => { p.alive = p.isHuman || p.id === host.id || p.id === target.id; });
  const beforeHand = g.human.hand.length;
  let prompts = 0;
  g.hooks.choose = async () => { prompts++; return null; };
  g.eliminate(target);
  assert(g.alivePlayers().length === 2 && g.finalDuelActive(),
    'sparkle final duel: elimination should start the final duel');
  assert(g.sparkleSecret.revealed, 'sparkle final duel: 花火 should reveal immediately');
  assert(g.identificationDone, 'sparkle final duel: identification should be skipped after direct reveal');
  assert(host.heroId === 'sparkle' && host.name === '花火',
    'sparkle final duel: hidden host should become 花火');
  assert(g.globals.sparkleDollHolderId === host.id,
    'sparkle final duel: 花火娃娃 should be placed after direct reveal');
  assert(g.logs.some((l) => l.text.indexOf('花火直接现身') >= 0),
    'sparkle final duel: direct reveal should be logged');
  assert(prompts === 0, 'sparkle final duel: direct reveal should not prompt for identification');
  assert(g.human.hand.length === beforeHand,
    'sparkle final duel: skipped identification should not draw guess rewards');
  await g.identificationPhase();
  assert(prompts === 0, 'sparkle final duel: skipped identification should not run later');
}

async function testSparkleInsurance() {
  const g = makeGame();
  clearHands(g);
  g.players.forEach((p) => { p.hp = p.maxHp; });
  const insured = g.players[1];
  const eater = g.players[2];
  insured.allySkill = 'surpriseReturn';

  // Event card: discard it and make the eater lose 1 snack.
  g.deck = [g.makeCard('guard'), g.makeCard('surprise_box')];
  await g.loseHp(insured, 1, { source: eater, kind: 'eat', eatType: true });
  assert(insured.hp === 3 && eater.hp === eater.maxHp - 1,
    'sparkle insurance: event card should hurt the eater');

  // Once per character turn.
  g.deck = [g.makeCard('guard'), g.makeCard('cake')];
  await g.loseHp(insured, 1, { source: eater, kind: 'eat', eatType: true });
  assert(insured.hp === 2 && eater.hp === eater.maxHp - 1 && insured.hand.length === 0,
    'sparkle insurance: should trigger only once per turn');

  // Non-event: the insured obtains the card; reset turn so it can trigger again.
  g.turnSerial++;
  g.deck = [g.makeCard('guard'), g.makeCard('cake')];
  await g.loseHp(insured, 1, { source: eater, kind: 'eat', eatType: true });
  assert(insured.hp === 1 && insured.hand.length === 1
    && insured.hand[0].kind === 'cake' && eater.hp === eater.maxHp - 1,
    'sparkle insurance: non-event card should be gained by the insured');
}

async function testHumanEliminatedDuringOwnCardResolution() {
  const g = new Game({
    heroIds: ['firefly', 'danheng', 'march7th', 'sunday', 'kafka'],
    boxKinds: [],
    rng: () => 0.0001,
    sleep: () => new Promise((resolve) => setTimeout(resolve, 2))
  });
  clearHands(g);
  g.hooks.choose = responseHook([], 'pass');
  g.players.forEach((p) => { p.hp = p.maxHp; });
  const startPromise = g.start();
  const deadline = Date.now() + 5000;
  while (!g.humanCanAct && Date.now() < deadline) await new Promise((r) => setTimeout(r, 2));
  assert(g.humanCanAct, 'own-turn death: game should reach human play phase');
  const human = g.human;
  const target = g.players[1];
  human.hp = 1;
  human.hand = [g.makeCard('foodie_duel')];
  target.hand = [g.makeCard('eat')];
  const ref = 'hand:' + human.hand[0].uid;
  const result = await g.playHumanCard(ref, target.id);
  assert(result.ok, 'own-turn death: card should resolve');
  const deadline2 = Date.now() + 5000;
  while (human.alive && Date.now() < deadline2) await new Promise((r) => setTimeout(r, 2));
  assert(!human.alive, 'own-turn death: human should be eliminated by losing the duel');
  assert(g.humanRank === 6, 'own-turn death: human rank should be stored');
  assert(g.humanTurnResolver === null, 'own-turn death: human turn should be released');
  const deadline3 = Date.now() + 3000;
  while (!g.over && g.currentId === human.id && Date.now() < deadline3) await new Promise((r) => setTimeout(r, 2));
  if (!g.over) {
    assert(g.currentId !== human.id, 'own-turn death: turn should move on to an AI');
    g.abort();
  }
  await startPromise;
}
async function testNoEffectCardsNotCountedAsPlayable() {
  const g = makeGame();
  clearHands(g);
  g.humanCanAct = true;
  g.human.hand = [];
  g.human.hp = 4;
  g.players.forEach((p) => { p.hp = p.maxHp; });
  // 拿来吧你: 没人有手牌时没有合法目标
  let grab = g.makeCard('grab');
  g.human.hand = [grab];
  assert(g.legalTargetsFor(g.human, 'grab').length === 0, 'grab: no legal hand targets');
  assert(!g.canPlayRef(g.refOf(grab, 'hand')), 'grab: should not be playable without hand targets');
  assert(!g.hasPlayableCard(), 'grab: end-turn warning should not consider it playable');
  // 给对手一张手牌后，拿来吧你可以使用
  g.players[1].hand = [g.makeCard('cake')];
  assert(g.canPlayRef(g.refOf(grab, 'hand')), 'grab: playable with a hand target');
  assert(g.hasPlayableCard(), 'grab: warning should show with a hand target');
  clearHands(g);
  // 已经处于敞开肚皮状态时，再打敞开肚皮没有效果
  g.human.hand = [g.makeCard('feast')];
  g.human.flags.unlimitedEat = false;
  assert(g.canPlayRef(g.refOf(g.human.hand[0], 'hand')), 'feast: playable before activated');
  g.human.flags.unlimitedEat = true;
  assert(!g.canPlayRef(g.refOf(g.human.hand[0], 'hand')), 'feast: second feast should not count as playable');
  // 牌堆和弃牌堆均空时的惊喜盲盒
  clearHands(g);
  g.human.hand = [g.makeCard('surprise_box')];
  const oldDeck = g.deck, oldDiscard = g.discard;
  g.deck = []; g.discard = [];
  assert(!g.canPlayRef(g.refOf(g.human.hand[0], 'hand')), 'surprise_box: no deck/discard means no effect');
  g.discard = [g.makeCard('eat')];
  assert(g.canPlayRef(g.refOf(g.human.hand[0], 'hand')), 'surprise_box: reshuffleable discard makes it playable');
  g.deck = oldDeck; g.discard = oldDiscard;
  // 满血时糕也不能用；出牌阶段只能治疗自己，别人受伤不算可出
  clearHands(g);
  g.human.hand = [g.makeCard('cake')];
  g.players.forEach((p) => { p.hp = p.maxHp; });
  assert(!g.canPlayRef(g.refOf(g.human.hand[0], 'hand')), 'cake: not playable at full hp');
  g.players[1].hp = 3;
  assert(!g.canPlayRef(g.refOf(g.human.hand[0], 'hand')), 'cake: cannot proactively heal others');
  g.human.hp = 3;
  assert(g.canPlayRef(g.refOf(g.human.hand[0], 'hand')), 'cake: playable when self is hurt');
  clearHands(g);
  g.human.hand = [g.makeCard('cute_escape'), g.makeCard('guard')];
  assert(!g.hasPlayableCard(), 'response cards should not count as active plays');
}

async function run() {
  await testSpectatorAfterHumanElimination();
  testHumanOwnTurnEliminationRelease();
  await testAllySkillsAndAnytimeSocial();
  await testJudgmentPhaseAndGuiji();
  await testHumanEliminatedDuringOwnCardResolution();
  await testCakeActiveAndDying();
  testAiDoesNotWasteCakeOnPartnerOrNoEffectCards();
  await testCuteEscapeCounterChainSourceAI();
  await testCuteEscapeCounterChainHumanSource();
  await testDuelTargetActsFirst();
  await testAoeTargetOrderAndResponseTypes();
  await testNoEffectCardsNotCountedAsPlayable();
  await testCuteEscapeAllEvents();
  await testCuteEscapeProtectOther();
  await testCuteEscapeAiSelfProtection();
  await testCuteEscapeSourceCannotSelfCounter();
  await testCuteEscapeFromBox();
  await testFinalDuelSteal();
  await testFinalDuelStealOnceForTwoDamage();
  await testFinalDuelStealRequiresFinalDuel();
  await testFinalDuelStealWhenGuarded();
  await testFinalDuelNoStealWhenHumanIsActor();
  await testFinalDuelStealEmptyHand();
  await testFinalDuelForcedEatSteal();
  await testFinalDuelStartsDuringDamagingCard();
  await testCardAndSkillEvents();
  await testOriginalHeroHealth();
  await testMarchTransformsAtLowHealth();
  await testMarchReplaySkill();
  await testSparkleHiddenRoleAndDoll();
  await testSparkleFirstRoundIdentification();
  await testSparkleRevealsAtFinalDuelBeforeIdentification();
  await testSparkleInsurance();
  console.log(`ALL PASS (${passed} assertions)`);
}
run().catch((e) => { console.error('TEST FAILED:', e.stack || e); process.exitCode = 1; });
