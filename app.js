'use strict';

/* =====================================================================
   Bolkar Hisaab — voice-first hisaab-kitab for kirana (small grocery)
   shop owners in India.

   Uses ONLY the browser's built-in Web Speech API:
     - SpeechRecognition (listening)
     - speechSynthesis  (speaking back)
   No backend, no API keys, no network calls. All data stays in the
   browser's localStorage on the shopkeeper's own device.
   ===================================================================== */

var STORAGE_KEY = 'bolkarHisaab.entries.v1';

/* ------------------------------------------------------------------ */
/* Data: load / save / seed                                           */
/* ------------------------------------------------------------------ */

var entries = loadEntries();
if (!entries) {
  entries = seedExamples();
  saveEntries();
}

function loadEntries() {
  try {
    var raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    var parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : null;
  } catch (e) {
    return null;
  }
}

function saveEntries() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
  } catch (e) {
    // Storage full or unavailable — the app still works for this session.
  }
}

function seedExamples() {
  // Example entries, shown only on the very first run. They are clearly
  // marked "उदाहरण" in the list and can be deleted one by one, or all
  // at once with the "उदाहरण हटाएँ" button. Times are set within today
  // (morning / midday / afternoon) so they appear in today's summary.
  var now = Date.now();
  var startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);
  function atHour(h) {
    var t = startOfDay.getTime() + h * 3600 * 1000;
    return t > now ? now : t;
  }
  return [
    { id: 'ex1', person: 'Ramesh', amount: 500, type: 'udhaar', time: atHour(9), example: true },
    { id: 'ex2', person: 'Anita', amount: 2000, type: 'sale', time: atHour(11), example: true },
    { id: 'ex3', person: 'Dukaan', amount: 300, type: 'expense', time: atHour(13), example: true }
  ];
}

function newId() {
  return 'e' + Date.now().toString(36) + Math.floor(Math.random() * 1000);
}

function todayKey(time) {
  var d = new Date(time);
  return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
}

function isToday(time) {
  return todayKey(time) === todayKey(Date.now());
}

function formatRupees(n) {
  return '₹' + n.toLocaleString('en-IN');
}

function formatDateTime(time) {
  var d = new Date(time);
  return d.toLocaleDateString('hi-IN', { day: 'numeric', month: 'short' }) +
    ' • ' + d.toLocaleTimeString('hi-IN', { hour: 'numeric', minute: '2-digit' });
}

/* ------------------------------------------------------------------ */
/* DOM references                                                     */
/* ------------------------------------------------------------------ */

var micBtn = document.getElementById('micBtn');
var micHint = document.getElementById('micHint');
var transcriptEl = document.getElementById('transcript');
var statusEl = document.getElementById('status');
var confirmCard = document.getElementById('confirmCard');
var confirmText = document.getElementById('confirmText');
var confirmQuestion = document.getElementById('confirmQuestion');
var saveBtn = document.getElementById('saveBtn');
var retryBtn = document.getElementById('retryBtn');
var fallbackSection = document.getElementById('fallbackForm');
var entryForm = document.getElementById('entryForm');
var fPerson = document.getElementById('fPerson');
var fAmount = document.getElementById('fAmount');
var fType = document.getElementById('fType');
var totalSalesEl = document.getElementById('totalSales');
var totalGivenEl = document.getElementById('totalGiven');
var totalCollectedEl = document.getElementById('totalCollected');
var totalPendingEl = document.getElementById('totalPending');
var speakSummaryBtn = document.getElementById('speakSummaryBtn');
var summarySpokenEl = document.getElementById('summarySpoken');
var udhaarListEl = document.getElementById('udhaarList');
var noUdhaarEl = document.getElementById('noUdhaar');
var searchInput = document.getElementById('searchInput');
var historyListEl = document.getElementById('historyList');
var noHistoryEl = document.getElementById('noHistory');
var clearExamplesBtn = document.getElementById('clearExamplesBtn');

/* ------------------------------------------------------------------ */
/* Speaking back (speechSynthesis, Hindi)                             */
/* ------------------------------------------------------------------ */

function speak(text) {
  if (!('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    var u = new SpeechSynthesisUtterance(text);
    u.lang = 'hi-IN';
    u.rate = 0.95;
    window.speechSynthesis.speak(u);
  } catch (e) {
    // Speaking is a bonus; the on-screen text always shows the same thing.
  }
}

/* ------------------------------------------------------------------ */
/* Speech recognition (Web Speech API, Hindi first)                   */
/* ------------------------------------------------------------------ */

var SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
var recognition = null;
var listening = false;
var triedEnglish = false;
var pendingEntry = null; // parsed entry waiting for the user's confirmation
var wantListening = false;   // the user wants the mic on (tap toggles it)
var recognitionBusy = false; // a start is already in progress (double-tap guard)
var listenStartedAt = 0;
var restartTimer = null;
var MAX_LISTEN_MS = 90 * 1000; // auto-restart only within 90 seconds

if (!SpeechRecognition) {
  // No speech recognition in this browser — show the typed form.
  micBtn.disabled = true;
  micHint.textContent = 'इस ब्राउज़र में बोलकर पहचान नहीं है — नीचे टाइप करके दर्ज करें।';
  fallbackSection.classList.remove('hidden');
}

micBtn.addEventListener('click', function () {
  if (listening || wantListening) {
    stopListening();
  } else {
    startListening();
  }
});

function startListening() {
  if (!SpeechRecognition) {
    fallbackSection.classList.remove('hidden');
    setStatus('बोलकर पहचान इस ब्राउज़र में नहीं है — टाइप करके दर्ज करें।');
    return;
  }
  if (recognitionBusy || listening) return; // double-start guard
  recognitionBusy = true;
  wantListening = true;
  listenStartedAt = Date.now();
  hideConfirm();
  setStatus('माइक खुल रहा है…');
  // Ask the browser for the mic first, then release the stream at once.
  // Holding the stream blocks SpeechRecognition from using the mic.
  if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
    navigator.mediaDevices.getUserMedia({ audio: true }).then(function (stream) {
      stream.getTracks().forEach(function (t) { t.stop(); });
      createRecognition();
    }).catch(function () {
      recognitionBusy = false;
      wantListening = false;
      updateMicUI();
      setStatus('माइक की अनुमति नहीं मिली। ब्राउज़र की सेटिंग में माइक चालू करें, या नीचे टाइप करके दर्ज करें।');
      fallbackSection.classList.remove('hidden');
    });
  } else {
    createRecognition();
  }
}

function createRecognition() {
  if (!wantListening) { recognitionBusy = false; return; }
  recognition = new SpeechRecognition();
  recognition.lang = triedEnglish ? 'en-IN' : 'hi-IN';
  recognition.interimResults = true;
  recognition.maxAlternatives = 3;
  recognition.continuous = true;

  recognition.onresult = function (event) {
    var interim = '';
    var finalText = '';
    var confidence = null;
    for (var i = event.resultIndex; i < event.results.length; i++) {
      var result = event.results[i];
      if (result.isFinal) {
        finalText += result[0].transcript;
        if (typeof result[0].confidence === 'number') confidence = result[0].confidence;
      } else {
        interim += result[0].transcript;
      }
    }
    if (interim) transcriptEl.textContent = 'सुन रहे हैं: ' + interim;
    if (finalText) {
      transcriptEl.textContent = 'आपने कहा: ' + finalText;
      // Stop the mic FIRST, so the spoken confirmation is not heard back
      // and parsed as a second entry.
      if (wantListening) stopListening();
      handleSpokenText(finalText, confidence);
    }
  };

  recognition.onerror = function (event) {
    if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
      wantListening = false;
      listening = false;
      recognitionBusy = false;
      updateMicUI();
      setStatus('माइक की अनुमति नहीं मिली। ब्राउज़र की सेटिंग में माइक चालू करें, या नीचे टाइप करके दर्ज करें।');
      fallbackSection.classList.remove('hidden');
    } else if (event.error === 'language-not-supported' && !triedEnglish) {
      // Hindi voice model missing on this device — try English once.
      // The session restarts through onend with the English model.
      triedEnglish = true;
      setStatus('हिंदी आवाज़ नहीं मिली, English में कोशिश कर रहे हैं…');
    } else if (event.error === 'language-not-supported') {
      wantListening = false;
      listening = false;
      recognitionBusy = false;
      updateMicUI();
      setStatus('इस डिवाइस पर आवाज़ पहचान नहीं चली — नीचे टाइप करके दर्ज करें।');
      fallbackSection.classList.remove('hidden');
    } else if (event.error === 'audio-capture') {
      wantListening = false;
      listening = false;
      recognitionBusy = false;
      updateMicUI();
      setStatus('माइक नहीं मिल रहा — दूसरा माइक देखें, या नीचे टाइप करके दर्ज करें।');
      fallbackSection.classList.remove('hidden');
    } else if (event.error === 'no-speech') {
      setStatus('कुछ सुनाई नहीं दिया — बोलते रहें।');
    } else {
      setStatus('बोलकर पहचान रुक गई — दोबारा बोलें।');
    }
  };

  recognition.onend = function () {
    recognitionBusy = false;
    listening = false;
    updateMicUI();
    if (!wantListening) return;
    if (Date.now() - listenStartedAt >= MAX_LISTEN_MS) {
      wantListening = false;
      setStatus('90 सेकंड हो गए — माइक बंद कर दिया। दोबारा बोलने के लिए माइक दबाएँ।');
      updateMicUI();
      return;
    }
    // Ended on its own (a pause or a service blip) — start again.
    restartTimer = setTimeout(function () {
      if (wantListening) createRecognition();
    }, 300);
  };

  try {
    recognition.start();
    listening = true;
    recognitionBusy = false;
    updateMicUI();
    setStatus('');
    transcriptEl.textContent = '';
  } catch (e) {
    recognitionBusy = false;
    listening = false;
    wantListening = false;
    updateMicUI();
    setStatus('माइक शुरू नहीं हुआ — दोबारा कोशिश करें या टाइप करके दर्ज करें।');
  }
}

function stopListening() {
  wantListening = false;
  if (restartTimer) { clearTimeout(restartTimer); restartTimer = null; }
  if (recognition) {
    try { recognition.stop(); } catch (e) { /* already stopped */ }
  }
  listening = false;
  updateMicUI();
  micHint.textContent = 'बोलने के लिए माइक दबाएँ';
}

function updateMicUI() {
  if (listening) {
    micBtn.classList.add('listening');
    micHint.textContent = 'सुन रहे हैं… रुकने के लिए फिर दबाएँ';
  } else {
    micBtn.classList.remove('listening');
    micHint.textContent = 'बोलने के लिए माइक दबाएँ';
  }
}

function setStatus(msg) {
  statusEl.textContent = msg;
}

/* ------------------------------------------------------------------ */
/* Parsing spoken Hindi/Roman Hindi into an entry                     */
/* ------------------------------------------------------------------ */

// Hindi number words — Roman and Devanagari spellings.
var NUMBER_WORDS = {
  'ek': 1, 'एक': 1, 'do': 2, 'दो': 2, 'teen': 3, 'तीन': 3,
  'chaar': 4, 'चार': 4, 'paanch': 5, 'पाँच': 5, 'panch': 5,
  'chhah': 6, 'छह': 6, 'chah': 6, 'saat': 7, 'सात': 7,
  'aath': 8, 'आठ': 8, 'nau': 9, 'नौ': 9, 'das': 10, 'दस': 10,
  'gyarah': 11, 'ग्यारह': 11, 'baarah': 12, 'बारह': 12,
  'terah': 13, 'तेरह': 13, 'chaudah': 14, 'चौदह': 14,
  'pandrah': 15, 'पंद्रह': 15, 'solah': 16, 'सोलह': 16,
  'satrah': 17, 'सत्रह': 17, 'atharah': 18, 'अठारह': 18,
  'unnees': 19, 'उन्नीस': 19, 'bees': 20, 'बीस': 20,
  'tees': 30, 'तीस': 30, 'chaalis': 40, 'चालीस': 40,
  'pachaas': 50, 'पचास': 50, 'saath': 60, 'साठ': 60,
  'sattar': 70, 'सत्तर': 70, 'assi': 80, 'अस्सी': 80,
  'nabbe': 90, 'नब्बे': 90,
  'sau': 100, 'सौ': 100,
  'hazaar': 1000, 'हज़ार': 1000, 'हजार': 1000, 'hazar': 1000,
  'lakh': 100000, 'लाख': 100000,
  'dedh': 1.5, 'डेढ़': 1.5, 'dhaai': 2.5, 'ढाई': 2.5
};

var DEVANAGARI_DIGITS = { '०': '0', '१': '1', '२': '2', '३': '3', '४': '4', '५': '5', '६': '6', '७': '7', '८': '8', '९': '9' };

var STOPWORDS = [
  'aaj', 'आज', 'ne', 'ने', 'ko', 'को', 'se', 'से', 'ka', 'का', 'ki', 'की',
  'ke', 'के', 'rupaye', 'रुपये', 'rupees', 'rupay', 'diya', 'दिया', 'diye', 'दिए',
  'hua', 'हुआ', 'hui', 'हुई', 'hue', 'हुए', 'bikri', 'बिक्री', 'sale',
  'udhaar', 'उधार', 'udhar', 'kharcha', 'खर्चा', 'kharch', 'खर्च', 'saman', 'सामान',
  'saaman', 'stock', 'kharida', 'खरीदा', 'becha', 'बेचा', 'bika', 'बिका',
  'vasool', 'वसूल', 'wapas', 'वापस', 'mila', 'मिला', 'mile', 'मिले',
  'kaha', 'कहा', 'darj', 'दर्ज', 'mein', 'में', 'aur', 'और'
];

function normalizeText(text) {
  var t = (text || '').toLowerCase();
  t = t.replace(/[०-९]/g, function (d) { return DEVANAGARI_DIGITS[d]; });
  t = t.replace(/,/g, ' ');
  t = t.replace(/₹/g, ' ');
  return t.replace(/\s+/g, ' ').trim();
}

// "paanch sau" -> 500, "do hazaar" -> 2000, "ek sau pachaas" -> 150,
// "dedh sau" -> 150, "500" -> 500, "2 000" -> 2000.
function parseAmount(text) {
  var digitMatch = text.match(/(\d[\d ]*)/);
  if (digitMatch) {
    var n = parseInt(digitMatch[1].replace(/\s+/g, ''), 10);
    if (!isNaN(n) && n > 0) return n;
  }
  var tokens = text.split(' ');
  var total = 0;
  var current = 0;
  var found = false;
  for (var i = 0; i < tokens.length; i++) {
    var v = NUMBER_WORDS[tokens[i]];
    if (v === undefined) continue;
    found = true;
    if (v >= 100) {
      current = (current === 0 ? 1 : current) * v;
      if (v >= 1000) {
        total += current;
        current = 0;
      }
    } else {
      current += v;
    }
  }
  if (!found) return null;
  total += current;
  var rounded = Math.round(total);
  return rounded > 0 ? rounded : null;
}

function cleanName(name) {
  var parts = name.split(' ').filter(function (p) {
    return p && STOPWORDS.indexOf(p) === -1 && NUMBER_WORDS[p] === undefined && !/^\d+$/.test(p);
  });
  if (!parts.length) return 'ग्राहक';
  var n = parts.slice(-2).join(' ');
  return n.charAt(0).toUpperCase() + n.slice(1);
}

function parsePerson(text) {
  // "Ramesh ko 500 ka udhaar diya" -> Ramesh. "रमेश को पाँच सौ…" -> रमेश.
  var m = text.match(/^(.+?)\s+(ko|को)\b/);
  if (m) return cleanName(m[1]);
  // "Ramesh se 500 vasool hue" -> Ramesh.
  var m2 = text.match(/^(.+?)\s+(se|से)\s/);
  if (m2) return cleanName(m2[1]);
  // Fallback: first meaningful word(s) that are not a number or keyword.
  var tokens = text.split(' ').filter(function (t) {
    return t && STOPWORDS.indexOf(t) === -1 && NUMBER_WORDS[t] === undefined && !/^\d+$/.test(t);
  });
  if (tokens.length) return cleanName(tokens.slice(0, 2).join(' '));
  return 'ग्राहक';
}

function parseType(text) {
  // Collected first: "wapas diye" / "vasool hue" must not become "udhaar".
  if (/(wapas|वापस|vasool|वसूल|lautaya|लौटाया|chukaya|चुकाया)/.test(text)) return 'collected';
  if (/(udhaar|उधार|udhar)/.test(text)) return 'udhaar';
  if (/(bikri|बिक्री|sale|becha|बेचा|bika|बिका)/.test(text)) return 'sale';
  if (/(kharcha|खर्चा|kharch|खर्च|expense)/.test(text)) return 'expense';
  if (/(saman|सामान|stock|kharida|खरीदा)/.test(text)) return 'stock';
  return 'udhaar'; // default — the confirmation screen shows it clearly.
}

var TYPE_LABELS = {
  udhaar: 'उधार दिया',
  collected: 'उधार वसूल',
  sale: 'बिक्री',
  expense: 'खर्चा',
  stock: 'सामान'
};

function parseSpokenText(rawText, confidence) {
  var text = normalizeText(rawText);
  var amount = parseAmount(text);
  var person = parsePerson(text);
  var type = parseType(text);
  return { person: person, amount: amount, type: type, confidence: confidence, raw: rawText };
}

/* ------------------------------------------------------------------ */
/* Confirmation flow: speak back, then save only on "Sahi hai"        */
/* ------------------------------------------------------------------ */

function confirmStatement(e) {
  var amt = formatRupees(e.amount);
  switch (e.type) {
    case 'udhaar': return e.person + ' ka ' + amt + ' ka udhaar darj ho gaya.';
    case 'collected': return e.person + ' se ' + amt + ' vasool ho gaya.';
    case 'sale': return 'Aaj ' + amt + ' ki bikri darj ho gayi.';
    case 'expense': return amt + ' ka kharcha darj ho gaya.';
    case 'stock': return amt + ' ka saaman darj ho gaya.';
    default: return amt + ' darj ho gaya.';
  }
}

function handleSpokenText(rawText, confidence) {
  var parsed = parseSpokenText(rawText, confidence);
  if (!parsed.amount) {
    setStatus('रकम समझ नहीं आई — जैसे “Ramesh ko 500 ka udhaar diya” बोलें।');
    speak('रकम समझ नहीं आई। कृपया दोबारा बोलें।');
    return;
  }
  pendingEntry = parsed;
  showConfirm(parsed);
}

function showConfirm(e) {
  var statement = confirmStatement(e);
  // Low confidence: ask explicitly whether the amount was heard right,
  // so the user can correct it by voice instead of saving a wrong amount.
  var lowConfidence = (typeof e.confidence === 'number' && e.confidence < 0.55);
  var question = lowConfidence
    ? 'Kya aapne ' + formatRupees(e.amount) + ' kaha?'
    : 'Sahi hai?';

  confirmText.textContent = e.person + ' • ' + formatRupees(e.amount) + ' • ' + TYPE_LABELS[e.type];
  confirmQuestion.textContent = statement + ' ' + question;
  confirmCard.classList.remove('hidden');
  confirmCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
  speak(statement + ' ' + question);
  setStatus('');
}

function hideConfirm() {
  confirmCard.classList.add('hidden');
  pendingEntry = null;
}

saveBtn.addEventListener('click', function () {
  if (!pendingEntry) return;
  saveParsedEntry(pendingEntry);
  hideConfirm();
  transcriptEl.textContent = '';
  speak('Darj ho gaya.');
  setStatus('दर्ज हो गया ✓');
});

retryBtn.addEventListener('click', function () {
  hideConfirm();
  transcriptEl.textContent = '';
  setStatus('ठीक है — दोबारा बोलें।');
  startListening();
});

function saveParsedEntry(e) {
  entries.push({
    id: newId(),
    person: e.person,
    amount: e.amount,
    type: e.type,
    time: Date.now(),
    example: false
  });
  saveEntries();
  renderAll();
}

/* ------------------------------------------------------------------ */
/* Typed fallback form                                                */
/* ------------------------------------------------------------------ */

entryForm.addEventListener('submit', function (ev) {
  ev.preventDefault();
  var amount = parseInt(fAmount.value, 10);
  if (!amount || amount <= 0) {
    setStatus('सही रकम डालें — जैसे 500।');
    return;
  }
  var person = (fPerson.value || '').trim() || 'ग्राहक';
  pendingEntry = { person: person, amount: amount, type: fType.value, confidence: 1, raw: '' };
  showConfirm(pendingEntry);
  entryForm.reset();
});

/* ------------------------------------------------------------------ */
/* Summary, udhaar list, history                                      */
/* ------------------------------------------------------------------ */

function todaysTotals() {
  var t = { sales: 0, given: 0, collected: 0 };
  entries.forEach(function (e) {
    if (!isToday(e.time)) return;
    if (e.type === 'sale') t.sales += e.amount;
    else if (e.type === 'udhaar') t.given += e.amount;
    else if (e.type === 'collected') t.collected += e.amount;
  });
  return t;
}

function totalPending() {
  var given = 0;
  var collected = 0;
  entries.forEach(function (e) {
    if (e.type === 'udhaar') given += e.amount;
    else if (e.type === 'collected') collected += e.amount;
  });
  return Math.max(0, given - collected);
}

function pendingByPerson() {
  var map = {};
  entries.forEach(function (e) {
    if (e.type === 'udhaar') map[e.person] = (map[e.person] || 0) + e.amount;
    else if (e.type === 'collected') map[e.person] = (map[e.person] || 0) - e.amount;
  });
  var list = [];
  Object.keys(map).forEach(function (person) {
    if (map[person] > 0) list.push({ person: person, amount: map[person] });
  });
  list.sort(function (a, b) { return b.amount - a.amount; });
  return list;
}

function renderSummary() {
  var t = todaysTotals();
  totalSalesEl.textContent = formatRupees(t.sales);
  totalGivenEl.textContent = formatRupees(t.given);
  totalCollectedEl.textContent = formatRupees(t.collected);
  totalPendingEl.textContent = formatRupees(totalPending());
}

function renderUdhaar() {
  var list = pendingByPerson();
  udhaarListEl.innerHTML = '';
  noUdhaarEl.classList.toggle('hidden', list.length > 0);
  list.forEach(function (item) {
    var li = document.createElement('li');
    var who = document.createElement('span');
    who.className = 'who';
    who.textContent = item.person + ' — ' + formatRupees(item.amount);
    var btn = document.createElement('button');
    btn.className = 'btn remind-btn';
    btn.type = 'button';
    btn.textContent = '🔔 याद दिलाओ';
    btn.addEventListener('click', function () {
      speak(item.person + ', aapka ' + formatRupees(item.amount) +
        ' ka udhaar baaki hai. Kripya jald de dein.');
      setStatus(item.person + ' को याद दिलाया गया।');
    });
    li.appendChild(who);
    li.appendChild(btn);
    udhaarListEl.appendChild(li);
  });
}

function renderHistory() {
  var query = (searchInput.value || '').trim().toLowerCase();
  var sorted = entries.slice().sort(function (a, b) { return b.time - a.time; });
  var filtered = query
    ? sorted.filter(function (e) { return e.person.toLowerCase().indexOf(query) !== -1; })
    : sorted;

  historyListEl.innerHTML = '';
  noHistoryEl.classList.toggle('hidden', filtered.length > 0);

  filtered.forEach(function (e) {
    var li = document.createElement('li');

    var top = document.createElement('div');
    top.className = 'entry-top';
    var name = document.createElement('span');
    name.textContent = e.person;
    var amt = document.createElement('span');
    amt.textContent = formatRupees(e.amount);
    top.appendChild(name);
    top.appendChild(amt);

    var meta = document.createElement('div');
    meta.className = 'entry-meta';
    meta.textContent = formatDateTime(e.time);

    var tagRow = document.createElement('div');
    var typeTag = document.createElement('span');
    typeTag.className = 'entry-type';
    typeTag.textContent = TYPE_LABELS[e.type] || e.type;
    tagRow.appendChild(typeTag);
    if (e.example) {
      var ex = document.createElement('span');
      ex.className = 'example-tag';
      ex.textContent = 'उदाहरण';
      tagRow.appendChild(ex);
    }

    var del = document.createElement('button');
    del.className = 'delete-btn';
    del.type = 'button';
    del.textContent = 'हटाएँ ✕';
    del.setAttribute('aria-label', 'यह हिसाब हटाएँ');
    del.addEventListener('click', function () {
      deleteEntry(e.id);
    });

    li.appendChild(top);
    li.appendChild(meta);
    li.appendChild(tagRow);
    li.appendChild(del);
    historyListEl.appendChild(li);
  });

  var hasExamples = entries.some(function (e) { return e.example; });
  clearExamplesBtn.classList.toggle('hidden', !hasExamples);
}

function deleteEntry(id) {
  entries = entries.filter(function (e) { return e.id !== id; });
  saveEntries();
  renderAll();
}

clearExamplesBtn.addEventListener('click', function () {
  entries = entries.filter(function (e) { return !e.example; });
  saveEntries();
  renderAll();
  setStatus('उदाहरण हटा दिए गए।');
});

searchInput.addEventListener('input', renderHistory);

function renderAll() {
  renderSummary();
  renderUdhaar();
  renderHistory();
}

/* ------------------------------------------------------------------ */
/* End-of-day summary: speak the full day's totals in Hindi           */
/* ------------------------------------------------------------------ */

speakSummaryBtn.addEventListener('click', function () {
  var t = todaysTotals();
  var pending = totalPending();
  var text = 'Aaj ka hisaab: kul bikri ' + t.sales + ' rupaye. ' +
    'Udhaar diya ' + t.given + ' rupaye. ' +
    'Udhaar vasool ' + t.collected + ' rupaye. ' +
    'Baki udhaar ' + pending + ' rupaye.';
  summarySpokenEl.textContent =
    'आज की कुल बिक्री: ' + formatRupees(t.sales) +
    ' • उधार दिया: ' + formatRupees(t.given) +
    ' • उधार वसूल: ' + formatRupees(t.collected) +
    ' • बाकी उधार: ' + formatRupees(pending);
  speak(text);
});

/* ------------------------------------------------------------------ */
/* Init                                                               */
/* ------------------------------------------------------------------ */

renderAll();
