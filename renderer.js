const { ipcRenderer } = require('electron');

// State
const MODES = { focus: '专注时间', shortBreak: '短暂休息', longBreak: '长时休息' };
let settings = loadSettings();
let currentMode = 'focus';
let timeLeft = settings.focus * 60;
let totalTime = settings.focus * 60;
let isRunning = false;
let interval = null;
let sessionFocusCount = 0;

// DOM refs
const app = document.getElementById('app');
const timeDisplay = document.getElementById('timeDisplay');
const modeLabel = document.getElementById('modeLabel');
const startBtn = document.getElementById('startBtn');
const resetBtn = document.getElementById('resetBtn');
const skipBtn = document.getElementById('skipBtn');
const ringProgress = document.getElementById('ringProgress');
const timerContainer = document.querySelector('.timer-container');
const todayCount = document.getElementById('todayCount');
const sessionCount = document.getElementById('sessionCount');
const taskInput = document.getElementById('taskInput');
const addTaskBtn = document.getElementById('addTaskBtn');
const taskList = document.getElementById('taskList');
const settingsBtn = document.getElementById('settingsBtn');
const settingsPanel = document.getElementById('settingsPanel');
const CIRCUMFERENCE = 2 * Math.PI * 88; // 552.9

ringProgress.style.strokeDasharray = CIRCUMFERENCE;

function loadSettings() {
  const saved = localStorage.getItem('pomodoroSettings');
  if (saved) return JSON.parse(saved);
  return { focus: 25, shortBreak: 5, longBreak: 15, longBreakInterval: 4 };
}

function saveSettings() {
  localStorage.setItem('pomodoroSettings', JSON.stringify(settings));
}

function formatTime(seconds) {
  const m = Math.floor(seconds / 60).toString().padStart(2, '0');
  const s = (seconds % 60).toString().padStart(2, '0');
  return `${m}:${s}`;
}

function updateRing() {
  const progress = timeLeft / totalTime;
  const offset = CIRCUMFERENCE * (1 - progress);
  ringProgress.style.strokeDashoffset = offset;
}

function updateDisplay() {
  timeDisplay.textContent = formatTime(timeLeft);
  modeLabel.textContent = MODES[currentMode];
  updateRing();
  ipcRenderer.send('update-tray', formatTime(timeLeft));
}

function setMode(mode) {
  currentMode = mode;
  const durations = { focus: settings.focus, shortBreak: settings.shortBreak, longBreak: settings.longBreak };
  totalTime = durations[mode] * 60;
  timeLeft = totalTime;
  isRunning = false;
  clearInterval(interval);
  startBtn.textContent = '开始';
  timerContainer.classList.remove('running');
  app.dataset.mode = mode;
  document.querySelectorAll('.mode-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.mode === mode);
  });
  updateDisplay();
}

function playBeep() {
  try {
    const ctx = new AudioContext();
    const frequencies = [523, 659, 784];
    frequencies.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.frequency.value = freq;
      osc.type = 'sine';
      gain.gain.setValueAtTime(0.3, ctx.currentTime + i * 0.15);
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + i * 0.15 + 0.3);
      osc.start(ctx.currentTime + i * 0.15);
      osc.stop(ctx.currentTime + i * 0.15 + 0.3);
    });
  } catch (e) {}
}

function sendNotification(title, body) {
  ipcRenderer.send('notify', { title, body });
}

function onTimerEnd() {
  playBeep();
  timerContainer.classList.remove('running');

  if (currentMode === 'focus') {
    sessionFocusCount++;
    recordTodayPomodoro();
    updateStats();

    const isLongBreak = sessionFocusCount % settings.longBreakInterval === 0;
    if (isLongBreak) {
      sendNotification('长休时间！', `已完成 ${sessionFocusCount} 个番茄，休息一下吧。`);
      setMode('longBreak');
    } else {
      sendNotification('短暂休息', '专注完成！稍微休息一下。');
      setMode('shortBreak');
    }
  } else {
    sendNotification('开始专注！', '休息结束，继续专注吧。');
    setMode('focus');
  }
}

function start() {
  isRunning = true;
  startBtn.textContent = '暂停';
  timerContainer.classList.add('running');
  interval = setInterval(() => {
    timeLeft--;
    updateDisplay();
    if (timeLeft <= 0) {
      clearInterval(interval);
      isRunning = false;
      onTimerEnd();
    }
  }, 1000);
}

function pause() {
  isRunning = false;
  startBtn.textContent = '继续';
  timerContainer.classList.remove('running');
  clearInterval(interval);
}

startBtn.addEventListener('click', () => {
  if (isRunning) pause(); else start();
});

resetBtn.addEventListener('click', () => {
  pause();
  setMode(currentMode);
});

skipBtn.addEventListener('click', () => {
  clearInterval(interval);
  isRunning = false;
  timerContainer.classList.remove('running');
  startBtn.textContent = '开始';
  if (currentMode === 'focus') {
    sessionFocusCount++;
    const isLong = sessionFocusCount % settings.longBreakInterval === 0;
    setMode(isLong ? 'longBreak' : 'shortBreak');
  } else {
    setMode('focus');
  }
});

document.querySelectorAll('.mode-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    clearInterval(interval);
    isRunning = false;
    timerContainer.classList.remove('running');
    setMode(btn.dataset.mode);
  });
});

// Task records
function getToday() {
  return new Date().toDateString();
}

function recordTodayPomodoro() {
  const today = getToday();
  const taskName = taskInput.value.trim() || '专注';
  const records = JSON.parse(localStorage.getItem('pomodoroRecords') || '[]');
  records.unshift({ date: today, task: taskName, time: new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }) });
  localStorage.setItem('pomodoroRecords', JSON.stringify(records.slice(0, 200)));
  renderTaskList();
}

function updateStats() {
  const today = getToday();
  const records = JSON.parse(localStorage.getItem('pomodoroRecords') || '[]');
  const todayTotal = records.filter(r => r.date === today).length;
  todayCount.textContent = todayTotal;
  sessionCount.textContent = sessionFocusCount;
}

function renderTaskList() {
  const today = getToday();
  const records = JSON.parse(localStorage.getItem('pomodoroRecords') || '[]');
  const todayRecords = records.filter(r => r.date === today);
  taskList.innerHTML = todayRecords.map((r, i) => `
    <div class="task-item">
      <span class="task-tomato">🍅</span>
      <span class="task-name">${escapeHtml(r.task)}</span>
      <span class="task-time">${r.time}</span>
      <button class="task-del" data-index="${i}" title="删除">×</button>
    </div>
  `).join('');

  taskList.querySelectorAll('.task-del').forEach(btn => {
    btn.addEventListener('click', () => {
      const idx = parseInt(btn.dataset.index);
      const records = JSON.parse(localStorage.getItem('pomodoroRecords') || '[]');
      const todayItems = records.filter(r => r.date === today);
      todayItems.splice(idx, 1);
      const others = records.filter(r => r.date !== today);
      localStorage.setItem('pomodoroRecords', JSON.stringify([...todayItems, ...others]));
      renderTaskList();
      updateStats();
    });
  });
}

function escapeHtml(str) {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

addTaskBtn.addEventListener('click', () => {
  const name = taskInput.value.trim();
  if (!name) return;
  recordTodayPomodoro();
  updateStats();
});

taskInput.addEventListener('keydown', e => {
  if (e.key === 'Enter') addTaskBtn.click();
});

// Settings
settingsBtn.addEventListener('click', () => {
  document.getElementById('focusDuration').value = settings.focus;
  document.getElementById('shortBreakDuration').value = settings.shortBreak;
  document.getElementById('longBreakDuration').value = settings.longBreak;
  document.getElementById('longBreakInterval').value = settings.longBreakInterval;
  settingsPanel.classList.add('open');
});

document.getElementById('saveSettings').addEventListener('click', () => {
  settings.focus = parseInt(document.getElementById('focusDuration').value) || 25;
  settings.shortBreak = parseInt(document.getElementById('shortBreakDuration').value) || 5;
  settings.longBreak = parseInt(document.getElementById('longBreakDuration').value) || 15;
  settings.longBreakInterval = parseInt(document.getElementById('longBreakInterval').value) || 4;
  saveSettings();
  settingsPanel.classList.remove('open');
  setMode(currentMode);
});

document.getElementById('cancelSettings').addEventListener('click', () => {
  settingsPanel.classList.remove('open');
});

// Init
setMode('focus');
renderTaskList();
updateStats();
