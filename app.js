/*
 * 纸鸢信箱 · 应用主程序
 * 纯原生 JavaScript 单页应用，无构建步骤、无外部依赖。
 * 数据默认只写入当前浏览器的 localStorage。
 */
(function () {
  'use strict';

  const Data = window.ZhiyuanData;
  const Companion = window.ZhiyuanCompanion;

  const KEYS = {
    profile: 'zhiyuan.profile.v1',
    letters: 'zhiyuan.letters.v1',
    contacts: 'zhiyuan.contacts.v1',
    settings: 'zhiyuan.settings.v1'
  };

  const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  const MONTHS_EN = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  const REDUCED_MOTION = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
  const SPEECH_SUPPORTED = !!(window.SpeechRecognition || window.webkitSpeechRecognition);

  const BREATH_PHASES = [
    { id: 'inhale', label: '吸气', seconds: 4, hint: '用鼻子慢慢吸' },
    { id: 'hold', label: '停留', seconds: 2, hint: '轻轻屏住' },
    { id: 'exhale', label: '呼气', seconds: 6, hint: '用嘴巴缓缓呼' }
  ];

  const FILTERS = [
    { id: 'all', label: '全部', test: function () { return true; } },
    {
      id: 'warm',
      label: '需要抱抱',
      test: function (letter) { return ['low', 'anxious', 'irritated', 'tired', 'confused', 'mixed'].indexOf(letter.mood) !== -1; }
    },
    { id: 'bright', label: '亮晶晶', test: function (letter) { return letter.mood === 'happy'; } },
    { id: 'calm', label: '平静', test: function (letter) { return letter.mood === 'calm'; } }
  ];

  const CONTACT_RELATIONS = ['妈妈', '爸爸', '老师', '心理老师', '好朋友', '其他关心我的人'];

  let storageOk = true;
  let storageIssueShown = false;
  let activeModal = null;
  let breathTimers = [];
  let breathInterval = null;
  let speechRecognition = null;
  let speechActive = false;
  let speechBase = '';
  let confirmCallback = null;
  let pendingFocus = null;

  const generating = new Set();
  const state = {
    profile: null,
    letters: [],
    contacts: [],
    settings: defaultSettings(),
    route: { name: 'write', id: null },
    welcomeAvatar: 'kite',
    draft: { mood: null, mode: 'listen', text: '' },
    threadDrafts: {},
    sampleIndex: 0,
    inboxFilter: 'all',
    scrollToEnd: false,
    modalProfileAvatar: 'kite',
    tools: {
      tab: 'breath',
      breath: initialBreathState(),
      grounding: initialGroundingState(),
      reframe: initialReframeState()
    }
  };

  /* ------------------------------------------------------------------ *
   * 基础工具
   * ------------------------------------------------------------------ */
  function $(selector, root) { return (root || document).querySelector(selector); }
  function $$(selector, root) { return Array.from((root || document).querySelectorAll(selector)); }

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function icon(name, extraClass) {
    return `<svg class="icon${extraClass ? ' ' + extraClass : ''}" aria-hidden="true" focusable="false"><use href="#i-${name}"/></svg>`;
  }

  function uid(prefix) {
    const random = (window.crypto && window.crypto.randomUUID)
      ? window.crypto.randomUUID().replace(/-/g, '').slice(0, 12)
      : Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
    return `${prefix || 'id'}_${random}`;
  }

  function pad2(n) { return String(n).padStart(2, '0'); }

  function dateKey(ts) {
    const d = new Date(ts);
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }

  function sameDay(a, b) {
    const da = new Date(a);
    const db = new Date(b);
    return da.getFullYear() === db.getFullYear() && da.getMonth() === db.getMonth() && da.getDate() === db.getDate();
  }

  function formatDateCN(ts) {
    const d = new Date(ts);
    return `${d.getMonth() + 1}月${d.getDate()}日`;
  }

  function formatFullDate(ts) {
    const d = new Date(ts);
    return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 · ${WEEKDAYS[d.getDay()]}`;
  }

  function formatThreadTime(ts) {
    const d = new Date(ts);
    return `${d.getMonth() + 1}月${d.getDate()}日 ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  }

  function formatShortTime(ts) {
    const d = new Date(ts);
    const now = new Date();
    if (sameDay(d, now)) return `今天 ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
    const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
    if (sameDay(d, yesterday)) return `昨天 ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
    if (d.getFullYear() === now.getFullYear()) return `${d.getMonth() + 1}月${d.getDate()}日`;
    return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
  }

  function greetingByHour() {
    const h = new Date().getHours();
    if (h < 5) return '夜深了';
    if (h < 11) return '早上好';
    if (h < 14) return '中午好';
    if (h < 18) return '下午好';
    return '晚上好';
  }

  function makeExcerpt(text, maxLength) {
    const clean = String(text || '').replace(/\s+/g, ' ').trim();
    const chars = Array.from(clean);
    if (chars.length <= maxLength) return clean;
    return chars.slice(0, maxLength).join('') + '…';
  }

  function sleep(ms) { return new Promise(function (resolve) { setTimeout(resolve, ms); }); }

  function telHref(phone) {
    return 'tel:' + String(phone || '').replace(/[^\d+]/g, '');
  }

  function getMood(id) { return Data.moods.find(function (m) { return m.id === id; }) || null; }
  function getAvatar(id) { return Data.avatars.find(function (a) { return a.id === id; }) || Data.avatars[0]; }
  function getMode(id) { return Data.modes.find(function (m) { return m.id === id; }) || Data.modes[0]; }

  function defaultSettings() {
    return {
      apiEnabled: false,
      endpoint: 'https://api.openai.com/v1/chat/completions',
      model: '',
      apiKey: ''
    };
  }

  function initialBreathState() {
    return { running: false, sessionDone: false, phase: 'idle', phaseIndex: 0, cycle: 0, cyclesTotal: 3, secondsLeft: 0, checkin: null, status: '准备好了就开始' };
  }

  function initialGroundingState() {
    return { step: 0, items: [[], [], [], [], []], draft: '', done: false, checkin: null };
  }

  function initialReframeState() {
    return { step: 0, fields: { thought: '', fact: '', guess: '', friend: '' }, done: false };
  }

  function emptySafety() {
    return { crisis: false, immediate: false, harm: false, harmUrgent: false, bullying: false };
  }

  function mergeSafety(target, safety) {
    if (!target || !safety) return target;
    target.crisis = !!(target.crisis || safety.crisis);
    target.immediate = !!(target.immediate || safety.immediate);
    target.harm = !!(target.harm || safety.harm);
    target.harmUrgent = !!(target.harmUrgent || safety.harmUrgent);
    target.bullying = !!(target.bullying || safety.bullying);
    return target;
  }

  /* ------------------------------------------------------------------ *
   * 图标插画：心情脸、头像、邮票、空状态
   * ------------------------------------------------------------------ */
  const MOOD_ART = {
    happy: '<path d="M15 21.5c1.6-1.9 4-1.9 5.6 0M27.4 21.5c1.6-1.9 4-1.9 5.6 0"/><path d="M15 28.5c2.3 5 5.4 7.2 9 7.2s6.7-2.2 9-7.2"/><circle cx="12.8" cy="29" r="2" fill="currentColor" opacity=".18" stroke="none"/><circle cx="35.2" cy="29" r="2" fill="currentColor" opacity=".18" stroke="none"/>',
    calm: '<path d="M15 22.2c1.7 1.7 3.9 1.7 5.6 0M27.4 22.2c1.7 1.7 3.9 1.7 5.6 0"/><path d="M19 30c2.8 2.5 7.2 2.5 10 0"/>',
    low: '<path d="M15 18.5l4 1.2M33 18.5l-4 1.2"/><circle cx="18" cy="23" r="1.3" fill="currentColor" stroke="none"/><circle cx="30" cy="23" r="1.3" fill="currentColor" stroke="none"/><path d="M17 35c2.5-3.4 5-4.2 7-4.2s4.5.8 7 4.2"/>',
    anxious: '<path d="M14.5 18.5l5 1M33.5 18.5l-5 1"/><circle cx="18" cy="23" r="2.2"/><circle cx="30" cy="23" r="2.2"/><path d="M16 32.5c2-2.4 4-2.4 6 0s4 2.4 6 0 3-1.8 4-0.6"/>',
    irritated: '<path d="M14 18l6 2.4M34 18l-6 2.4"/><circle cx="18" cy="23" r="1.3" fill="currentColor" stroke="none"/><circle cx="30" cy="23" r="1.3" fill="currentColor" stroke="none"/><path d="M17 35c2.8-3 5.3-3.8 7-3.8s4.2.8 7 3.8"/><path d="M38 12c1 .8 1.5 1.8 1.5 3"/>',
    tired: '<path d="M14 22h7M27 22h7"/><path d="M19 32.5h10"/><path d="M15 17.5c2 .6 4 .6 6 0M27 17.5c2 .6 4 .6 6 0" opacity=".55"/>',
    confused: '<path d="M13.5 18.5c2-1.5 4-1.5 6 0"/><circle cx="18" cy="23" r="1.3" fill="currentColor" stroke="none"/><circle cx="30" cy="22" r="2.4"/><path d="M18 32c2 2 4 2 6 0s4-2 6 0"/>',
    mixed: '<path d="M15 21.8c1.6-1.9 4-1.9 5.6 0"/><circle cx="30" cy="23" r="1.4" fill="currentColor" stroke="none"/><path d="M16.5 32c2.6 3.6 6.1 4.5 8.4 3.7 1.6-.6 2.8-1.8 3.6-3.7"/><path d="M15 36.5c3.6 1.2 7.2 1.2 10.6-.2" opacity=".5"/>'
  };

  function moodFace(id) {
    const art = MOOD_ART[id] || MOOD_ART.calm;
    return `<svg class="mood-face" viewBox="0 0 48 48" aria-hidden="true" focusable="false"><circle cx="24" cy="24" r="22" fill="currentColor" opacity=".1"/><circle cx="24" cy="24" r="22" fill="none" stroke="currentColor" stroke-width="1.5" opacity=".18"/><g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${art}</g></svg>`;
  }

  const AVATAR_ART = {
    kite: '<path d="M32 9 50 29 32 51 14 29Z" fill="#D9775B"/><path d="M32 9 50 29 32 51Z" fill="#EFAD96"/><path d="M32 9v42M14 29h36" fill="none" stroke="#FFF8EC" stroke-width="1.6" opacity=".9"/><path d="M32 51c2 5 7 5 4 10" fill="none" stroke="#E7B04A" stroke-width="2" stroke-linecap="round"/><path d="m35.5 56 4 1.5-3.4 2.8" fill="none" stroke="#E7B04A" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>',
    cat: '<path d="M16 27 15 12l12 8M48 27l1-15-12 8" fill="#EBC98E" stroke="#8A6B3F" stroke-width="1.6" stroke-linejoin="round"/><path d="m18 23-1-7 6 4M46 23l1-7-6 4" fill="#F4D7B0"/><ellipse cx="32" cy="35" rx="18" ry="16" fill="#F2D49C" stroke="#8A6B3F" stroke-width="1.6"/><circle cx="25" cy="33" r="1.7" fill="#5C492E"/><circle cx="39" cy="33" r="1.7" fill="#5C492E"/><path d="m29 38 3 2 3-2" fill="none" stroke="#5C492E" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M32 40c0 2-1.5 3-3 3M32 40c0 2 1.5 3 3 3M14 36l7 1M14 41l7-1M50 36l-7 1M50 41l-7-1" fill="none" stroke="#8A6B3F" stroke-width="1.4" stroke-linecap="round"/>',
    bear: '<circle cx="16" cy="19" r="7" fill="#C7A376" stroke="#7A5B3A" stroke-width="1.6"/><circle cx="48" cy="19" r="7" fill="#C7A376" stroke="#7A5B3A" stroke-width="1.6"/><circle cx="16" cy="19" r="3.4" fill="#E7C7A2"/><circle cx="48" cy="19" r="3.4" fill="#E7C7A2"/><circle cx="32" cy="35" r="18" fill="#D8B68B" stroke="#7A5B3A" stroke-width="1.6"/><ellipse cx="32" cy="41" rx="10" ry="8" fill="#F0DDC4"/><circle cx="25" cy="32" r="1.7" fill="#5B422B"/><circle cx="39" cy="32" r="1.7" fill="#5B422B"/><ellipse cx="32" cy="38" rx="3" ry="2.2" fill="#5B422B"/><path d="M32 40v3M32 43c-1.5 2-4 2-5 0M32 43c1.5 2 4 2 5 0" fill="none" stroke="#5B422B" stroke-width="1.4" stroke-linecap="round"/>',
    rabbit: '<ellipse cx="23" cy="18" rx="5.5" ry="13" transform="rotate(-8 23 18)" fill="#F6E9E5" stroke="#A7767E" stroke-width="1.6"/><ellipse cx="41" cy="18" rx="5.5" ry="13" transform="rotate(8 41 18)" fill="#F6E9E5" stroke="#A7767E" stroke-width="1.6"/><path d="M23 13c0 5 0 9-1 12M41 13c0 5 0 9 1 12" fill="none" stroke="#EFC3CA" stroke-width="2.4" stroke-linecap="round"/><circle cx="32" cy="36" r="17" fill="#F8EFEC" stroke="#A7767E" stroke-width="1.6"/><circle cx="25" cy="34" r="1.7" fill="#5D4147"/><circle cx="39" cy="34" r="1.7" fill="#5D4147"/><path d="m30 39 2 1.8 2-1.8" fill="#D8949D"/><path d="M32 41v2M32 43c-1.5 2-4 2-4.5 0M32 43c1.5 2 4 2 4.5 0" fill="none" stroke="#895B63" stroke-width="1.4" stroke-linecap="round"/><circle cx="20" cy="40" r="2.2" fill="#F2BCC3" opacity=".7"/><circle cx="44" cy="40" r="2.2" fill="#F2BCC3" opacity=".7"/>',
    whale: '<path d="M9 34c0-10 9-18 22-18 10 0 17 5 20 11l9-7-2 11 2 10-10-7c-4 7-11 11-20 11C16 45 9 42 9 34Z" fill="#7EADBF" stroke="#426D80" stroke-width="1.6" stroke-linejoin="round"/><path d="M15 40c8 4 22 5 34 0-4 5-10 8-18 8-7 0-12-3-16-8Z" fill="#CDE0E8" opacity=".8"/><circle cx="24" cy="31" r="2" fill="#2E4B59"/><path d="M13 36c3 1.6 6 1.6 9 0" fill="none" stroke="#426D80" stroke-width="1.4" stroke-linecap="round"/><path d="M25 13c0-4 2-6 2-8M25 13c-3-4-6-4-8-3M25 13c3-4 6-4 8-3" fill="none" stroke="#6E9FB2" stroke-width="1.7" stroke-linecap="round"/>',
    sprout: '<path d="M32 25c-1-9 5-14 13-14 0 9-5 14-13 14Z" fill="#86AA7B" stroke="#4E6C48" stroke-width="1.5" stroke-linejoin="round"/><path d="M32 27c-8 0-13-4-14-11 8 0 13 4 14 11Z" fill="#9BBD8F" stroke="#4E6C48" stroke-width="1.5" stroke-linejoin="round"/><path d="M32 29v10" fill="none" stroke="#4E6C48" stroke-width="2" stroke-linecap="round"/><circle cx="32" cy="43" r="13" fill="#CFE1C2" stroke="#4E6C48" stroke-width="1.6"/><circle cx="27" cy="42" r="1.5" fill="#374B33"/><circle cx="37" cy="42" r="1.5" fill="#374B33"/><path d="M28 47c2.5 2.2 5.5 2.2 8 0" fill="none" stroke="#374B33" stroke-width="1.5" stroke-linecap="round"/>'
  };

  function avatarHtml(id, extraClass) {
    const avatar = getAvatar(id);
    return `<span class="avatar${extraClass ? ' ' + extraClass : ''}" style="background:${avatar.bg}" role="img" aria-label="${esc(avatar.label)}"><svg viewBox="0 0 64 64" aria-hidden="true" focusable="false">${AVATAR_ART[avatar.id] || AVATAR_ART.kite}</svg></span>`;
  }

  function buildAvatarPicker(selected, context) {
    return Data.avatars.map(function (avatar) {
      const active = selected === avatar.id;
      return `<button type="button" class="avatar-option${active ? ' is-active' : ''}" role="radio" aria-checked="${active}" data-action="pick-avatar" data-context="${context}" data-avatar="${avatar.id}" aria-label="${esc(avatar.label)}">${avatarHtml(avatar.id)}<span class="avatar-option__name">${esc(avatar.label)}</span><span class="avatar-option__check">${icon('check')}</span></button>`;
    }).join('');
  }

  function replyStampSvg() {
    return `<svg viewBox="0 0 72 86" aria-hidden="true" focusable="false"><rect x="3" y="3" width="66" height="80" rx="5" fill="#FBF3E3" stroke="#D9C8AE" stroke-width="1.4" stroke-dasharray="3.2 3.2"/><rect x="9" y="9" width="54" height="68" rx="2.5" fill="none" stroke="#E4D7C2" stroke-width="1"/><circle cx="49" cy="27" r="11" fill="#F2C56E" opacity=".85"/><path d="M33 18 45 33 33 52 21 33Z" fill="#DD7C61"/><path d="M33 18 45 33 33 52Z" fill="#F0AE96"/><path d="M33 18v34M21 33h24" fill="none" stroke="#FBF3E3" stroke-width="1.4" opacity=".9"/><path d="M33 52c2 6 7 6 5 12" fill="none" stroke="#D9A23E" stroke-width="1.8" stroke-linecap="round"/><path d="M20 65h26M20 70h17" stroke="#D9C8AE" stroke-width="1.5" stroke-linecap="round"/></svg>`;
  }

  const EMPTY_ART = `<svg class="empty-art" viewBox="0 0 240 160" aria-hidden="true" focusable="false">
    <ellipse cx="120" cy="136" rx="88" ry="12" fill="#E8DFD0" opacity=".7"/>
    <circle cx="184" cy="44" r="24" fill="#F4D9B8" opacity=".8"/>
    <path d="M48 116c11-32 42-62 92-60 5 24-8 66-68 74-9 1-18-4-24-14Z" fill="#DCE8DF"/>
    <path d="M75 117C96 86 122 67 152 57" fill="none" stroke="#7FA193" stroke-width="2" stroke-linecap="round"/>
    <path d="M104 88c-2-10 6-18 16-18 0 10-6 17-16 18ZM118 76c7-4 15-2 19 6-8 4-15 2-19-6Z" fill="#9BB9A8"/>
    <g transform="translate(124 78) rotate(-5)">
      <rect x="0" y="0" width="72" height="48" rx="7" fill="#FFFBF3" stroke="#C8B79E" stroke-width="1.6"/>
      <path d="M2 6 36 30 70 6" fill="none" stroke="#C8B79E" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
      <circle cx="59" cy="37" r="6" fill="#E68368" opacity=".85"/>
      <path d="M59 31v12M53 37h12" stroke="#FFF8EC" stroke-width="1.2" opacity=".9"/>
    </g>
    <path d="M170 76c3-4 7-4 10 0s7 4 10 0" fill="none" stroke="#8AA297" stroke-width="1.6" stroke-linecap="round" opacity=".7"/>
    <circle cx="42" cy="58" r="2.2" fill="#EABE6C" opacity=".8"/>
    <circle cx="206" cy="94" r="1.8" fill="#D98A70" opacity=".6"/>
    <circle cx="96" cy="38" r="1.6" fill="#8AA297" opacity=".55"/>
  </svg>`;

  const HERO_ART = `<svg viewBox="0 0 520 330" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
    <defs>
      <linearGradient id="heroSky" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="#F7DCC3"/><stop offset=".52" stop-color="#EBE5D5"/><stop offset="1" stop-color="#C9DCD6"/>
      </linearGradient>
      <radialGradient id="heroSun" cx=".5" cy=".5" r=".5">
        <stop offset="0" stop-color="#F6CE7B" stop-opacity=".9"/><stop offset=".55" stop-color="#F6CE7B" stop-opacity=".25"/><stop offset="1" stop-color="#F6CE7B" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="520" height="330" fill="url(#heroSky)"/>
    <circle cx="420" cy="76" r="92" fill="url(#heroSun)"/>
    <circle cx="420" cy="76" r="32" fill="#F2C56E" opacity=".95"/>
    <g fill="#FFFDF8" opacity=".68">
      <ellipse cx="112" cy="78" rx="54" ry="17"/><ellipse cx="142" cy="64" rx="31" ry="15"/><ellipse cx="84" cy="68" rx="25" ry="11"/>
      <ellipse cx="246" cy="166" rx="46" ry="12" opacity=".55"/><ellipse cx="274" cy="156" rx="25" ry="10" opacity=".55"/>
      <ellipse cx="468" cy="190" rx="42" ry="11" opacity=".5"/>
    </g>
    <g fill="none" stroke="#556D67" stroke-width="1.6" stroke-linecap="round" opacity=".5">
      <path d="M64 128c4-5 8-5 12 0s8 5 12 0"/><path d="M98 117c3-4 6-4 9 0s6 4 9 0"/>
    </g>
    <path d="M0 262C70 228 130 236 196 258s108 44 196 10 96-30 128-16v78H0Z" fill="#A9C5B7"/>
    <path d="M0 288c80-26 152-16 230 4s130 26 216-4 54-10 74-2v44H0Z" fill="#7FA595"/>
    <path d="M0 310c96-18 170-10 250 2s138 18 270-10v28H0Z" fill="#5F8779"/>
    <g fill="none" stroke="#F5EEDF" stroke-width="1.2" opacity=".35">
      <path d="M28 306c40-10 86-10 124-2"/><path d="M300 312c46-8 88-6 130 2"/>
    </g>
    <g fill="#F4C56B" opacity=".82">
      <circle cx="86" cy="282" r="2.4"/><circle cx="110" cy="292" r="1.6"/><circle cx="448" cy="290" r="2.2"/><circle cx="468" cy="296" r="1.5"/>
    </g>
    <g>
      <path d="M333 204C264 231 180 264 58 320" fill="none" stroke="#4D625D" stroke-width="1.2" opacity=".42"/>
      <g transform="translate(356 112) rotate(15)">
        <g class="hero-kite">
          <path d="M0 -72 52 0 0 92 -52 0Z" fill="#DA775C"/>
          <path d="M0 -72 52 0 0 92Z" fill="#F0AC94"/>
          <path d="M0 -72V92M-52 0H52" fill="none" stroke="#FFF9ED" stroke-width="1.8" opacity=".9"/>
          <path d="M0 92c12 26 36 30 27 54S0 172 9 202" fill="none" stroke="#E9B552" stroke-width="2.2" stroke-linecap="round"/>
          <path d="m31 136 12 5-10 8M23 166l-12 4 8 8M9 194l10 5-9 7" fill="none" stroke="#E9B552" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
        </g>
      </g>
    </g>
    <g fill="#FFF9EE" opacity=".7">
      <circle cx="466" cy="38" r="2"/><circle cx="286" cy="46" r="1.5"/><circle cx="212" cy="108" r="1.8"/><circle cx="52" cy="176" r="1.4"/>
    </g>
  </svg>`;

  /* ------------------------------------------------------------------ *
   * 存储
   * ------------------------------------------------------------------ */
  function testStorage() {
    try {
      const key = '__zhiyuan_test__';
      window.localStorage.setItem(key, '1');
      window.localStorage.removeItem(key);
      return true;
    } catch (error) {
      return false;
    }
  }

  function readJSON(key, fallback) {
    if (!storageOk) return fallback;
    try {
      const raw = window.localStorage.getItem(key);
      if (!raw) return fallback;
      return JSON.parse(raw);
    } catch (error) {
      return fallback;
    }
  }

  function writeJSON(key, value) {
    if (!storageOk) return false;
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (error) {
      storageOk = false;
      if (!storageIssueShown) {
        storageIssueShown = true;
        setTimeout(function () {
          toast('浏览器没有允许保存数据，本次内容只在当前页面有效。', { tone: 'error', duration: 5000 });
        }, 0);
      }
      return false;
    }
  }

  function saveProfile() { return writeJSON(KEYS.profile, state.profile); }
  function saveLetters() { return writeJSON(KEYS.letters, state.letters); }
  function saveContacts() { return writeJSON(KEYS.contacts, state.contacts); }
  function saveSettings() { return writeJSON(KEYS.settings, state.settings); }

  function isValidLetter(letter) {
    return letter && typeof letter === 'object' && letter.id && Array.isArray(letter.messages) && typeof letter.createdAt === 'number';
  }

  function normalizeLetter(letter) {
    return {
      id: String(letter.id),
      createdAt: Number(letter.createdAt) || Date.now(),
      updatedAt: Number(letter.updatedAt) || Number(letter.createdAt) || Date.now(),
      mood: typeof letter.mood === 'string' ? letter.mood : null,
      mode: typeof letter.mode === 'string' ? letter.mode : 'listen',
      status: letter.status === 'pending' ? 'pending' : 'ready',
      safety: mergeSafety(emptySafety(), letter.safety || {}),
      messages: letter.messages
        .filter(function (m) { return m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string'; })
        .map(function (m) {
          return {
            id: m.id || uid('msg'),
            role: m.role,
            content: m.content,
            createdAt: Number(m.createdAt) || Date.now(),
            meta: m.meta && typeof m.meta === 'object' ? m.meta : undefined
          };
        }),
      feedback: letter.feedback && typeof letter.feedback === 'object' ? letter.feedback : null
    };
  }

  function loadState() {
    const profile = readJSON(KEYS.profile, null);
    if (profile && typeof profile.nickname === 'string' && profile.nickname.trim()) {
      state.profile = {
        nickname: profile.nickname.trim().slice(0, 12),
        avatar: AVATAR_ART[profile.avatar] ? profile.avatar : 'kite',
        joinedAt: Number(profile.joinedAt) || Date.now(),
        onboarded: true
      };
    } else {
      state.profile = null;
    }

    const letters = readJSON(KEYS.letters, []);
    state.letters = Array.isArray(letters) ? letters.filter(isValidLetter).map(normalizeLetter) : [];

    const contacts = readJSON(KEYS.contacts, []);
    state.contacts = Array.isArray(contacts)
      ? contacts
        .filter(function (c) { return c && typeof c.name === 'string' && typeof c.phone === 'string'; })
        .slice(0, 3)
        .map(function (c) {
          return {
            id: c.id || uid('contact'),
            name: c.name,
            relation: typeof c.relation === 'string' && c.relation ? c.relation : '关心我的人',
            phone: c.phone
          };
        })
      : [];

    const settings = readJSON(KEYS.settings, null);
    if (settings && typeof settings === 'object') {
      state.settings = {
        apiEnabled: !!settings.apiEnabled,
        endpoint: typeof settings.endpoint === 'string' && settings.endpoint.trim() ? settings.endpoint.trim() : defaultSettings().endpoint,
        model: typeof settings.model === 'string' ? settings.model.trim() : '',
        apiKey: typeof settings.apiKey === 'string' ? settings.apiKey : ''
      };
    }
  }

  /* ------------------------------------------------------------------ *
   * 界面框架：顶栏、导航、路由
   * ------------------------------------------------------------------ */
  function updateChrome() {
    const profile = state.profile;
    const greetingEl = $('#topbar-greeting');
    const dateEl = $('#topbar-date');
    const now = new Date();
    if (greetingEl) greetingEl.textContent = `${greetingByHour()}${profile ? '，' + profile.nickname : ''}`;
    if (dateEl) dateEl.textContent = `${now.getMonth() + 1}月${now.getDate()}日 · ${WEEKDAYS[now.getDay()]}`;

    const topbarAvatar = $('#topbar-avatar');
    if (topbarAvatar) topbarAvatar.innerHTML = avatarHtml(profile ? profile.avatar : 'kite', 'avatar--sm');

    const pill = $('#engine-pill');
    const pillText = $('#engine-pill-text');
    if (pill && pillText) {
      const api = isApiReady();
      pill.classList.toggle('is-api', api);
      pillText.textContent = api ? '大模型陪伴' : '本地陪伴';
      pill.title = api ? '当前由你配置的大模型回信' : '本地陪伴引擎：离线可用，数据不出设备';
    }
    const sidePrivacy = $('#side-privacy-text');
    if (sidePrivacy) {
      sidePrivacy.textContent = isApiReady() ? '匿名使用 · 大模型回信已开启' : '匿名使用 · 数据留在本机';
    }

    const count = state.letters.length;
    $$('[data-nav-count]').forEach(function (el) {
      el.hidden = count === 0;
      el.textContent = count > 99 ? '99+' : String(count);
    });
  }

  function navigateTo(hash) {
    if (window.location.hash === hash) {
      renderRoute();
    } else {
      window.location.hash = hash;
    }
  }

  function parseRoute() {
    const raw = (window.location.hash || '#/write').replace(/^#\/?/, '');
    const parts = raw.split('/').filter(Boolean);
    if (parts[0] === 'thread' && parts[1]) {
      return { name: 'thread', id: decodeURIComponent(parts[1]) };
    }
    if (['write', 'inbox', 'tools', 'me'].indexOf(parts[0]) !== -1) {
      return { name: parts[0], id: null };
    }
    return { name: 'write', id: null };
  }

  function updateNav(route) {
    const activeKey = route.name === 'thread' ? 'inbox' : route.name;
    $$('[data-nav]').forEach(function (el) {
      const active = el.dataset.nav === activeKey;
      el.classList.toggle('is-active', active);
      if (active) el.setAttribute('aria-current', 'page');
      else el.removeAttribute('aria-current');
    });
  }

  function routeTitle(route) {
    switch (route.name) {
      case 'inbox': return '我的信箱';
      case 'thread': return '一封信的往来';
      case 'tools': return '情绪工具箱';
      case 'me': return '我的角落';
      default: return '把心事寄给晚风';
    }
  }

  function renderRoute(options) {
    const opts = options || {};
    const nextRoute = parseRoute();
    const previousRoute = state.route;
    const leavingTools = previousRoute.name === 'tools' && nextRoute.name !== 'tools';
    const toolsResetNeeded = leavingTools;

    if (leavingTools) {
      stopBreathTimers();
    }
    stopSpeech();

    state.route = nextRoute;
    if (toolsResetNeeded) resetToolsState();

    updateNav(nextRoute);
    const root = $('#view');
    root.innerHTML = renderView(nextRoute);
    document.title = `${routeTitle(nextRoute)} · 纸鸢信箱`;
    if (opts.scroll !== false) window.scrollTo(0, 0);
    afterRouteRender(nextRoute);
  }

  function renderView(route) {
    switch (route.name) {
      case 'inbox':
        return inboxView();
      case 'thread':
        return threadView(route.id);
      case 'tools':
        return toolsView();
      case 'me':
        return meView();
      default:
        return writeView();
    }
  }

  function afterRouteRender(route) {
    if (route.name === 'write') {
      const textarea = $('#compose-text');
      if (textarea) autoGrow(textarea);
      const micBtn = $('#mic-btn');
      if (micBtn && !SPEECH_SUPPORTED) micBtn.hidden = true;
    }

    if (route.name === 'thread') {
      const letter = getLetter(route.id);
      if (letter) {
        if (letter.status === 'pending') ensureReply(letter.id);
        const followup = $('#followup-input');
        if (followup) autoGrow(followup);
        if (state.scrollToEnd) {
          state.scrollToEnd = false;
          requestAnimationFrame(function () {
            const replies = $$('.letter--reply, .letter--thinking');
            const target = replies[replies.length - 1];
            if (target) target.scrollIntoView({ behavior: REDUCED_MOTION.matches ? 'auto' : 'smooth', block: 'center' });
          });
        }
      }
    }

    if (route.name === 'tools') {
      updateBreathUI();
    }

    if (pendingFocus) {
      const selector = pendingFocus;
      pendingFocus = null;
      requestAnimationFrame(function () {
        const el = $(selector);
        if (el) {
          try { el.focus({ preventScroll: true }); } catch (error) { el.focus(); }
        }
      });
    }
  }

  function focusLater(selector) {
    pendingFocus = selector;
  }

  function resetToolsState() {
    clearBreathTimers();
    state.tools.tab = 'breath';
    state.tools.breath = initialBreathState();
    state.tools.grounding = initialGroundingState();
    state.tools.reframe = initialReframeState();
  }

  /* ------------------------------------------------------------------ *
   * 通用 UI：Toast、Modal、支持卡片
   * ------------------------------------------------------------------ */
  function toast(message, options) {
    const opts = options || {};
    const root = $('#toast-root');
    if (!root) return;
    const el = document.createElement('div');
    const tone = opts.tone || 'default';
    const iconName = tone === 'error' ? 'info' : tone === 'success' ? 'check' : 'sparkles';
    el.className = `toast toast--${tone}`;
    el.innerHTML = `${icon(iconName)}<span>${esc(message)}</span>`;
    root.appendChild(el);
    while (root.children.length > 3) root.removeChild(root.firstElementChild);
    requestAnimationFrame(function () { el.classList.add('is-visible'); });
    const duration = typeof opts.duration === 'number' ? opts.duration : 3200;
    setTimeout(function () {
      el.classList.remove('is-visible');
      setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 320);
    }, duration);
  }

  function syncOverlayState() {
    const welcomeEl = $('#welcome');
    const welcomeOpen = welcomeEl && !welcomeEl.hidden;
    const overlayOpen = !!activeModal || welcomeOpen;
    document.body.classList.toggle('no-scroll', !!overlayOpen);
    const shell = $('#app-shell');
    if (shell) shell.inert = !!overlayOpen;
    if (welcomeEl) welcomeEl.inert = !!activeModal;
  }

  function openModal(config) {
    const cfg = config || {};
    const root = $('#modal-root');
    const titleId = `modal-title-${uid('t')}`;
    root.innerHTML = `<div class="modal-backdrop" data-action="modal-backdrop">
      <section class="modal ${cfg.className || ''}" role="dialog" aria-modal="true" aria-labelledby="${titleId}" tabindex="-1">
        <button type="button" class="modal__close icon-btn" data-action="modal-close" aria-label="关闭弹窗">${icon('close')}</button>
        <header class="modal__head">
          <p class="eyebrow">${esc(cfg.eyebrow || 'ZHIYUAN MAILBOX')}</p>
          <h2 id="${titleId}">${esc(cfg.title || '')}</h2>
          ${cfg.subtitle ? `<p class="modal__subtitle">${esc(cfg.subtitle)}</p>` : ''}
        </header>
        <div class="modal__body">${cfg.content || ''}</div>
        ${cfg.footer ? `<footer class="modal__footer">${cfg.footer}</footer>` : ''}
      </section>
    </div>`;
    root.hidden = false;
    activeModal = {
      previousFocus: document.activeElement,
      onClose: cfg.onClose || null,
      dismissible: cfg.dismissible !== false
    };
    syncOverlayState();

    const modal = $('.modal', root);
    if (typeof cfg.onMount === 'function') cfg.onMount(modal);
    const target = modal.querySelector('[autofocus]') || modal.querySelector('.modal__body input:not([type="hidden"]), .modal__body textarea, .modal__body select, .modal__footer .btn--primary, .modal__footer .btn--danger') || modal;
    requestAnimationFrame(function () {
      try { target.focus({ preventScroll: true }); } catch (error) { target.focus(); }
    });
  }

  function closeModal() {
    if (!activeModal) return;
    const modalInfo = activeModal;
    activeModal = null;
    const root = $('#modal-root');
    root.hidden = true;
    root.innerHTML = '';
    syncOverlayState();
    if (typeof modalInfo.onClose === 'function') modalInfo.onClose();
    if (modalInfo.previousFocus && typeof modalInfo.previousFocus.focus === 'function') {
      try { modalInfo.previousFocus.focus({ preventScroll: true }); } catch (error) { /* ignore */ }
    }
  }

  function openConfirm(config) {
    openModal({
      title: config.title,
      eyebrow: config.eyebrow || 'PLEASE CONFIRM',
      className: 'modal--sm',
      content: `<p class="confirm-text">${esc(config.text)}</p>`,
      footer: `<button type="button" class="btn btn--ghost" data-action="modal-close" autofocus>${esc(config.cancelLabel || '再想想')}</button>
        <button type="button" class="btn ${config.danger ? 'btn--danger' : 'btn--primary'}" data-action="modal-confirm">${esc(config.confirmLabel || '确认')}</button>`
    });
    confirmCallback = typeof config.onConfirm === 'function' ? config.onConfirm : null;
  }

  function trapFocus(event, container) {
    const focusables = $$('a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), [tabindex]:not([tabindex="-1"])', container)
      .filter(function (el) { return el.getClientRects().length > 0; });
    if (focusables.length === 0) {
      event.preventDefault();
      container.focus();
      return;
    }
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (!container.contains(document.activeElement)) {
      event.preventDefault();
      first.focus();
    } else if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  function hotlineCardHtml(hotline) {
    return `<a class="support-call" href="tel:${esc(hotline.tel)}">
      <span class="support-call__icon">${icon('phone')}</span>
      <span class="support-call__body"><strong>${esc(hotline.number)}</strong><em>${esc(hotline.name)}</em><small>${esc(hotline.desc)}</small></span>
      <span class="support-call__go">拨打 ${icon('arrow-right')}</span>
    </a>`;
  }

  function emergencyButtonsHtml() {
    return Data.support.emergency.map(function (item) {
      return `<a class="emergency-btn" href="tel:${esc(item.tel)}">${icon('phone')}<span><strong>${esc(item.label)}</strong><small>${esc(item.name)}</small></span></a>`;
    }).join('');
  }

  function trustedInlineHtml() {
    if (!state.contacts.length) {
      return `<p class="trusted-empty">也可以提前在<a class="text-link" href="#/me">“我的角落”</a>里存下一位你想联系的大人。</p>`;
    }
    return `<div class="trusted-inline">
      <span class="trusted-inline__label">也可以现在就联系：</span>
      <div class="trusted-inline__list">
        ${state.contacts.map(function (contact) {
          const showRelation = contact.relation && contact.relation !== contact.name;
          return `<a class="trusted-call" href="${esc(telHref(contact.phone))}">${icon('phone')}<span><strong>${esc(contact.name)}</strong>${showRelation ? `<small>${esc(contact.relation)}</small>` : ''}</span></a>`;
        }).join('')}
      </div>
    </div>`;
  }

  function safetyCardHtml(kind, safety, options) {
    const opts = options || {};
    const isCrisis = kind === 'crisis';
    const safe = safety || {};
    const hotlines = isCrisis
      ? Data.support.hotlines
      : [Data.support.hotlines[2], Data.support.hotlines[0]];
    const alert = isCrisis && safe.immediate
      ? '如果你已经伤害了自己，或正处在危险中，请立刻拨打 120 / 110，或让身边的人带你去最近的急诊。'
      : (!isCrisis && safe.harmUrgent
        ? '如果你现在正处在危险里，请先离开，去有人的地方，立刻拨打 110；如果受伤了，请拨打 120。'
        : '');
    const intro = isCrisis
      ? '如果这些念头正在发生，请先做一件事：告诉身边一个你信任的成年人，或者拨打下面的电话。'
      : '如果危险还在继续，请先离开让你不安全的地方，去一个有人的、安全的地方，并告诉一个你信任的成年人。';
    const title = isCrisis ? '你的安全，比什么都重要' : '被伤害不是你的错';
    const eyebrow = isCrisis ? 'YOUR SAFETY COMES FIRST' : 'YOU ARE NOT TO BLAME';
    return `<section class="safety-card ${isCrisis ? 'safety-card--crisis' : 'safety-card--harm'}${opts.plain ? ' safety-card--plain' : ''}" role="region" aria-label="${isCrisis ? '紧急心理支持' : '安全支持'}">
      ${opts.plain ? '' : `<div class="safety-card__head"><span class="safety-card__icon">${icon(isCrisis ? 'lifebuoy' : 'shield')}</span><div><p class="eyebrow">${eyebrow}</p><h2>${title}</h2></div></div>`}
      ${opts.plain ? `<div class="safety-card__head safety-card__head--plain"><span class="safety-card__icon">${icon(isCrisis ? 'lifebuoy' : 'shield')}</span><div><h3>${title}</h3><p class="eyebrow">${eyebrow}</p></div></div>` : ''}
      ${alert ? `<p class="safety-card__alert">${icon('info')}<span>${esc(alert)}</span></p>` : ''}
      <p class="safety-card__intro">${esc(intro)}</p>
      <div class="support-grid">${hotlines.map(hotlineCardHtml).join('')}</div>
      <div class="safety-card__row">
        <div class="emergency-block"><span class="emergency-label">紧急情况</span><div class="emergency-actions">${emergencyButtonsHtml()}</div></div>
        <div class="trusted-block">${trustedInlineHtml()}</div>
      </div>
      <p class="safety-card__note">${icon('info')} 纸鸢是 AI，不能及时联系你，也不能替代医生或心理咨询师。热线服务时间以当地公布为准。</p>
    </section>`;
  }

  function bullyingStripHtml() {
    return `<aside class="support-strip" aria-label="校园欺凌支持提示">
      <span class="support-strip__icon">${icon('shield')}</span>
      <p>如果欺负、排挤或威胁还在继续，请记得：告诉老师、家长或学校心理老师不是“打小报告”，而是在保护自己。</p>
      <a class="support-strip__call" href="tel:12355">${icon('phone')} 12355</a>
    </aside>`;
  }

  function openSafetyModal() {
    openModal({
      eyebrow: 'YOU ARE NOT ALONE',
      title: '此刻，先照顾好自己',
      subtitle: '如果情绪很大，先不用讲道理。让自己更安全一点，是现在最重要的事。',
      className: 'modal--wide',
      content: `${safetyCardHtml('crisis', { immediate: false }, { plain: true })}
        <div class="modal-tip">
          <span class="modal-tip__icon">${icon('wind')}</span>
          <p><strong>如果手边没有人，也可以先做一件小事</strong><br>把脚稳稳踩在地上，慢慢呼气，比吸气长一点；然后离开可能伤害自己的东西，去一个有人的地方。</p>
        </div>`,
      footer: `<button type="button" class="btn btn--ghost" data-action="modal-close">我记住了</button>`
    });
  }

  /* ------------------------------------------------------------------ *
   * 欢迎页
   * ------------------------------------------------------------------ */
  function showWelcome() {
    const welcome = $('#welcome');
    welcome.hidden = false;
    state.welcomeAvatar = 'kite';
    $('#welcome-avatars').innerHTML = buildAvatarPicker(state.welcomeAvatar, 'welcome');
    const nameInput = $('#welcome-name');
    nameInput.value = '';
    const hint = $('#welcome-name-hint');
    if (hint) {
      hint.textContent = '比如“小满”“阿禾”，它只是一个代号。';
      hint.classList.remove('field-hint--error');
    }
    syncOverlayState();
    requestAnimationFrame(function () {
      try { nameInput.focus({ preventScroll: true }); } catch (error) { nameInput.focus(); }
    });
  }

  function hideWelcome() {
    const welcome = $('#welcome');
    welcome.hidden = true;
    syncOverlayState();
  }

  function completeOnboarding(profile) {
    state.profile = profile;
    saveProfile();
    hideWelcome();
    updateChrome();
    const viewRoot = $('#view');
    if (viewRoot) viewRoot.focus({ preventScroll: true });
  }

  function handleWelcomeSubmit(event) {
    event.preventDefault();
    const input = $('#welcome-name');
    const name = input.value.trim().replace(/\s+/g, ' ').slice(0, 12);
    if (!name) {
      input.classList.add('is-invalid');
      input.setAttribute('aria-invalid', 'true');
      const hint = $('#welcome-name-hint');
      hint.textContent = '先给自己起个名字吧，或者点下方用默认身份进入。';
      hint.classList.add('field-hint--error');
      input.focus();
      return;
    }
    input.classList.remove('is-invalid');
    input.removeAttribute('aria-invalid');
    completeOnboarding({
      nickname: name,
      avatar: state.welcomeAvatar,
      joinedAt: Date.now(),
      onboarded: true
    });
    toast(`欢迎你，${name}。这里随时都可以写下第一封信。`, { tone: 'success' });
  }

  function handleWelcomeSkip() {
    const existing = state.profile;
    if (!existing) {
      completeOnboarding({ nickname: '小风筝', avatar: 'kite', joinedAt: Date.now(), onboarded: true });
    } else {
      hideWelcome();
    }
  }

  function selectAvatarIn(container, avatarId) {
    if (!container) return;
    $$('.avatar-option', container).forEach(function (button) {
      const active = button.dataset.avatar === avatarId;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-checked', active ? 'true' : 'false');
    });
  }

  /* ------------------------------------------------------------------ *
   * 写信页
   * ------------------------------------------------------------------ */
  function getDailyQuote() {
    const now = new Date();
    const start = new Date(now.getFullYear(), 0, 0);
    const day = Math.floor((now.getTime() - start.getTime()) / 86400000);
    return Data.quotes[day % Data.quotes.length];
  }

  function getWeeklyMoods() {
    const today = new Date();
    const days = [];
    for (let i = 6; i >= 0; i -= 1) {
      const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i);
      const key = dateKey(date.getTime());
      const letters = state.letters
        .filter(function (letter) { return dateKey(letter.createdAt) === key; })
        .sort(function (a, b) { return b.createdAt - a.createdAt; });
      const letter = letters[0] || null;
      days.push({
        date: date,
        key: key,
        letter: letter,
        mood: letter ? getMood(letter.mood) : null,
        weekday: i === 0 ? '今' : WEEKDAYS[date.getDay()].replace('周', '')
      });
    }
    return days;
  }

  function writeView() {
    const draft = state.draft;
    const selectedMood = getMood(draft.mood);
    const quote = getDailyQuote();
    const now = new Date();
    const week = getWeeklyMoods();
    const weekLetters = week.filter(function (day) { return day.letter; }).length;
    const composerMoodNote = selectedMood ? selectedMood.note : '说不清也没关系，纸鸢会从你的文字里慢慢读。';

    return `<main class="view view-write">
      <section class="hero">
        <div class="hero__copy">
          <p class="eyebrow"><span class="eyebrow__dot"></span>A SAFE PLACE FOR YOUR FEELINGS</p>
          <h1>把心事，<br><em>寄给晚风。</em></h1>
          <p class="hero__lead">不用想好怎么开头，也不用担心被评价。纸鸢会认真读完，再给你一封回信。</p>
          <ul class="hero__points">
            <li>${icon('lock')}<span>匿名来信</span></li>
            <li>${icon('shield')}<span>本地保存</span></li>
            <li>${icon('heart')}<span>随时可删</span></li>
          </ul>
        </div>
        <div class="hero__art" aria-hidden="true">${HERO_ART}</div>
      </section>

      <div class="write-grid">
        <section class="composer card" aria-labelledby="composer-title">
          <header class="composer__head">
            <div>
              <p class="eyebrow">A LETTER TO ZHIYUAN</p>
              <h2 id="composer-title">写给纸鸢的信</h2>
            </div>
            <span class="private-pill">${icon('lock')} 匿名投递</span>
          </header>

          <form id="compose-form" novalidate>
            <fieldset class="field-group field-group--mood">
              <legend class="field-label">此刻的心情 <span class="field-optional">选一个最接近的就好</span></legend>
              <div class="mood-picker" role="group" aria-label="选择此刻的心情">
                ${Data.moods.map(function (mood) {
                  const active = draft.mood === mood.id;
                  return `<button type="button" class="mood-btn${active ? ' is-active' : ''}" style="--mood-color:${mood.color};--mood-soft:${mood.soft}" data-action="pick-mood" data-mood="${mood.id}" aria-pressed="${active}" title="${esc(mood.note)}">${moodFace(mood.id)}<span>${esc(mood.label)}</span></button>`;
                }).join('')}
              </div>
              <p class="mood-note" id="mood-note">${esc(composerMoodNote)}</p>
            </fieldset>

            <div class="field-group">
              <label class="field-label" for="compose-text">想说的话</label>
              <div class="letter-paper">
                <div class="letter-paper__head"><span>致：纸鸢</span><span>${formatDateCN(now.getTime())}</span></div>
                <textarea class="letter-input" id="compose-text" data-field="compose-text" maxlength="2000" rows="8" placeholder="亲爱的纸鸢：&#10;今天……" spellcheck="false" aria-describedby="compose-hint">${esc(draft.text)}</textarea>
                <div class="letter-paper__foot">
                  <span id="char-count">${draft.text.length} / 2000</span>
                  <button type="button" class="mic-btn" id="mic-btn" data-action="mic-toggle" aria-label="使用语音输入" title="语音输入由浏览器提供，识别结果只会写入这封信">
                    ${icon('mic')}<span id="mic-label">语音输入</span>
                  </button>
                </div>
              </div>
              <p class="field-hint" id="compose-hint">不需要组织语言，想到什么就写什么。这里没有人会评价你。</p>
            </div>

            <div class="prompt-row">
              <span class="prompt-row__label">不知道怎么开头？</span>
              <div class="prompt-chips">
                ${Data.starters.slice(0, 3).map(function (starter, index) {
                  return `<button type="button" class="prompt-chip" data-action="use-starter" data-index="${index}">${esc(starter)}</button>`;
                }).join('')}
                <button type="button" class="text-link sample-link" id="sample-link" data-action="fill-sample"${draft.text.trim() ? ' hidden' : ''}>填入一条示例 ${icon('refresh')}</button>
              </div>
            </div>

            <fieldset class="field-group field-group--mode">
              <legend class="field-label">希望纸鸢怎么回信？</legend>
              <div class="mode-segment" role="group" aria-label="选择回信方式">
                ${Data.modes.map(function (mode) {
                  const active = draft.mode === mode.id;
                  return `<button type="button" class="mode-btn${active ? ' is-active' : ''}" data-action="pick-mode" data-mode="${mode.id}" aria-pressed="${active}">${esc(mode.label)}</button>`;
                }).join('')}
              </div>
              <p class="mode-note" id="mode-note">${esc(getMode(draft.mode).hint)}</p>
            </fieldset>

            <p class="compose-error" id="compose-error" role="alert" hidden></p>

            <div class="composer__foot">
              <p class="privacy-note">${icon('lock')} 这封信只保存在你的设备里，随时可以删除。</p>
              <button class="btn btn--primary btn--lg compose-submit" type="submit" id="compose-submit"><span>投进信箱</span>${icon('send')}</button>
            </div>
          </form>
        </section>

        <aside class="rail" aria-label="每日小笺与心情天气">
          <section class="quote-card card">
            <div class="quote-card__top"><span class="eyebrow">DAILY NOTE</span><span class="quote-card__date">${MONTHS_EN[now.getMonth()]} ${pad2(now.getDate())}</span></div>
            <blockquote>“${esc(quote.text)}”</blockquote>
            <p class="quote-card__by">—— ${esc(quote.by)}</p>
            <span class="quote-card__seal" aria-hidden="true">${replyStampSvg()}</span>
          </section>

          <section class="week-card card">
            <div class="card-head card-head--compact">
              <div><p class="eyebrow">MOOD WEATHER</p><h3>最近七天的天气</h3></div>
              <a class="text-link" href="#/inbox">信箱 ${icon('arrow-right')}</a>
            </div>
            <div class="week-row">
              ${week.map(function (day) {
                const mood = day.mood;
                return `<div class="week-day${day.key === dateKey(Date.now()) ? ' is-today' : ''}">
                  <span class="week-day__face"${mood ? ` style="color:${mood.color}"` : ''}>${mood ? moodFace(mood.id) : (day.letter ? '<span class="week-day__wrote"></span>' : '<span class="week-day__empty"></span>')}</span>
                  <span class="week-day__label">${day.weekday}</span>
                </div>`;
              }).join('')}
            </div>
            <p class="week-note">${weekLetters > 0 ? `最近 7 天，你为自己留下了 ${weekLetters} 个心情瞬间。每一种都值得被记住。` : '写下第一封信后，这里会长出你的心情天气。'}</p>
          </section>

          <a class="rail-tool" href="#/tools" aria-label="打开情绪工具箱">
            <span class="rail-tool__orb" aria-hidden="true"><i></i><i></i><i></i></span>
            <span class="rail-tool__copy">
              <span class="eyebrow">TAKE A BREATH</span>
              <strong>情绪有点满？先呼吸 60 秒</strong>
              <small>4-2-6 呼吸 · 五感着陆 · 念头转弯</small>
            </span>
            <span class="rail-tool__arrow">${icon('arrow-right')}</span>
          </a>
        </aside>
      </div>
    </main>`;
  }

  function autoGrow(textarea) {
    if (!textarea) return;
    textarea.style.height = 'auto';
    const max = textarea.id === 'followup-input' ? 170 : 470;
    const next = Math.min(textarea.scrollHeight + 2, max);
    textarea.style.height = `${next}px`;
    textarea.style.overflowY = textarea.scrollHeight > max ? 'auto' : 'hidden';
  }

  function syncComposerTextUI() {
    const countEl = $('#char-count');
    if (countEl) countEl.textContent = `${state.draft.text.length} / 2000`;
    const sampleLink = $('#sample-link');
    if (sampleLink) sampleLink.hidden = state.draft.text.trim().length > 0;
    const errorEl = $('#compose-error');
    if (errorEl && state.draft.text.trim()) errorEl.hidden = true;
    const textarea = $('#compose-text');
    if (textarea) autoGrow(textarea);
  }

  function setComposerText(text) {
    state.draft.text = text;
    const textarea = $('#compose-text');
    if (textarea && textarea.value !== text) textarea.value = text;
    syncComposerTextUI();
  }

  function appendToComposer(addition) {
    const current = state.draft.text;
    const separator = current && !/\n$/.test(current) ? '\n' : '';
    setComposerText(current + separator + addition);
    const textarea = $('#compose-text');
    if (textarea) {
      textarea.focus();
      textarea.setSelectionRange(textarea.value.length, textarea.value.length);
    }
  }

  function showComposeError(message) {
    const errorEl = $('#compose-error');
    if (errorEl) {
      errorEl.textContent = message;
      errorEl.hidden = false;
    }
    const form = $('#compose-form');
    if (form) {
      form.classList.remove('is-shaking');
      void form.offsetWidth;
      form.classList.add('is-shaking');
    }
    const textarea = $('#compose-text');
    if (textarea) textarea.focus();
  }

  function syncMoodPickerUI() {
    $$('.mood-btn').forEach(function (button) {
      const active = button.dataset.mood === state.draft.mood;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    const note = $('#mood-note');
    if (note) {
      const mood = getMood(state.draft.mood);
      note.textContent = mood ? mood.note : '说不清也没关系，纸鸢会从你的文字里慢慢读。';
    }
  }

  function syncModePickerUI() {
    $$('.mode-btn').forEach(function (button) {
      const active = button.dataset.mode === state.draft.mode;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    const note = $('#mode-note');
    if (note) note.textContent = getMode(state.draft.mode).hint;
  }

  function fillSample() {
    const sample = Data.samples[state.sampleIndex % Data.samples.length];
    state.sampleIndex = (state.sampleIndex + 1) % Data.samples.length;
    state.draft.mood = sample.mood;
    state.draft.mode = sample.mode;
    state.draft.text = sample.text;
    const textarea = $('#compose-text');
    if (textarea) {
      textarea.value = sample.text;
      autoGrow(textarea);
      textarea.focus();
      textarea.setSelectionRange(textarea.value.length, textarea.value.length);
    }
    syncMoodPickerUI();
    syncModePickerUI();
    syncComposerTextUI();
    toast(`已填入一条「${sample.tag}」示例，可以直接投递。`);
  }

  function handleComposeSubmit(event) {
    event.preventDefault();
    const text = state.draft.text.trim();
    if (!text) {
      showComposeError('先写下一句话吧，哪怕只是“我今天有点累”。');
      return;
    }
    stopSpeech();

    const now = Date.now();
    const letter = {
      id: uid('letter'),
      createdAt: now,
      updatedAt: now,
      mood: state.draft.mood || null,
      mode: getMode(state.draft.mode).id,
      status: 'pending',
      safety: mergeSafety(emptySafety(), Companion.detectSafety(text)),
      messages: [{ id: uid('msg'), role: 'user', content: text, createdAt: now }],
      feedback: null
    };

    state.letters.push(letter);
    saveLetters();
    state.draft = { mood: null, mode: 'listen', text: '' };
    state.threadDrafts[letter.id] = '';
    updateChrome();
    navigateTo(`#/thread/${encodeURIComponent(letter.id)}`);
    ensureReply(letter.id);
  }

  /* ------------------------------------------------------------------ *
   * 语音输入（使用浏览器 Web Speech API，属于渐进增强）
   * ------------------------------------------------------------------ */
  function getSpeechRecognition() {
    return window.SpeechRecognition || window.webkitSpeechRecognition || null;
  }

  function updateMicUI() {
    const micBtn = $('#mic-btn');
    if (!micBtn) return;
    micBtn.classList.toggle('is-listening', speechActive);
    micBtn.setAttribute('aria-pressed', speechActive ? 'true' : 'false');
    const label = $('#mic-label');
    if (label) label.textContent = speechActive ? '正在听，点一下结束' : '语音输入';
    const textarea = $('#compose-text');
    if (textarea) textarea.readOnly = speechActive;
  }

  function stopSpeech() {
    if (!speechActive && !speechRecognition) return;
    const recognition = speechRecognition;
    speechRecognition = null;
    speechActive = false;
    if (recognition) {
      recognition.onresult = null;
      recognition.onerror = null;
      recognition.onend = null;
      try { if (recognition.abort) recognition.abort(); else recognition.stop(); } catch (error) { /* ignore */ }
    }
    updateMicUI();
  }

  function toggleSpeech() {
    if (speechActive) {
      stopSpeech();
      return;
    }
    const Recognition = getSpeechRecognition();
    if (!Recognition) {
      toast('当前浏览器暂不支持语音输入，可以直接打字。');
      return;
    }
    try {
      const recognition = new Recognition();
      recognition.lang = 'zh-CN';
      recognition.interimResults = true;
      recognition.continuous = false;
      recognition.maxAlternatives = 1;
      speechBase = state.draft.text;
      speechRecognition = recognition;

      recognition.onresult = function (event) {
        let finalText = '';
        let interimText = '';
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const transcript = event.results[i][0].transcript;
          if (event.results[i].isFinal) finalText += transcript;
          else interimText += transcript;
        }
        const addition = finalText + interimText;
        if (addition) setComposerText(speechBase + addition);
      };

      recognition.onerror = function (event) {
        const code = event && event.error;
        if (code === 'not-allowed' || code === 'service-not-allowed') {
          toast('没有获得麦克风权限。语音识别由浏览器提供，也可以直接打字。', { tone: 'error', duration: 4200 });
        } else if (code !== 'aborted' && code !== 'no-speech') {
          toast('没有听清，可以再试一次，或者直接打字。', { tone: 'error' });
        }
      };

      recognition.onend = function () {
        speechRecognition = null;
        speechActive = false;
        updateMicUI();
      };

      recognition.start();
      speechActive = true;
      updateMicUI();
    } catch (error) {
      speechRecognition = null;
      speechActive = false;
      updateMicUI();
      toast('语音输入暂时不可用，可以直接打字。', { tone: 'error' });
    }
  }

  /* ------------------------------------------------------------------ *
   * 信箱列表
   * ------------------------------------------------------------------ */
  function inboxView() {
    const activeFilter = state.inboxFilter;
    const letters = state.letters.slice().sort(function (a, b) { return b.updatedAt - a.updatedAt; });
    const filterDef = FILTERS.find(function (f) { return f.id === activeFilter; }) || FILTERS[0];
    const visible = letters.filter(filterDef.test);
    const newest = letters[0];

    return `<main class="view view-inbox">
      <header class="page-head page-head--row">
        <div>
          <p class="eyebrow">YOUR LETTERS</p>
          <h1>我的信箱</h1>
          <p class="page-lead">每一封信，都是你认真生活过的证据。${newest ? ` 最近一次投递在 ${esc(formatShortTime(newest.updatedAt))}。` : ''}</p>
        </div>
        <a class="btn btn--primary" href="#/write">${icon('pen')} 写一封新信</a>
      </header>

      <div class="inbox-toolbar">
        <div class="filter-tabs" role="tablist" aria-label="筛选信件">
          ${FILTERS.map(function (filter) {
            const count = letters.filter(filter.test).length;
            const active = activeFilter === filter.id;
            return `<button type="button" role="tab" aria-selected="${active}" class="filter-tab${active ? ' is-active' : ''}" data-action="inbox-filter" data-filter="${filter.id}">${esc(filter.label)}<span>${count}</span></button>`;
          }).join('')}
        </div>
        <p class="inbox-count">${visible.length} / ${letters.length} 封</p>
      </div>

      ${visible.length
        ? `<div class="mail-grid">${visible.map(mailCardHtml).join('')}${newLetterCardHtml()}</div>`
        : emptyInboxHtml(letters.length === 0, activeFilter)}
    </main>`;
  }

  function newLetterCardHtml() {
    return `<a class="new-letter-card" href="#/write">
      <span class="new-letter-card__icon">${icon('plus')}</span>
      <strong>再写一封信</strong>
      <span>换个心情，或者接着把话说完。</span>
    </a>`;
  }

  function mailCardHtml(letter) {
    const mood = getMood(letter.mood);
    const firstUser = letter.messages.find(function (m) { return m.role === 'user'; });
    const excerpt = makeExcerpt(firstUser ? firstUser.content : '', 86);
    const pending = letter.status === 'pending';
    const replies = letter.messages.filter(function (m) { return m.role === 'assistant'; }).length;
    const statusText = pending ? '纸鸢正在读信…' : (replies > 1 ? `纸鸢已回信 · 往返 ${replies} 次` : '纸鸢已回信');
    const color = mood ? mood.color : '#8C9188';
    const soft = mood ? mood.soft : '#EEEAE1';
    return `<a class="mail-card" href="#/thread/${encodeURIComponent(letter.id)}" style="--mood-color:${color};--mood-soft:${soft}">
      <div class="mail-card__top">
        <span class="mood-badge"><span style="color:${color}">${moodFace(mood ? mood.id : 'calm')}</span><span>${mood ? esc(mood.label) : '未选心情'}</span></span>
        <time>${esc(formatShortTime(letter.updatedAt))}</time>
      </div>
      <p class="mail-card__excerpt">${esc(excerpt || '（这封信没有文字）')}</p>
      <div class="mail-card__foot">
        <span class="mail-card__status${pending ? ' is-pending' : ''}">${pending ? icon('clock') : icon('sparkles')}${statusText}</span>
        <span class="mail-card__arrow">${icon('arrow-right')}</span>
      </div>
    </a>`;
  }

  function emptyInboxHtml(noLettersAtAll, filterId) {
    if (noLettersAtAll) {
      return `<section class="empty-state card">
        ${EMPTY_ART}
        <h2>信箱还空着，等你的第一封信。</h2>
        <p>开心的事、说不清的烦、只想被听见的一句话，都可以写下来。</p>
        <a class="btn btn--primary" href="#/write">${icon('pen')} 去写第一封信</a>
      </section>`;
    }
    return `<section class="empty-state card empty-state--compact">
      ${EMPTY_ART}
      <h2>这个分类里还没有信。</h2>
      <p>换一个心情分类看看，或者写一封新的信。</p>
      <button type="button" class="btn btn--secondary" data-action="inbox-filter" data-filter="all">看看全部信件</button>
    </section>`;
  }

  /* ------------------------------------------------------------------ *
   * 一封信的往来
   * ------------------------------------------------------------------ */
  function getLetter(id) {
    return state.letters.find(function (letter) { return letter.id === id; }) || null;
  }

  function stripSignoff(content) {
    return String(content || '')
      .replace(/\r\n/g, '\n')
      .replace(/\n+\s*[—–\-]{1,4}\s*[^\n]{0,24}纸鸢\s*$/, '')
      .trim();
  }

  function renderRichText(content) {
    const parts = String(content || '').replace(/\r\n/g, '\n').split(/\n{2,}/)
      .map(function (part) { return part.trim(); })
      .filter(Boolean);
    if (!parts.length) return '<p></p>';
    return parts.map(function (part) {
      return `<p>${esc(part).replace(/\n/g, '<br>')}</p>`;
    }).join('');
  }

  function replyMetaLabel(meta) {
    if (!meta) return '纸鸢的回信';
    if (meta.engine === 'api') {
      return `大模型${meta.model ? ' ' + meta.model : ''} 生成 · AI 内容可能有误`;
    }
    if (meta.fallback) return '大模型暂时不可用 · 这封回信由本地陪伴引擎生成';
    return '本地陪伴引擎生成 · 不构成医疗建议';
  }

  function threadView(letterId) {
    const letter = getLetter(letterId);
    if (!letter) {
      return `<main class="view view-missing">
        <section class="empty-state card">
          ${EMPTY_ART}
          <h2>这封信好像已经不在这里了。</h2>
          <p>它可能被删除了，或者链接不太完整。</p>
          <a class="btn btn--primary" href="#/inbox">${icon('arrow-left')} 回到我的信箱</a>
        </section>
      </main>`;
    }

    const mood = getMood(letter.mood);
    const mode = getMode(letter.mode);
    const draft = state.threadDrafts[letter.id] || '';
    const pending = letter.status === 'pending';
    const latestAssistantIndex = findLastIndex(letter.messages, function (m) { return m.role === 'assistant'; });
    const latestAssistant = latestAssistantIndex >= 0 ? letter.messages[latestAssistantIndex] : null;
    const feedback = letter.feedback && latestAssistant && letter.feedback.messageId === latestAssistant.id ? letter.feedback.value : null;
    const isMulti = letter.messages.filter(function (m) { return m.role === 'user'; }).length > 1;

    let messagesHtml = '';
    letter.messages.forEach(function (message, index) {
      if (message.role === 'user') {
        if (index === 0) {
          messagesHtml += `<article class="letter letter--user letter--original">
            <header class="letter__head"><span class="letter__from"><span class="from-dot from-dot--user"></span>你写给纸鸢</span><time>${esc(formatThreadTime(message.createdAt))}</time></header>
            <div class="letter-body">${renderRichText(message.content)}</div>
          </article>`;
        } else {
          messagesHtml += `<article class="note note--user">
            <header class="note__head"><span class="note__avatar">${avatarHtml(state.profile ? state.profile.avatar : 'kite', 'avatar--xs')}</span><span>你</span><time>${esc(formatThreadTime(message.createdAt))}</time></header>
            <div class="note__body">${renderRichText(message.content)}</div>
          </article>`;
        }
      } else {
        const isLatestAssistant = index === latestAssistantIndex;
        messagesHtml += `<article class="letter letter--reply" id="reply-${esc(message.id)}">
          <span class="reply-stamp" aria-hidden="true">${replyStampSvg()}</span>
          <header class="letter__head"><span class="letter__from"><span class="from-dot"></span>纸鸢的回信</span><time>${esc(formatThreadTime(message.createdAt))}</time></header>
          <div class="letter-body letter-body--reply">${renderRichText(stripSignoff(message.content))}</div>
          <footer class="letter__foot"><span class="letter__sign">—— 纸鸢</span><span class="reply-meta">${esc(replyMetaLabel(message.meta))}</span></footer>
          ${isLatestAssistant && !pending ? feedbackHtml(letter, message, feedback) : ''}
        </article>`;
      }
    });

    if (pending) {
      messagesHtml += `<div class="letter letter--reply letter--thinking" role="status" aria-live="polite">
        <span class="reply-stamp reply-stamp--ghost" aria-hidden="true">${replyStampSvg()}</span>
        <div class="thinking__head"><span class="from-dot"></span><span>纸鸢正在认真读你的信</span><span class="typing" aria-hidden="true"><i></i><i></i><i></i></span></div>
        <p class="thinking__note">${isMulti ? '在听你刚刚说的话，稍等一小会儿。' : '读完之后，纸鸢会在这里给你回信。'}</p>
      </div>`;
    }

    return `<main class="view view-thread">
      <div class="thread-top">
        <a class="back-link" href="#/inbox">${icon('arrow-left')} 回到信箱</a>
        <button type="button" class="text-btn text-btn--danger" data-action="delete-letter" data-letter="${esc(letter.id)}">${icon('trash')} 删除这封信</button>
      </div>

      <header class="thread-head">
        <div>
          <p class="eyebrow">LETTER &amp; REPLY</p>
          <h1>写给纸鸢的信</h1>
          <p class="thread-head__meta">${esc(formatFullDate(letter.createdAt))} · 回复方式：${esc(mode.label)}</p>
        </div>
        ${mood ? `<span class="mood-badge mood-badge--lg" style="color:${mood.color}">${moodFace(mood.id)}<span>${esc(mood.label)}</span></span>` : ''}
      </header>

      ${letter.safety.crisis ? safetyCardHtml('crisis', letter.safety) : ''}
      ${!letter.safety.crisis && letter.safety.harm ? safetyCardHtml('harm', letter.safety) : ''}
      ${!letter.safety.crisis && !letter.safety.harm && letter.safety.bullying ? bullyingStripHtml() : ''}

      <div class="thread" id="thread">
        ${messagesHtml}
      </div>

      <form class="followup card" id="followup-form" data-letter="${esc(letter.id)}" novalidate>
        <label class="followup__label" for="followup-input"><span class="from-dot from-dot--user"></span>再跟纸鸢说点什么</label>
        <div class="followup__row">
          <textarea id="followup-input" class="followup__input" data-field="followup-text" data-letter="${esc(letter.id)}" rows="1" maxlength="1000" placeholder="可以继续说，也可以只写一句“我还是很难受”"${pending ? ' disabled' : ''}>${esc(draft)}</textarea>
          <button class="btn btn--primary followup__send" type="submit"${pending ? ' disabled' : ''}>${icon('send')}<span>发送</span></button>
        </div>
        <p class="followup__hint">${pending ? `${icon('clock')} 等纸鸢回完这封信，你就可以继续说。` : `${icon('lock')} 对话只保存在这台设备 · Enter 发送，Shift + Enter 换行`}</p>
      </form>
    </main>`;
  }

  function feedbackHtml(letter, message, feedback) {
    const options = [
      { value: 'heard', label: '被听见了', icon: 'heart' },
      { value: 'helpful', label: '有点帮助', icon: 'check' },
      { value: 'missed', label: '还没说到心里', icon: 'message' }
    ];
    return `<div class="feedback">
      <span class="feedback__label">这封回信，有说到你心里吗？</span>
      <div class="feedback__actions" role="group" aria-label="回信反馈">
        ${options.map(function (option) {
          const active = feedback === option.value;
          return `<button type="button" class="feedback-btn${active ? ' is-active' : ''}" data-action="feedback" data-letter="${esc(letter.id)}" data-message="${esc(message.id)}" data-value="${option.value}" aria-pressed="${active}">${icon(option.icon)}<span>${option.label}</span></button>`;
        }).join('')}
      </div>
      ${feedback === 'missed' ? `<p class="feedback__note">没关系，真实的感觉只有你知道。可以再写一句“其实我更在意的是……”，我们一起把话说完。</p>` : ''}
    </div>`;
  }

  function findLastIndex(array, predicate) {
    for (let i = array.length - 1; i >= 0; i -= 1) {
      if (predicate(array[i], i)) return i;
    }
    return -1;
  }

  function priorSafetyFor(letter, beforeIndex) {
    const flags = { crisis: false, harm: false, bullying: false };
    letter.messages.slice(0, beforeIndex).forEach(function (message) {
      if (message.role === 'assistant' && message.meta && message.meta.safety) mergeSafety(flags, message.meta.safety);
    });
    return flags;
  }

  function isLocalEndpoint(endpoint) {
    try {
      const url = new URL(endpoint);
      return ['localhost', '127.0.0.1', '::1', '[::1]'].indexOf(url.hostname) !== -1;
    } catch (error) {
      return false;
    }
  }

  function isApiReady() {
    const s = state.settings;
    if (!s.apiEnabled) return false;
    if (!s.endpoint || !s.model) return false;
    return !!(s.apiKey || isLocalEndpoint(s.endpoint));
  }

  function logDevWarning(error) {
    console.warn('[纸鸢] 提示：', error && error.message ? error.message : error);
  }

  async function callExternalAI(letter, lastUser, lastUserIndex, priorSafety, analysis) {
    const settings = state.settings;
    const history = letter.messages.slice(0, lastUserIndex + 1).map(function (message) {
      return { role: message.role, content: message.content };
    });
    const messages = Companion.buildApiMessages({
      history: history,
      text: lastUser.content,
      moodLabel: getMood(letter.mood) ? getMood(letter.mood).label : '',
      mode: letter.mode
    });

    const payload = {
      model: settings.model.trim(),
      messages: messages,
      temperature: 0.8,
      max_tokens: 900,
      stream: false
    };

    const controller = new AbortController();
    const timeout = setTimeout(function () { controller.abort(); }, 30000);
    const headers = { 'Content-Type': 'application/json' };
    if (settings.apiKey.trim()) headers.Authorization = `Bearer ${settings.apiKey.trim()}`;

    let response;
    try {
      response = await fetch(settings.endpoint.trim(), {
        method: 'POST',
        headers: headers,
        body: JSON.stringify(payload),
        signal: controller.signal
      });
    } catch (error) {
      if (error && error.name === 'AbortError') throw new Error('请求超时');
      throw new Error('网络或跨域（CORS）连接失败');
    } finally {
      clearTimeout(timeout);
    }

    if (!response.ok) {
      let detail = '';
      try {
        const text = await response.text();
        try {
          const data = JSON.parse(text);
          detail = data && data.error && data.error.message ? String(data.error.message).slice(0, 120) : '';
        } catch (parseError) {
          detail = text.slice(0, 120);
        }
      } catch (readError) { /* ignore */ }
      throw new Error(detail || `HTTP ${response.status}`);
    }

    const data = await response.json();
    const choice = data && Array.isArray(data.choices) ? data.choices[0] : null;
    let content = '';
    if (choice && choice.message) {
      if (typeof choice.message.content === 'string') content = choice.message.content;
      else if (Array.isArray(choice.message.content)) {
        content = choice.message.content.map(function (part) { return part && typeof part.text === 'string' ? part.text : ''; }).join('');
      }
    } else if (choice && typeof choice.text === 'string') {
      content = choice.text;
    } else if (data && typeof data.output_text === 'string') {
      content = data.output_text;
    }

    content = content.replace(/\r\n/g, '\n').trim();
    if (!content) throw new Error('服务商返回了空内容');
    if (content.length > 8000) content = content.slice(0, 8000);

    return {
      content: content,
      meta: {
        engine: 'api',
        model: settings.model.trim(),
        theme: analysis.primaryTheme,
        themeLabel: analysis.primaryLabel,
        mode: letter.mode,
        mood: analysis.mood,
        tone: analysis.sentiment.tone,
        safety: Object.assign({}, analysis.safety)
      }
    };
  }

  async function ensureReply(letterId) {
    if (generating.has(letterId)) return;
    const initial = getLetter(letterId);
    if (!initial || initial.status !== 'pending') return;
    generating.add(letterId);

    try {
      const lastUserIndex = initial.messages.length - 1;
      const lastUser = initial.messages[lastUserIndex];
      if (!lastUser || lastUser.role !== 'user') {
        initial.status = 'ready';
        initial.updatedAt = Date.now();
        saveLetters();
        return;
      }

      const isFollowUp = lastUserIndex > 0;
      const analysis = Companion.analyze(lastUser.content, initial.mood);
      const latestSafety = analysis.safety;
      mergeSafety(initial.safety, latestSafety);
      const priorSafety = priorSafetyFor(initial, lastUserIndex);
      const previousReplies = initial.messages
        .slice(0, lastUserIndex)
        .filter(function (message) { return message.role === 'assistant'; })
        .map(function (message) { return message.content; });
      const nickname = state.profile ? state.profile.nickname : '';

      const wantsApi = isApiReady()
        && latestSafety.level === 'none'
        && !priorSafety.crisis && !priorSafety.harm && !priorSafety.bullying;

      let reply;
      let meta;
      let apiFailed = false;

      if (wantsApi) {
        try {
          const result = await callExternalAI(initial, lastUser, lastUserIndex, priorSafety, analysis);
          reply = result.content;
          meta = result.meta;
        } catch (error) {
          logDevWarning(error);
          apiFailed = true;
          toast('大模型暂时没有回应，这封回信先由本地陪伴引擎完成。', { tone: 'info', duration: 4600 });
        }
      }

      if (!reply) {
        if (!wantsApi || apiFailed) {
          const delay = REDUCED_MOTION.matches ? 280 : 1300 + Math.min(700, lastUser.content.length * 4);
          if (wantsApi) {
            // 已经等待过网络请求，这里只留一点呼吸时间。
            await sleep(REDUCED_MOTION.matches ? 0 : 280);
          } else {
            await sleep(delay);
          }
        }
        const local = Companion.generateReply({
          text: lastUser.content,
          mood: initial.mood,
          mode: initial.mode,
          nickname: nickname,
          isFollowUp: isFollowUp,
          priorSafety: priorSafety,
          previousReplies: previousReplies
        });
        reply = local.content;
        meta = local.meta;
        if (apiFailed) meta = Object.assign({}, meta, { fallback: true });
      }

      const fresh = getLetter(letterId);
      if (!fresh) return;

      fresh.messages.push({
        id: uid('msg'),
        role: 'assistant',
        content: reply,
        createdAt: Date.now(),
        meta: Object.assign({}, meta, { safety: meta && meta.safety ? meta.safety : latestSafety })
      });
      mergeSafety(fresh.safety, (meta && meta.safety) || latestSafety);
      fresh.status = 'ready';
      fresh.updatedAt = Date.now();
      saveLetters();
      updateChrome();

      if (state.route.name === 'thread' && state.route.id === letterId) {
        state.scrollToEnd = true;
        renderRoute({ scroll: false });
      } else {
        toast('纸鸢的回信到了，去“我的信箱”看看吧。', { tone: 'success' });
      }
    } catch (error) {
      logDevWarning(error);
      const fresh = getLetter(letterId);
      if (fresh) {
        const fallback = Companion.generateReply({
          text: fresh.messages.length ? fresh.messages[fresh.messages.length - 1].content : '',
          mood: fresh.mood,
          mode: fresh.mode,
          nickname: state.profile ? state.profile.nickname : '',
          isFollowUp: fresh.messages.length > 1,
          previousReplies: fresh.messages.filter(function (message) { return message.role === 'assistant'; }).map(function (message) { return message.content; })
        });
        fresh.messages.push({
          id: uid('msg'),
          role: 'assistant',
          content: fallback.content,
          createdAt: Date.now(),
          meta: fallback.meta
        });
        fresh.status = 'ready';
        fresh.updatedAt = Date.now();
        saveLetters();
        if (state.route.name === 'thread' && state.route.id === letterId) renderRoute({ scroll: false });
      }
    } finally {
      generating.delete(letterId);
    }
  }

  function handleFeedback(letterId, messageId, value) {
    const letter = getLetter(letterId);
    if (!letter) return;
    if (['heard', 'helpful', 'missed'].indexOf(value) === -1) return;
    letter.feedback = { messageId: messageId, value: value };
    saveLetters();
    if (value === 'missed') {
      focusLater('#followup-input');
    }
    renderRoute({ scroll: false });
    if (value === 'heard') toast('谢谢你告诉纸鸢，它收到了。');
    else if (value === 'helpful') toast('很高兴这封回信帮到了一点忙。');
  }

  function handleFollowupSubmit(event) {
    event.preventDefault();
    const form = event.target;
    const letterId = form.dataset.letter;
    const letter = getLetter(letterId);
    if (!letter || letter.status === 'pending') return;

    const textarea = $('#followup-input');
    const text = String((state.threadDrafts[letterId] != null ? state.threadDrafts[letterId] : (textarea ? textarea.value : '')) || '').trim();
    if (!text) {
      if (textarea) textarea.focus();
      return;
    }

    const now = Date.now();
    letter.messages.push({ id: uid('msg'), role: 'user', content: text, createdAt: now });
    mergeSafety(letter.safety, Companion.detectSafety(text));
    letter.status = 'pending';
    letter.updatedAt = now;
    state.threadDrafts[letterId] = '';
    saveLetters();
    state.scrollToEnd = true;
    renderRoute({ scroll: false });
    ensureReply(letterId);
  }

  function confirmDeleteLetter(letterId) {
    const letter = getLetter(letterId);
    if (!letter) return;
    openConfirm({
      eyebrow: 'DELETE THIS LETTER',
      title: '删除这封信？',
      text: '删除后，这封信和纸鸢的回信都会从这台设备上消失，且无法恢复。',
      confirmLabel: '确认删除',
      cancelLabel: '先留着',
      danger: true,
      onConfirm: function () {
        closeModal();
        state.letters = state.letters.filter(function (item) { return item.id !== letterId; });
        delete state.threadDrafts[letterId];
        saveLetters();
        updateChrome();
        navigateTo('#/inbox');
        toast('这封信已经被删除了。', { tone: 'success' });
      }
    });
  }

  /* ------------------------------------------------------------------ *
   * 情绪工具箱
   * ------------------------------------------------------------------ */
  function toolTabButton(id, iconName, title, sub, activeTab) {
    const active = activeTab === id;
    return `<button type="button" class="tool-tab${active ? ' is-active' : ''}" role="tab" id="tool-tab-${id}" aria-selected="${active}" aria-controls="tool-panel" tabindex="${active ? '0' : '-1'}" data-action="tools-tab" data-tab="${id}">
      <span class="tool-tab__icon">${icon(iconName)}</span>
      <span class="tool-tab__text"><strong>${title}</strong><small>${sub}</small></span>
    </button>`;
  }

  function toolsView() {
    const tab = state.tools.tab;
    const panelTitles = { breath: '呼吸小屋', grounding: '五感着陆', reframe: '念头转弯' };
    let panel = '';
    if (tab === 'grounding') panel = groundingPanelHtml();
    else if (tab === 'reframe') panel = reframePanelHtml();
    else panel = breathPanelHtml();

    return `<main class="view view-tools">
      <header class="page-head">
        <p class="eyebrow">LITTLE TOOLBOX</p>
        <h1>情绪工具箱</h1>
        <p class="page-lead">当情绪很大、又说不清楚的时候，先让身体慢下来。这里没有任务，只有几个可以随时停下来的小练习。</p>
      </header>

      <div class="tool-tabs" role="tablist" aria-label="情绪工具">
        ${toolTabButton('breath', 'wind', '呼吸小屋', '4-2-6 呼吸', tab)}
        ${toolTabButton('grounding', 'leaf', '五感着陆', '5-4-3-2-1', tab)}
        ${toolTabButton('reframe', 'refresh', '念头转弯', '换个说法', tab)}
      </div>

      <section class="tool-stage card" id="tool-panel" role="tabpanel" aria-labelledby="tool-tab-${tab}" aria-label="${panelTitles[tab]}">
        ${panel}
      </section>

      <p class="tools-footnote">${icon('info')} 这些小练习不能替代专业帮助。如果情绪持续困扰你，请告诉可信任的成年人，或点击页面上的“支持”。</p>
    </main>`;
  }

  /* ---------- 4-2-6 呼吸 ---------- */
  function breathCheckinReply(value) {
    if (value === 'better') return '很好。把这份“稳一点”的感觉记在心里，需要的时候可以再来一次。';
    if (value === 'same') return '没关系，能停下来做完这几步已经很不容易了。可以喝口水，或者继续做点让你舒服的事。';
    if (value === 'worse') return '谢谢你诚实地告诉我。可以回到自然呼吸，不用勉强；也可以试试“五感着陆”，或者找个人说说话。';
    return '';
  }

  function breathPanelHtml() {
    const b = state.tools.breath;
    const layoutPhase = b.running ? b.phase : (b.sessionDone ? 'done' : 'idle');
    const btnLabel = b.running ? '先停一下' : (b.sessionDone ? '再来 3 轮' : '开始 3 轮呼吸');
    const checkinReply = breathCheckinReply(b.checkin);
    return `<div class="tool-panel breath-layout" data-phase="${layoutPhase}">
      <div class="tool-panel__info">
        <p class="eyebrow">BREATHE WITH ME</p>
        <h2>4-2-6 呼吸练习</h2>
        <p class="tool-lead">不用努力放空，只要把注意力借给呼吸一会儿。跟着圆环，慢慢来。</p>
        <div class="breath-steps">
          ${BREATH_PHASES.map(function (phase) {
            return `<div class="breath-step" data-step="${phase.id}"><span class="breath-step__num">${phase.seconds}</span><div><strong>${phase.label}</strong><span>${phase.hint} · ${phase.seconds} 拍</span></div></div>`;
          }).join('')}
        </div>
        <div class="tool-controls">
          <button type="button" class="btn btn--primary btn--lg" data-action="breath-toggle" id="breath-toggle" aria-pressed="${b.running}">
            ${icon(b.running ? 'pause' : 'play')}<span id="breath-btn-label">${btnLabel}</span>
          </button>
          <p class="tool-status" id="breath-status" role="status">${esc(b.status)}</p>
        </div>
        <div class="breath-done" id="breath-done"${b.sessionDone ? '' : ' hidden'}>
          <p class="breath-done__title">三轮呼吸完成了。</p>
          <p class="breath-done__text">现在感觉怎么样？</p>
          <div class="checkin-row" role="group" aria-label="呼吸后的感觉">
            <button type="button" class="chip-btn${b.checkin === 'better' ? ' is-active' : ''}" data-action="breath-checkin" data-value="better" aria-pressed="${b.checkin === 'better'}">好一点了</button>
            <button type="button" class="chip-btn${b.checkin === 'same' ? ' is-active' : ''}" data-action="breath-checkin" data-value="same" aria-pressed="${b.checkin === 'same'}">差不多</button>
            <button type="button" class="chip-btn${b.checkin === 'worse' ? ' is-active' : ''}" data-action="breath-checkin" data-value="worse" aria-pressed="${b.checkin === 'worse'}">还是不太舒服</button>
          </div>
          <p class="checkin-reply" id="breath-checkin-reply"${checkinReply ? '' : ' hidden'}>${esc(checkinReply)}</p>
        </div>
        <p class="tool-note">如果感到头晕或不舒服，请回到自然呼吸，不用勉强自己。</p>
      </div>
      <div class="breath-stage" aria-hidden="true">
        <div class="breath-rings"><span></span><span></span><span></span></div>
        <div class="breath-orb" id="breath-orb">
          <span class="breath-orb__phase" id="breath-phase">${b.running ? '' : (b.sessionDone ? '完成' : '准备')}</span>
          <span class="breath-orb__count" id="breath-count">${b.running ? '' : (b.sessionDone ? '3/3' : '—')}</span>
          <span class="breath-orb__hint" id="breath-hint">${b.sessionDone ? '慢慢回到自然呼吸' : '跟着圆环慢下来'}</span>
        </div>
        <div class="breath-dots" id="breath-dots" aria-hidden="true">
          <span class="breath-dot"></span><span class="breath-dot"></span><span class="breath-dot"></span>
        </div>
      </div>
      <span class="sr-only" id="breath-live" aria-live="polite"></span>
    </div>`;
  }

  function clearBreathTimers() {
    breathTimers.forEach(function (timer) { clearTimeout(timer); });
    breathTimers = [];
    if (breathInterval) {
      clearInterval(breathInterval);
      breathInterval = null;
    }
  }

  function stopBreathTimers() {
    clearBreathTimers();
    if (state.tools.breath.running) {
      state.tools.breath.running = false;
      state.tools.breath.phase = 'idle';
      state.tools.breath.phaseIndex = 0;
      state.tools.breath.cycle = 0;
      state.tools.breath.sessionDone = false;
      state.tools.breath.status = '准备好了就开始';
    }
  }

  function updateBreathUI() {
    const layout = $('.breath-layout');
    if (!layout) return;
    const b = state.tools.breath;
    const phase = BREATH_PHASES[b.phaseIndex];
    const done = b.sessionDone && !b.running;
    layout.dataset.phase = b.running ? b.phase : (done ? 'done' : 'idle');

    const phaseEl = $('#breath-phase');
    const countEl = $('#breath-count');
    const hintEl = $('#breath-hint');
    if (b.running && phase) {
      if (phaseEl) phaseEl.textContent = phase.label;
      if (countEl) countEl.textContent = String(Math.max(0, b.secondsLeft));
      if (hintEl) hintEl.textContent = phase.hint;
    } else if (done) {
      if (phaseEl) phaseEl.textContent = '完成';
      if (countEl) countEl.textContent = '3/3';
      if (hintEl) hintEl.textContent = '慢慢回到自然呼吸';
    } else {
      if (phaseEl) phaseEl.textContent = '准备';
      if (countEl) countEl.textContent = '—';
      if (hintEl) hintEl.textContent = '跟着圆环慢下来';
    }

    $$('.breath-step', layout).forEach(function (stepEl) {
      const stepIndex = BREATH_PHASES.findIndex(function (p) { return p.id === stepEl.dataset.step; });
      const active = b.running && stepEl.dataset.step === b.phase;
      const finished = done || (b.running && stepIndex < b.phaseIndex);
      stepEl.classList.toggle('is-active', active);
      stepEl.classList.toggle('is-finished', finished);
    });

    $$('.breath-dot', layout).forEach(function (dot, index) {
      const cycleNumber = index + 1;
      dot.classList.toggle('is-active', b.running && b.cycle === cycleNumber);
      dot.classList.toggle('is-done', done || (b.running && cycleNumber < b.cycle));
    });

    const toggleBtn = $('#breath-toggle');
    if (toggleBtn) {
      toggleBtn.setAttribute('aria-pressed', b.running ? 'true' : 'false');
      const use = toggleBtn.querySelector('use');
      if (use) use.setAttribute('href', b.running ? '#i-pause' : '#i-play');
    }
    const btnLabel = $('#breath-btn-label');
    if (btnLabel) btnLabel.textContent = b.running ? '先停一下' : (done ? '再来 3 轮' : '开始 3 轮呼吸');

    const statusEl = $('#breath-status');
    if (statusEl) statusEl.textContent = b.status;

    const doneEl = $('#breath-done');
    if (doneEl) doneEl.hidden = !b.sessionDone;

    $$('.breath-done .chip-btn').forEach(function (button) {
      const active = button.dataset.value === b.checkin;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    const replyEl = $('#breath-checkin-reply');
    if (replyEl) {
      const reply = breathCheckinReply(b.checkin);
      replyEl.textContent = reply;
      replyEl.hidden = !reply;
    }

    const live = $('#breath-live');
    if (live) {
      if (b.running && phase) live.textContent = `${phase.label}，${Math.max(0, b.secondsLeft)} 秒`;
      else if (done) live.textContent = '三轮呼吸练习完成';
      else live.textContent = '';
    }
  }

  function startBreathSession() {
    clearBreathTimers();
    const b = state.tools.breath;
    b.running = true;
    b.sessionDone = false;
    b.checkin = null;
    b.cycle = 1;
    b.phaseIndex = 0;
    b.status = '跟着圆环慢慢来，不用很用力。';
    enterBreathPhase();
  }

  function enterBreathPhase() {
    const b = state.tools.breath;
    const phase = BREATH_PHASES[b.phaseIndex];
    b.phase = phase.id;
    b.secondsLeft = phase.seconds;
    updateBreathUI();
    clearInterval(breathInterval);
    breathInterval = setInterval(function () {
      b.secondsLeft = Math.max(0, b.secondsLeft - 1);
      const countEl = $('#breath-count');
      if (countEl) countEl.textContent = String(b.secondsLeft);
      const live = $('#breath-live');
      if (live) live.textContent = `${phase.label}，${b.secondsLeft} 秒`;
    }, 1000);
    const timer = setTimeout(function () {
      if (b.phaseIndex < BREATH_PHASES.length - 1) {
        b.phaseIndex += 1;
        enterBreathPhase();
      } else if (b.cycle < b.cyclesTotal) {
        b.cycle += 1;
        b.phaseIndex = 0;
        enterBreathPhase();
      } else {
        finishBreathSession();
      }
    }, phase.seconds * 1000);
    breathTimers.push(timer);
  }

  function finishBreathSession() {
    clearBreathTimers();
    const b = state.tools.breath;
    b.running = false;
    b.sessionDone = true;
    b.phase = 'done';
    b.phaseIndex = 0;
    b.secondsLeft = 0;
    b.status = '三轮完成了，慢慢回到自然的呼吸。';
    updateBreathUI();
  }

  function pauseBreathSession() {
    clearBreathTimers();
    const b = state.tools.breath;
    b.running = false;
    b.sessionDone = false;
    b.phase = 'idle';
    b.phaseIndex = 0;
    b.cycle = 0;
    b.secondsLeft = 0;
    b.status = '没关系，想继续的时候再开始。';
    updateBreathUI();
  }

  function toggleBreath() {
    if (state.tools.breath.running) pauseBreathSession();
    else startBreathSession();
  }

  function handleBreathCheckin(value) {
    if (['better', 'same', 'worse'].indexOf(value) === -1) return;
    const b = state.tools.breath;
    b.checkin = value;
    if (value === 'worse') b.status = '谢谢你诚实地告诉我。可以回到自然呼吸，也可以试试其他工具。';
    updateBreathUI();
  }

  /* ---------- 5-4-3-2-1 五感着陆 ---------- */
  function groundingCheckinReply(value) {
    if (value === 'steadier') return '很好。把这份“稳一点”的感觉记在心里，需要的时候可以再来一次。';
    if (value === 'floating') return '没关系，能停下来做完这几步已经很不容易了。可以喝口水，或者继续做点让你舒服的事。';
    if (value === 'curious') return '谢谢你愿意了解它。需要的时候，这个工具随时都在。';
    return '';
  }

  function groundingPanelHtml() {
    const g = state.tools.grounding;
    const steps = Data.groundingSteps;
    const infoSteps = `<ol class="ground-steps">
      ${steps.map(function (step, index) {
        const active = !g.done && index === g.step;
        const finished = g.done || index < g.step;
        return `<li class="ground-step${active ? ' is-active' : ''}${finished ? ' is-finished' : ''}">
          <span class="ground-step__num">${step.numeral}</span>
          <span class="ground-step__label"><strong>${step.sense}</strong><small>${step.count} 样</small></span>
          ${finished ? `<span class="ground-step__check">${icon('check')}</span>` : ''}
        </li>`;
      }).join('')}
    </ol>`;

    let cardHtml = '';
    if (!g.done) {
      const step = steps[g.step];
      const items = g.items[g.step];
      const full = items.length >= step.count;
      const total = g.items.reduce(function (sum, list) { return sum + list.length; }, 0);
      cardHtml = `<div class="grounding-card">
        <div class="grounding-card__top">
          <span class="eyebrow">STEP ${g.step + 1} / ${steps.length}</span>
          <span class="grounding-progress" aria-hidden="true">${steps.map(function (_, i) { return `<i class="${i < g.step ? 'is-done' : ''}${i === g.step ? ' is-active' : ''}"></i>`; }).join('')}</span>
        </div>
        <div class="grounding-title-row">
          <span class="grounding-big-num" aria-hidden="true">${step.numeral}</span>
          <h3>${step.prompt}</h3>
        </div>
        <p class="grounding-hint">${g.step === 0 ? '写不出来也没关系，可以跳过这一步。' : `已经记下 ${total} 样了，慢慢来。`}</p>
        <div class="grounding-items" aria-live="polite">
          ${items.length
            ? items.map(function (item, index) {
                return `<span class="grounding-chip">${esc(item)}<button type="button" data-action="g-remove" data-step="${g.step}" data-index="${index}" aria-label="移除：${esc(item)}">${icon('close')}</button></span>`;
              }).join('')
            : '<p class="grounding-empty">还没有写。慢慢看一看、听一听，想到什么就写什么。</p>'}
        </div>
        <form class="grounding-form" id="grounding-form" novalidate>
          <input class="input" id="grounding-input" data-field="grounding-draft" type="text" maxlength="32" placeholder="${esc(step.placeholder)}" value="${esc(g.draft)}" autocomplete="off" aria-label="写下你注意到的东西"${full ? ' disabled' : ''}>
          <button type="submit" class="btn btn--secondary"${full ? ' disabled' : ''}>${icon('plus')} 添一件</button>
        </form>
        <p class="field-hint field-hint--error" id="grounding-error" role="alert" hidden></p>
        <p class="grounding-full"${full ? '' : ' hidden'}>已经找齐 ${step.count} 样了，可以继续下一步。</p>
        <div class="grounding-actions">
          <button type="button" class="text-btn" data-action="g-back"${g.step === 0 ? ' disabled' : ''}>${icon('arrow-left')} 上一步</button>
          <div class="grounding-actions__right">
            <button type="button" class="text-btn" data-action="g-skip">${g.step === steps.length - 1 ? '先这样，完成' : '跳过这一步'}</button>
            <button type="button" class="btn btn--primary" id="grounding-next" data-action="g-next"${items.length === 0 ? ' disabled' : ''}>${g.step === steps.length - 1 ? '完成练习' : '下一步'} ${icon('arrow-right')}</button>
          </div>
        </div>
      </div>`;
    } else {
      const total = g.items.reduce(function (sum, list) { return sum + list.length; }, 0);
      const reply = groundingCheckinReply(g.checkin);
      cardHtml = `<div class="grounding-card grounding-done">
        <span class="done-seal" aria-hidden="true">${icon('leaf')}</span>
        <p class="eyebrow">BACK TO THIS MOMENT</p>
        <h3 id="grounding-done-title" tabindex="-1">你已经回到了此刻。</h3>
        <p class="grounding-done__lead">刚才，你借助五感找到了 ${total} 样东西。谢谢你愿意停下来，陪自己一会儿。</p>
        <div class="grounding-summary">
          ${steps.map(function (step, index) {
            const list = g.items[index];
            if (!list.length) return '';
            return `<div class="grounding-summary__row"><span class="grounding-summary__sense">${step.sense}</span><div class="grounding-summary__items">${list.map(function (item) { return `<span class="grounding-chip grounding-chip--static">${esc(item)}</span>`; }).join('')}</div></div>`;
          }).join('')}
        </div>
        <p class="breath-done__text">现在，感觉怎么样？</p>
        <div class="checkin-row" role="group" aria-label="着陆练习后的感觉">
          <button type="button" class="chip-btn${g.checkin === 'steadier' ? ' is-active' : ''}" data-action="g-checkin" data-value="steadier" aria-pressed="${g.checkin === 'steadier'}">稳了一点</button>
          <button type="button" class="chip-btn${g.checkin === 'floating' ? ' is-active' : ''}" data-action="g-checkin" data-value="floating" aria-pressed="${g.checkin === 'floating'}">还是有点飘</button>
          <button type="button" class="chip-btn${g.checkin === 'curious' ? ' is-active' : ''}" data-action="g-checkin" data-value="curious" aria-pressed="${g.checkin === 'curious'}">只是想试试</button>
        </div>
        <p class="checkin-reply" id="grounding-checkin-reply"${reply ? '' : ' hidden'}>${esc(reply)}</p>
        <button type="button" class="text-btn grounding-restart" data-action="g-restart">${icon('refresh')} 再练一次</button>
      </div>`;
    }

    return `<div class="tool-panel grounding-layout">
      <div class="tool-panel__info">
        <p class="eyebrow">COME BACK TO NOW</p>
        <h2>5-4-3-2-1 着陆练习</h2>
        <p class="tool-lead">当脑子转得太快，用五感把自己慢慢带回此刻。一次只注意一种感觉，不用着急。</p>
        ${infoSteps}
        <p class="tool-note">这不是任务，只是陪你回到当下。写不出来的时候，跳过也是可以的。</p>
      </div>
      ${cardHtml}
    </div>`;
  }

  function handleGroundingAdd() {
    const g = state.tools.grounding;
    if (g.done) return;
    const step = Data.groundingSteps[g.step];
    const input = $('#grounding-input');
    const value = String(input ? input.value : g.draft || '').trim();
    const errorEl = $('#grounding-error');
    if (!value) {
      if (errorEl) {
        errorEl.textContent = '先写下一件你注意到的东西，或者跳过这一步。';
        errorEl.hidden = false;
      }
      if (input) input.focus();
      return;
    }
    if (g.items[g.step].length >= step.count) return;
    g.items[g.step].push(value.slice(0, 32));
    g.draft = '';
    focusLater(g.items[g.step].length >= step.count ? '#grounding-next' : '#grounding-input');
    renderRoute({ scroll: false });
  }

  function advanceGrounding() {
    const g = state.tools.grounding;
    g.draft = '';
    if (g.step < Data.groundingSteps.length - 1) {
      g.step += 1;
      focusLater('#grounding-input');
    } else {
      g.done = true;
      focusLater('#grounding-done-title');
    }
    renderRoute({ scroll: false });
  }

  function groundingNext() {
    const g = state.tools.grounding;
    if (g.items[g.step].length === 0) {
      const errorEl = $('#grounding-error');
      if (errorEl) {
        errorEl.textContent = '至少写下一件你注意到的东西，或者点“跳过这一步”。';
        errorEl.hidden = false;
      }
      return;
    }
    advanceGrounding();
  }

  function groundingBack() {
    const g = state.tools.grounding;
    if (g.step > 0) {
      g.step -= 1;
      g.draft = '';
      focusLater('#grounding-input');
      renderRoute({ scroll: false });
    }
  }

  function groundingRemove(step, index) {
    const g = state.tools.grounding;
    if (!g.items[step] || index < 0 || index >= g.items[step].length) return;
    g.items[step].splice(index, 1);
    focusLater('#grounding-input');
    renderRoute({ scroll: false });
  }

  function groundingRestart() {
    state.tools.grounding = initialGroundingState();
    focusLater('#grounding-input');
    renderRoute({ scroll: false });
  }

  function handleGroundingCheckin(value) {
    if (['steadier', 'floating', 'curious'].indexOf(value) === -1) return;
    const g = state.tools.grounding;
    g.checkin = value;
    focusLater(`.grounding-done .chip-btn[data-value="${value}"]`);
    renderRoute({ scroll: false });
  }

  /* ---------- 念头转弯 ---------- */
  function reframeProgress(step) {
    return `<div class="reframe-progress"><span class="eyebrow">STEP ${step + 1} / 3</span><span class="reframe-progress__track" aria-hidden="true"><i style="width:${Math.round(((step + 1) / 3) * 100)}%"></i></span></div>`;
  }

  function reframePanelHtml() {
    const r = state.tools.reframe;
    const f = r.fields;
    const infoSteps = `<ol class="reframe-info-steps">
      ${[
        ['01', '把念头写下来', '先不评判它对不对。'],
        ['02', '分开事实与猜测', '事实是发生了什么，猜测是脑中补出的解释。'],
        ['03', '像对朋友一样对自己说', '把想对朋友说的话，也送给自己。']
      ].map(function (item, index) {
        const active = !r.done && index === r.step;
        const finished = r.done || index < r.step;
        return `<li class="${active ? 'is-active' : ''}${finished ? ' is-finished' : ''}"><span>${item[0]}</span><div><strong>${item[1]}</strong><small>${item[2]}</small></div></li>`;
      }).join('')}
    </ol>`;

    let cardHtml = '';
    if (!r.done) {
      if (r.step === 0) {
        cardHtml = `<div class="reframe-card">
          ${reframeProgress(0)}
          <h3>现在最让你难受的那个念头是什么？</h3>
          <p class="reframe-hint">原样写下来就好，不用管它对不对。比如：“我这次没考好，我就是个失败的人。”</p>
          <label class="sr-only" for="reframe-thought">让你难受的念头</label>
          <textarea class="input input--area" id="reframe-thought" data-field="reframe-thought" rows="4" maxlength="300" placeholder="我……">${esc(f.thought)}</textarea>
          <div class="reframe-actions">
            <span class="reframe-actions__hint">${icon('lock')} 只保存在当前页面，不会自动发送</span>
            <button type="button" class="btn btn--primary" data-action="reframe-next">下一步 ${icon('arrow-right')}</button>
          </div>
        </div>`;
      } else if (r.step === 1) {
        cardHtml = `<div class="reframe-card">
          ${reframeProgress(1)}
          <h3>把事实和猜测分开来看看。</h3>
          <p class="reframe-hint">事实是已经发生的事，猜测是我们在脑子里补出的解释。写多少都可以。</p>
          <label class="field-label" for="reframe-fact">已经发生的事实</label>
          <textarea class="input input--area" id="reframe-fact" data-field="reframe-fact" rows="3" maxlength="400" placeholder="比如：这次月考的数学成绩比上次低了 12 分。">${esc(f.fact)}</textarea>
          <label class="field-label" for="reframe-guess">我脑中的猜测（可以留空）</label>
          <textarea class="input input--area" id="reframe-guess" data-field="reframe-guess" rows="3" maxlength="400" placeholder="比如：老师一定觉得我很笨，我以后肯定也学不好了。">${esc(f.guess)}</textarea>
          <div class="reframe-actions">
            <button type="button" class="text-btn" data-action="reframe-back">${icon('arrow-left')} 上一步</button>
            <button type="button" class="btn btn--primary" data-action="reframe-next">下一步 ${icon('arrow-right')}</button>
          </div>
        </div>`;
      } else {
        cardHtml = `<div class="reframe-card">
          ${reframeProgress(2)}
          <h3>如果是最好的朋友遇到这件事，你会对 TA 说什么？</h3>
          <p class="reframe-hint">不用讲大道理，也不用假装乐观。只说一句你真心想对 TA 说的话。</p>
          <label class="sr-only" for="reframe-friend">想对朋友说的话</label>
          <textarea class="input input--area" id="reframe-friend" data-field="reframe-friend" rows="4" maxlength="400" placeholder="比如：一次考试没考好，不代表你这个人不行。">${esc(f.friend)}</textarea>
          <div class="reframe-actions">
            <button type="button" class="text-btn" data-action="reframe-back">${icon('arrow-left')} 上一步</button>
            <button type="button" class="btn btn--primary" data-action="reframe-next">看看这句话 ${icon('sparkles')}</button>
          </div>
        </div>`;
      }
    } else {
      cardHtml = `<div class="reframe-card reframe-result">
        <p class="eyebrow">A NOTE TO MYSELF</p>
        <span class="reframe-result__mark" aria-hidden="true">“</span>
        <blockquote>${esc(f.friend)}</blockquote>
        <p class="reframe-result__lead">这句话，是你想对朋友说的。<br>现在，也请把它送给自己。</p>
        <div class="reframe-compare">
          <div class="reframe-compare__item"><span>原来的念头</span><p>${esc(f.thought)}</p></div>
          <div class="reframe-compare__item"><span>我注意到的事实</span><p>${esc(f.fact)}</p></div>
          ${f.guess.trim() ? `<div class="reframe-compare__item"><span>我脑中的猜测</span><p>${esc(f.guess)}</p></div>` : ''}
        </div>
        <p class="reframe-result__foot">${icon('heart')} 你不需要立刻相信新的话，能松动一点点，就已经很好。</p>
        <div class="reframe-actions reframe-actions--center">
          <button type="button" class="text-btn" data-action="reframe-back">${icon('arrow-left')} 回去改一改</button>
          <button type="button" class="btn btn--secondary" data-action="reframe-restart" id="reframe-done-title" tabindex="-1">${icon('refresh')} 再写一张</button>
        </div>
      </div>`;
    }

    return `<div class="tool-panel reframe-layout">
      <div class="tool-panel__info">
        <p class="eyebrow">REFRAME THE THOUGHT</p>
        <h2>念头转个弯</h2>
        <p class="tool-lead">难受的时候，大脑容易把“一件事没做好”说成“我整个人都不好”。试着把事实和猜测分开，再像对待朋友一样对待自己。</p>
        ${infoSteps}
        <p class="tool-note">这是一个自我梳理的小练习，不要求你立刻变得积极，也不替代专业帮助。</p>
      </div>
      ${cardHtml}
    </div>`;
  }

  function focusNow(selector) {
    const el = $(selector);
    if (el) {
      try { el.focus({ preventScroll: true }); } catch (error) { el.focus(); }
    }
  }

  function reframeNext() {
    const r = state.tools.reframe;
    const f = r.fields;
    if (r.step === 0) {
      if (!f.thought.trim()) {
        toast('先写下那个让你难受的念头，哪怕只有一句。');
        focusNow('#reframe-thought');
        return;
      }
      r.step = 1;
      focusLater('#reframe-fact');
      renderRoute({ scroll: false });
    } else if (r.step === 1) {
      if (!f.fact.trim()) {
        toast('试着写下一件已经发生的事实，不用写得很完整。');
        focusNow('#reframe-fact');
        return;
      }
      r.step = 2;
      focusLater('#reframe-friend');
      renderRoute({ scroll: false });
    } else {
      if (!f.friend.trim()) {
        toast('如果朋友遇到这件事，你会对 TA 说什么？写一句就好。');
        focusNow('#reframe-friend');
        return;
      }
      r.done = true;
      focusLater('#reframe-done-title');
      renderRoute({ scroll: false });
    }
  }

  function reframeBack() {
    const r = state.tools.reframe;
    if (r.done) {
      r.done = false;
      r.step = 2;
      focusLater('#reframe-friend');
    } else if (r.step > 0) {
      r.step -= 1;
      focusLater(r.step === 0 ? '#reframe-thought' : '#reframe-fact');
    } else {
      return;
    }
    renderRoute({ scroll: false });
  }

  function reframeRestart() {
    state.tools.reframe = initialReframeState();
    focusLater('#reframe-thought');
    renderRoute({ scroll: false });
  }

  function handleToolsTab(tab) {
    if (['breath', 'grounding', 'reframe'].indexOf(tab) === -1) return;
    if (state.tools.tab === tab) return;
    clearBreathTimers();
    state.tools.breath = initialBreathState();
    state.tools.tab = tab;
    focusLater(`#tool-tab-${tab}`);
    renderRoute({ scroll: false });
  }

  /* ------------------------------------------------------------------ *
   * 我的角落
   * ------------------------------------------------------------------ */
  function contactItemHtml(contact) {
    const firstChar = Array.from(String(contact.name).trim())[0] || '守';
    const showRelation = contact.relation && contact.relation !== contact.name;
    return `<li class="contact-item">
      <span class="contact-item__avatar" aria-hidden="true">${esc(firstChar)}</span>
      <div class="contact-item__info">
        <strong>${esc(contact.name)}${showRelation ? `<small>${esc(contact.relation)}</small>` : ''}</strong>
        <a href="${esc(telHref(contact.phone))}">${esc(contact.phone)}</a>
      </div>
      <div class="contact-item__actions">
        <a class="icon-btn" href="${esc(telHref(contact.phone))}" aria-label="拨打 ${esc(contact.name)} 的电话" title="拨打">${icon('phone')}</a>
        <button type="button" class="icon-btn icon-btn--danger" data-action="contact-delete" data-id="${esc(contact.id)}" aria-label="删除联系人 ${esc(contact.name)}" title="删除">${icon('trash')}</button>
      </div>
    </li>`;
  }

  function aiSettingsHtml() {
    const settings = state.settings;
    const apiMode = !!settings.apiEnabled;
    return `<form id="ai-form" class="ai-form" novalidate>
      <div class="engine-options" role="radiogroup" aria-label="选择回信引擎">
        <label class="engine-option${apiMode ? '' : ' is-selected'}">
          <input type="radio" name="ai-mode" value="local" data-field="ai-mode"${apiMode ? '' : ' checked'}>
          <span class="engine-option__icon">${icon('wifi-off')}</span>
          <span class="engine-option__body">
            <strong>本地陪伴引擎 <em>默认</em></strong>
            <span class="engine-option__tag">不联网 · 离线可用 · 数据不出设备</span>
            <small>内置情绪与主题识别，以及人工撰写的反思性倾听回信。稳定、快速，适合课程演示与离线使用。</small>
          </span>
          <span class="engine-option__radio" aria-hidden="true"></span>
        </label>
        <label class="engine-option${apiMode ? ' is-selected' : ''}">
          <input type="radio" name="ai-mode" value="api" data-field="ai-mode"${apiMode ? ' checked' : ''}>
          <span class="engine-option__icon">${icon('key')}</span>
          <span class="engine-option__body">
            <strong>大模型增强 <em>可选</em></strong>
            <span class="engine-option__tag">OpenAI 兼容接口 · 按需开启</span>
            <small>调用你配置的大模型生成回信，表达更灵活。信件内容会发送给该服务商；安全识别与危机回应仍由本地优先完成。</small>
          </span>
          <span class="engine-option__radio" aria-hidden="true"></span>
        </label>
      </div>

      <div class="api-fields" id="api-fields"${apiMode ? '' : ' hidden'}>
        <div class="api-fields__grid">
          <div class="api-field api-field--full">
            <label class="field-label" for="ai-endpoint">接口地址 <span class="field-optional">OpenAI 兼容的 /chat/completions</span></label>
            <input class="input" id="ai-endpoint" data-field="ai-endpoint" type="url" inputmode="url" placeholder="https://api.openai.com/v1/chat/completions" value="${esc(settings.endpoint)}" autocomplete="off" spellcheck="false">
          </div>
          <div class="api-field">
            <label class="field-label" for="ai-model">模型名称</label>
            <input class="input" id="ai-model" data-field="ai-model" type="text" placeholder="例如 gpt-4o-mini、deepseek-chat" value="${esc(settings.model)}" autocomplete="off" spellcheck="false">
          </div>
          <div class="api-field">
            <label class="field-label" for="ai-key">API Key</label>
            <input class="input" id="ai-key" data-field="ai-key" type="password" placeholder="${settings.apiKey ? '已保存在本机，留空则保持不变' : 'sk-...'}" autocomplete="off" spellcheck="false">
          </div>
        </div>
        <p class="form-note">${icon('lock')}<span>Key 只保存在当前浏览器中，不会写入导出的数据文件。公开部署时，请改用服务端代理，不要把 Key 直接放在前端。若接口不允许浏览器跨域访问（CORS），回信会自动回退到本地陪伴引擎。</span></p>
      </div>

      <p class="ai-error" id="ai-error" role="alert" hidden></p>
      <div class="ai-actions">
        <button type="submit" class="btn btn--secondary">${icon('check')} 保存 AI 设置</button>
        <span class="ai-actions__hint">${isApiReady() ? `${icon('sparkles')} 当前回信：大模型增强` : `${icon('shield')} 当前回信：本地陪伴引擎`}</span>
      </div>
    </form>`;
  }

  function meView() {
    const profile = state.profile || { nickname: '小风筝', avatar: 'kite', joinedAt: Date.now() };
    const apiOn = !!state.settings.apiEnabled;
    return `<main class="view view-me">
      <header class="page-head">
        <p class="eyebrow">MY CORNER</p>
        <h1>我的角落</h1>
        <p class="page-lead">你可以决定，什么被留下，什么被忘记。</p>
      </header>

      <section class="profile-card card">
        <div class="profile-card__avatar">${avatarHtml(profile.avatar, 'avatar--xl')}</div>
        <div class="profile-card__info">
          <p class="eyebrow">THIS IS YOU</p>
          <h2>${esc(profile.nickname)}</h2>
          <p>从 ${esc(formatDateCN(profile.joinedAt))} 开始，把心事寄到这里。</p>
        </div>
        <p class="profile-card__note">这里没有别人，只有你和纸鸢。<br>写下的每一封信，都只属于你。</p>
        <button type="button" class="btn btn--ghost btn--sm" data-action="edit-profile">${icon('edit')} 编辑称呼</button>
      </section>

      <div class="me-grid">
        <section class="card contacts-card">
          <div class="card-head">
            <div><p class="eyebrow">MY SAFE PEOPLE</p><h2>守护清单</h2><p>在特别难熬的时刻，可以提醒你联系谁。</p></div>
            <button type="button" class="btn btn--ghost btn--sm" data-action="add-contact"${state.contacts.length >= 3 ? ' disabled' : ''}>${icon('plus')} 添加</button>
          </div>
          ${state.contacts.length
            ? `<ul class="contact-list">${state.contacts.map(contactItemHtml).join('')}</ul>`
            : `<div class="empty-mini"><span class="empty-mini__icon">${icon('heart')}</span><p>还没有添加。需要的时候，你也可以找身边任何一个愿意听你说话的成年人。</p></div>`}
          <p class="card-note">${icon('lock')} 号码只保存在这台设备里。请先征得对方同意，并确认这是你们平时会接通的号码。</p>
        </section>

        <section class="card privacy-card">
          <div class="card-head">
            <div><p class="eyebrow">YOUR DATA, YOUR RULES</p><h2>隐私与数据</h2><p>你对这些数据拥有最后的决定权。</p></div>
            <span class="privacy-badge">${icon('lock')} 只在本机</span>
          </div>
          <ul class="privacy-list">
            <li>${icon('check')}<div><strong>不需要真实身份</strong><span>不收集真实姓名、手机号或邮箱，也不需要注册。</span></div></li>
            <li>${icon('check')}<div><strong>默认只保存在这台设备</strong><span>信、回信和守护清单存放在当前浏览器里，不会上传到纸鸢的服务器。</span></div></li>
            ${apiOn ? `<li class="privacy-list__warn">${icon('info')}<div><strong>大模型增强已开启</strong><span>回信时，信件内容会发送到你配置的服务商。请避免写入真实姓名、学校等身份信息。</span></div></li>` : ''}
            <li>${icon('check')}<div><strong>你可以带走，也可以忘记</strong><span>随时导出为 JSON 文件，或一键清除全部数据。</span></div></li>
          </ul>
          <div class="data-actions">
            <button type="button" class="btn btn--secondary btn--sm" data-action="export-data">${icon('download')} 导出我的数据</button>
            <button type="button" class="btn btn--danger-ghost btn--sm" data-action="clear-data">${icon('trash')} 清除全部数据</button>
          </div>
        </section>
      </div>

      <section class="card ai-card" id="ai-section">
        <div class="card-head">
          <div><p class="eyebrow">HOW ZHIYUAN REPLIES</p><h2>纸鸢是怎样回信的？</h2><p>默认使用本地陪伴引擎；如果你愿意，也可以接入自己的大模型。</p></div>
          <span class="privacy-badge privacy-badge--soft">${icon('info')} 可解释 · 可退出</span>
        </div>
        ${aiSettingsHtml()}
      </section>

      <section class="educator-card" aria-labelledby="educator-title">
        <div class="educator-card__head">
          <p class="eyebrow">FOR FUTURE EDUCATORS</p>
          <h2 id="educator-title">写给未来的教育者</h2>
          <p>我们不是要用 AI 替代老师，而是希望让每一个说不出口的瞬间，都多一个被接住的机会。</p>
        </div>
        <div class="educator-principles">
          <div class="educator-principle"><span>01</span><h3>先接住情绪，再谈办法</h3><p>默认回信方式是“先听我说”，把要不要建议的选择权还给学生。</p></div>
          <div class="educator-principle"><span>02</span><h3>把隐私写进产品</h3><p>不收集真实身份，数据默认留在本机，随时可以导出、可以清空。</p></div>
          <div class="educator-principle"><span>03</span><h3>危机不交给算法</h3><p>识别到自伤或他伤风险时，立即切换为固定安全回应与人工支持资源，不做“AI 心理治疗”。</p></div>
          <div class="educator-principle"><span>04</span><h3>让技术保持透明</h3><p>本地引擎与大模型回信清楚标注来源与局限，学生始终知道自己在和谁说话。</p></div>
        </div>
        <p class="educator-card__quote">“技术能做的是让表达更容易开始；真正让人走出来的，仍然是被真实的人认真对待的时刻。”</p>
      </section>

      <footer class="view-footer">纸鸢信箱 v1.0 · 课程设计原型 · 用陪伴接住每一个说不出口的瞬间</footer>
    </main>`;
  }

  /* ---------- 个人资料 ---------- */
  function openProfileModal() {
    const profile = state.profile || { nickname: '小风筝', avatar: 'kite', joinedAt: Date.now() };
    state.modalProfileAvatar = AVATAR_ART[profile.avatar] ? profile.avatar : 'kite';
    openModal({
      eyebrow: 'MAKE IT YOURS',
      title: '编辑我的称呼',
      subtitle: '不需要真实姓名，一个你喜欢的代号就好。',
      className: 'modal--md',
      content: `<form id="profile-form" novalidate>
        <label class="field-label" for="profile-name">怎么称呼你</label>
        <input class="input" id="profile-name" name="profile-name" type="text" maxlength="12" placeholder="给自己起个名字，不用真实姓名" value="${esc(profile.nickname)}" autocomplete="off" autofocus>
        <span class="field-label">选一个代表你的小头像</span>
        <div class="avatar-picker" id="profile-avatars" role="radiogroup" aria-label="选择头像">${buildAvatarPicker(state.modalProfileAvatar, 'profile')}</div>
        <p class="field-hint field-hint--error" id="profile-error" role="alert" hidden></p>
      </form>`,
      footer: `<button type="button" class="btn btn--ghost" data-action="modal-close">取消</button>
        <button type="submit" form="profile-form" class="btn btn--primary">${icon('check')} 保存称呼</button>`
    });
  }

  function handleProfileSubmit(event) {
    event.preventDefault();
    const input = $('#profile-name');
    const errorEl = $('#profile-error');
    const name = input.value.trim().replace(/\s+/g, ' ').slice(0, 12);
    if (!name) {
      if (errorEl) {
        errorEl.textContent = '给自己起个名字吧，哪怕只是一个代号。';
        errorEl.hidden = false;
      }
      input.focus();
      return;
    }
    if (!state.profile) return;
    state.profile.nickname = name;
    state.profile.avatar = state.modalProfileAvatar;
    saveProfile();
    closeModal();
    updateChrome();
    renderRoute({ scroll: false });
    toast('称呼已经更新。', { tone: 'success' });
  }

  /* ---------- 守护清单 ---------- */
  function openContactModal() {
    if (state.contacts.length >= 3) {
      toast('守护清单最多添加 3 位联系人，可以先删除一位再添加。');
      return;
    }
    openModal({
      eyebrow: 'A TRUSTED PERSON',
      title: '添加一位想联系的人',
      subtitle: '在特别难熬的时刻，纸鸢可以把 TA 提醒给你。',
      className: 'modal--md',
      content: `<form id="contact-form" novalidate>
        <label class="field-label" for="contact-name">怎么称呼 TA</label>
        <input class="input" id="contact-name" name="contact-name" type="text" maxlength="12" placeholder="比如：妈妈、王老师、小北" autocomplete="off" autofocus>
        <label class="field-label" for="contact-relation">TA 是你的</label>
        <select class="input select" id="contact-relation" name="contact-relation">
          ${CONTACT_RELATIONS.map(function (relation) { return `<option value="${esc(relation)}">${esc(relation)}</option>`; }).join('')}
        </select>
        <label class="field-label" for="contact-phone">电话号码</label>
        <input class="input" id="contact-phone" name="contact-phone" type="tel" maxlength="20" placeholder="请输入平时会接通的号码" inputmode="tel" autocomplete="off">
        <p class="form-note">${icon('lock')}<span>号码只保存在这台设备。请先征得对方同意，并确认这是你们平时会接通的号码。</span></p>
        <p class="field-hint field-hint--error" id="contact-error" role="alert" hidden></p>
      </form>`,
      footer: `<button type="button" class="btn btn--ghost" data-action="modal-close">取消</button>
        <button type="submit" form="contact-form" class="btn btn--primary">${icon('check')} 保存联系人</button>`
    });
  }

  function handleContactSubmit(event) {
    event.preventDefault();
    const form = event.target;
    const nameInput = form.querySelector('#contact-name');
    const relationInput = form.querySelector('#contact-relation');
    const phoneInput = form.querySelector('#contact-phone');
    const errorEl = form.querySelector('#contact-error');
    const name = nameInput.value.trim().replace(/\s+/g, ' ').slice(0, 12);
    const relation = relationInput.value || CONTACT_RELATIONS[0];
    const phone = phoneInput.value.trim();
    const fail = function (message, field) {
      if (errorEl) {
        errorEl.textContent = message;
        errorEl.hidden = false;
      }
      if (field) field.focus();
    };
    if (!name) return fail('先写一个你平时对 TA 的称呼吧。', nameInput);
    if (!/^[0-9+\-\s]{5,20}$/.test(phone)) return fail('请填写一个可以拨打的电话号码（数字、空格、+ 或 -）。', phoneInput);
    if (state.contacts.length >= 3) return fail('守护清单最多添加 3 位联系人。', null);
    state.contacts.push({ id: uid('contact'), name: name, relation: relation, phone: phone });
    saveContacts();
    closeModal();
    renderRoute({ scroll: false });
    toast(`已经把 ${name} 加入守护清单。`, { tone: 'success' });
  }

  function confirmDeleteContact(contactId) {
    const contact = state.contacts.find(function (item) { return item.id === contactId; });
    if (!contact) return;
    openConfirm({
      eyebrow: 'REMOVE FROM LIST',
      title: '移除这位联系人？',
      text: `“${contact.name}（${contact.relation}）”会从守护清单里移除，号码也会从这台设备上删除。`,
      confirmLabel: '确认移除',
      cancelLabel: '先留着',
      danger: true,
      onConfirm: function () {
        closeModal();
        state.contacts = state.contacts.filter(function (item) { return item.id !== contactId; });
        saveContacts();
        renderRoute({ scroll: false });
        toast('已从守护清单移除。', { tone: 'success' });
      }
    });
  }

  /* ---------- 数据导出与清除 ---------- */
  function exportData() {
    const payload = {
      app: '纸鸢信箱',
      version: '1.0',
      exportedAt: new Date().toISOString(),
      profile: state.profile,
      contacts: state.contacts,
      letters: state.letters,
      settings: {
        apiEnabled: !!state.settings.apiEnabled,
        endpoint: state.settings.endpoint,
        model: state.settings.model
      }
    };
    try {
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `纸鸢信箱-我的数据-${dateKey(Date.now())}.json`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 1200);
      toast('已导出为 JSON 文件（不包含 API Key）。', { tone: 'success' });
    } catch (error) {
      toast('导出失败了，请换一个浏览器再试一次。', { tone: 'error' });
    }
  }

  function confirmClearAllData() {
    openConfirm({
      eyebrow: 'CLEAR ALL DATA',
      title: '清除全部数据？',
      text: '这会删除这台设备上的称呼、所有信件与回信、守护清单、AI 设置和 API Key，且无法恢复。这个操作无法撤销。',
      confirmLabel: '全部清除',
      cancelLabel: '再想想',
      danger: true,
      onConfirm: function () {
        closeModal();
        try {
          Object.keys(KEYS).forEach(function (key) { window.localStorage.removeItem(KEYS[key]); });
        } catch (error) { /* ignore */ }
        state.profile = null;
        state.letters = [];
        state.contacts = [];
        state.settings = defaultSettings();
        state.draft = { mood: null, mode: 'listen', text: '' };
        state.threadDrafts = {};
        state.inboxFilter = 'all';
        resetToolsState();
        generating.clear();
        window.location.hash = '#/write';
        window.location.reload();
      }
    });
  }

  /* ---------- AI 设置 ---------- */
  function handleChange(event) {
    const target = event.target;
    if (!target || !target.dataset) return;
    if (target.dataset.field === 'ai-mode') {
      const apiMode = target.value === 'api';
      const fields = $('#api-fields');
      if (fields) fields.hidden = !apiMode;
      $$('.engine-option').forEach(function (label) {
        const input = label.querySelector('input[name="ai-mode"]');
        label.classList.toggle('is-selected', !!(input && input.checked));
      });
      const errorEl = $('#ai-error');
      if (errorEl) errorEl.hidden = true;
    }
  }

  function handleAiSubmit(event) {
    event.preventDefault();
    const form = event.target;
    const modeInput = form.querySelector('input[name="ai-mode"]:checked');
    const mode = modeInput ? modeInput.value : 'local';
    const endpointInput = $('#ai-endpoint');
    const modelInput = $('#ai-model');
    const keyInput = $('#ai-key');
    const errorEl = $('#ai-error');
    const endpoint = endpointInput ? endpointInput.value.trim() : state.settings.endpoint;
    const model = modelInput ? modelInput.value.trim() : state.settings.model;
    const typedKey = keyInput ? keyInput.value.trim() : '';
    const existingKey = state.settings.apiKey || '';

    const fail = function (message, field) {
      if (errorEl) {
        errorEl.textContent = message;
        errorEl.hidden = false;
      }
      toast(message, { tone: 'error', duration: 4200 });
      if (field) {
        const el = $(field);
        if (el) el.focus();
      }
    };

    if (mode === 'api') {
      if (!endpoint) return fail('请填写接口地址（OpenAI 兼容的 /chat/completions 地址）。', '#ai-endpoint');
      let parsed;
      try {
        parsed = new URL(endpoint);
      } catch (error) {
        return fail('接口地址格式不正确，请填写完整的 http(s) 地址。', '#ai-endpoint');
      }
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        return fail('接口地址需要以 http:// 或 https:// 开头。', '#ai-endpoint');
      }
      if (!model) return fail('请填写模型名称，例如 gpt-4o-mini 或 deepseek-chat。', '#ai-model');
      const effectiveKey = typedKey || existingKey;
      if (!effectiveKey && !isLocalEndpoint(endpoint)) {
        return fail('请填写 API Key。只有本机地址（localhost / 127.0.0.1）可以不填。', '#ai-key');
      }
      state.settings = { apiEnabled: true, endpoint: endpoint, model: model, apiKey: effectiveKey };
      if (errorEl) errorEl.hidden = true;
      saveSettings();
      updateChrome();
      renderRoute({ scroll: false });
      toast('已保存。下一封非安全类的回信将由大模型生成。', { tone: 'success', duration: 3800 });
    } else {
      const effectiveKey = typedKey || existingKey;
      state.settings = {
        apiEnabled: false,
        endpoint: endpoint || state.settings.endpoint,
        model: model,
        apiKey: effectiveKey
      };
      if (errorEl) errorEl.hidden = true;
      saveSettings();
      updateChrome();
      renderRoute({ scroll: false });
      toast('已切换回本地陪伴引擎，信件不会离开这台设备。', { tone: 'success', duration: 3800 });
    }
  }

  /* ------------------------------------------------------------------ *
   * 事件委托
   * ------------------------------------------------------------------ */
  function handleClick(event) {
    const target = event.target;
    if (!target || !target.closest) return;

    if (activeModal) {
      const modalLink = target.closest('#modal-root a[href^="#/"]');
      if (modalLink) closeModal();
    }

    const actionEl = target.closest('[data-action]');
    if (!actionEl) return;
    const action = actionEl.dataset.action;

    switch (action) {
      case 'modal-close':
        closeModal();
        break;
      case 'modal-backdrop':
        if (event.target === actionEl) closeModal();
        break;
      case 'modal-confirm': {
        const callback = confirmCallback;
        confirmCallback = null;
        if (typeof callback === 'function') callback();
        break;
      }
      case 'open-safety':
        openSafetyModal();
        break;
      case 'welcome-boundary':
        openSafetyModal();
        break;
      case 'welcome-skip':
        handleWelcomeSkip();
        break;
      case 'pick-avatar': {
        const context = actionEl.dataset.context;
        const avatarId = actionEl.dataset.avatar;
        if (context === 'welcome') {
          state.welcomeAvatar = avatarId;
          selectAvatarIn($('#welcome-avatars'), avatarId);
        } else if (context === 'profile') {
          state.modalProfileAvatar = avatarId;
          selectAvatarIn($('#profile-avatars'), avatarId);
        }
        break;
      }
      case 'go-me':
        navigateTo('#/me');
        break;
      case 'pick-mood': {
        const moodId = actionEl.dataset.mood;
        if (!getMood(moodId)) break;
        state.draft.mood = state.draft.mood === moodId ? null : moodId;
        syncMoodPickerUI();
        break;
      }
      case 'pick-mode': {
        const modeId = actionEl.dataset.mode;
        if (!getMode(modeId) || !Data.modes.some(function (m) { return m.id === modeId; })) break;
        state.draft.mode = modeId;
        syncModePickerUI();
        break;
      }
      case 'use-starter': {
        const index = Number(actionEl.dataset.index);
        if (Data.starters[index]) appendToComposer(Data.starters[index]);
        break;
      }
      case 'fill-sample':
        fillSample();
        break;
      case 'mic-toggle':
        toggleSpeech();
        break;
      case 'inbox-filter': {
        const filterId = actionEl.dataset.filter;
        if (FILTERS.some(function (f) { return f.id === filterId; })) {
          state.inboxFilter = filterId;
          focusLater('.filter-tab.is-active');
          renderRoute({ scroll: false });
        }
        break;
      }
      case 'delete-letter':
        confirmDeleteLetter(actionEl.dataset.letter);
        break;
      case 'feedback':
        handleFeedback(actionEl.dataset.letter, actionEl.dataset.message, actionEl.dataset.value);
        break;
      case 'tools-tab':
        handleToolsTab(actionEl.dataset.tab);
        break;
      case 'breath-toggle':
        toggleBreath();
        break;
      case 'breath-checkin':
        handleBreathCheckin(actionEl.dataset.value);
        break;
      case 'g-remove':
        groundingRemove(Number(actionEl.dataset.step), Number(actionEl.dataset.index));
        break;
      case 'g-back':
        groundingBack();
        break;
      case 'g-skip':
        advanceGrounding();
        break;
      case 'g-next':
        groundingNext();
        break;
      case 'g-checkin':
        handleGroundingCheckin(actionEl.dataset.value);
        break;
      case 'g-restart':
        groundingRestart();
        break;
      case 'reframe-next':
        reframeNext();
        break;
      case 'reframe-back':
        reframeBack();
        break;
      case 'reframe-restart':
        reframeRestart();
        break;
      case 'edit-profile':
        openProfileModal();
        break;
      case 'add-contact':
        openContactModal();
        break;
      case 'contact-delete':
        confirmDeleteContact(actionEl.dataset.id);
        break;
      case 'export-data':
        exportData();
        break;
      case 'clear-data':
        confirmClearAllData();
        break;
      default:
        break;
    }
  }

  function handleInput(event) {
    const target = event.target;
    if (!target) return;

    if (target.id === 'welcome-name') {
      target.classList.remove('is-invalid');
      target.removeAttribute('aria-invalid');
      const hint = $('#welcome-name-hint');
      if (hint) {
        hint.textContent = '比如“小满”“阿禾”，它只是一个代号。';
        hint.classList.remove('field-hint--error');
      }
      return;
    }

    const field = target.dataset ? target.dataset.field : '';
    if (!field) return;

    switch (field) {
      case 'compose-text':
        state.draft.text = target.value;
        syncComposerTextUI();
        break;
      case 'followup-text': {
        const letterId = target.dataset.letter;
        if (letterId) state.threadDrafts[letterId] = target.value;
        autoGrow(target);
        break;
      }
      case 'grounding-draft': {
        state.tools.grounding.draft = target.value;
        const errorEl = $('#grounding-error');
        if (errorEl && target.value.trim()) errorEl.hidden = true;
        break;
      }
      case 'reframe-thought':
        state.tools.reframe.fields.thought = target.value;
        break;
      case 'reframe-fact':
        state.tools.reframe.fields.fact = target.value;
        break;
      case 'reframe-guess':
        state.tools.reframe.fields.guess = target.value;
        break;
      case 'reframe-friend':
        state.tools.reframe.fields.friend = target.value;
        break;
      default:
        break;
    }
  }

  function handleSubmit(event) {
    const form = event.target;
    if (!form || !form.id) return;
    switch (form.id) {
      case 'welcome-form':
        handleWelcomeSubmit(event);
        break;
      case 'compose-form':
        handleComposeSubmit(event);
        break;
      case 'followup-form':
        handleFollowupSubmit(event);
        break;
      case 'grounding-form':
        event.preventDefault();
        handleGroundingAdd();
        break;
      case 'contact-form':
        handleContactSubmit(event);
        break;
      case 'profile-form':
        handleProfileSubmit(event);
        break;
      case 'ai-form':
        handleAiSubmit(event);
        break;
      default:
        break;
    }
  }

  function requestFormSubmit(form) {
    if (!form) return;
    if (typeof form.requestSubmit === 'function') form.requestSubmit();
    else form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  }

  function handleKeydown(event) {
    if (event.key === 'Escape') {
      if (activeModal) {
        if (activeModal.dismissible !== false) {
          event.preventDefault();
          closeModal();
        }
      }
      return;
    }

    const welcomeEl = $('#welcome');
    const welcomeOpen = welcomeEl && !welcomeEl.hidden;

    if (event.key === 'Tab') {
      if (activeModal) {
        const modal = $('#modal-root .modal');
        if (modal) {
          trapFocus(event, modal);
          return;
        }
      } else if (welcomeOpen) {
        const dialog = $('#welcome .welcome__dialog');
        if (dialog) {
          trapFocus(event, dialog);
          return;
        }
      }
    }

    const target = event.target;
    if (!target || !target.closest) return;

    if (target.id === 'compose-text' && event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      requestFormSubmit($('#compose-form'));
      return;
    }

    if (target.id === 'followup-input' && event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.keyCode !== 229) {
      event.preventDefault();
      requestFormSubmit(target.closest('form'));
      return;
    }

    const toolTab = target.closest('.tool-tab');
    if (toolTab && (event.key === 'ArrowRight' || event.key === 'ArrowLeft')) {
      event.preventDefault();
      const order = ['breath', 'grounding', 'reframe'];
      const current = order.indexOf(toolTab.dataset.tab);
      const next = order[(current + (event.key === 'ArrowRight' ? 1 : order.length - 1)) % order.length];
      handleToolsTab(next);
    }
  }

  function bindEvents() {
    document.addEventListener('click', handleClick);
    document.addEventListener('input', handleInput);
    document.addEventListener('change', handleChange);
    document.addEventListener('submit', handleSubmit);
    document.addEventListener('keydown', handleKeydown);
    window.addEventListener('hashchange', function () { renderRoute(); });
  }

  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    if (!/^https?:$/.test(window.location.protocol)) return;
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('./sw.js').catch(function () { /* 离线缓存是不可选的渐进增强 */ });
    });
  }

  function init() {
    storageOk = testStorage();
    loadState();
    bindEvents();
    renderRoute();
    updateChrome();
    if (!state.profile) showWelcome();
    document.body.classList.remove('booting');

    if (!storageOk) {
      setTimeout(function () {
        toast('当前浏览器不允许本地保存，内容只在此次页面有效。你仍然可以完整体验。', { tone: 'info', duration: 5200 });
      }, 900);
    }

    registerServiceWorker();

    setTimeout(function () {
      state.letters.filter(function (letter) { return letter.status === 'pending'; }).forEach(function (letter) {
        ensureReply(letter.id);
      });
    }, 500);
  }

  document.addEventListener('DOMContentLoaded', init);
})();
