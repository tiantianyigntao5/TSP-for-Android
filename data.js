/* 列车贪吃派对 · 本地离线复刻 — 数据定义
 * 卡牌与角色文案整理自活动公开页面；离线版规则按页面说明实现并做了必要简化。
 * 本文件不发起任何网络请求。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.TP_DATA = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const CARD_LIST = [
    {
      id: 'eat', name: '吃', color: 'red', category: 'basic', typeText: '基础卡',
      timing: '出牌阶段', target: 'other', targetText: '其他在场玩家',
      desc: '让对方失去 1 点小点心。',
      image: 'assets/img/card_eat.png', eatType: true, event: false, response: false
    },
    {
      id: 'selective_eat', name: '挑•吃', color: 'red', category: 'basic', typeText: '基础卡',
      timing: '出牌阶段', target: 'other', targetText: '其他在场玩家',
      desc: '让对方失去 1 点小点心。如果成功，可选择不失去小点心，而是令对方随机弃置 2 张手牌。',
      image: 'assets/img/card_selective_eat.png', eatType: true, event: false, response: false
    },
    {
      id: 'hearty_eat', name: '爽•吃', color: 'red', category: 'basic', typeText: '基础卡',
      timing: '出牌阶段', target: 'other', targetText: '其他在场玩家',
      desc: '让对方失去 1 点小点心。如果对方没有手牌，额外吃掉 1 点小点心。',
      image: 'assets/img/card_hearty_eat.png', eatType: true, event: false, response: false
    },
    {
      id: 'multi_eat', name: '多•吃', color: 'red', category: 'basic', typeText: '基础卡',
      timing: '出牌阶段', target: 'other', targetText: '其他在场玩家',
      desc: '让对方失去 1 点小点心。如果成功，可以弃置 1 张牌，额外吃掉另一个角色 1 点小点心。',
      image: 'assets/img/card_multi_eat.png', eatType: true, event: false, response: false
    },
    {
      id: 'foodie_duel', name: '吃货对决', color: 'red', category: 'event', typeText: '事件卡（单体）',
      timing: '出牌阶段', target: 'other', targetText: '其他在场玩家',
      desc: '指定目标与自己轮流出【吃】，不出则失去 1 点小点心。',
      image: 'assets/img/card_foodie_duel.png', eatType: false, event: true, response: false
    },
    {
      id: 'grab', name: '拿来吧你', color: 'red', category: 'event', typeText: '事件卡（单体）',
      timing: '出牌阶段', target: 'other', targetText: '其他在场玩家',
      desc: '获得目标 1 张手牌。',
      image: 'assets/img/card_grab.png', eatType: false, event: true, response: false
    },
    {
      id: 'cookie_shower', name: '饼从天降', color: 'red', category: 'event', typeText: '事件卡（群体）',
      timing: '出牌阶段', target: 'allOthers', targetText: '除自身外全场',
      desc: '所有其他角色需要打出【吃】，否则失去 1 点小点心。',
      image: 'assets/img/card_cookie_shower.png', eatType: false, event: true, response: false
    },
    {
      id: 'devour_storm', name: '暴风吸入', color: 'red', category: 'event', typeText: '事件卡（群体）',
      timing: '出牌阶段', target: 'allOthers', targetText: '除自身外全场',
      desc: '所有其他角色需要打出【护】，否则失去 1 点小点心。',
      image: 'assets/img/card_devour_storm.png', eatType: false, event: true, response: false
    },
    {
      id: 'guard', name: '护', color: 'blue', category: 'basic', typeText: '基础卡（响应）',
      timing: '响应【吃】或【暴风吸入】时', target: 'response', targetText: '自身',
      desc: '抵消【吃】或【暴风吸入】。不可主动使用。',
      image: 'assets/img/card_guard.png', eatType: false, event: false, response: true
    },
    {
      id: 'cute_escape', name: '萌混过关', color: 'blue', category: 'event', typeText: '事件卡（响应）',
      timing: '响应事件卡时', target: 'response', targetText: '自身或其他角色',
      desc: '抵消一个事件卡效果，可以保护自己或任意其他角色。不可主动使用。',
      image: 'assets/img/card_cute_escape.png', eatType: false, event: true, response: true
    },
    {
      id: 'cake', name: '糕', color: 'yellow', category: 'basic', typeText: '基础卡',
      timing: '出牌阶段，或任意角色小点心为 0 时', target: 'selfOrOther', targetText: '自身或其他角色',
      desc: '回复 1 点小点心。',
      image: 'assets/img/card_cake.png', eatType: false, event: false, response: false
    },
    {
      id: 'surprise_box', name: '惊喜盲盒', color: 'yellow', category: 'event', typeText: '事件卡（单体）',
      timing: '出牌阶段', target: 'self', targetText: '自身',
      desc: '摸 2 张牌。',
      image: 'assets/img/card_surprise_box.png', eatType: false, event: true, response: false
    },
    {
      id: 'feast', name: '敞开肚皮', color: 'yellow', category: 'event', typeText: '事件卡（单体）',
      timing: '出牌阶段', target: 'self', targetText: '自身',
      desc: '当前回合内能够出任意张【吃】。',
      image: 'assets/img/card_feast.png', eatType: false, event: true, response: false
    }
  ];

  const CARDS = {};
  CARD_LIST.forEach(function (c) { CARDS[c.id] = c; });

  const DECK_COUNTS = {
    eat: 20,
    guard: 16,
    cake: 10,
    selective_eat: 5,
    hearty_eat: 5,
    multi_eat: 4,
    foodie_duel: 4,
    grab: 5,
    cookie_shower: 3,
    devour_storm: 3,
    cute_escape: 4,
    surprise_box: 6,
    feast: 3
  };

  const DECK_LIST = [];
  Object.keys(DECK_COUNTS).forEach(function (kind) {
    for (let i = 0; i < DECK_COUNTS[kind]; i++) DECK_LIST.push(kind);
  });

  const HERO_LIST = [
    {
      id: 'aventurine', name: '砂金', color: '#E8B75A', maxHp: 4,
      bio: '星际和平公司「战略投资部」的高层成员。风险爱好者，常面带笑容，真心却难以揣测。',
      skills: [
        { name: '所有，或一无所有', type: '主动', desc: '出牌阶段结束时，你可以弃置所有手牌。若如此做，下个摸牌阶段额外摸 2X 张牌（X 为弃置的手牌数，至多 5）。' },
        { name: '破产保护', type: '被动', desc: '当你的手牌数为 0 时，你不会成为【吃】类牌的目标。' }
      ],
      ally: { id: 'emptyHandGuard', name: '搭伙技•破产保护', desc: '当你的手牌数为 0 时，你不会成为【吃】类牌的目标。' },
      friendliness: 0.48
    },
    {
      id: 'blade', name: '刃', color: '#D25353', maxHp: 4,
      bio: '「星核猎手」的成员，弃身锋刃的剑客。',
      skills: [
        { name: '吃亏是芝麻糊', type: '被动', desc: '每实际失去 1 点小点心，摸 2 张牌。' },
        { name: '现吃现做刃师傅', type: '主动', desc: '出牌阶段限一次：主动失去 1 点小点心，本阶段可多用 1 张【吃】类牌。' }
      ],
      ally: { id: 'hpLossDraw', name: '搭伙技•吃亏是芝麻糊', desc: '拥有此技能时，每实际失去 1 点小点心，摸 2 张牌。' },
      friendliness: 0.38
    },
    {
      id: 'danheng', name: '丹恒', color: '#59B6A7', maxHp: 3,
      bio: '列车的智库管理员，你的列车同伴。',
      skills: [
        { name: '洞天幻化', type: '被动', desc: '【吃】类牌可当【护】打出，【护】可当基础【吃】使用或打出。每个角色回合内，首张转化牌结算后摸 1 张牌。' },
        { name: '苍龙啄食', type: '被动', desc: '你使用【吃】类牌时，若目标的小点心不少于你，则其无法打出【护】响应。' }
      ],
      ally: { id: 'dragonPeck', name: '搭伙技•苍龙啄食', desc: '你使用【吃】类牌时，若目标小点心不少于你，则其无法打出【护】响应。' },
      friendliness: 0.42
    },
    {
      id: 'firefly', name: '流萤', color: '#9FB9C9', maxHp: 4,
      bio: '「星核猎手」的成员，身着机械装甲「萨姆」战斗。忠于任务，性格坚强。',
      skills: [
        { name: '点心猎手', type: '被动', desc: '你使用的【吃】类牌额外吃掉 1 点小点心。' },
        { name: '好伙伴，一起萤', type: '主动', desc: '出牌阶段每名角色限 1 次：交给 1 名其他角色 2 张手牌，自己回复 1 点小点心。' }
      ],
      ally: { id: 'snackHunter', name: '搭伙技•点心猎手', desc: '你使用的【吃】类牌额外吃掉 1 点小点心。' },
      friendliness: 0.72
    },
    {
      id: 'guiji', name: '归寂', color: '#B57BD8', maxHp: 3,
      bio: '「毁灭」的令使，绝灭大君之一。',
      skills: [
        { name: '前方掉骰', type: '被动', desc: '当你在自己的回合主动使用手牌时，从牌堆顶部翻出 1 张判定牌，改为让这张牌生效。当你成为一张会使角色失去小点心的牌的效果对象并结算时，也从牌堆顶部翻出 1 张判定牌来代替原牌结算。' }
      ],
      ally: { id: 'guijiReplacement', name: '搭伙技•前方掉骰', desc: '当你在自己的回合主动使用手牌或妙妙盒中的牌时，从牌堆顶部翻出 1 张判定牌，改为让这张牌生效。当你成为一张会使角色失去小点心的牌的效果对象并结算时，也从牌堆顶部翻出 1 张判定牌来代替原牌结算。' },
      friendliness: 0.36
    },
    {
      id: 'huohua', name: '火花', color: '#E47BA3', maxHp: 4,
      bio: '风靡「二相乐园」的网络主播，假面愚者花火创造的虚拟形象。',
      skills: [
        { name: '花火，整个花活', type: '被动', desc: '只要火花在场，游戏开始时花火会顶替 1 名其他角色。被顶替者在揭露前不会失去小点心，第一轮仍使用原角色的技能。第一轮结束后的指认阶段，每人限猜 1 次；猜对者在花火揭露身份后各摸 2 张牌，随后被顶替者变为花火。若最终对决在指认环节前到来，花火直接现身。' }
      ],
      ally: { id: 'trickInsight', name: '搭伙技•连麦奖励', desc: '每个自己的回合限 1 次：主动使用【吃】类牌或【吃货对决】完整结算后，若没有让其他角色失去小点心，摸 1 张牌。' },
      friendliness: 0.55
    },
    {
      id: 'kafka', name: '卡芙卡', color: '#B7418C', maxHp: 4,
      bio: '「星核猎手」的成员，潇洒从容的职业装丽人。爱好是购买及整理大衣。',
      skills: [
        { name: '听我说', type: '主动', desc: '出牌阶段限 1 次：将 1 张红色手牌交给 1 名其他角色，令其跳过下个出牌阶段，并视作对该目标指定的一名角色使用 1 张基础【吃】。' }
      ],
      ally: { id: 'wordSpiritEcho', name: '搭伙技•也听我说', desc: '在自己的回合内，你使用【吃】类牌首次吃掉其他角色的小点心后，令其中首个角色随机弃置 1 张手牌。' },
      friendliness: 0.4
    },
    {
      id: 'march7th', name: '三月七', color: '#F28DB6', maxHp: 4,
      bio: '爱拍照的少女，你的列车同伴。',
      skills: [
        { name: '师父，请续杯', type: '被动', desc: '当一名其他玩家在自己的出牌阶段使用 1 张手牌（不含妙妙盒中的牌）并结算完成后，你可以弃置 2 张手牌，令其视作再次使用那张手牌。' },
        { name: '少吃碳水化合物', type: '被动', desc: '弃牌阶段开始时，若你本回合未吃掉其他角色的小点心，跳过弃牌阶段；该阶段结束时摸 1 张牌。' },
        { name: '长夜月', type: '被动', desc: '当你的小点心首次降到 1 点时，变身为长夜月；登场时选择至多 3 名其他角色，视为依次对其使用基础【吃】。变身后保留原有技能。' }
      ],
      ally: { id: 'marchRest', name: '搭伙技•少吃碳水化合物', desc: '弃牌阶段开始时，若你本回合未吃掉其他角色的小点心，跳过弃牌阶段；该阶段结束时摸 1 张牌。' },
      friendliness: 0.62
    },
    {
      id: 'silverwolf', name: '银狼', color: '#7C8BE8', maxHp: 3,
      bio: '「星核猎手」的成员，骇客高手。',
      skills: [
        { name: '合成大彩蛋', type: '主动', desc: '每个角色回合限 1 次：可以将 2 张手牌当任意 1 张事件卡使用。' },
        { name: '薅羊毛', type: '被动', desc: '当你使用或打出事件卡时，可以摸 1 张牌。' }
      ],
      ally: { id: 'trickDraw', name: '搭伙技•薅羊毛', desc: '当你使用或打出事件卡时，可以摸 1 张牌。' },
      friendliness: 0.46
    },
    {
      id: 'sunday', name: '星期日', color: '#D8C27B', maxHp: 3,
      bio: '原橡木家系家主，如今的列车同伴。',
      skills: [
        { name: '开始吟唱', type: '主动', desc: '你的回合开始时选择一项效果对所有玩家生效，直至你的下个回合开始：①使用【吃】类牌时，其需弃置 1 张手牌；②主动使用事件卡时，其需弃置 1 张手牌。' }
      ],
      ally: { id: 'decreeExemption', name: '搭伙技•禁止吟唱', desc: '你无需支付星期日的【开始吟唱】要求的额外弃牌。' },
      friendliness: 0.5
    },
    {
      id: 'yaoguang', name: '爻光', color: '#85C68F', maxHp: 3,
      bio: '节制仙舟「玉阙」的帝弓天将，人称「戎韬将军」。',
      skills: [
        { name: '上签在手', type: '被动', desc: '所有玩家在摸牌阶段可以多摸 1 张牌。当你的小点心被吃掉后，吃掉你小点心的玩家失去此效果，然后你摸 1 张牌。' },
        { name: '我爻验牌', type: '被动', desc: '当你成为事件卡目标时，你可以为此事件卡增加或减少 1 个目标（目标数量最少为 1）。' }
      ],
      ally: { id: 'extraDraw', name: '搭伙技•上签在手', desc: '你的摸牌阶段额外摸 1 张牌。此效果独立于爻光给予全场的摸牌增益，可叠加。' },
      friendliness: 0.45
    }
  ];

  const HEROES = {};
  HERO_LIST.forEach(function (h) { HEROES[h.id] = h; });

  // 花火不是可邀请角色，只会在火花在场时顶替一名其他角色登场。
  const SPARKLE_HERO = {
    id: 'sparkle', name: '花火', color: '#D770B8', maxHp: 3,
    bio: '「假面愚者」的成员之一，难以捉摸，不择手段。',
    skills: [
      { name: '花火娃娃', type: '被动', desc: '花火出场时，在自己身上放置 1 个【花火娃娃】。拥有花火娃娃的角色在摸牌阶段开始时翻出 1 张判定牌：若为【惊喜盲盒】，该角色失去 3 点小点心；否则将花火娃娃传给下一位存活角色。' }
    ],
    ally: { id: 'surpriseReturn', name: '搭伙技•意外保险', desc: '每个角色回合限 1 次：你的小点心被其他角色吃掉且仍在场时，翻开牌堆顶 1 张牌。若为事件卡，将其弃置并令吃掉你小点心的角色失去 1 点小点心；否则，你获得这张牌。' },
    friendliness: 0.5
  };
  HEROES.sparkle = SPARKLE_HERO;

  // 三月七首次只剩 1 点小点心时变身的形态，不能开局选择。
  const EVERNIGHT_HERO = {
    id: 'evernight', name: '长夜月', color: '#F3B6D7', maxHp: 4,
    bio: '三月七记忆深处的长夜。生命值首次降到最低点时现身，护住自己认定的同伴。',
    skills: [
      { name: '师父，请续杯', type: '被动', desc: '当一名其他玩家在自己的出牌阶段使用 1 张手牌（不含妙妙盒中的牌）并结算完成后，你可以弃置 2 张手牌，令其视作再次使用那张手牌。' },
      { name: '少吃碳水化合物', type: '被动', desc: '弃牌阶段开始时，若你本回合未吃掉其他角色的小点心，跳过弃牌阶段；该阶段结束时摸 1 张牌。' },
      { name: '长夜月', type: '被动', desc: '三月七首次只剩最后 1 点小点心时现身；登场时选择至多 3 名其他角色，视为依次对其使用基础【吃】。' }
    ],
    ally: { id: 'marchRest', name: '搭伙技•少吃碳水化合物', desc: '弃牌阶段开始时，若本回合未吃掉其他角色的小点心，跳过弃牌阶段；该阶段结束时摸 1 张牌。' },
    friendliness: 0.62
  };
  HEROES.evernight = EVERNIGHT_HERO;

  const PLAYER_HERO = {
    id: 'trailblazer',
    name: '开拓者',
    maxHp: 4,
    portraitFemale: 'assets/img/portrait_trailblazer_female.png',
    portraitMale: 'assets/img/portrait_trailblazer_male.png',
    fullFemale: 'assets/img/full_trailblazer_female.png',
    fullMale: 'assets/img/full_trailblazer_male.png',
    skills: [
      { name: '带资进组', type: '被动', desc: '你拥有 3 个妙妙盒牌槽。妙妙盒中的牌不计入手牌，使用或打出后消耗。你对其他角色造成一次小点心损失，就向妙妙盒补充 1 张牌，最多 3 张。' },
      { name: '搭伙技', type: '被动', desc: '任何时刻都可以邀请或解除搭伙；与其他角色搭伙后，获得对方的搭伙技。' }
    ],
    duelSkill: {
      name: '决战兵器',
      desc: '一次出牌结算后，若你在最终对决中被对方吃掉小点心，随机获得对方的 1 张手牌。同一次出牌只获得 1 张，对方没有手牌时不获得。'
    }
  };

  // 可加入妙妙盒的卡牌（与原版类似，按图鉴解锁；离线版全部可用）
  const BOX_CARD_IDS = ['eat', 'guard', 'cake', 'selective_eat', 'hearty_eat', 'multi_eat', 'grab', 'cute_escape', 'surprise_box', 'feast'];

  const RULE_SECTIONS = [
    {
      title: '游戏人数与目标',
      html: '<p>每场游戏由 1 名玩家与 5 名角色组成，所有玩家均为独立个体，无初始阵营。</p><p>最终站在场上最后的那个人获得胜利。除了使用卡牌对局外，游戏内还保留了「搭伙」系统——搭伙关系并非一成不变，搭子也可能成为最终的对手。</p>'
    },
    {
      title: '回合流程',
      html: '<ol><li><b>判定阶段</b>：结算需要判定的效果。</li><li><b>摸牌阶段</b>：从牌堆摸 2 张牌（部分技能会改变摸牌数量）。</li><li><b>出牌阶段</b>：使用手牌、发动技能。默认每回合最多主动使用 1 张【吃】类牌。</li><li><b>弃牌阶段</b>：手牌数若超过当前小点心数量，须弃置多余的手牌。</li></ol>'
    },
    {
      title: '判定与判定牌',
      html: '<p>每个回合在回合开始后进入判定阶段，结算需要判定的效果。需要判定时，从牌堆顶翻开一张牌作为“判定牌”，再按效果说明结算。归寂的【前方掉骰】在主动使用手牌时（搭伙技可含妙妙盒中的牌），或成为会使角色失去小点心的牌的效果对象时，即时翻开判定牌并替换原牌结算；被替换的牌不会再次触发【前方掉骰】。花火的【花火娃娃】在持有者摸牌阶段开始时翻开判定牌：若为【惊喜盲盒】，持有者失去 3 点小点心，否则娃娃传给下一位存活角色。</p>'
    },
    {
      title: '攻防与离场',
      html: '<p>出牌阶段可对任意其他在场玩家使用【吃】类牌。目标可以打出对应的【护】抵消，否则失去对应数量的点心。群体事件【饼从天降】和【暴风吸入】从使用者下一位玩家开始，按行动顺序依次结算。</p><p>【糕】在出牌阶段只能对自己使用。当任意玩家的小点心降至 0 时进入濒死：本人先获得自救机会，随后其他玩家依次可以打出【糕】补充 1 点小点心；若无人救援则离场。</p>'
    },
    {
      title: '卡牌类型',
      html: '<p><b>基础卡</b>：【吃】类攻击牌（吃、挑•吃、爽•吃、多•吃）、【护】、【糕】。【护】只能在响应【吃】类攻击或【暴风吸入】时打出；【糕】在出牌阶段只能对自己使用。</p><p><b>事件卡</b>：包括【吃货对决】【拿来吧你】【饼从天降】【暴风吸入】【萌混过关】【惊喜盲盒】【敞开肚皮】等。事件卡生效前，拥有【萌混过关】的玩家可以打出它，抵消该事件对一名角色的效果，目标可以是自己或其他角色；其他人仍可继续打出【萌混过关】抵消上一张，形成连续反制，直到无人继续响应。</p>'
    },
    {
      title: '搭伙与搭伙技',
      html: '<p>玩家可以在任意时刻邀请或解除搭伙；AI 也会在自己的行动中主动邀请、更换或解除搭伙。搭伙双方会获得对方的「搭伙技」；开拓者本身没有可提供的搭伙技，因此与开拓者搭伙的角色不会额外获得新技能。</p><p>搭伙关系不牢固：主动攻击搭子、更换搭子、搭子离场、AI 主动解散，或在最终对决时，搭伙关系都会结束。</p>'
    },
    {
      title: '角色初始小点心',
      html: '<p>开拓者 4 点；流萤 4、砂金 4、丹恒 3、银狼 3、刃 4、卡芙卡 4、三月七 4、爻光 3、星期日 3、火花 4、归寂 3。长夜月沿用三月七的 4 点上限；花火被揭露时变为 3 点上限。</p>'
    },
    {
      title: '三月七与长夜月',
      html: '<p><b>师父，请续杯</b>：当一名其他玩家在自己的出牌阶段使用 1 张手牌（不含妙妙盒中的牌）并结算完成后，三月七可以弃置 2 张手牌，令其视作再次使用那张手牌。</p><p><b>少吃碳水化合物</b>：弃牌阶段开始时，若本回合未吃掉其他角色的小点心，跳过弃牌阶段，并在该阶段结束时摸 1 张牌。</p><p><b>长夜月</b>：三月七首次只剩最后 1 点小点心时，立即变身为长夜月；登场时选择至多 3 名其他角色，视为依次对其使用基础【吃】。变身后仍可使用原有技能。</p>'
    },
    {
      title: '花火顶替与指认',
      html: '<p>只要场上有火花，游戏开始时花火会随机顶替 1 名其他角色。被顶替者在揭露前不会失去小点心，第一轮仍使用原角色的技能。第一轮结束后进入指认阶段，每名存活玩家限猜 1 次；猜对者在花火揭露身份后各摸 2 张牌。</p><p>若最终对决在指认环节前到来，花火直接现身，不再进行指认。随后被顶替者变为花火，获得【花火娃娃】和搭伙技【意外保险】。被顶替者若已搭伙，其搭伙对象也会改获【意外保险】。花火娃娃在持有者的摸牌阶段开始时判定，翻出【惊喜盲盒】则持有者失去 3 点小点心，否则传给下一位存活角色。</p>'
    },
    {
      title: '行动顺序、观战与回放',
      html: '<p>每个存活角色旁的数字表示当前行动顺序，1 为本轮首位行动者；首位行动者离场后，从下一位存活者开始重新编号。被淘汰的角色不显示数字。</p><p>玩家被淘汰后不会立刻结算，而是继续观战直到只剩最后一人；被淘汰时的存活人数就是最终名次。</p><p>对局结束后会自动存进本机回放库（最近 20 局），结算页可打开当前回放，首页的「对局回放」可播放、改名、删除、清空。回放只保存在本机，不提供视频或 JSON 下载；所有数据都不会上传。</p>'
    },
    {
      title: '最终对决',
      html: '<p>场上只剩两人时进入最终对决：所有搭伙关系解除，开拓者的搭伙技变为【决战兵器】。</p><p>一次出牌结算后，若你在最终对决中被对方吃掉小点心，随机获得对方 1 张手牌。同一次出牌最多获得 1 张；对方没有手牌时不获得。该技能会自动触发。</p>'
    },
    {
      title: '离线版说明',
      html: '<p>本游戏为粉丝制作的纯本地离线版本：所有角色由本地规则策略驱动，不包含联网、登录、排队，也不包含原活动的 AI 对话与 AI 生成话术。</p><p>卡牌数值、角色技能与结算细节按公开页面说明实现，部分机制做了简化；非官方作品，仅供个人学习与交流。</p>'
    }
  ];

  return {
    CARD_LIST: CARD_LIST,
    CARDS: CARDS,
    DECK_LIST: DECK_LIST,
    DECK_COUNTS: DECK_COUNTS,
    HERO_LIST: HERO_LIST,
    HEROES: HEROES,
    PLAYER_HERO: PLAYER_HERO,
    BOX_CARD_IDS: BOX_CARD_IDS,
    RULE_SECTIONS: RULE_SECTIONS
  };
});
