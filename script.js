/* ════════════════════════════
   초기 단어 데이터
════════════════════════════ */
const DEFAULT_WORDS = [
  { en: 'apple',       ko: '사과' },
  { en: 'banana',      ko: '바나나' },
  { en: 'computer',    ko: '컴퓨터' },
  { en: 'beautiful',   ko: '아름다운' },
  { en: 'knowledge',   ko: '지식' },
  { en: 'challenge',   ko: '도전' },
  { en: 'freedom',     ko: '자유' },
  { en: 'important',   ko: '중요한' },
  { en: 'remember',    ko: '기억하다' },
  { en: 'adventure',   ko: '모험' },
  { en: 'friendship',  ko: '우정' },
  { en: 'succeed',     ko: '성공하다' },
  { en: 'wonderful',   ko: '훌륭한' },
  { en: 'courage',     ko: '용기' },
  { en: 'language',    ko: '언어' },
];

/* ════════════════════════════
   로컬스토리지 헬퍼
════════════════════════════ */
function loadWords() {
  const raw = localStorage.getItem('words');
  return raw ? JSON.parse(raw) : JSON.parse(JSON.stringify(DEFAULT_WORDS));
}
function saveWords(words) {
  localStorage.setItem('words', JSON.stringify(words));
}
function loadHistory() {
  const raw = localStorage.getItem('history');
  return raw ? JSON.parse(raw) : [];
}
function saveHistory(history) {
  localStorage.setItem('history', JSON.stringify(history));
}
function loadStats() {
  const raw = localStorage.getItem('wordStats');
  return raw ? JSON.parse(raw) : {};
}
function saveStats(stats) {
  localStorage.setItem('wordStats', JSON.stringify(stats));
}
function loadApiKey() {
  return localStorage.getItem('openaiApiKey') || '';
}
function storeApiKey(key) {
  localStorage.setItem('openaiApiKey', key);
}

/* ════════════════════════════
   API 설정 화면
════════════════════════════ */
function saveApiKey() {
  const key = document.getElementById('input-apikey').value.trim();
  if (!key) { showToast('API 키를 입력해주세요.'); return; }
  if (!key.startsWith('sk-')) { showToast('올바른 API 키 형식이 아닙니다. (sk-로 시작)'); return; }
  storeApiKey(key);
  showToast('API 키가 저장되었습니다.');
  showScreen('screen-main');
}

function toggleApiKeyVisibility() {
  const input = document.getElementById('input-apikey');
  input.type = input.type === 'password' ? 'text' : 'password';
}

/* ════════════════════════════
   이미지 → GPT-4o Vision
════════════════════════════ */
function triggerImageUpload() {
  const key = loadApiKey();
  if (!key) {
    showToast('먼저 API 키를 설정해주세요.');
    showScreen('screen-settings');
    return;
  }
  document.getElementById('image-input').value = '';
  document.getElementById('image-input').click();
}

function handleImageUpload(event) {
  const file = event.target.files[0];
  if (!file) return;
  processImageWithGPT(file);
}

async function processImageWithGPT(file) {
  const apiKey = loadApiKey();
  const overlay = document.getElementById('loading-overlay');
  overlay.style.display = 'flex';

  try {
    // 파일 크기 사전 체크 (원본 20MB 초과 시 경고)
    if (file.size > 20 * 1024 * 1024) {
      throw new Error('이미지 파일이 너무 큽니다. 20MB 이하의 이미지를 사용해주세요.');
    }

    // Canvas로 리사이즈·압축 (최대 1280px, JPEG 85%)
    const { base64, mimeType } = await compressImage(file, 1280, 0.85);

    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model: 'gpt-4o',
        messages: [{
          role: 'user',
          content: [
            {
              type: 'text',
              text: '이 이미지에서 영어 단어와 한글 뜻 쌍을 모두 찾아서 JSON 배열 형식으로만 응답해줘. 형식은 반드시 [{"en":"영어단어","ko":"한글뜻"},...] 이어야 해. JSON 외의 다른 텍스트는 절대 포함하지 마.'
            },
            {
              type: 'image_url',
              image_url: { url: `data:${mimeType};base64,${base64}` }
            }
          ]
        }],
        max_tokens: 4096
      })
    });

    if (!response.ok) {
      let errMsg;
      try {
        const err = await response.json();
        errMsg = err.error?.message || '';
      } catch (_) {
        errMsg = '';
      }
      if (response.status === 401) throw new Error('API 키가 올바르지 않습니다. 설정에서 확인해주세요.');
      if (response.status === 429) throw new Error('API 사용량 한도에 도달했습니다. 잠시 후 다시 시도해주세요.');
      if (response.status === 413) throw new Error('이미지가 너무 큽니다. 더 작은 이미지를 사용해주세요.');
      throw new Error(errMsg || `서버 오류 (HTTP ${response.status})`);
    }

    const data = await response.json();
    const content = data.choices?.[0]?.message?.content?.trim() || '';

    if (!content) throw new Error('GPT 응답이 비어 있습니다. 다시 시도해주세요.');

    // 마크다운 코드블록 안의 JSON도 추출
    const jsonMatch = content.match(/\[[\s\S]*?\](?=\s*`{0,3}\s*$|\s*$)/m)
                   || content.match(/\[[\s\S]*\]/);
    if (!jsonMatch) throw new Error('이미지에서 단어를 찾지 못했습니다. 단어장 사진인지 확인해주세요.');

    let extracted;
    try {
      extracted = JSON.parse(jsonMatch[0]);
    } catch (_) {
      throw new Error('GPT 응답 파싱에 실패했습니다. 다시 시도해주세요.');
    }

    if (!Array.isArray(extracted) || extracted.length === 0) {
      throw new Error('이미지에서 영어 단어를 찾지 못했습니다.');
    }

    showExtractPanel(extracted);

  } catch (e) {
    showToast('오류: ' + e.message);
  } finally {
    overlay.style.display = 'none';
  }
}

/* Canvas API로 이미지 리사이즈 및 JPEG 압축 */
function compressImage(file, maxPx, quality) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      let { naturalWidth: w, naturalHeight: h } = img;
      if (w > maxPx || h > maxPx) {
        const ratio = Math.min(maxPx / w, maxPx / h);
        w = Math.round(w * ratio);
        h = Math.round(h * ratio);
      }
      const canvas = document.createElement('canvas');
      canvas.width  = w;
      canvas.height = h;
      canvas.getContext('2d').drawImage(img, 0, 0, w, h);
      const dataUrl = canvas.toDataURL('image/jpeg', quality);
      resolve({ base64: dataUrl.split(',')[1], mimeType: 'image/jpeg' });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('이미지를 불러오는 데 실패했습니다.'));
    };
    img.src = url;
  });
}

/* ════════════════════════════
   추출 단어 미리보기 패널
════════════════════════════ */
let extractedWords = [];

function showExtractPanel(words) {
  extractedWords = words;
  const panel = document.getElementById('extract-panel');
  const list  = document.getElementById('extract-list');
  list.innerHTML = '';

  const existing = loadWords();
  const existingKeys = new Set(existing.map(w => w.en.toLowerCase()));

  words.forEach((w, i) => {
    const isDup = existingKeys.has((w.en || '').toLowerCase());
    const li = document.createElement('li');
    li.className = 'extract-item' + (isDup ? ' extract-dup' : '');
    li.innerHTML = `
      <label class="extract-check-label">
        <input type="checkbox" class="extract-cb" data-idx="${i}" ${isDup ? '' : 'checked'} />
        <span class="extract-word-en">${w.en}</span>
        <span class="extract-arrow">→</span>
        <span class="extract-word-ko">${w.ko}</span>
        ${isDup ? '<span class="dup-badge">이미 등록됨</span>' : ''}
      </label>
    `;
    list.appendChild(li);
  });

  // 추가 폼 닫기
  closeAddForm();
  panel.style.display = 'block';
  panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function closeExtractPanel() {
  document.getElementById('extract-panel').style.display = 'none';
  extractedWords = [];
}

function toggleAllExtract() {
  const cbs = document.querySelectorAll('.extract-cb');
  const allChecked = [...cbs].every(cb => cb.checked);
  cbs.forEach(cb => { cb.checked = !allChecked; });
}

function addExtractedWords() {
  const cbs      = document.querySelectorAll('.extract-cb');
  const selected = [...cbs].filter(cb => cb.checked).map(cb => extractedWords[+cb.dataset.idx]);
  if (selected.length === 0) { showToast('추가할 단어를 선택해주세요.'); return; }

  const words      = loadWords();
  const existingKeys = new Set(words.map(w => w.en.toLowerCase()));
  const registeredAt = new Date().toLocaleDateString('ko-KR', { year: 'numeric', month: '2-digit', day: '2-digit' }).replace(/\. /g, '.').replace('.', '.');

  let added = 0;
  const toAdd = [];
  selected.forEach(w => {
    if (!w.en || !w.ko) return;
    if (existingKeys.has(w.en.toLowerCase())) return;
    toAdd.push({ en: w.en, ko: w.ko, registeredAt });
    existingKeys.add(w.en.toLowerCase());
    added++;
  });

  // 맨 앞에 일괄 추가
  words.unshift(...toAdd);
  saveWords(words);
  closeExtractPanel();
  renderWordList();
  showToast(`${added}개 단어가 추가되었습니다.`);
}

function closeAddForm() {
  const form = document.getElementById('word-add-form');
  const btn  = document.getElementById('btn-toggle-add');
  form.style.display = 'none';
  btn.textContent = '＋ 직접 추가';
  btn.classList.remove('open');
}

/* ════════════════════════════
   메인 통계 렌더링
════════════════════════════ */
function renderMainStats() {
  const wordCount  = loadWords().length;
  const history    = loadHistory();
  const quizCount  = history.length;

  let totalCorrect = 0;
  let totalSeen    = 0;
  history.forEach(h => {
    totalCorrect += h.score;
    totalSeen    += h.total;
  });
  const accuracyText = totalSeen > 0
    ? Math.round(totalCorrect / totalSeen * 100) + '%'
    : '-%';

  document.getElementById('stat-word-count').textContent = wordCount;
  document.getElementById('stat-quiz-count').textContent = quizCount;
  document.getElementById('stat-accuracy').textContent   = accuracyText;
}

/* ════════════════════════════
   화면 전환
════════════════════════════ */
function showScreen(id) {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  document.getElementById(id).classList.add('active');
  if (id === 'screen-main') renderMainStats();
  if (id === 'screen-settings') {
    const saved = loadApiKey();
    document.getElementById('input-apikey').value = saved;
    document.getElementById('input-apikey').type  = 'password';
  }
  if (id === 'screen-words') {
    // 단어 관리 화면 진입 시 폼 및 정렬 초기화
    closeAddForm();
    closeExtractPanel();
    currentSort = 'reg';
    document.getElementById('sort-btn-reg').classList.add('active');
    document.getElementById('sort-btn-acc').classList.remove('active');
    renderWordList();
  }
  if (id === 'screen-history') renderHistory();
}

/* ════════════════════════════
   Toast 알림
════════════════════════════ */
let toastTimer = null;
function showToast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
}

/* ════════════════════════════
   시험 로직
════════════════════════════ */
let quizWords          = [];
let quizIdx            = 0;
let quizResults        = [];
let quizShownCorrect   = false;
let quizCorrectFlags   = [];   // 각 문제의 정답/오답 뜻 노출 여부 (사전 배분)

/* Fisher-Yates 셔플 — 진정한 균등 무작위 */
function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/* 문제 수만큼 정확히 절반은 true(정답), 절반은 false(오답)으로 배분 후 셔플 */
function buildCorrectFlags(count) {
  const half  = Math.floor(count / 2);
  const flags = [
    ...Array(count - half).fill(true),
    ...Array(half).fill(false)
  ];
  return shuffle(flags);
}

function startQuiz() {
  const words = loadWords();
  if (words.length < 1) {
    showToast('단어가 없습니다. 먼저 단어를 추가해주세요!');
    showScreen('screen-words');
    return;
  }
  quizWords        = shuffle(words).slice(0, Math.min(10, words.length));
  quizCorrectFlags = buildCorrectFlags(quizWords.length);
  quizIdx          = 0;
  quizResults      = [];
  showScreen('screen-quiz');
  renderQuizCard();
}

function renderQuizCard() {
  const total = quizWords.length;
  const word  = quizWords[quizIdx];
  const pct   = ((quizIdx + 1) / total * 100).toFixed(0);

  document.getElementById('quiz-counter').textContent = `${quizIdx + 1} / ${total}`;
  document.getElementById('quiz-progress').style.width = pct + '%';
  document.getElementById('quiz-word').textContent = word.en;
  document.getElementById('quiz-meaning').textContent = '';
  document.getElementById('quiz-meaning').classList.add('hidden');
  document.getElementById('btn-reveal').style.display = 'block';
  document.getElementById('quiz-answer-btns').style.display = 'none';
  document.getElementById('quiz-feedback-area').style.display = 'none';
  const feedbackMsg = document.getElementById('quiz-feedback-msg');
  feedbackMsg.textContent = '';
  feedbackMsg.className = 'quiz-feedback-msg';
}

function revealMeaning() {
  const word             = quizWords[quizIdx];
  const showCorrect      = quizCorrectFlags[quizIdx];
  const others           = loadWords().filter(w => w.en !== word.en);

  let shownKo;
  if (showCorrect || others.length === 0) {
    shownKo = word.ko;
    quizShownCorrect = true;
  } else {
    /* 현재 퀴즈 단어와 뜻까지 겹치지 않는 후보만 추림 */
    const candidates = others.filter(w => w.ko !== word.ko);
    const pool       = candidates.length > 0 ? candidates : others;
    const wrongWord  = pool[Math.floor(Math.random() * pool.length)];
    shownKo          = wrongWord.ko;
    quizShownCorrect = false;
  }

  document.getElementById('quiz-meaning').textContent = shownKo;
  document.getElementById('quiz-meaning').classList.remove('hidden');
  document.getElementById('btn-reveal').style.display = 'none';
  document.getElementById('quiz-answer-btns').style.display = 'flex';
}

function answerQuiz(userSaysCorrect) {
  const isCorrect = (userSaysCorrect === quizShownCorrect);
  const shownKo   = document.getElementById('quiz-meaning').textContent;
  quizResults.push({
    word: quizWords[quizIdx],
    shownKo,
    wasCorrectMeaning: quizShownCorrect,
    correct: isCorrect
  });

  // 정답 피드백 표시
  const feedbackMsg = document.getElementById('quiz-feedback-msg');
  feedbackMsg.textContent = isCorrect ? '✅ 정답!' : '❌ 오답!';
  feedbackMsg.className = 'quiz-feedback-msg ' + (isCorrect ? 'feedback-correct' : 'feedback-wrong');
  document.getElementById('quiz-correct-text').textContent = quizWords[quizIdx].ko;
  document.getElementById('quiz-answer-btns').style.display = 'none';
  document.getElementById('quiz-feedback-area').style.display = 'block';
}

function nextQuizCard() {
  quizIdx++;
  if (quizIdx < quizWords.length) {
    renderQuizCard();
  } else {
    finishQuiz();
  }
}

function finishQuiz() {
  const score = quizResults.filter(r => r.correct).length;
  const total = quizResults.length;
  const msgs  = [
    '다음엔 꼭 100점! 💪',
    '조금만 더 노력해요! 🌱',
    '잘 하고 있어요! 😊',
    '훌륭해요! ⭐',
    '완벽합니다! 🏆'
  ];
  const msgIdx = Math.floor((score / total) * (msgs.length - 1));

  document.getElementById('result-score').innerHTML = `${score}<span> / ${total}</span>`;
  document.getElementById('result-msg').textContent = msgs[msgIdx];

  const tbody = document.querySelector('#result-table tbody');
  tbody.innerHTML = '';
  quizResults.forEach((r, i) => {
    const tr = document.createElement('tr');
    const shownLabel = r.wasCorrectMeaning
      ? `${r.shownKo} <small style="color:var(--success)">(정답)</small>`
      : `${r.shownKo} <small style="color:var(--danger)">(오답)</small>`;
    tr.innerHTML = `
      <td>${i + 1}</td>
      <td><strong>${r.word.en}</strong></td>
      <td>${shownLabel}</td>
      <td><span class="badge ${r.correct ? 'badge-correct' : 'badge-wrong'}">${r.correct ? '✅ 맞음' : '❌ 틀림'}</span></td>
    `;
    tbody.appendChild(tr);
  });

  // 단어별 정답률 통계 누적
  const stats = loadStats();
  quizResults.forEach(r => {
    const key = r.word.en.toLowerCase();
    if (!stats[key]) stats[key] = { correct: 0, seen: 0 };
    stats[key].seen   += 1;
    stats[key].correct += r.correct ? 1 : 0;
  });
  saveStats(stats);

  const history = loadHistory();
  history.unshift({
    date: new Date().toLocaleString('ko-KR'),
    score,
    total,
    results: quizResults.map(r => ({
      en: r.word.en,
      ko: r.word.ko,
      shownKo: r.shownKo,
      wasCorrectMeaning: r.wasCorrectMeaning,
      correct: r.correct
    }))
  });
  saveHistory(history.slice(0, 50));

  showScreen('screen-result');
}

function confirmBack() {
  if (quizIdx === 0 || confirm('시험을 중단하고 메인으로 돌아가시겠습니까?')) {
    showScreen('screen-main');
  }
}

/* ════════════════════════════
   단어 관리
════════════════════════════ */
function toggleAddForm() {
  const form = document.getElementById('word-add-form');
  const btn  = document.getElementById('btn-toggle-add');
  const isOpen = form.style.display !== 'none';

  if (isOpen) {
    form.style.display = 'none';
    btn.textContent = '＋ 직접 추가';
    btn.classList.remove('open');
    document.getElementById('input-en').value = '';
    document.getElementById('input-ko').value = '';
  } else {
    // 추출 패널 열려있으면 닫기
    closeExtractPanel();
    form.style.display = 'flex';
    btn.textContent = '✕ 닫기';
    btn.classList.add('open');
    document.getElementById('input-en').focus();
  }
}

/* ── 정렬 상태 ── */
let currentSort = 'reg';

function setSort(type) {
  currentSort = type;
  document.getElementById('sort-btn-reg').classList.toggle('active', type === 'reg');
  document.getElementById('sort-btn-acc').classList.toggle('active', type === 'acc');
  renderWordList();
}

function getAccuracyBadge(en) {
  const stats = loadStats();
  const s = stats[en.toLowerCase()];
  if (!s || s.seen === 0) {
    return '<span class="acc-badge acc-none">기록없음</span>';
  }
  const pct = Math.round(s.correct / s.seen * 100);
  const cls = pct >= 80 ? 'acc-high' : pct >= 50 ? 'acc-mid' : 'acc-low';
  return `<span class="acc-badge ${cls}">정답률 ${pct}%</span>`;
}

function getAccuracyRate(en) {
  const stats = loadStats();
  const s = stats[en.toLowerCase()];
  if (!s || s.seen === 0) return null;
  return s.correct / s.seen;
}

function renderWordList() {
  const words = loadWords();
  const ul    = document.getElementById('word-list');
  ul.innerHTML = '';

  if (words.length === 0) {
    ul.innerHTML = '<li class="empty-msg">등록된 단어가 없습니다.<br>위에서 단어를 추가해보세요!</li>';
    return;
  }

  // 원래 인덱스를 보존한 채 정렬
  let indexed = words.map((w, i) => ({ w, i }));
  if (currentSort === 'acc') {
    indexed.sort((a, b) => {
      const ra = getAccuracyRate(a.w.en);
      const rb = getAccuracyRate(b.w.en);
      // 기록없음(null)은 맨 뒤
      if (ra === null && rb === null) return 0;
      if (ra === null) return 1;
      if (rb === null) return -1;
      // 정답률 낮은 순(0%가 제일 위)
      return ra - rb;
    });
  }

  indexed.forEach(({ w, i }) => {
    const dateBadge = w.registeredAt
      ? `<span class="date-badge">${w.registeredAt}</span>`
      : '';
    const li = document.createElement('li');
    li.className = 'word-item';
    li.dataset.idx = i;
    li.innerHTML = `
      <div class="word-text">
        <strong>${w.en}</strong>
        <div class="word-meta">
          <span class="word-ko-text">${w.ko}</span>
          ${dateBadge}
          ${getAccuracyBadge(w.en)}
        </div>
      </div>
      <div class="word-actions">
        <button class="edit-btn" onclick="editWord(${i})" title="편집">✏️</button>
        <button class="del-btn"  onclick="deleteWord(${i})" title="삭제">🗑</button>
      </div>
    `;
    ul.appendChild(li);
  });
}

function editWord(idx) {
  const words = loadWords();
  const w     = words[idx];
  const li    = document.querySelector(`.word-item[data-idx="${idx}"]`);
  if (!li) return;

  li.classList.add('editing');
  li.innerHTML = `
    <div class="word-edit-form">
      <input class="edit-input" id="edit-en-${idx}" value="${w.en}" placeholder="영단어" />
      <input class="edit-input" id="edit-ko-${idx}" value="${w.ko}" placeholder="뜻" />
    </div>
    <div class="word-actions">
      <button class="save-btn" onclick="saveEdit(${idx})" title="저장">💾</button>
      <button class="cancel-btn" onclick="renderWordList()" title="취소">✕</button>
    </div>
  `;
  document.getElementById(`edit-en-${idx}`).focus();
}

function saveEdit(idx) {
  const newEn = document.getElementById(`edit-en-${idx}`).value.trim();
  const newKo = document.getElementById(`edit-ko-${idx}`).value.trim();

  if (!newEn || !newKo) { showToast('영단어와 뜻을 모두 입력해주세요.'); return; }

  const words = loadWords();
  const dup   = words.some((w, i) => i !== idx && w.en.toLowerCase() === newEn.toLowerCase());
  if (dup) { showToast(`"${newEn}"은 이미 등록된 단어입니다.`); return; }

  // 통계 키가 변경된 경우 기존 키를 새 키로 이전
  const stats  = loadStats();
  const oldKey = words[idx].en.toLowerCase();
  const newKey = newEn.toLowerCase();
  if (oldKey !== newKey && stats[oldKey]) {
    stats[newKey] = stats[oldKey];
    delete stats[oldKey];
    saveStats(stats);
  }

  words[idx] = { en: newEn, ko: newKo };
  saveWords(words);
  renderWordList();
  showToast(`단어가 수정되었습니다.`);
}

function addWord() {
  const enEl = document.getElementById('input-en');
  const koEl = document.getElementById('input-ko');
  const en   = enEl.value.trim();
  const ko   = koEl.value.trim();

  if (!en || !ko) { showToast('영단어와 뜻을 모두 입력해주세요.'); return; }

  const words = loadWords();
  const dup   = words.some(w => w.en.toLowerCase() === en.toLowerCase());
  if (dup) { showToast(`"${en}"은 이미 등록된 단어입니다.`); return; }

  const registeredAt = new Date().toLocaleDateString('ko-KR', { year: 'numeric', month: '2-digit', day: '2-digit' }).replace(/\. /g, '.').replace('.', '.');
  words.unshift({ en, ko, registeredAt });
  saveWords(words);
  enEl.value = '';
  koEl.value = '';
  renderWordList();
  showToast(`"${en}" 단어가 추가되었습니다.`);

  // 추가 완료 후 폼 닫기
  closeAddForm();
}

function deleteWord(idx) {
  const words   = loadWords();
  const removed = words.splice(idx, 1)[0];
  saveWords(words);
  renderWordList();
  showToast(`"${removed.en}" 단어가 삭제되었습니다.`);
}

/* ════════════════════════════
   시험 기록
════════════════════════════ */
function renderHistory() {
  const history = loadHistory();
  const ul      = document.getElementById('history-list');
  ul.innerHTML  = '';

  if (history.length === 0) {
    ul.innerHTML = '<li class="empty-msg">아직 시험 기록이 없습니다.<br>시험을 먼저 진행해보세요!</li>';
    return;
  }

  history.forEach((h, i) => {
    const li  = document.createElement('li');
    li.className = 'history-item';

    const pct  = Math.round(h.score / h.total * 100);
    const rows = h.results.map((r, j) => {
      const shownLabel = (r.shownKo !== undefined)
        ? (r.wasCorrectMeaning
            ? `${r.shownKo} <small style="color:var(--success)">(정답)</small>`
            : `${r.shownKo} <small style="color:var(--danger)">(오답)</small>`)
        : r.ko;
      return `
        <tr>
          <td>${j + 1}</td>
          <td><strong>${r.en}</strong></td>
          <td>${shownLabel}</td>
          <td><span class="badge ${r.correct ? 'badge-correct' : 'badge-wrong'}">${r.correct ? '✅ 맞음' : '❌ 틀림'}</span></td>
        </tr>
      `;
    }).join('');

    li.innerHTML = `
      <div class="hi-top">
        <div>
          <div style="font-weight:700; font-size:.95rem;">시험 #${history.length - i}</div>
          <div class="hi-date">${h.date}</div>
        </div>
        <div class="hi-score">${h.score} / ${h.total} <span style="font-size:.75rem;color:var(--text-muted);font-weight:600;">(${pct}%)</span></div>
      </div>
      <div class="hi-detail">
        <div style="overflow-x:auto; margin-top:4px;">
          <table class="result-table">
            <thead><tr><th>#</th><th>단어</th><th>뜻</th><th>결과</th></tr></thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
      </div>
    `;
    li.addEventListener('click', () => li.classList.toggle('expanded'));
    ul.appendChild(li);
  });
}

/* ════════════════════════════
   이벤트 리스너 초기화
════════════════════════════ */
document.addEventListener('DOMContentLoaded', () => {
  renderMainStats();

  document.getElementById('input-ko').addEventListener('keydown', e => {
    if (e.key === 'Enter') addWord();
  });
  document.getElementById('input-en').addEventListener('keydown', e => {
    if (e.key === 'Enter') document.getElementById('input-ko').focus();
  });
});
