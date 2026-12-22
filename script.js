const EVENT_STAT_INFO = [
  { key: 'hp', emoji: '🩷' },
  { key: 'atk', emoji: '🗡️' },
  { key: 'def', emoji: '🛡' },
  { key: 'spd', emoji: '💨' },
];

function getShownEventStats(monsterName) {
  if (typeof TRAINER_DATA === 'undefined') return EVENT_STAT_INFO;
  const trainer = TRAINER_DATA.find((t) => t.name === monsterName);
  const growth = trainer ? trainer.growth : null;
  return growth ? EVENT_STAT_INFO.filter((s) => growth[s.key] !== 0) : EVENT_STAT_INFO;
}

const BLESSING_STAT_INFO = [
  { key: 'hp', emoji: '🩷', label: '体力の加護', storageKey: 'examCalc:blessingHp' },
  { key: 'atk', emoji: '🗡️', label: '力の加護', storageKey: 'examCalc:blessingAtk' },
  { key: 'def', emoji: '🛡️', label: '守りの加護', storageKey: 'examCalc:blessingDef' },
  { key: 'spd', emoji: '💨', label: '速さの加護', storageKey: 'examCalc:blessingSpd' },
];

// 育成モンスターと加護Lv.の共通設定。各タブはsubscribeで変更を受け取る
const PlayerSettings = (function () {
  const MONSTER_STORAGE_KEY = 'trainingTargetMonster';
  const BLESSING_MAX = 18;
  const listeners = [];
  const state = { monster: '', blessing: {} };

  function load(key) {
    try {
      return localStorage.getItem(key);
    } catch (e) {
      return null;
    }
  }

  function save(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch (e) {
      // 保存できない環境ではページを開いている間のみ有効
    }
  }

  function notify() {
    listeners.forEach((fn) => fn());
  }

  function levelLabel(lv) {
    return lv === BLESSING_MAX ? 'Lv.MAX' : `Lv.${lv}`;
  }

  const monsterNames = typeof MONSTER_DATA === 'undefined' ? [] : MONSTER_DATA.map((m) => m.name);
  const savedMonster = load(MONSTER_STORAGE_KEY);
  state.monster = monsterNames.includes(savedMonster) ? savedMonster : (monsterNames[0] || '');

  BLESSING_STAT_INFO.forEach((stat) => {
    const lv = Number(load(stat.storageKey));
    state.blessing[stat.key] = Number.isInteger(lv) && lv >= 1 && lv <= BLESSING_MAX ? lv : 1;
  });

  return {
    BLESSING_MAX,
    levelLabel,
    get monster() {
      return state.monster;
    },
    getBlessing(key) {
      return state.blessing[key];
    },
    setMonster(name) {
      state.monster = name;
      save(MONSTER_STORAGE_KEY, name);
      notify();
    },
    setBlessing(key, lv) {
      const stat = BLESSING_STAT_INFO.find((s) => s.key === key);
      if (!stat) return;
      state.blessing[key] = lv;
      save(stat.storageKey, String(lv));
      notify();
    },
    // 登録時に1回呼ばれ、以降は設定が変わるたびに呼ばれる
    subscribe(fn) {
      listeners.push(fn);
      fn();
    },
  };
})();

function hideDiceTooltip() {
  const existing = document.querySelector('.dice-tap__tooltip');
  if (existing) existing.remove();
}

function showDiceTooltip(target) {
  hideDiceTooltip();
  const monsterName = PlayerSettings.monster;
  const tooltip = document.createElement('span');
  tooltip.className = 'dice-tap__tooltip';
  tooltip.textContent = getShownEventStats(monsterName).map((s) => s.emoji).join('or');
  target.appendChild(tooltip);

  const margin = 8;
  const rect = tooltip.getBoundingClientRect();
  let shift = 0;
  if (rect.left < margin) {
    shift = margin - rect.left;
  } else if (rect.right > window.innerWidth - margin) {
    shift = window.innerWidth - margin - rect.right;
  }
  if (shift !== 0) {
    tooltip.style.transform = `translateX(calc(-50% + ${shift}px))`;
  }
}

// 育成モンスターが変わったらサイコロのツールチップは閉じる(中身が変わるため)
PlayerSettings.subscribe(hideDiceTooltip);

// 画面上部に固定表示されているバー(設定・メインタブ・サブタブ)の合計の高さ
function getStickyBarsHeight() {
  const mainPanel = document.querySelector('.tabs__panel:not(.tabs__panel--sub):not([hidden])');
  const subNav = mainPanel ? mainPanel.querySelector('.tabs__nav--sub') : null;
  const heightOf = (el) => (el ? Math.ceil(el.getBoundingClientRect().height) : 0);

  let barsHeight = heightOf(document.getElementById('stickySettings'))
    + heightOf(document.querySelector('.tabs__nav--main'));
  if (subNav && subNav.offsetParent !== null) {
    barsHeight += heightOf(subNav) + parseFloat(getComputedStyle(subNav).marginBottom);
  }
  return barsHeight;
}

const SKILL_ORIGIN_KEY = 'skillGroups:origin';

// アイテム画像(ボス討伐の報酬表と、加護の条件表・必要量計算で使う)
const ITEMS = {
  statue: { name: '金のぶる太像', src: 'images/items/buruta-statue-gold.png' },
  egg: { name: 'タマゴ', src: 'images/items/egg.png' },
  silverEgg: { name: '銀のタマゴ', src: 'images/items/egg-silver.png' },
  goldEgg: { name: '金のタマゴ', src: 'images/items/egg-gold.png' },
};

function createItemImage(key) {
  const { name, src } = ITEMS[key];
  const img = document.createElement('img');
  img.className = 'reward-item';
  img.alt = name;
  img.title = name;
  img.loading = 'lazy';
  // 画像が読み込めない場合はアイテム名を表示する
  img.addEventListener('error', () => img.replaceWith(name));
  img.src = src;
  return img;
}

// 育成とモンスターの「スキル」タブに、共通の中身(バトル/パッシブの切り替え)を組み立てる
// スキル一覧の描画や3階層目のタブの設定より前に実行する必要がある
(function () {
  const template = document.getElementById('skillTabsTemplate');
  if (!template) return;

  document.querySelectorAll('[data-skill-groups-id]').forEach((panel) => {
    const prefix = panel.dataset.tabPanel;
    const content = template.content.cloneNode(true);

    content.querySelectorAll('[data-skill-tab]').forEach((btn) => {
      const name = `${prefix}-${btn.dataset.skillTab}`;
      btn.id = `tab-btn-${name}`;
      btn.dataset.thirdtab = name;
      btn.setAttribute('aria-controls', `tab-panel-${name}`);
    });
    content.querySelectorAll('[data-skill-panel]').forEach((el) => {
      const name = `${prefix}-${el.dataset.skillPanel}`;
      el.id = `tab-panel-${name}`;
      el.dataset.tabPanel = name;
      el.setAttribute('aria-labelledby', `tab-btn-${name}`);
    });
    content.querySelector('.skill-groups').id = panel.dataset.skillGroupsId;

    panel.appendChild(content);
  });
})();

// スキルの種類ごとの一覧を描画する(育成とモンスターの両方のスキルタブで使う)
function renderSkillGroups(groupsEl) {
  if (typeof SKILL_DATA === 'undefined') return;

  const SKILL_TYPE_ORDER = ['物理攻撃', '魔法攻撃', 'バフスキル', 'デバフスキル', '状態異常', '回復・カウンター'];

  // スキル詳細ページから戻ってきたときも開いたままにするため、開いている種類をタブごとに保存する
  const OPEN_STORAGE_KEY = `skillGroups:open:${groupsEl.id}`;

  function loadOpenTypes() {
    try {
      const saved = JSON.parse(sessionStorage.getItem(OPEN_STORAGE_KEY));
      return Array.isArray(saved) ? saved : [];
    } catch (e) {
      return [];
    }
  }

  function saveOpenTypes(types) {
    try {
      sessionStorage.setItem(OPEN_STORAGE_KEY, JSON.stringify(types));
    } catch (e) {
      // 保存できない環境ではページを開いている間のみ有効
    }
  }

  const openTypes = new Set(loadOpenTypes());

  SKILL_TYPE_ORDER.forEach((type) => {
    const skills = SKILL_DATA.filter((skill) => skill.type === type);
    if (skills.length === 0) return;

    const section = document.createElement('div');
    section.className = 'skill-group';
    section.dataset.skillType = type;

    const header = document.createElement('button');
    header.type = 'button';
    header.className = 'skill-group__header';
    header.textContent = type;
    header.setAttribute('aria-expanded', 'false');

    const list = document.createElement('ul');
    list.className = 'skill-detail-list skill-group__list';

    skills.forEach((skill) => {
      const li = document.createElement('li');
      const a = document.createElement('a');
      a.href = `skill.html?name=${encodeURIComponent(skill.name)}`;
      a.textContent = skill.name;
      // どのスキルタブから開いたかを覚えておき、詳細ページから戻ったときに同じタブを開く
      a.addEventListener('click', () => {
        try {
          sessionStorage.setItem(SKILL_ORIGIN_KEY, groupsEl.id);
        } catch (e) {
          // 保存できない環境では育成のスキルタブに戻る
        }
      });
      li.appendChild(a);
      list.appendChild(li);
    });

    if (openTypes.has(type)) {
      header.setAttribute('aria-expanded', 'true');
      list.classList.add('is-open');
    }

    header.addEventListener('click', () => {
      const isOpen = header.getAttribute('aria-expanded') === 'true';
      header.setAttribute('aria-expanded', String(!isOpen));
      list.classList.toggle('is-open', !isOpen);
      if (isOpen) {
        openTypes.delete(type);
      } else {
        openTypes.add(type);
      }
      saveOpenTypes([...openTypes]);
    });

    section.appendChild(header);
    section.appendChild(list);
    groupsEl.appendChild(section);
  });
}

document.querySelectorAll('.skill-groups').forEach(renderSkillGroups);

// 各タブの項目一覧(目次)。パネル内の見出し(.section-title)から組み立てる
// 見出しが1つ以下のパネルには付けない
(function () {
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  document.querySelectorAll('.tabs__panel--sub, .tabs__third-panel').forEach((panel) => {
    // 3階層目のタブがあるサブタブは、3階層目のパネルごとに付ける
    if (panel.querySelector('.tabs__third-panel')) return;
    const headings = panel.querySelectorAll('.section-title');
    if (headings.length < 2) return;

    const nav = document.createElement('nav');
    nav.className = 'toc';
    nav.setAttribute('aria-label', '項目一覧');
    headings.forEach((heading) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'toc__link';
      btn.textContent = heading.textContent;
      btn.addEventListener('click', () => {
        heading.scrollIntoView({ behavior: reduceMotion.matches ? 'auto' : 'smooth', block: 'start' });
      });
      nav.appendChild(btn);
    });

    // まとめのボタンがあるパネルでは、ボタン(と直後の改行)の下に置く
    const summaryBtn = panel.querySelector('.summary-btn');
    if (summaryBtn) {
      summaryBtn.nextElementSibling.after(nav);
    } else {
      panel.prepend(nav);
    }
  });
})();

// 選択イベントの各見出しの右端に、ページの一番上へ戻るボタンを置く
// 目次は見出しの文字から作るため、目次を組み立てたあとに実行する
(function () {
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  document.querySelectorAll('#tab-panel-event .section-title').forEach((heading) => {
    // 右端に別のボタンがある見出し(基本イベント一覧)はページ上部にあるため置かない
    if (heading.closest('.section-header')) return;
    const row = document.createElement('div');
    row.className = 'section-header';

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'to-top';
    btn.textContent = '▲TOP';
    btn.setAttribute('aria-label', 'ページの一番上へ戻る');
    btn.addEventListener('click', () => {
      window.scrollTo({ top: 0, behavior: reduceMotion.matches ? 'auto' : 'smooth' });
    });

    heading.before(row);
    row.append(heading, btn);
  });
})();

// ボス討伐の報酬表(データはbossData.js)
// 戻り先へのスクロール位置がずれないよう、ディープリンクの処理より前に描画する
(function () {
  const container = document.getElementById('bossRewardTables');
  if (!container || typeof BOSS_REWARD_DATA === 'undefined') return;

  // BOSS_REWARD_DATA の results と同じ順
  const RESULTS = [
    { key: 'leader', label: '勝利', note: '(リーダー<wbr>生還)' },
    { key: 'win', label: '勝利', note: '(生還<wbr>ボーナスなし)' },
    { key: 'lose', label: '失敗', note: '' },
  ];
  // 折り返しても「or」が行末に残らないよう、「or」と次の候補はまとめる
  function createChoices(choices) {
    return choices.map((choice, i) => {
      const span = document.createElement('span');
      span.className = 'reward-choice';
      if (i > 0) {
        const or = document.createElement('span');
        or.className = 'reward-or';
        or.textContent = 'or';
        span.appendChild(or);
      }
      span.append(choice);
      return span;
    });
  }

  function createCell(contents) {
    const td = document.createElement('td');
    const box = document.createElement('div');
    box.className = 'reward-cell';
    box.append(...contents);
    td.appendChild(box);
    return td;
  }

  function createRow({ gold, statue, eggs, chance }, result) {
    const tr = document.createElement('tr');
    tr.className = `reward-row--${result.key}`;

    const th = document.createElement('th');
    th.scope = 'row';
    th.innerHTML = result.note
      ? `${result.label}<span class="reward-result-note">${result.note}</span>`
      : result.label;

    const statueContents = statue ? [createItemImage('statue'), `×${statue}`] : ['-'];
    const eggChoices = eggs.map(createItemImage);
    if (chance || eggChoices.length === 0) eggChoices.push('-');

    tr.append(
      th,
      createCell([`${gold.toLocaleString('ja-JP')}G`]),
      createCell(statueContents),
      createCell(createChoices(eggChoices)),
    );
    return tr;
  }

  BOSS_REWARD_DATA.forEach((group) => {
    const card = document.createElement('div');
    card.className = `reward-card reward-card--${group.rank}`;
    card.innerHTML = `
      <h3 class="reward-card__title">${group.label}</h3>
      <table class="reward-table">
        <thead>
          <tr>
            <th scope="col">討伐結果</th>
            <th scope="col">ゴル</th>
            <th scope="col">金の<br>ぶる太像</th>
            <th scope="col">タマゴ</th>
          </tr>
        </thead>
        <tbody></tbody>
      </table>`;
    card.querySelector('tbody').append(...group.results.map((reward, i) => createRow(reward, RESULTS[i])));
    container.appendChild(card);
  });
})();

// ボス討伐の攻略情報から開いたスキルページは、戻り先をこのタブにする(skill.jsで参照する)
document.querySelectorAll('#tab-panel-boss-info a[href^="skill.html"]').forEach((a) => {
  a.addEventListener('click', () => {
    try {
      sessionStorage.setItem(SKILL_ORIGIN_KEY, 'bossInfo');
    } catch (e) {
      // 保存できない環境では育成のスキルタブに戻る
    }
  });
});

(function () {
  const monsterListEl = document.getElementById('monsterDetailList');
  if (!monsterListEl || typeof MONSTER_DATA === 'undefined') return;

  MONSTER_DATA.forEach((monster) => {
    const href = `monster.html?id=${monster.id}`;
    monsterListEl.appendChild(createMonsterCard(monster, href));
  });
})();

(function () {
  const toggle = document.getElementById('heartOnlyToggle');
  const containers = ['eventChoiceList', 'eventCharacterList']
    .map((id) => document.getElementById(id))
    .filter(Boolean);
  if (!toggle || containers.length === 0) return;

  const HEART_REGEX = /♥/u;

  // 表の各行で、片方の選択肢にだけ♥がある場合は♥がない側を「♥のみ表示」で隠す対象にする
  containers.forEach((container) => {
    container.querySelectorAll('tbody tr').forEach((row) => {
      const [a, b] = row.querySelectorAll('.event-choice');
      if (!a || !b) return;
      const aHasHeart = HEART_REGEX.test(a.textContent);
      const bHasHeart = HEART_REGEX.test(b.textContent);
      if (aHasHeart && !bHasHeart) b.dataset.heartHide = '1';
      if (bHasHeart && !aHasHeart) a.dataset.heartHide = '1';
    });
  });

  toggle.addEventListener('click', () => {
    const isOn = toggle.getAttribute('aria-pressed') !== 'true';
    toggle.setAttribute('aria-pressed', String(isOn));
    toggle.textContent = isOn ? '♥️のみ表示中' : '♥️のみ表示する';
    hideDiceTooltip();
    document.querySelectorAll('.event-choice[data-heart-hide]').forEach((el) => {
      if (isOn) {
        if (!el._origNodes) {
          el._origNodes = Array.from(el.childNodes);
          el.replaceChildren('-');
        }
      } else if (el._origNodes) {
        el.replaceChildren(...el._origNodes);
        el._origNodes = null;
      }
    });
    // 隠した/戻したセルに残った検索ハイライトを消し、検索結果(ハイライト数)を再計算する
    const searchInput = document.getElementById('searchInput');
    if (searchInput) searchInput.dispatchEvent(new Event('input'));
  });
})();

// 変動値(♥️+3 など)を色分けする。🔀のダイス化より前に実行する必要がある
// 良い変化(🍪は-、それ以外は+)は緑、悪い変化(🍪は+、それ以外は-)は赤
(function () {
  const VALUE_REGEX = /(♥\uFE0F?|🍪|🔀|🔥|\*\uFE0F?\u20E3|🗡\uFE0F?)([+-])\d+/gu;

  document.querySelectorAll('#tab-panel-event .event-choice__effect').forEach((el) => {
    const text = el.textContent;
    const frag = document.createDocumentFragment();
    let lastIndex = 0;

    for (const match of text.matchAll(VALUE_REGEX)) {
      const [value, icon, sign] = match;
      if (match.index > lastIndex) {
        frag.appendChild(document.createTextNode(text.slice(lastIndex, match.index)));
      }
      const isGood = icon.startsWith('🍪') === (sign === '-');
      const span = document.createElement('span');
      span.className = isGood ? 'event-effect--good' : 'event-effect--bad';
      span.textContent = value;
      frag.appendChild(span);
      lastIndex = match.index + value.length;
    }

    if (lastIndex === 0) return;
    if (lastIndex < text.length) frag.appendChild(document.createTextNode(text.slice(lastIndex)));
    el.replaceChildren(frag);
  });
})();

(function () {
  const containers = ['eventChoiceList', 'eventCharacterList']
    .map((id) => document.getElementById(id))
    .filter(Boolean);
  if (containers.length === 0) return;

  containers.forEach((container) => {
    const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT, null);
    const targets = [];
    let node;
    while ((node = walker.nextNode())) {
      if (node.textContent.includes('🔀')) targets.push(node);
    }
    targets.forEach((textNode) => {
      const frag = document.createDocumentFragment();
      textNode.textContent.split('🔀').forEach((part, i) => {
        if (i > 0) {
          const dice = document.createElement('span');
          dice.className = 'dice-tap';
          dice.textContent = '🔀';
          frag.appendChild(dice);
        }
        if (part) frag.appendChild(document.createTextNode(part));
      });
      textNode.parentNode.replaceChild(frag, textNode);
    });
  });
})();

(function () {
  document.addEventListener('click', (e) => {
    const target = e.target.closest('.dice-tap');
    if (!target) {
      hideDiceTooltip();
      return;
    }
    const alreadyOpen = target.querySelector('.dice-tap__tooltip');
    hideDiceTooltip();
    if (!alreadyOpen) showDiceTooltip(target);
  });
})();

(function () {
  const searchScope = document.getElementById('tab-panel-event');
  const searchInput = document.getElementById('searchInput');
  const searchCount = document.getElementById('searchCount');
  const prevBtn = document.getElementById('searchPrev');
  const nextBtn = document.getElementById('searchNext');
  const searchBar = document.getElementById('searchBar');
  const footer = document.querySelector('footer.footer');

  const mainTabButtons = document.querySelectorAll('.tabs__nav--main .tabs__btn');
  const mainTabPanels = document.querySelectorAll('.tabs__panel:not(.tabs__panel--sub)');
  const subTabNavs = document.querySelectorAll('.tabs__nav--sub');

  let matches = [];
  let currentIndex = -1;
  let isFooterVisible = false;
  let isSearchFocused = false;

  // カタカナをひらがなに揃えて比較する(1文字ずつの置き換えなので、文字位置は元の文字列と同じ)
  function foldKana(str) {
    return str.replace(/[\u30A1-\u30F6\u30FD\u30FE]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x60));
  }

  function clearHighlights() {
    searchScope.querySelectorAll('mark.search-highlight').forEach((mark) => {
      mark.replaceWith(document.createTextNode(mark.textContent));
    });
    searchScope.normalize();
    matches = [];
    currentIndex = -1;
  }

  function highlight(query) {
    clearHighlights();
    if (!query) {
      updateCount();
      return;
    }

    const needle = foldKana(query);
    const walker = document.createTreeWalker(searchScope, NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => (n.parentNode.closest('.heart-filter, .summary-btn, .toc, .to-top') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
    });
    const textNodes = [];
    let node;
    while ((node = walker.nextNode())) {
      textNodes.push(node);
    }

    textNodes.forEach((textNode) => {
      const text = textNode.textContent;
      const folded = foldKana(text);
      let index = folded.indexOf(needle);
      let lastIndex = 0;
      let found = false;
      const frag = document.createDocumentFragment();

      while (index !== -1) {
        found = true;
        if (index > lastIndex) {
          frag.appendChild(document.createTextNode(text.slice(lastIndex, index)));
        }
        const mark = document.createElement('mark');
        mark.className = 'search-highlight';
        mark.textContent = text.slice(index, index + needle.length);
        frag.appendChild(mark);
        matches.push(mark);
        lastIndex = index + needle.length;
        index = folded.indexOf(needle, lastIndex);
      }

      if (found) {
        if (lastIndex < text.length) {
          frag.appendChild(document.createTextNode(text.slice(lastIndex)));
        }
        textNode.parentNode.replaceChild(frag, textNode);
      }
    });

    if (matches.length > 0) {
      currentIndex = 0;
      setActive();
    }
    updateCount();
  }

  // 一致箇所を、固定バー・検索バー・キーボードに隠れない範囲の中央までスクロールする
  // (scrollIntoViewのcenterは画面全体の中央に合わせるため、キーボード表示中は検索バーやキーボードの裏に入ってしまう)
  function scrollToMatch(mark) {
    const vv = window.visualViewport;
    const vvTop = vv ? vv.offsetTop : 0;
    const vvBottom = vv ? vv.offsetTop + vv.height : window.innerHeight;

    const viewTop = Math.max(getStickyBarsHeight(), vvTop);
    let viewBottom = vvBottom;
    if (!searchBar.classList.contains('search-bar--hidden')) {
      viewBottom = Math.min(viewBottom, searchBar.getBoundingClientRect().top);
    }

    const rect = mark.getBoundingClientRect();
    const delta = rect.top + rect.height / 2 - (viewTop + viewBottom) / 2;
    window.scrollTo({ top: Math.max(0, window.scrollY + delta), behavior: 'smooth' });
  }

  function setActive() {
    matches.forEach((m) => m.classList.remove('search-highlight--active'));
    const current = matches[currentIndex];
    if (current) {
      current.classList.add('search-highlight--active');
      scrollToMatch(current);
    }
  }

  function updateCount() {
    searchCount.textContent = matches.length > 0 ? `${currentIndex + 1}/${matches.length}` : '0/0';
    prevBtn.disabled = matches.length === 0;
    nextBtn.disabled = matches.length === 0;
  }

  function goNext() {
    if (matches.length === 0) return;
    currentIndex = (currentIndex + 1) % matches.length;
    setActive();
    updateCount();
  }

  function goPrev() {
    if (matches.length === 0) return;
    currentIndex = (currentIndex - 1 + matches.length) % matches.length;
    setActive();
    updateCount();
  }

  searchInput.addEventListener('input', (e) => {
    highlight(e.target.value.trim());
  });

  searchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (e.shiftKey) {
        goPrev();
      } else {
        goNext();
      }
    }
  });

  nextBtn.addEventListener('click', goNext);
  prevBtn.addEventListener('click', goPrev);

  function updateSearchBarPosition() {
    if (!window.visualViewport) return;
    const vv = window.visualViewport;
    const keyboardOffset = window.innerHeight - vv.height - vv.offsetTop;
    const offset = keyboardOffset > 0 ? keyboardOffset + 16 : 16;
    document.documentElement.style.setProperty('--search-bar-offset', `${offset}px`);
  }

  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', updateSearchBarPosition);
    window.visualViewport.addEventListener('scroll', updateSearchBarPosition);
  }

  searchInput.addEventListener('focus', () => {
    isSearchFocused = true;
    updateSearchBarPosition();
    updateSearchBarVisibility();
  });
  searchInput.addEventListener('blur', () => {
    isSearchFocused = false;
    document.documentElement.style.setProperty('--search-bar-offset', '16px');
    updateSearchBarVisibility();
  });

  function updateSearchBarVisibility() {
    const isEventVisible = !document.getElementById('tab-panel-event').hidden
      && !document.getElementById('tab-panel-training-main').hidden;
    // 入力中(フォーカス中)にフッターが見えても隠さない。隠すとvisibility:hiddenでフォーカスが外れ、入力できなくなるため
    const hideByFooter = isFooterVisible && !isSearchFocused;
    searchBar.classList.toggle('search-bar--hidden', !isEventVisible || hideByFooter);
  }

  const currentTabEl = document.getElementById('tabsCurrent');

  // 現在開いているタブ名（例: 育成 › 選択イベント）。タブ欄を閉じている間の表示に使う
  function updateCurrentTabLabel() {
    if (!currentTabEl) return;
    const mainBtn = document.querySelector('.tabs__nav--main .tabs__btn.is-active');
    const mainPanel = document.querySelector('.tabs__panel:not(.tabs__panel--sub):not([hidden])');
    const subBtn = mainPanel ? mainPanel.querySelector('.tabs__nav--sub .tabs__btn.is-active') : null;
    const subPanel = mainPanel ? mainPanel.querySelector('.tabs__panel--sub:not([hidden])') : null;
    const thirdBtn = subPanel ? subPanel.querySelector('.tabs__nav--third .tabs__btn.is-active') : null;
    currentTabEl.textContent = [mainBtn, subBtn, thirdBtn]
      .filter(Boolean)
      .map((btn) => btn.textContent)
      .filter((text, i, texts) => text !== texts[i - 1])
      .join(' › ');
  }

  function switchMainTab(tabName) {
    mainTabButtons.forEach((btn) => {
      const isActive = btn.dataset.tab === tabName;
      btn.classList.toggle('is-active', isActive);
      btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
    });
    mainTabPanels.forEach((panel) => {
      panel.hidden = panel.dataset.tabPanel !== tabName;
    });
    updateCurrentTabLabel();
    updateSearchBarVisibility();
  }

  // タブ欄が横にはみ出して横スクロールになっているとき、選択中のタブが見える位置まで動かす
  function scrollActiveTabIntoView(navEl) {
    const active = navEl.querySelector('.tabs__btn.is-active');
    if (!active || navEl.scrollWidth <= navEl.clientWidth) return;
    navEl.scrollTo({ left: active.offsetLeft - (navEl.clientWidth - active.offsetWidth) / 2, behavior: 'smooth' });
  }

  function switchSubTab(navEl, subtabName) {
    const container = navEl.closest('.tabs__panel');
    navEl.querySelectorAll('.tabs__btn').forEach((btn) => {
      const isActive = btn.dataset.subtab === subtabName;
      btn.classList.toggle('is-active', isActive);
      btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
    });
    container.querySelectorAll('.tabs__panel--sub').forEach((panel) => {
      panel.hidden = panel.dataset.tabPanel !== subtabName;
    });
    // 3階層目のタブが続くサブタブは、下の線を実線にする
    const activePanel = container.querySelector('.tabs__panel--sub:not([hidden])');
    navEl.classList.toggle('has-third', Boolean(activePanel && activePanel.querySelector('.tabs__nav--third')));
    scrollActiveTabIntoView(navEl);
    updateCurrentTabLabel();
    updateSearchBarVisibility();
  }

  // 3階層目のタブ(サブタブのパネル内にあり、固定表示はしない)
  function switchThirdTab(navEl, thirdTabName) {
    const container = navEl.closest('.tabs__panel');
    navEl.querySelectorAll('.tabs__btn').forEach((btn) => {
      const isActive = btn.dataset.thirdtab === thirdTabName;
      btn.classList.toggle('is-active', isActive);
      btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
    });
    container.querySelectorAll('.tabs__third-panel').forEach((panel) => {
      panel.hidden = panel.dataset.tabPanel !== thirdTabName;
    });
    scrollActiveTabIntoView(navEl);
    updateCurrentTabLabel();
  }

  // 固定表示のバー（設定・メインタブ・サブタブ）の直下にタブ内のコンテンツの先頭が来る位置まで戻す
  // すでに先頭が見えている位置にいるときは動かさない
  function scrollToTabContent() {
    const mainPanel = document.querySelector('.tabs__panel:not(.tabs__panel--sub):not([hidden])');
    if (!mainPanel) return;
    const content = mainPanel.querySelector('.tabs__panel--sub:not([hidden])') || mainPanel;

    const top = content.getBoundingClientRect().top + window.scrollY - getStickyBarsHeight();
    if (window.scrollY > top) window.scrollTo(0, Math.max(0, top));
  }

  mainTabButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const changed = !btn.classList.contains('is-active');
      switchMainTab(btn.dataset.tab);
      if (changed) scrollToTabContent();
      history.replaceState(null, '', window.location.pathname);
    });
  });

  subTabNavs.forEach((navEl) => {
    navEl.querySelectorAll('.tabs__btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const changed = !btn.classList.contains('is-active');
        switchSubTab(navEl, btn.dataset.subtab);
        if (changed) scrollToTabContent();
        history.replaceState(null, '', window.location.pathname);
      });
    });
  });

  document.querySelectorAll('.tabs__nav--third').forEach((navEl) => {
    navEl.querySelectorAll('.tabs__btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const changed = !btn.classList.contains('is-active');
        switchThirdTab(navEl, btn.dataset.thirdtab);
        if (changed) scrollToTabContent();
        history.replaceState(null, '', window.location.pathname);
      });
    });
  });

  if (footer) {
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          isFooterVisible = entry.isIntersecting;
          updateSearchBarVisibility();
        });
      },
      { threshold: 0 }
    );
    observer.observe(footer);
  }

  const TRAINING_SUBTABS = ['event', 'training', 'item', 'exam', 'skill', 'blessing'];
  const MONSTER_SUBTABS = ['monster', 'monster-skill', 'monster-status', 'rank'];
  const BOSS_SUBTABS = ['boss-info', 'boss-status'];

  const deepLinkParams = new URLSearchParams(window.location.search);
  let deepLinkTab = deepLinkParams.get('tab');
  const deepLinkSkill = deepLinkParams.get('skill');

  // スキル詳細ページの戻るリンクは育成のスキルタブ(tab=skill)を指すため、
  // モンスターのスキルタブから開いていた場合はそちらのタブに振り替える
  let skillOrigin = null;
  try {
    skillOrigin = sessionStorage.getItem(SKILL_ORIGIN_KEY);
    sessionStorage.removeItem(SKILL_ORIGIN_KEY);
  } catch (e) {
    // 保存できない環境では育成のスキルタブに戻る
  }
  if (deepLinkTab === 'skill' && skillOrigin === 'monsterSkillGroups') deepLinkTab = 'monster-skill';
  const deepLinkMonster = deepLinkParams.get('monster');

  if (deepLinkTab) {
    if (TRAINING_SUBTABS.includes(deepLinkTab)) {
      switchMainTab('training-main');
      const nav = document.querySelector('#tab-panel-training-main .tabs__nav--sub');
      switchSubTab(nav, deepLinkTab);
    } else if (MONSTER_SUBTABS.includes(deepLinkTab)) {
      switchMainTab('monster-main');
      const nav = document.querySelector('#tab-panel-monster-main .tabs__nav--sub');
      switchSubTab(nav, deepLinkTab);
    } else if (BOSS_SUBTABS.includes(deepLinkTab)) {
      switchMainTab('boss');
      const nav = document.querySelector('#tab-panel-boss .tabs__nav--sub');
      switchSubTab(nav, deepLinkTab);
    } else {
      switchMainTab(deepLinkTab);
    }
  }

  if (deepLinkSkill) {
    const SKILL_PANEL_IDS = { 'monster-skill': 'tab-panel-monster-skill', 'boss-info': 'tab-panel-boss-info' };
    const skillPanelId = SKILL_PANEL_IDS[deepLinkTab] || 'tab-panel-skill';
    const skillLinks = document.querySelectorAll(`#${skillPanelId} a[href^="skill.html?name="]`);
    skillLinks.forEach((link) => {
      const linkParams = new URLSearchParams(link.getAttribute('href').split('?')[1]);
      if (linkParams.get('name') === deepLinkSkill) {
        link.scrollIntoView({ block: 'center' });
      }
    });
  }

  if (deepLinkMonster) {
    const monsterLinks = document.querySelectorAll('#tab-panel-monster a[href^="monster.html?id="]');
    monsterLinks.forEach((link) => {
      const linkParams = new URLSearchParams(link.getAttribute('href').split('?')[1]);
      if (linkParams.get('id') === deepLinkMonster) {
        link.scrollIntoView({ block: 'center' });
      }
    });
  }

  updateCurrentTabLabel();
})();

(function () {
  const monsterGrid = document.getElementById('settingsMonsterGrid');
  const monsterImage = document.getElementById('settingsMonsterImage');
  const monsterLabel = document.getElementById('settingsMonsterLabel');
  const blessingLabel = document.getElementById('settingsBlessingLabel');
  const blessingSelects = document.querySelectorAll('[data-blessing-stat]');
  if (!monsterGrid || typeof MONSTER_DATA === 'undefined') return;

  const monsterButtons = MONSTER_DATA.map((monster) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'monster-card monster-card--select';

    const name = document.createElement('span');
    name.className = 'monster-card__name';
    name.textContent = monster.name;

    btn.append(createMonsterImage(monster), name);
    btn.addEventListener('click', () => PlayerSettings.setMonster(monster.name));
    monsterGrid.appendChild(btn);
    return { monster, btn };
  });

  blessingSelects.forEach((select) => {
    for (let i = 1; i <= PlayerSettings.BLESSING_MAX; i++) {
      const opt = document.createElement('option');
      opt.value = i;
      opt.textContent = PlayerSettings.levelLabel(i);
      select.appendChild(opt);
    }
    select.addEventListener('change', () => {
      PlayerSettings.setBlessing(select.dataset.blessingStat, Number(select.value));
    });
  });

  PlayerSettings.subscribe(() => {
    monsterButtons.forEach(({ monster, btn }) => {
      btn.setAttribute('aria-pressed', String(monster.name === PlayerSettings.monster));
    });
    blessingSelects.forEach((select) => {
      select.value = PlayerSettings.getBlessing(select.dataset.blessingStat);
    });
    if (monsterImage) {
      const current = MONSTER_DATA.find((m) => m.name === PlayerSettings.monster);
      monsterImage.replaceChildren(...(current ? [createMonsterImage(current)] : []));
    }
    if (monsterLabel) monsterLabel.textContent = PlayerSettings.monster;
    // 絵文字とLv.を別の要素にして、CSSで位置をそろえる
    if (blessingLabel) {
      blessingLabel.replaceChildren(...BLESSING_STAT_INFO.map((stat) => {
        const item = document.createElement('span');
        const level = PlayerSettings.levelLabel(PlayerSettings.getBlessing(stat.key));
        item.append(...[stat.emoji, level].map(
          (textContent) => Object.assign(document.createElement('span'), { textContent })));
        return item;
      }));
    }
  });

  const dialog = document.getElementById('settingsDialog');
  if (!dialog) return;
  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-open-settings]')) dialog.showModal();
  });
})();

(function () {
  const summaryDialog = document.getElementById('summaryDialog');
  const summaryBody = document.getElementById('summaryDialogBody');
  const summaryTitle = document.getElementById('summaryDialogTitle');
  const defaultTitle = summaryTitle ? summaryTitle.textContent : '';

  document.querySelectorAll('dialog.modal').forEach((dialog) => {
    dialog.addEventListener('click', (e) => {
      // 背景(dialog自身)か閉じるボタンを押したら閉じる
      if (e.target === dialog || e.target.closest('[data-modal-close]')) dialog.close();
    });
  });

  if (!summaryDialog || !summaryBody) return;
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-summary]');
    if (!btn) return;
    const template = document.getElementById(`summary-${btn.dataset.summary}`);
    if (!template) return;
    // templateにdata-titleがあれば、モーダルの見出しを差し替える
    if (summaryTitle) summaryTitle.textContent = template.dataset.title || defaultTitle;
    summaryBody.replaceChildren(template.content.cloneNode(true));
    summaryDialog.showModal();
    summaryBody.scrollTop = 0;
  });
})();

(function () {
  const examType = document.getElementById('examType');
  const rewardLv = document.getElementById('rewardLv');
  if (!examType || !rewardLv) return;

  const tableBody = document.getElementById('examCalcTableBody');
  const statLabels = ['HP', '攻撃', '守備', '素早さ'];
  const statKeys = ['hp', 'atk', 'def', 'spd'];

  const examConfig = {
    1: { base: 5, multiplier: 1 },
    2: { base: 7, multiplier: 2 },
    3: { base: 15, multiplier: 3 },
  };

  function fillRewardOptions(select, max) {
    for (let i = 0; i <= max; i++) {
      const opt = document.createElement('option');
      opt.value = i;
      opt.textContent = i;
      select.appendChild(opt);
    }
  }

  fillRewardOptions(rewardLv, 30);

  function getTrainerGrowth() {
    if (typeof TRAINER_DATA === 'undefined') return null;
    const trainer = TRAINER_DATA.find((t) => t.name === PlayerSettings.monster);
    return trainer ? trainer.growth : null;
  }

  function calculate() {
    const config = examConfig[examType.value];
    const blessingBonuses = statKeys.map((key) => PlayerSettings.getBlessing(key) - 1);
    const rewardBonus = Number(rewardLv.value) * config.multiplier;
    const growth = getTrainerGrowth();

    tableBody.innerHTML = '';
    statLabels.forEach((rewardedLabel, rewardedIndex) => {
      if (growth && growth[statKeys[rewardedIndex]] === 0) return;

      const row = document.createElement('tr');
      const nameCell = document.createElement('td');
      nameCell.textContent = rewardedLabel;
      row.appendChild(nameCell);

      statLabels.forEach((_, statIndex) => {
        const cell = document.createElement('td');
        let value = config.base + blessingBonuses[statIndex];
        if (statIndex === rewardedIndex) {
          value += rewardBonus;
        }
        cell.textContent = `+${value}`;
        row.appendChild(cell);
      });

      tableBody.appendChild(row);
    });
  }

  examType.addEventListener('change', calculate);
  rewardLv.addEventListener('change', calculate);
  // 登録時に1回計算され、育成モンスターや加護Lv.が変わるたびに再計算される
  PlayerSettings.subscribe(calculate);
})();

// 設定バーとタブ欄の固定表示、タブ欄の開閉
(function () {
  const root = document.querySelector('.memo');
  const toggle = document.getElementById('tabsToggle');
  const settingsEl = document.getElementById('stickySettings');
  const mainNav = document.querySelector('.tabs__nav--main');
  const subNavs = Array.from(document.querySelectorAll('.tabs__nav--sub'));
  const thirdNavs = Array.from(document.querySelectorAll('.tabs__nav--third'));
  if (!root || !toggle) return;

  toggle.addEventListener('click', () => {
    const collapsed = root.classList.toggle('is-tabs-collapsed');
    toggle.textContent = collapsed ? '▼' : '▲';
    toggle.setAttribute('aria-expanded', String(!collapsed));
    toggle.setAttribute('aria-label', collapsed ? 'タブ欄を開く' : 'タブ欄を閉じる');
  });

  // 上に固定される要素の高さに合わせて、下に重なる要素の固定位置を決める
  // 小数点以下は切り捨てて、要素の間に隙間ができないようにする
  function updateStickyOffsets() {
    const settingsH = settingsEl ? Math.floor(settingsEl.getBoundingClientRect().height) : 0;
    const mainH = mainNav ? Math.floor(mainNav.getBoundingClientRect().height) : 0;
    // いま表示されているサブタブ(タブ欄を閉じている間や、サブタブのないタブでは0)
    const activeSubNav = subNavs.find((nav) => nav.offsetParent !== null);
    const subH = activeSubNav ? Math.floor(activeSubNav.getBoundingClientRect().height) : 0;
    // いま表示されている3階層目のタブ(なければ0)
    const activeThirdNav = thirdNavs.find((nav) => nav.offsetParent !== null);
    const thirdH = activeThirdNav ? Math.floor(activeThirdNav.getBoundingClientRect().height) : 0;
    const style = document.documentElement.style;
    style.setProperty('--sticky-settings-h', `${settingsH}px`);
    style.setProperty('--sticky-main-h', `${mainH}px`);
    style.setProperty('--sticky-sub-h', `${subH}px`);
    style.setProperty('--sticky-third-h', `${thirdH}px`);
  }

  if (window.ResizeObserver) {
    const observer = new ResizeObserver(updateStickyOffsets);
    [settingsEl, mainNav, ...subNavs, ...thirdNavs].filter(Boolean).forEach((el) => observer.observe(el));
  }
  window.addEventListener('resize', updateStickyOffsets);
  updateStickyOffsets();
})();

// 加護Lv.UPの条件表と必要量計算
(function () {
  const grid = document.getElementById('blessCalcGrid');
  const totalEl = document.getElementById('blessCalcTotal');
  if (!grid || !totalEl) return;

  // 条件表と必要量計算で共通の必要量（ゴルはLv.1〜8、以降はLv.9から順に金のぶる太像1,2,3…）
  const GOLD_COSTS = [100, 500, 1000, 1500, 2000, 3000, 4000, 5000];

  // 現在のLv.から次のLv.に上げるために必要な量
  function getUpCost(lv) {
    if (lv <= GOLD_COSTS.length) return { gold: GOLD_COSTS[lv - 1], statue: 0 };
    return { gold: 0, statue: lv - GOLD_COSTS.length };
  }

  function calcCost(from, to) {
    const total = { gold: 0, statue: 0 };
    for (let lv = from; lv < to; lv++) {
      const cost = getUpCost(lv);
      total.gold += cost.gold;
      total.statue += cost.statue;
    }
    return total;
  }

  // 「金のぶる太像の画像 × n」
  function createStatueCount(count) {
    const span = document.createElement('span');
    span.className = 'item-count';
    span.append(createItemImage('statue'), ` × ${count}`);
    return span;
  }

  function createGold(gold) {
    const span = document.createElement('span');
    span.className = 'item-count';
    span.textContent = `${gold.toLocaleString('ja-JP')}G`;
    return span;
  }

  // ゴルと像の両方を並べる(合計の表示用)
  function createCostNodes(cost) {
    return [createGold(cost.gold), ' + ', createStatueCount(cost.statue)];
  }

  function renderCostTable() {
    const container = document.getElementById('blessCostTable');
    if (!container) return;

    const max = PlayerSettings.BLESSING_MAX;
    const table = document.createElement('table');
    table.className = 'bless-table';
    table.innerHTML = '<thead><tr><th scope="col">加護Lv.</th><th scope="col">必要量</th></tr></thead>';

    const tbody = document.createElement('tbody');
    for (let lv = 1; lv < max; lv++) {
      const cost = getUpCost(lv);
      const tr = document.createElement('tr');
      tr.className = cost.statue ? 'bless-row--statue' : 'bless-row--gold';
      if (lv + 1 === max) tr.classList.add('bless-row--max');
      // 必要量が多いほど背景の帯を長くする(同じ種類の中での割合)
      const ratio = cost.statue ? cost.statue / (max - 1 - GOLD_COSTS.length) : cost.gold / GOLD_COSTS[GOLD_COSTS.length - 1];
      tr.style.setProperty('--ratio', `${Math.round(ratio * 100)}%`);

      const th = document.createElement('th');
      th.scope = 'row';
      const arrow = document.createElement('span');
      arrow.className = 'bless-table__arrow';
      arrow.textContent = '▶︎';
      th.append(PlayerSettings.levelLabel(lv), arrow, PlayerSettings.levelLabel(lv + 1));

      const td = document.createElement('td');
      td.appendChild(cost.statue ? createStatueCount(cost.statue) : createGold(cost.gold));

      tr.append(th, td);
      tbody.appendChild(tr);
    }

    const tfoot = document.createElement('tfoot');
    const perStat = calcCost(1, max);
    const count = BLESSING_STAT_INFO.length;
    [
      ['各Lv.MAXまで', perStat],
      ['全Lv.MAXまで', { gold: perStat.gold * count, statue: perStat.statue * count }],
    ].forEach(([label, cost]) => {
      const tr = document.createElement('tr');
      const th = document.createElement('th');
      th.scope = 'row';
      th.textContent = label;
      const td = document.createElement('td');
      td.append(...createCostNodes(cost));
      tr.append(th, td);
      tfoot.appendChild(tr);
    });

    table.append(tbody, tfoot);
    container.replaceChildren(table);
  }

  renderCostTable();

  const targets = {};

  const cards = BLESSING_STAT_INFO.map((stat) => {
    const card = document.createElement('div');
    card.className = 'bless-card';

    const title = document.createElement('div');
    title.className = 'bless-card__title';
    title.textContent = `${stat.emoji}${stat.label}`;

    const levels = document.createElement('div');
    levels.className = 'bless-card__levels';
    const currentEl = document.createElement('span');
    currentEl.className = 'bless-card__current';
    const arrow = document.createElement('span');
    arrow.className = 'bless-card__arrow';
    arrow.textContent = '▶';
    const select = document.createElement('select');
    select.setAttribute('aria-label', `${stat.label}の目標Lv.`);
    levels.append(currentEl, arrow, select);

    const costEl = document.createElement('div');
    costEl.className = 'bless-card__cost';

    card.append(title, levels, costEl);
    grid.appendChild(card);

    select.addEventListener('change', () => {
      targets[stat.key] = Number(select.value);
      render();
    });

    return { stat, currentEl, select, costEl };
  });

  function render() {
    const total = { gold: 0, statue: 0 };

    cards.forEach(({ stat, currentEl, select, costEl }) => {
      const current = PlayerSettings.getBlessing(stat.key);
      // 現在のLv.より低い目標は選べないので、現在のLv.まで引き上げる
      if (!(targets[stat.key] >= current)) targets[stat.key] = current;
      const target = targets[stat.key];

      currentEl.textContent = PlayerSettings.levelLabel(current);
      select.innerHTML = '';
      for (let lv = current; lv <= PlayerSettings.BLESSING_MAX; lv++) {
        const opt = document.createElement('option');
        opt.value = lv;
        opt.textContent = PlayerSettings.levelLabel(lv);
        select.appendChild(opt);
      }
      select.value = target;

      const cost = calcCost(current, target);
      costEl.replaceChildren(...createCostNodes(cost));
      total.gold += cost.gold;
      total.statue += cost.statue;
    });

    totalEl.replaceChildren('合計　', ...createCostNodes(total));
  }

  PlayerSettings.subscribe(render);
})();

// ボスステータス表（ボスモンスター名以外の列をタップするごとに 降順→昇順→デフォルト）
(function () {
  const container = document.getElementById('bossStatTables');
  if (!container || typeof BOSS_DATA === 'undefined') return;

  // 見出しは4列を均等な幅に収めるため絵文字のみ(項目名はaria-labelで補う)
  const COLUMNS = [
    { emoji: '🩷', label: 'HP' },
    { emoji: '🗡️', label: '攻撃' },
    { emoji: '🛡️', label: '守備' },
    { emoji: '💨', label: '素早さ' },
  ];
  const NEXT_ORDER = { none: 'descending', descending: 'ascending', ascending: 'none' };

  // onRender: 行を描画し直すたびに呼ばれる(最後の行の高さを見出しの固定範囲に反映するため)
  function createTable(group, onRender) {
    // column: 並び替え中の列(0〜3)、-1はデフォルト
    const state = { column: -1, order: 'none' };

    const table = document.createElement('table');
    table.className = 'monster-stats-table boss-stats-table';

    const headRow = document.createElement('tr');
    const nameTh = document.createElement('th');
    nameTh.textContent = 'ボスモンスター名';
    headRow.appendChild(nameTh);

    const sortHeaders = COLUMNS.map(({ emoji, label }, i) => {
      const th = document.createElement('th');
      th.setAttribute('aria-sort', 'none');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'boss-sort-btn';
      btn.textContent = emoji;
      btn.setAttribute('aria-label', `${label}で並び替え`);
      btn.addEventListener('click', () => {
        state.order = state.column === i ? NEXT_ORDER[state.order] : 'descending';
        state.column = state.order === 'none' ? -1 : i;
        render();
      });
      th.appendChild(btn);
      headRow.appendChild(th);
      return th;
    });

    const thead = document.createElement('thead');
    thead.appendChild(headRow);
    const tbody = document.createElement('tbody');
    table.append(thead, tbody);

    function render() {
      const rows = group.bosses.slice();
      if (state.order !== 'none') {
        const dir = state.order === 'descending' ? -1 : 1;
        const col = state.column + 1;
        rows.sort((a, b) => {
          // 判明していない値(null)は降順・昇順どちらでも最後に並べる
          if (a[col] === null || b[col] === null) {
            return (a[col] === null) - (b[col] === null);
          }
          return (a[col] - b[col]) * dir;
        });
      }

      tbody.replaceChildren(...rows.map((boss) => {
        const tr = document.createElement('tr');
        boss.forEach((value) => {
          const td = document.createElement('td');
          td.textContent = value === null ? '-' : value;
          tr.appendChild(td);
        });
        return tr;
      }));

      sortHeaders.forEach((th, i) => {
        th.setAttribute('aria-sort', i === state.column ? state.order : 'none');
      });

      if (onRender) onRender();
    }

    render();
    return table;
  }

  // 見出しは表の最後の行の直前まで固定し、最後の行が見出しの下に来たら行と一緒に流れる。
  // そのための固定範囲の計算に最後の行の高さ(CSS変数 --boss-last-row-h)を使う
  function syncLastRowHeight(section) {
    const table = section.querySelector('table');
    const lastRow = section.querySelector('tbody tr:last-child');
    if (!table || !lastRow) return;
    // 行の高さそのものではなく「最後の行の上端から表の下端まで」を測る(罫線を含めるため)
    const height = table.getBoundingClientRect().bottom - lastRow.getBoundingClientRect().top;
    if (height > 0) section.style.setProperty('--boss-last-row-h', `${height}px`);
  }

  BOSS_DATA.forEach((group) => {
    const section = document.createElement('div');
    section.className = 'boss-stats-section';

    const table = createTable(group, () => syncLastRowHeight(section));

    // 種類名の横の▼で表を開閉する(初期状態は閉じている)
    const heading = document.createElement('button');
    heading.type = 'button';
    heading.className = 'boss-stats-heading';
    heading.textContent = group.label;
    heading.setAttribute('aria-expanded', 'false');
    table.hidden = true;

    // 見出しが固定される位置(サブタブの直下)。見出しをここに合わせてスクロールする
    function getScrollTarget(behavior) {
      const stickyTop = parseFloat(getComputedStyle(heading).top) || 0;
      const top = heading.getBoundingClientRect().top + window.scrollY - stickyTop;
      return { top: Math.max(0, top), behavior };
    }

    heading.addEventListener('click', () => {
      const isOpen = heading.getAttribute('aria-expanded') === 'true';
      heading.setAttribute('aria-expanded', String(!isOpen));
      table.hidden = isOpen;
      if (!isOpen) {
        syncLastRowHeight(section);
        // 開いたときは、種類名ごとコンテンツの先頭までスクロールして一覧を見渡しやすくする
        window.scrollTo(getScrollTarget('smooth'));
      } else {
        // 表の途中で閉じたときは、見出しが画面外に出て別の場所に飛ばされないよう見出しの位置に戻る
        const target = getScrollTarget('auto');
        if (window.scrollY > target.top) window.scrollTo(target);
      }
    });

    // 画面幅が変わって行の高さが変わったときも固定範囲を合わせる
    if (window.ResizeObserver) {
      new ResizeObserver(() => syncLastRowHeight(section)).observe(table);
    }

    section.append(heading, table);
    container.appendChild(section);
  });
})();

// トレーナー基礎ボーナス表（トレーナー名以外の列をタップするごとに 降順→昇順→デフォルト）
// 表の上のボタンで、期間・トレーナーの種類・大成功・加護の適用を切り替える
(function () {
  const container = document.getElementById('trainerBonusTable');
  if (!container || typeof TRAINER_DATA === 'undefined') return;

  // 見出しは列幅を揃えるため絵文字のみ(項目名はaria-labelで補う)。合計だけは文字
  const COLUMNS = [
    { text: '🩷', label: 'HP', key: 'hp' },
    { text: '🗡️', label: '攻撃', key: 'atk' },
    { text: '🛡️', label: '守備', key: 'def' },
    { text: '💨', label: '素早さ', key: 'spd' },
    { text: '合計', label: '合計値' },
  ];
  const NEXT_ORDER = { none: 'descending', descending: 'ascending', ascending: 'none' };

  // 条件の切り替えボタン。onの間は強調表示になり、倍率はすべて重なる
  const TOGGLES = [
    { key: 'camp', off: '通常期間(1~2周目)', on: '集中強化合宿期間(3周目)' },
    { key: 'golden', off: '通常トレーナー', on: 'ゴールデントレーナー' },
    { key: 'great', off: '大成功 OFF', on: '大成功 ON' },
    { key: 'blessing', off: '加護適用 OFF', on: '加護適用 ON' },
  ];

  // column: 並び替え中の列(0〜4)、-1はデフォルト
  const state = { camp: false, golden: false, great: false, blessing: false, column: -1, order: 'none' };

  // 加護ボーナスは倍率とは独立(Lv.9で+1、Lv.10〜17で+2、Lv.MAXで+3)
  function getBlessingBonus(key) {
    const lv = PlayerSettings.getBlessing(key);
    if (lv >= PlayerSettings.BLESSING_MAX) return 3;
    if (lv >= 10) return 2;
    return lv >= 9 ? 1 : 0;
  }

  // HP・攻撃・守備・素早さ・合計の順
  function getValues(growth) {
    const multiplier = (state.camp ? 2 : 1) * (state.golden ? 2 : 1) * (state.great ? 2 : 1);
    const stats = COLUMNS.slice(0, 4).map(({ key }) => {
      return growth[key] * multiplier + (state.blessing ? getBlessingBonus(key) : 0);
    });
    return [...stats, stats.reduce((sum, value) => sum + value, 0)];
  }

  function formatValue(value) {
    return value > 0 ? `+${value}` : String(value);
  }

  const controls = document.createElement('div');
  controls.className = 'trainer-controls';
  const toggleButtons = TOGGLES.map((toggle) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'trainer-toggle';
    btn.dataset.toggle = toggle.key;
    btn.addEventListener('click', () => {
      state[toggle.key] = !state[toggle.key];
      render();
    });
    controls.appendChild(btn);
    return btn;
  });

  const table = document.createElement('table');
  table.className = 'monster-stats-table trainer-stats-table';

  const headRow = document.createElement('tr');
  const nameTh = document.createElement('th');
  nameTh.textContent = 'トレーナー名';
  headRow.appendChild(nameTh);

  const sortHeaders = COLUMNS.map(({ text, label }, i) => {
    const th = document.createElement('th');
    th.setAttribute('aria-sort', 'none');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'boss-sort-btn';
    btn.textContent = text;
    btn.setAttribute('aria-label', `${label}で並び替え`);
    btn.addEventListener('click', () => {
      state.order = state.column === i ? NEXT_ORDER[state.order] : 'descending';
      state.column = state.order === 'none' ? -1 : i;
      render();
    });
    th.appendChild(btn);
    headRow.appendChild(th);
    return th;
  });

  const thead = document.createElement('thead');
  thead.appendChild(headRow);
  const tbody = document.createElement('tbody');
  table.append(thead, tbody);

  // 項目行はボタンの下に固定するため、ボタンの高さをCSS変数に反映する
  function syncControlsHeight() {
    container.style.setProperty('--trainer-controls-h', `${Math.floor(controls.getBoundingClientRect().height)}px`);
  }

  function render() {
    TOGGLES.forEach((toggle, i) => {
      toggleButtons[i].textContent = state[toggle.key] ? toggle.on : toggle.off;
      toggleButtons[i].setAttribute('aria-pressed', String(state[toggle.key]));
    });

    const rows = TRAINER_DATA.map(({ name, growth }) => ({ name, values: getValues(growth) }));
    if (state.order !== 'none') {
      const dir = state.order === 'descending' ? -1 : 1;
      // 同じ値のときはデフォルトの並びを保つ
      rows.sort((a, b) => (a.values[state.column] - b.values[state.column]) * dir);
    }

    tbody.replaceChildren(...rows.map(({ name, values }) => {
      const tr = document.createElement('tr');
      const nameTd = document.createElement('td');
      nameTd.textContent = name;
      tr.appendChild(nameTd);
      values.forEach((value) => {
        const td = document.createElement('td');
        td.textContent = formatValue(value);
        tr.appendChild(td);
      });
      return tr;
    }));

    sortHeaders.forEach((th, i) => {
      th.setAttribute('aria-sort', i === state.column ? state.order : 'none');
    });

    syncControlsHeight();
  }

  container.append(controls, table);
  // ボタンの折り返しなどで高さが変わったときも、タブを開いて表示されたときも固定位置を合わせる
  if (window.ResizeObserver) new ResizeObserver(syncControlsHeight).observe(controls);
  // 登録時に1回描画され、加護Lv.が変わるたびに描き直される
  PlayerSettings.subscribe(render);
})();

// モンスター初期ステータス表（モンスター名以外の列をタップするごとに 降順→昇順→デフォルト）
(function () {
  const container = document.getElementById('monsterStatusTable');
  if (!container || typeof MONSTER_DATA === 'undefined') return;

  // 見出しは列幅を揃えるため絵文字のみ(項目名はaria-labelで補う)。合計だけは文字
  const COLUMNS = [
    { text: '🩷', label: 'HP', key: 'hp' },
    { text: '🗡️', label: '攻撃', key: 'atk' },
    { text: '🛡️', label: '守備', key: 'def' },
    { text: '💨', label: '素早さ', key: 'spd' },
    { text: '合計', label: '合計値' },
  ];
  const NEXT_ORDER = { none: 'descending', descending: 'ascending', ascending: 'none' };

  // column: 並び替え中の列(0〜4)、-1はデフォルト
  const state = { column: -1, order: 'none' };

  // HP・攻撃・守備・素早さ・合計の順
  function getValues(stats) {
    const values = COLUMNS.slice(0, 4).map(({ key }) => (stats && stats[key]) || 0);
    return [...values, values.reduce((sum, value) => sum + value, 0)];
  }

  const table = document.createElement('table');
  table.className = 'monster-stats-table status-stats-table';

  const headRow = document.createElement('tr');
  const nameTh = document.createElement('th');
  nameTh.textContent = 'モンスター名';
  headRow.appendChild(nameTh);

  const sortHeaders = COLUMNS.map(({ text, label }, i) => {
    const th = document.createElement('th');
    th.setAttribute('aria-sort', 'none');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'boss-sort-btn';
    btn.textContent = text;
    btn.setAttribute('aria-label', `${label}で並び替え`);
    btn.addEventListener('click', () => {
      state.order = state.column === i ? NEXT_ORDER[state.order] : 'descending';
      state.column = state.order === 'none' ? -1 : i;
      render();
    });
    th.appendChild(btn);
    headRow.appendChild(th);
    return th;
  });

  const thead = document.createElement('thead');
  thead.appendChild(headRow);
  const tbody = document.createElement('tbody');
  table.append(thead, tbody);

  function render() {
    const rows = MONSTER_DATA.map(({ id, name, stats }) => ({ id, name, values: getValues(stats) }));
    if (state.order !== 'none') {
      const dir = state.order === 'descending' ? -1 : 1;
      // 同じ値のときはデフォルトの並びを保つ
      rows.sort((a, b) => (a.values[state.column] - b.values[state.column]) * dir);
    }

    tbody.replaceChildren(...rows.map(({ id, name, values }) => {
      const tr = document.createElement('tr');
      const nameTd = document.createElement('td');
      // 詳細ページから戻ったときにこのステータスタブを開けるよう、遷移元を渡す
      const link = document.createElement('a');
      link.href = `monster.html?id=${encodeURIComponent(id)}&from=status`;
      link.textContent = name;
      nameTd.appendChild(link);
      tr.appendChild(nameTd);
      values.forEach((value) => {
        const td = document.createElement('td');
        td.textContent = value;
        tr.appendChild(td);
      });
      return tr;
    }));

    sortHeaders.forEach((th, i) => {
      th.setAttribute('aria-sort', i === state.column ? state.order : 'none');
    });
  }

  container.appendChild(table);
  render();
})();

// テロップは文章の長さに関わらず同じ速さで流す
(function () {
  const track = document.querySelector('.ticker__track');
  if (!track || typeof ResizeObserver === 'undefined') return;

  const SPEED = 50; // 1秒間に流れる距離(px)。大きいほど速い

  // 文章の長さや画面の幅が変わるたびに、1周の秒数を計算し直す
  new ResizeObserver(() => {
    track.style.animationDuration = `${track.offsetWidth / SPEED}s`;
  }).observe(track);
})();
