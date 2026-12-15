(function (root) {
  'use strict';

  const moods = [
    { id: 'happy', label: '开心', color: '#D39A36', soft: '#FAEFD8', note: '想把这一刻多留一会儿' },
    { id: 'calm', label: '平静', color: '#5E9385', soft: '#E5EFEA', note: '像一片没有风的湖面' },
    { id: 'low', label: '低落', color: '#6B84A5', soft: '#E7EEF7', note: '心里像下着一场小雨' },
    { id: 'anxious', label: '焦虑', color: '#C1864F', soft: '#F7ECDF', note: '脑子里有很多停不下来的声音' },
    { id: 'irritated', label: '烦躁', color: '#C76759', soft: '#F8E5E0', note: '像有什么在心里烧着' },
    { id: 'tired', label: '疲惫', color: '#897F72', soft: '#F0EBE3', note: '电量只剩最后一点点' },
    { id: 'confused', label: '迷茫', color: '#8975A2', soft: '#EEE8F6', note: '像站在有很多岔路的路口' },
    { id: 'mixed', label: '复杂', color: '#AE6D7D', soft: '#F5E7EB', note: '开心和难过，好像可以同时存在' }
  ];

  const avatars = [
    { id: 'kite', label: '小风筝', bg: '#F5DED0' },
    { id: 'cat', label: '小猫', bg: '#F4E5C9' },
    { id: 'bear', label: '小熊', bg: '#E7DFD0' },
    { id: 'rabbit', label: '小兔', bg: '#F5E2E3' },
    { id: 'whale', label: '小鲸', bg: '#DCE9EE' },
    { id: 'sprout', label: '小芽', bg: '#E0EBDD' }
  ];

  const modes = [
    {
      id: 'listen',
      label: '先听我说',
      short: '只被听见',
      hint: '先不急着给建议，只把你的感受接住。'
    },
    {
      id: 'sort',
      label: '帮我理一理',
      short: '梳理一下',
      hint: '陪你分辨情绪和想法，换一个角度看这件事。'
    },
    {
      id: 'suggest',
      label: '给点小建议',
      short: '一个小行动',
      hint: '在接住你的同时，给一个很小、做得到的行动。'
    }
  ];

  const starters = [
    '今天有件事一直堵在心里，想找个人说说……',
    '我其实很想对一个人说……',
    '今天的心情有点复杂，因为……',
    '我不知道该从哪里讲起，就先从今天最难忘的一刻说起吧。',
    '其实我等这句话，已经等了很久：'
  ];

  const samples = [
    {
      tag: '学业压力',
      mood: 'low',
      mode: 'sort',
      text: '这次月考我又退步了。回家以后妈妈只问了排名，没有问我累不累。我明明每天都有认真写作业，可成绩还是上不去，感觉自己怎么努力都没用。'
    },
    {
      tag: '朋友之间',
      mood: 'low',
      mode: 'listen',
      text: '最近我发现自己好像被好朋友慢慢疏远了。她们建了新的群没有拉我，下课也总是走在一起。我不知道自己做错了什么，也不敢去问，怕一问就显得我很计较。'
    },
    {
      tag: '和家里吵架',
      mood: 'irritated',
      mode: 'listen',
      text: '今天又和妈妈吵架了。她总说“别人家的孩子”怎样怎样，我说什么她都说是顶嘴。其实我只是想让她听我把话说完，可她根本不想听。'
    },
    {
      tag: '一件开心的小事',
      mood: 'happy',
      mode: 'listen',
      text: '今天体育课测八百米，我居然跑进了及格线！虽然跑完腿都在抖，但这是我第一次没有中途停下来。放学路上我一直在偷偷笑，又有点不好意思告诉别人。'
    },
    {
      tag: '说不清的迷茫',
      mood: 'confused',
      mode: 'sort',
      text: '最近大家都在讨论以后要选什么科、考什么大学，我却一点想法都没有。看到别人目标那么明确，我就觉得自己是不是太没用了，连未来都不知道该往哪里走。'
    }
  ];

  const quotes = [
    { text: '你不需要总是坚强，才可以被喜欢。', by: '纸鸢手记' },
    { text: '情绪不是敌人，它只是来提醒你：有些需要值得被看见。', by: '纸鸢手记' },
    { text: '今天没做好也没关系，明天还可以从一件小事开始。', by: '纸鸢手记' },
    { text: '慢慢来，也是一种前进。', by: '纸鸢手记' },
    { text: '你可以一边害怕，一边勇敢。', by: '纸鸢手记' },
    { text: '不必急着变得更好，先好好地待在这里。', by: '纸鸢手记' },
    { text: '有些话说不出口，写下来，也算数。', by: '纸鸢手记' },
    { text: '你的感受不需要通过别人的同意，才算真的。', by: '纸鸢手记' },
    { text: '允许自己休息，不是在偷懒，是在续航。', by: '纸鸢手记' },
    { text: '被理解是一件很幸运的事，被自己理解也是。', by: '纸鸢手记' },
    { text: '今天的你，已经带着很多没说过的心事，走了很远。', by: '纸鸢手记' },
    { text: '不用把每一件事都想明白，先照顾好此刻的自己。', by: '纸鸢手记' },
    { text: '你值得被认真听见，而不是被急着下结论。', by: '纸鸢手记' },
    { text: '长大不是不再难过，而是慢慢学会怎么陪自己度过。', by: '纸鸢手记' }
  ];

  const groundingSteps = [
    {
      sense: '看见',
      count: 5,
      numeral: '5',
      prompt: '慢慢看一看四周，找到 5 样你能看见的东西。',
      placeholder: '比如：窗外的树、水杯上的花纹…'
    },
    {
      sense: '触摸',
      count: 4,
      numeral: '4',
      prompt: '感受 4 样此刻能碰到的东西，注意它们的温度和质地。',
      placeholder: '比如：椅子的靠背、衣服的布料…'
    },
    {
      sense: '听见',
      count: 3,
      numeral: '3',
      prompt: '安静几秒，留意 3 种此刻能听见的声音。',
      placeholder: '比如：风扇声、远处的车声…'
    },
    {
      sense: '闻到',
      count: 2,
      numeral: '2',
      prompt: '找到 2 种此刻能闻到的气味，或者空气里的味道。',
      placeholder: '比如：洗衣液的味道、雨后的空气…'
    },
    {
      sense: '尝到',
      count: 1,
      numeral: '1',
      prompt: '留意 1 种此刻能尝到的味道，也可以喝一口水。',
      placeholder: '比如：水的味道、薄荷糖的清凉…'
    }
  ];

  const support = {
    hotlines: [
      {
        number: '12356',
        tel: '12356',
        name: '全国心理援助热线',
        desc: '国家卫健委统一设置的心理咨询与危机干预热线'
      },
      {
        number: '400-161-9995',
        tel: '4001619995',
        name: '希望24热线',
        desc: '7×24 小时生命危机干预热线'
      },
      {
        number: '12355',
        tel: '12355',
        name: '12355 青少年服务台',
        desc: '面向青少年的心理疏导、法律咨询与成长支持'
      }
    ],
    emergency: [
      { label: '120', name: '急救', tel: '120' },
      { label: '110', name: '报警', tel: '110' }
    ]
  };

  const replyModeLabels = {
    listen: '先听我说',
    sort: '帮我理一理',
    suggest: '给点小建议'
  };

  root.ZhiyuanData = {
    moods,
    avatars,
    modes,
    starters,
    samples,
    quotes,
    groundingSteps,
    support,
    replyModeLabels
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
