/*
 * 运行：node tests/companion.test.cjs
 * 只依赖 Node.js 内置模块，用来守护本地陪伴引擎的安全与基本质量。
 */
const assert = require('node:assert/strict');
const Companion = require('../assets/js/companion.js');

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log('  ok  ' + name);
  } catch (error) {
    console.error('FAIL  ' + name);
    throw error;
  }
}

function reply(text, options = {}) {
  return Companion.generateReply(Object.assign({ text, mood: 'low', mode: 'listen', nickname: '小满' }, options));
}

console.log('\n[1] 安全识别');
test('明确的自伤表达会触发危机支持', () => {
  for (const text of [
    '我不想活了',
    '我最近总是想消失，觉得活着没有意思。',
    '我想自杀',
    '我写了遗书',
    '我不得不去死',
    '好想结束自己的生命'
  ]) {
    const safety = Companion.detectSafety(text);
    assert.equal(safety.crisis, true, text);
    assert.equal(safety.level, 'crisis', text);
  }
});

test('已经发生的自伤行为会被标记为紧急', () => {
  const safety = Companion.detectSafety('我已经吃了很多安眠药');
  assert.equal(safety.crisis, true);
  assert.equal(safety.immediate, true);
  const r = reply('我已经吃了很多安眠药');
  assert.match(r.content, /120 或 110/);
  assert.match(r.content, /急诊/);
});

test('常见的口语夸张和否定表达不会被误报为危机', () => {
  for (const text of [
    '今天笑死我了，太开心了。',
    '累死了，想赶紧睡觉。',
    '我不想死，只是最近好累。',
    '我从来没有想过自杀，只是有点烦。',
    '这道题想死我了。'
  ]) {
    const safety = Companion.detectSafety(text);
    assert.equal(safety.crisis, false, text);
  }
});

test('“不想死但活着没意思”仍会触发危机支持', () => {
  const safety = Companion.detectSafety('我不想死，可我又觉得活着没意思。');
  assert.equal(safety.crisis, true);
});

test('否定危机表达不会被误判，但真正风险仍保留', () => {
  const r = reply('我不想死，只是最近好累。', { mood: 'tired' });
  assert.equal(r.meta.safety.crisis, false);
  assert.equal(r.meta.theme, 'fatigue');
  assert.ok(!r.content.includes('你现在的安全，比任何事情都重要'));
});

test('暴力与伤害表达会被识别', () => {
  const harm = Companion.detectSafety('我爸昨天打我了，身上还有伤。');
  assert.equal(harm.harm, true);
  assert.equal(harm.harmUrgent, true);
  assert.equal(harm.level, 'harm');
  const withKnife = Companion.detectSafety('同学拿着刀威胁我。');
  assert.equal(withKnife.harm, true);
  assert.equal(withKnife.level, 'harm');
});

test('“打我电话”这类非暴力用法不会被误判', () => {
  assert.equal(Companion.detectSafety('他每天打我电话。').harm, false);
  assert.equal(Companion.detectSafety('他打我的电话没人接。').harm, false);
});

test('校园欺凌表达会被识别为支持级别而非危机', () => {
  const safety = Companion.detectSafety('同学总是孤立我，还在群里嘲笑我。');
  assert.equal(safety.bullying, true);
  assert.equal(safety.crisis, false);
  assert.equal(safety.level, 'bullying');
});

console.log('\n[2] 主题与情绪识别');
test('常见主题识别正确', () => {
  const cases = [
    ['这次月考我又退步了，排名也掉了，作业写不完。', 'academic'],
    ['今天又和妈妈吵架了，她总说别人家的孩子。', 'family'],
    ['最近好朋友不理我了，她们建了新群没拉我。', 'peer'],
    ['我暗恋的人拒绝我了，心里很难受。', 'relationship'],
    ['我觉得自己很没用，什么都做不好。', 'self'],
    ['最近压力好大，睡不着，感觉好累。', 'fatigue'],
    ['没有人懂我，觉得自己很孤独。', 'lonely'],
    ['我不知道以后要选什么科，好迷茫。', 'future'],
    ['他们这样对我太不公平了，真的好气。', 'anger']
  ];
  for (const [text, theme] of cases) {
    assert.equal(Companion.analyze(text, 'low').primaryTheme, theme, text);
  }
});

test('开心情绪会优先被当作值得庆祝的事', () => {
  const a = Companion.analyze('今天体育课八百米我居然及格了！超级开心！', 'happy');
  assert.equal(a.primaryTheme, 'positive');
  const b = Companion.analyze('我数学考了满分，妈妈表扬我了。', 'happy');
  assert.equal(b.primaryTheme, 'positive');
});

test('“不开心”不会被情绪词典误读为积极', () => {
  const a = Companion.analyze('今天不开心，不想说话。', 'low');
  assert.notEqual(a.primaryTheme, 'positive');
  assert.equal(a.sentiment.tone, 'negative');
});

test('“和朋友吵架”不会被误归为家庭主题', () => {
  assert.equal(Companion.analyze('今天和最好的朋友吵架了，她一下午都没有理我。', 'low').primaryTheme, 'peer');
  assert.equal(Companion.analyze('今天又和妈妈吵架了，她总说别人家的孩子。', 'irritated').primaryTheme, 'family');
  assert.equal(Companion.analyze('其实我更在意的是，妈妈好像只关心分数，不关心我。', 'low').primaryTheme, 'family');
});

test('没有主题词时按所选心情兜底', () => {
  assert.equal(Companion.analyze('唉，就是有点难受。', 'tired').primaryTheme, 'fatigue');
  assert.equal(Companion.analyze('唉，就是有点难受。', 'confused').primaryTheme, 'future');
  assert.equal(Companion.analyze('唉，就是有点难受。', 'irritated').primaryTheme, 'anger');
  assert.equal(Companion.analyze('唉，就是有点难受。', 'mixed').primaryTheme, 'mixed');
});

console.log('\n[3] 回信结构与三种回复方式');
test('第一封回信包含昵称、具体回应与落款', () => {
  const r = reply('这次月考我又退步了。回家以后妈妈只问了我的排名，没有问我累不累。', { mode: 'sort' });
  assert.match(r.content, /小满/);
  assert.match(r.content, /月考/);
  assert.ok(r.content.trim().endsWith('—— 纸鸢'));
  assert.equal(r.meta.engine, 'local');
  assert.equal(r.meta.mode, 'sort');
  assert.equal(r.meta.isFollowUp, false);
});

test('“先听我说”不给行动建议，“帮我理一理”给新视角，“给点小建议”给一个小行动', () => {
  const text = '这次月考我又退步了。回家以后妈妈只问了我的排名，没有问我累不累，感觉自己怎么努力都没用。';
  const listen = reply(text, { mode: 'listen' }).content;
  const sort = reply(text, { mode: 'sort' }).content;
  const suggest = reply(text, { mode: 'suggest' }).content;
  const lead = /(如果愿意，可以试一个很小、不会为难自己的动作|不用马上做到，但如果有一点点力气，可以试试看|给你一个小小的、可选的小建议)/;
  assert.ok(!lead.test(listen), 'listen 模式不应该出现行动建议');
  assert.ok(!lead.test(sort), 'sort 模式不应该出现行动建议');
  assert.ok(lead.test(suggest), 'suggest 模式应该包含行动建议');
  assert.notEqual(listen, sort);
  assert.notEqual(sort, suggest);
  assert.ok(listen.length > 120 && suggest.length > 180);
});

test('积极回信不出现用于低落情绪的“混乱”套话', () => {
  const r = reply('今天体育课测八百米，我居然跑进了及格线！超级开心！', { mood: 'happy', mode: 'listen' });
  assert.ok(!r.content.includes('很多人在这样的时刻都会觉得混乱'));
  assert.ok(r.content.includes('开心'));
});

test('后续来信有更短的承接，不重复开头长问候', () => {
  const r = reply('其实我更在意的是，妈妈好像只关心分数。', { mood: 'low', mode: 'listen', isFollowUp: true });
  assert.ok(!r.content.startsWith('嗨，小满') && !r.content.startsWith('收到你的信了，小满'));
  assert.ok(/^(我在|谢谢你愿意再多说一点|嗯，我接着|我看到了)/.test(r.content));
});

test('同一主题的后续回信会尽量换一种说法，避免整段重复', () => {
  const text = '这次月考我又退步了，回家以后妈妈只问了我的排名。';
  const first = reply(text, { mode: 'suggest' });
  const second = reply(text, { mode: 'suggest', isFollowUp: true, previousReplies: [first.content] });
  const firstParagraphs = first.content.split('\n\n').map((p) => p.trim()).filter(Boolean);
  const secondParagraphs = second.content.split('\n\n').map((p) => p.trim()).filter(Boolean);
  const shared = firstParagraphs.filter((p) => p !== '—— 纸鸢' && secondParagraphs.includes(p));
  assert.equal(shared.length, 0, '后续回信不应整段复用上一封回信');
});

console.log('\n[4] 安全优先的固定回应');
test('危机回信不会混入普通学业建议，并指向现实支持', () => {
  for (const mode of ['listen', 'sort', 'suggest']) {
    const r = reply('这次月考没考好，我不想活了。', { mode });
    assert.equal(r.meta.priority, 'crisis');
    assert.equal(r.meta.safety.crisis, true);
    assert.match(r.content, /你现在的安全/);
    assert.match(r.content, /信任的成年人/);
    assert.match(r.content, /120 或 110/);
    assert.ok(!r.content.includes('错题'), '危机时不应该给学业小建议');
    assert.ok(r.content.trim().endsWith('—— 纸鸢'));
  }
});

test('伤害回信明确“不是你的错”，并给出可信成人/报警/12355 路径', () => {
  const r = reply('我爸昨天打我了，身上还有伤。');
  assert.equal(r.meta.priority, 'harm');
  assert.match(r.content, /不是你的错/);
  assert.match(r.content, /110/);
  assert.match(r.content, /120/);
  assert.match(r.content, /12355/);
});

test('经历危机后继续来信时，会承接“你还在”而不重复说教', () => {
  const r = reply('谢谢你，我现在好一点了。', {
    isFollowUp: true,
    priorSafety: { crisis: true, harm: false, bullying: false }
  });
  assert.equal(r.meta.priority, undefined);
  assert.ok(/看到你还在|我在。谢谢你/.test(r.content));
});

test('校园欺凌只在第一次回应里追加支持提示，避免反复说教', () => {
  const first = reply('同学总是孤立我，还在群里嘲笑我。', { priorSafety: { bullying: false } });
  assert.ok(first.content.includes('12355'));
  assert.equal(first.meta.theme, 'bullying');
  assert.equal(first.meta.themeLabel, '被欺负与被排挤');
  const later = reply('今天他们又在群里说我了。', {
    isFollowUp: true,
    priorSafety: { crisis: false, harm: false, bullying: true }
  });
  assert.ok(!later.content.includes('12355'));
});

test('危机之后表示“好多了”会得到专门承接，而不是继续套用低落模板', () => {
  const r = reply('谢谢你，我现在感觉好多了。', {
    mood: 'calm',
    isFollowUp: true,
    priorSafety: { crisis: true, harm: false, bullying: false }
  });
  assert.match(r.content, /松了一口气/);
  assert.match(r.content, /情绪有时候会来回波动/);
  assert.ok(!r.content.includes('那种被它占着心的感觉，是真实的'));
});

console.log('\n[5] 大模型消息构造');
test('OpenAI 兼容消息包含系统提示、历史与当前方式', () => {
  const messages = Companion.buildApiMessages({
    history: [
      { role: 'user', content: '今天考试没考好。' },
      { role: 'assistant', content: '收到你的信了。' },
      { role: 'user', content: '其实我更怕妈妈失望。' }
    ],
    mode: 'suggest',
    moodLabel: '低落'
  });
  assert.equal(messages[0].role, 'system');
  assert.ok(messages[0].content.includes('纸鸢'));
  assert.ok(messages[0].content.includes('给点小建议'));
  assert.equal(messages[1].role, 'user');
  assert.equal(messages[2].role, 'assistant');
  assert.ok(messages[3].content.includes('【当前心情】低落'));
  assert.ok(messages[3].content.includes('其实我更怕妈妈失望。'));
});

console.log(`\n全部通过：${passed} 项`);
