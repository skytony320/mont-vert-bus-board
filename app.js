/* Mont Vert (嵐山) E-ink Bus Board - Main Logic (Strict ES5 for Legacy iPad Safari) */
(function () {
  'use strict';

  var CFG = window.MV_CONFIG;
  var WEEKDAY_NAMES = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
  var WEEKDAY_NAMES_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var MONTH_NAMES_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var THEME_STORAGE_KEY = 'mv_theme_mode';
  var LANG_STORAGE_KEY = 'mv_lang';
  var URGENT_WARN_CODES = {
    'WRAIN': true,
    'WTCSGNL': true,
    'WTS': true,
    'WL': true,
    'WFNTSA': true,
    'WTMW': true
  };
  var PIXEL_SHIFT_OFFSETS = [
    [0, 0], [1, 0], [1, 1], [0, 1],
    [-1, 1], [-1, 0], [-1, -1], [0, -1]
  ];

  var dom = {};
  var state = {
    lang: 'zh', /* default: Traditional Chinese ('zh' | 'en') */
    themePref: 'auto', /* 'auto' | 'light' | 'dark' */
    pageLoadedAt: new Date().getTime(),
    reloadedForDate: '',
    lastWeatherIconCode: null,
    lastWarnSig: '',
    lastUpdatedTs: '',
    pixelShiftIdx: 0,
    isOffline: (typeof navigator !== 'undefined' && navigator.onLine === false),
    isRefreshing: false,
    gmbCache: {
      '20P': null,
      '20M': null
    },
    mtrCache: null,
    weekdaySchedule: [],
    holidaySchedule: [],
    timers: {
      clock: null,
      transit: null,
      weather: null,
      pixelShift: null
    }
  };

  function t(key) {
    var dict = CFG.I18N && CFG.I18N[state.lang] ? CFG.I18N[state.lang] : CFG.I18N.zh;
    return dict && dict[key] !== undefined ? dict[key] : key;
  }

  /* -------------------- Utilities -------------------- */
  function pad2(n) {
    return n < 10 ? '0' + n : '' + n;
  }

  function byId(id) {
    return document.getElementById(id);
  }

  function setText(el, text) {
    if (el && el.textContent !== text) {
      el.textContent = text;
    }
  }

  function getHktNow() {
    var offsetMs = CFG.TIMEZONE_OFFSET_HOURS * 3600000;
    var d = new Date(new Date().getTime() + offsetMs);
    var year = d.getUTCFullYear();
    var month = d.getUTCMonth() + 1;
    var day = d.getUTCDate();
    var weekday = d.getUTCDay();
    var hour = d.getUTCHours();
    var minute = d.getUTCMinutes();
    var second = d.getUTCSeconds();
    return {
      year: year,
      month: month,
      day: day,
      weekday: weekday,
      hour: hour,
      minute: minute,
      second: second,
      dateKey: year + '-' + pad2(month) + '-' + pad2(day),
      yyyymmdd: '' + year + pad2(month) + pad2(day),
      totalMinutes: hour * 60 + minute,
      totalSeconds: hour * 3600 + minute * 60 + second
    };
  }

  function httpGetJSON(url, timeoutMs, onSuccess, onError) {
    var xhr = new XMLHttpRequest();
    var finished = false;
    var sep = url.indexOf('?') === -1 ? '?' : '&';
    var cacheBustedUrl = url + sep + '_t=' + new Date().getTime();

    function doneError(msg) {
      if (finished) {
        return;
      }
      finished = true;
      if (onError) {
        onError(msg);
      }
    }

    try {
      xhr.open('GET', cacheBustedUrl, true);
      xhr.timeout = timeoutMs || 10000;
      xhr.onreadystatechange = function () {
        if (xhr.readyState !== 4 || finished) {
          return;
        }
        if (xhr.status >= 200 && xhr.status < 300) {
          var parsed;
          try {
            parsed = JSON.parse(xhr.responseText);
          } catch (e) {
            doneError('JSON parse error');
            return;
          }
          finished = true;
          if (onSuccess) {
            onSuccess(parsed);
          }
        } else {
          doneError('HTTP ' + xhr.status);
        }
      };
      xhr.ontimeout = function () {
        doneError('timeout');
      };
      xhr.onerror = function () {
        doneError('network error');
      };
      xhr.send(null);
    } catch (err) {
      doneError('xhr exception');
    }
  }

  function parseScheduleList(list) {
    var out = [];
    var i, raw, hasHash, hasCaret, timeStr, parts, h, m;
    for (i = 0; i < list.length; i++) {
      raw = list[i];
      hasHash = raw.indexOf('#') !== -1;
      hasCaret = raw.indexOf('^') !== -1;
      timeStr = raw.replace(/[#\^]/g, '');
      parts = timeStr.split(':');
      h = parseInt(parts[0], 10);
      m = parseInt(parts[1], 10);
      out.push({
        raw: raw,
        timeStr: timeStr,
        depSeconds: h * 3600 + m * 60,
        hasHash: hasHash,
        hasCaret: hasCaret
      });
    }
    return out;
  }

  function extractHHMM(isoStr) {
    if (!isoStr || typeof isoStr !== 'string') {
      return '';
    }
    var m = isoStr.match(/T(\d{2}:\d{2})/);
    if (m && m[1]) {
      return m[1];
    }
    var m2 = isoStr.match(/(\d{2}:\d{2}):\d{2}/);
    return m2 && m2[1] ? m2[1] : '';
  }

  function formatDurationShort(mins) {
    if (mins > 99) {
      var h = Math.floor(mins / 60);
      var r = mins % 60;
      if (state.lang === 'en') {
        return h + 'h ' + r + 'm';
      }
      return h + '小時' + r + '分';
    }
    return state.lang === 'en' ? mins + 'm' : mins + '分鐘';
  }

  function markUpdatedNow() {
    if (state.isOffline) {
      return;
    }
    var now = getHktNow();
    state.lastUpdatedTs = pad2(now.hour) + ':' + pad2(now.minute) + ':' + pad2(now.second);
    setText(dom.lastUpdated, t('updatedPrefix') + state.lastUpdatedTs + t('updatedSuffix'));
  }

  function refreshStatusBarText() {
    if (state.isOffline) {
      setText(dom.lastUpdated, t('offlineText'));
    } else if (state.lastUpdatedTs) {
      setText(dom.lastUpdated, t('updatedPrefix') + state.lastUpdatedTs + t('updatedSuffix'));
    } else {
      setText(dom.lastUpdated, t('updatedPrefix') + '--:--:--' + t('updatedSuffix'));
    }
  }

  function applyOfflineState(offline) {
    state.isOffline = Boolean(offline);
    if (dom.statusBar) {
      dom.statusBar.className = state.isOffline ? 'status-bar is-offline' : 'status-bar';
    }
    if (state.isOffline) {
      setText(dom.lastUpdated, t('offlineText'));
    }
  }

  function handleOffline() {
    applyOfflineState(true);
  }

  function handleOnline() {
    applyOfflineState(false);
    setText(dom.lastUpdated, t('backOnlineText'));
    refreshTransit(true);
  }

  function isLandscapeBoard() {
    var w = window.innerWidth || document.documentElement.clientWidth || 0;
    var h = window.innerHeight || document.documentElement.clientHeight || 0;
    return w >= 768 && w > h;
  }

  function syncViewportHeight() {
    if (!dom.board) {
      return;
    }
    var h = window.innerHeight || document.documentElement.clientHeight || 0;
    if (isLandscapeBoard()) {
      dom.board.style.height = (h >= 620 ? h : 620) + 'px';
    } else {
      dom.board.style.height = '';
      dom.board.style.webkitTransform = '';
      dom.board.style.transform = '';
    }
  }

  function applyPixelShift() {
    if (!dom.board) {
      return;
    }
    if (!isLandscapeBoard()) {
      dom.board.style.webkitTransform = '';
      dom.board.style.transform = '';
      return;
    }
    state.pixelShiftIdx = (state.pixelShiftIdx + 1) % PIXEL_SHIFT_OFFSETS.length;
    var pair = PIXEL_SHIFT_OFFSETS[state.pixelShiftIdx];
    var tx = 'translate3d(' + pair[0] + 'px, ' + pair[1] + 'px, 0)';
    dom.board.style.webkitTransform = tx;
    dom.board.style.transform = tx;
  }

  /* -------------------- Theme Controller -------------------- */
  function readStoredTheme() {
    try {
      var val = window.localStorage.getItem(THEME_STORAGE_KEY);
      if (val === 'light' || val === 'dark' || val === 'auto') {
        return val;
      }
    } catch (e) {
      /* Ignore storage restrictions */
    }
    return 'auto';
  }

  function saveTheme(val) {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, val);
    } catch (e) {
      /* Ignore storage restrictions */
    }
  }

  function isDarkActive() {
    return document.body.className.indexOf('theme-dark') !== -1;
  }

  function updateThemeButtonLabels() {
    if (isDarkActive()) {
      setText(dom.themeLabelFull, t('themeDarkFull'));
      setText(dom.themeLabelShort, t('themeDarkShort'));
    } else {
      setText(dom.themeLabelFull, t('themeLightFull'));
      setText(dom.themeLabelShort, t('themeLightShort'));
    }
  }

  function setDarkActive(dark) {
    document.body.className = dark ? 'theme-dark' : '';
    updateThemeButtonLabels();
  }

  /* -------------------- Language Controller (default: zh) -------------------- */
  function getQueryLang() {
    var search = window.location && window.location.search ? window.location.search : '';
    var m = search.match(/[?&]lang=(en|zh)(?:&|$)/i);
    return m && m[1] ? m[1].toLowerCase() : '';
  }

  function readStoredLang() {
    try {
      var val = window.localStorage.getItem(LANG_STORAGE_KEY);
      if (val === 'en' || val === 'zh') {
        return val;
      }
    } catch (e) {
      /* Ignore storage restrictions */
    }
    return '';
  }

  function saveLang(val) {
    try {
      window.localStorage.setItem(LANG_STORAGE_KEY, val);
    } catch (e) {
      /* Ignore storage restrictions */
    }
  }

  function applyStaticLabels() {
    document.documentElement.lang = state.lang === 'en' ? 'en' : 'zh-HK';
    document.title = t('pageTitle');
    setText(dom.siteTitle, t('siteTitle'));
    setText(dom.siteSubtitle, t('siteSubtitle'));
    setText(dom.langToggle, t('langToggle'));
    updateThemeButtonLabels();

    setText(dom.nr533Title, t('nr533Title'));
    setText(dom.nr533TitleEn, t('nr533TitleEn'));
    setText(dom.nr533Badge, t('nr533Badge'));
    setText(dom.nr533Source, t('nr533Source'));

    setText(dom.gmb20pTitle, t('gmb20pTitle'));
    setText(dom.gmb20pTitleEn, t('gmb20pTitleEn'));
    setText(dom.gmb20pBadge, t('liveApiBadge'));
    setText(dom.gmb20pLabel, t('nextLabel'));

    setText(dom.gmb20mTitle, t('gmb20mTitle'));
    setText(dom.gmb20mTitleEn, t('gmb20mTitleEn'));
    setText(dom.gmb20mBadge, t('liveApiBadge'));
    setText(dom.gmb20mLabel, t('nextLabel'));

    setText(dom.weatherTitle, t('weatherTitle'));
    setText(dom.mtrTitle, t('mtrTitle'));
  }

  function initLang() {
    state.lang = getQueryLang() || readStoredLang() || 'zh';
    applyStaticLabels();
  }

  function toggleLang() {
    state.lang = state.lang === 'en' ? 'zh' : 'en';
    saveLang(state.lang);
    applyStaticLabels();
    updateClockAndShuttle();

    if (state.gmbCache['20P'] !== null) {
      renderGmbEtas(dom.gmb20pNext, dom.gmb20pTime, dom.gmb20pRemark, dom.gmb20pSub, state.gmbCache['20P']);
    }
    if (state.gmbCache['20M'] !== null) {
      renderGmbEtas(dom.gmb20mNext, dom.gmb20mTime, dom.gmb20mRemark, dom.gmb20mSub, state.gmbCache['20M']);
    }
    if (state.mtrCache !== null) {
      renderMtrData(state.mtrCache);
    }
    refreshStatusBarText();

    /* Refresh HKO weather/warnings immediately in the newly selected language */
    state.lastWarnSig = '';
    if (!state.isOffline) {
      fetchWeather(function (ok) {
        if (ok) {
          markUpdatedNow();
        }
      });
    }
  }

  function applyAutoThemeIfNeeded(now) {
    if (state.themePref !== 'auto') {
      return;
    }
    var mins = now.totalMinutes;
    var shouldDark = mins >= CFG.AUTO_NIGHT_START || mins < CFG.AUTO_NIGHT_END;
    if (shouldDark !== isDarkActive()) {
      setDarkActive(shouldDark);
    }
  }

  function initTheme() {
    state.themePref = readStoredTheme();
    if (state.themePref === 'dark') {
      setDarkActive(true);
    } else if (state.themePref === 'light') {
      setDarkActive(false);
    } else {
      applyAutoThemeIfNeeded(getHktNow());
    }
  }

  function toggleTheme() {
    var nextDark = !isDarkActive();
    state.themePref = nextDark ? 'dark' : 'light';
    saveTheme(state.themePref);
    setDarkActive(nextDark);
  }

  /* -------------------- Clock & NR533 Offline Countdown -------------------- */
  function updateClockAndShuttle() {
    var now = getHktNow();
    var holidayZh = CFG.HK_HOLIDAYS[now.dateKey] || '';
    var holidayEn = (CFG.HK_HOLIDAYS_EN && CFG.HK_HOLIDAYS_EN[now.dateKey]) ? CFG.HK_HOLIDAYS_EN[now.dateKey] : holidayZh;
    var holidayName = state.lang === 'en' ? holidayEn : holidayZh;
    var isWeekend = now.weekday === 0 || now.weekday === 6;
    var isHolidayOrWeekend = Boolean(holidayZh) || isWeekend;

    /* Daily 04:00 HKT reload safeguard against long-running iPad memory leaks */
    if (
      now.hour === CFG.AUTO_RELOAD_HOUR &&
      now.minute === CFG.AUTO_RELOAD_MINUTE &&
      now.second === 0 &&
      state.reloadedForDate !== now.dateKey &&
      new Date().getTime() - state.pageLoadedAt > 60000
    ) {
      state.reloadedForDate = now.dateKey;
      window.location.reload();
      return;
    }

    applyAutoThemeIfNeeded(now);

    /* Clock Card */
    if (state.lang === 'en') {
      setText(dom.clockDate, MONTH_NAMES_EN[now.month - 1] + ' ' + now.day + ' · ' + WEEKDAY_NAMES_EN[now.weekday]);
    } else {
      setText(dom.clockDate, pad2(now.month) + ' / ' + pad2(now.day) + ' ' + WEEKDAY_NAMES[now.weekday]);
    }
    setText(dom.clockTime, pad2(now.hour) + ':' + pad2(now.minute) + ':' + pad2(now.second));
    if (holidayName) {
      setText(dom.clockService, holidayName + t('holidaySuffix'));
    } else if (isWeekend) {
      setText(dom.clockService, t('weekendService'));
    } else {
      setText(dom.clockService, t('weekdayService'));
    }

    /* NR533 Schedule Selection */
    var schedule = isHolidayOrWeekend ? state.holidaySchedule : state.weekdaySchedule;
    setText(
      dom.nr533ScheduleType,
      isHolidayOrWeekend ? t('scheduleHoliday') : t('scheduleWeekday')
    );

    var nextIdx = -1;
    var i;
    for (i = 0; i < schedule.length; i++) {
      if (schedule[i].depSeconds > now.totalSeconds) {
        nextIdx = i;
        break;
      }
    }

    if (nextIdx === -1) {
      dom.nr533Prefix.className = 'nr533-side-text is-hidden';
      dom.nr533Unit.className = 'nr533-side-text is-hidden';
      dom.nr533Countdown.className = 'nr533-countdown is-text-status is-ended';
      setText(dom.nr533Countdown, t('ended'));
      setText(dom.nr533Detail, t('tomorrowFirst') + CFG.NR533.FIRST_DEPARTURE_LABEL);
      setText(dom.nr533NextList, t('tomorrowFirstFooter') + CFG.NR533.FIRST_DEPARTURE_LABEL + t('tomorrowFirstSuffix'));
      return;
    }

    var nextBus = schedule[nextIdx];
    var diffSec = nextBus.depSeconds - now.totalSeconds;
    var detailParts = [];

    if (!isHolidayOrWeekend && nextBus.timeStr === '16:30' && diffSec > 99 * 60) {
      detailParts.push(t('afternoonFirst') + '16:30');
    } else {
      detailParts.push(t('estDep') + nextBus.timeStr);
    }

    if (diffSec < 60) {
      dom.nr533Prefix.className = 'nr533-side-text';
      dom.nr533Unit.className = 'nr533-side-text is-hidden';
      dom.nr533Countdown.className = 'nr533-countdown is-text-status is-departing';
      setText(dom.nr533Prefix, t('nextLabel'));
      setText(dom.nr533Countdown, t('departing'));
      detailParts.push(t('lessThanMin'));
    } else {
      var mins = Math.ceil(diffSec / 60);
      if (mins > 99) {
        var hrs = Math.floor(mins / 60);
        var rem = mins % 60;
        dom.nr533Prefix.className = 'nr533-side-text';
        dom.nr533Unit.className = 'nr533-side-text is-hidden';
        dom.nr533Countdown.className = 'nr533-countdown is-text-status is-long';
        setText(dom.nr533Prefix, t('nextLabel'));
        if (state.lang === 'en') {
          setText(dom.nr533Countdown, hrs + ' hr ' + rem + ' min');
        } else {
          setText(dom.nr533Countdown, hrs + ' 小時 ' + rem + ' 分');
        }
      } else {
        dom.nr533Prefix.className = 'nr533-side-text';
        dom.nr533Unit.className = 'nr533-side-text';
        dom.nr533Countdown.className = mins <= 5 ? 'nr533-countdown is-urgent' : 'nr533-countdown';
        setText(dom.nr533Prefix, t('nextLabel'));
        setText(dom.nr533Countdown, '' + mins);
        setText(dom.nr533Unit, t('minUnit'));
      }
    }

    if (nextBus.hasHash) {
      detailParts.push(t('viaKwongFuk'));
    }
    if (nextBus.hasCaret) {
      detailParts.push(t('specialTrip'));
    }
    setText(dom.nr533Detail, detailParts.join(' · '));

    /* Next 3 subsequent departures */
    var subArr = [];
    var j, subBus, subMins;
    for (j = nextIdx + 1; j < schedule.length && subArr.length < 3; j++) {
      subBus = schedule[j];
      subMins = Math.ceil((subBus.depSeconds - now.totalSeconds) / 60);
      subArr.push(subBus.timeStr + ' (' + formatDurationShort(subMins) + ')');
    }
    if (subArr.length > 0) {
      setText(dom.nr533NextList, t('laterPrefix') + subArr.join(' | '));
    } else {
      setText(dom.nr533NextList, t('lastBusToday'));
    }
  }

  /* -------------------- GMB 20P & 20M Real-Time ETA -------------------- */
  function hideRemark(remarkEl) {
    if (!remarkEl) {
      return;
    }
    remarkEl.className = 'gmb-remark is-hidden';
    setText(remarkEl, '');
  }

  function renderRemark(remarkEl, etaItem) {
    if (!remarkEl || !etaItem) {
      hideRemark(remarkEl);
      return;
    }
    var remarkTc = etaItem.remarkTc || '';
    var remarkEn = etaItem.remarkEn || '';
    var display = state.lang === 'en' ? (remarkEn || remarkTc) : (remarkTc || remarkEn);
    if (!display) {
      hideRemark(remarkEl);
      return;
    }
    if (remarkTc.indexOf('受阻') !== -1 || remarkTc.indexOf('延誤') !== -1 || remarkEn.toLowerCase().indexOf('delay') !== -1) {
      remarkEl.className = 'gmb-remark is-warn';
      setText(remarkEl, t('gmbDelayed'));
    } else if (remarkTc.indexOf('未開出') !== -1 || remarkEn.toLowerCase().indexOf('scheduled') !== -1) {
      remarkEl.className = 'gmb-remark is-muted';
      setText(remarkEl, t('gmbScheduled'));
    } else {
      remarkEl.className = 'gmb-remark is-muted';
      setText(remarkEl, display.length > 10 ? display.slice(0, 10) : display);
    }
  }

  function renderGmbError(nextEl, timeEl, remarkEl, subEl, hasCache) {
    if (hasCache) {
      return;
    }
    nextEl.className = 'gmb-next-val is-compact';
    setText(nextEl, t('gmbUpdateFail'));
    setText(timeEl, '');
    hideRemark(remarkEl);
    setText(subEl, t('gmbRetry'));
  }

  function renderGmbEtas(nextEl, timeEl, remarkEl, subEl, etas) {
    if (!etas || etas.length === 0) {
      nextEl.className = 'gmb-next-val is-compact';
      setText(nextEl, t('gmbNoService'));
      setText(timeEl, '');
      hideRemark(remarkEl);
      setText(subEl, t('gmbEndedOrNotStarted'));
      return;
    }

    var first = etas[0];
    var firstDiff = typeof first.diff === 'number' ? first.diff : 0;
    if (firstDiff <= 0) {
      nextEl.className = 'gmb-next-val is-compact';
      setText(nextEl, t('gmbArriving'));
    } else {
      nextEl.className = 'gmb-next-val';
      setText(nextEl, firstDiff + ' ' + t('minUnit'));
    }
    setText(timeEl, first.hhmm ? '(' + first.hhmm + ')' : '');
    renderRemark(remarkEl, first);

    var subParts = [];
    var i, item, dText, subStr;
    for (i = 1; i < etas.length && subParts.length < 2; i++) {
      item = etas[i];
      dText = item.diff <= 0 ? t('gmbArrivingShort') : item.diff + ' ' + t('minUnit');
      subStr = dText + (item.hhmm ? ' (' + item.hhmm + ')' : '');
      if (
        (item.remarkTc && (item.remarkTc.indexOf('受阻') !== -1 || item.remarkTc.indexOf('延誤') !== -1)) ||
        (item.remarkEn && item.remarkEn.toLowerCase().indexOf('delay') !== -1)
      ) {
        subStr += ' [' + t('gmbDelayed') + ']';
      }
      subParts.push(subStr);
    }

    if (subParts.length > 0) {
      setText(subEl, t('gmbLaterPrefix') + subParts.join(' | '));
    } else {
      setText(subEl, t('gmbNoMore'));
    }
  }

  function fetchGmbRoute(routeKey, endpoints, nextEl, timeEl, remarkEl, subEl, onDone) {
    var pending = endpoints.length;
    var okCount = 0;
    var combined = [];
    var i;

    function finishOne() {
      pending--;
      if (pending > 0) {
        return;
      }
      if (okCount === 0) {
        renderGmbError(nextEl, timeEl, remarkEl, subEl, Boolean(state.gmbCache[routeKey]));
        if (onDone) {
          onDone(false);
        }
        return;
      }

      combined.sort(function (a, b) {
        if (a.diff !== b.diff) {
          return a.diff - b.diff;
        }
        if (a.ts < b.ts) {
          return -1;
        }
        if (a.ts > b.ts) {
          return 1;
        }
        return 0;
      });

      var deduped = [];
      var seen = {};
      var k, key;
      for (k = 0; k < combined.length; k++) {
        key = combined[k].ts || (combined[k].diff + '_' + combined[k].hhmm);
        if (!seen[key]) {
          seen[key] = true;
          deduped.push(combined[k]);
        }
      }

      state.gmbCache[routeKey] = deduped;
      renderGmbEtas(nextEl, timeEl, remarkEl, subEl, deduped);
      if (onDone) {
        onDone(true);
      }
    }

    for (i = 0; i < endpoints.length; i++) {
      (function (ep) {
        httpGetJSON(
          ep.url,
          CFG.API_TIMEOUT_MS,
          function (res) {
            okCount++;
            if (res && res.data && res.data.enabled !== false && res.data.eta && res.data.eta.length) {
              var idx, item, hhmm, diffVal;
              for (idx = 0; idx < res.data.eta.length; idx++) {
                item = res.data.eta[idx];
                if (typeof item.diff === 'number') {
                  diffVal = item.diff;
                } else {
                  continue;
                }
                hhmm = extractHHMM(item.timestamp);
                combined.push({
                  diff: diffVal,
                  hhmm: hhmm,
                  ts: item.timestamp || '',
                  remarkTc: item.remarks_tc || '',
                  remarkEn: item.remarks_en || ''
                });
              }
            }
            finishOne();
          },
          function () {
            finishOne();
          }
        );
      })(endpoints[i]);
    }
  }

  /* -------------------- HKO Monochrome Weather SVGs & API -------------------- */
  function getWeatherSvg(code) {
    var c = parseInt(code, 10);

    /* Rain / Thunderstorm */
    if (c === 65) {
      return '<svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">' +
        '<path d="M18 36h29a10 10 0 0 0 1-20 14 14 0 0 0-27-3 9 9 0 0 0-3 23z"/>' +
        '<polyline points="34,36 27,48 35,48 29,59"/>' +
        '<line x1="20" y1="43" x2="17" y2="51"/>' +
        '<line x1="44" y1="43" x2="41" y2="51"/>' +
        '</svg>';
    }
    if (c === 62 || c === 63 || c === 64) {
      return '<svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">' +
        '<path d="M17 36h30a10 10 0 0 0 1-20 14 14 0 0 0-27-3 9 9 0 0 0-4 23z"/>' +
        '<line x1="22" y1="44" x2="18" y2="54"/>' +
        '<line x1="33" y1="44" x2="29" y2="54"/>' +
        '<line x1="44" y1="44" x2="40" y2="54"/>' +
        '</svg>';
    }
    if (c === 53 || c === 54) {
      return '<svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">' +
        '<circle cx="23" cy="21" r="7"/>' +
        '<line x1="23" y1="7" x2="23" y2="10"/>' +
        '<line x1="12" y1="12" x2="15" y2="15"/>' +
        '<line x1="9" y1="22" x2="12" y2="22"/>' +
        '<path d="M22 39h25a9 9 0 0 0 1-18 12 12 0 0 0-23-2 8 8 0 0 0-3 20z"/>' +
        '<line x1="27" y1="46" x2="24" y2="54"/>' +
        '<line x1="39" y1="46" x2="36" y2="54"/>' +
        '</svg>';
    }

    /* Sunny / Fine day */
    if (c === 50 || c === 90 || c === 91) {
      return '<svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round">' +
        '<circle cx="32" cy="32" r="12"/>' +
        '<line x1="32" y1="8" x2="32" y2="14"/>' +
        '<line x1="32" y1="50" x2="32" y2="56"/>' +
        '<line x1="8" y1="32" x2="14" y2="32"/>' +
        '<line x1="50" y1="32" x2="56" y2="32"/>' +
        '<line x1="15" y1="15" x2="19.5" y2="19.5"/>' +
        '<line x1="44.5" y1="44.5" x2="49" y2="49"/>' +
        '<line x1="49" y1="15" x2="44.5" y2="19.5"/>' +
        '<line x1="19.5" y1="44.5" x2="15" y2="49"/>' +
        '</svg>';
    }

    /* Sunny periods / partly cloudy */
    if (c === 51 || c === 52) {
      return '<svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">' +
        '<circle cx="24" cy="23" r="8"/>' +
        '<line x1="24" y1="9" x2="24" y2="11.5"/>' +
        '<line x1="13" y1="13" x2="15.5" y2="15.5"/>' +
        '<line x1="9" y1="24" x2="12" y2="24"/>' +
        '<line x1="35" y1="13" x2="32.5" y2="15.5"/>' +
        '<path d="M21 46h26a9 9 0 0 0 1-18 13 13 0 0 0-24-3 9 9 0 0 0-3 21z"/>' +
        '</svg>';
    }

    /* Fine night */
    if (c >= 70 && c <= 75) {
      return '<svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">' +
        '<path d="M41 14a18 18 0 1 0 9 33 14 14 0 0 1-9-33z"/>' +
        '<circle cx="46" cy="18" r="1.5" fill="currentColor" stroke="none"/>' +
        '<circle cx="52" cy="27" r="1.5" fill="currentColor" stroke="none"/>' +
        '</svg>';
    }

    /* Cloudy night (HKO 76 / 77) */
    if (c === 76 || c === 77) {
      return '<svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">' +
        '<path d="M40 12a12 12 0 0 0 11 16 10 10 0 1 1-11-16z"/>' +
        '<path d="M16 48h28a9 9 0 0 0 1-18 12 12 0 0 0-23-2 8 8 0 0 0-6 20z"/>' +
        '</svg>';
    }

    /* Windy / Misty / Foggy */
    if (c === 80 || c === 83 || c === 84 || c === 85) {
      return '<svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round">' +
        '<path d="M10 24h34a6 6 0 1 0-6-6"/>' +
        '<path d="M10 34h42a6 6 0 1 1-6 6"/>' +
        '<line x1="12" y1="46" x2="36" y2="46"/>' +
        '</svg>';
    }

    /* Default: Cloud (60, 61, 81, 82, 92, 93, etc.) */
    return '<svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">' +
      '<path d="M17 44h31a10 10 0 0 0 1-20 14 14 0 0 0-27-3 9 9 0 0 0-5 23z"/>' +
      '</svg>';
  }

  function formatWarningLabel(key, info) {
    if (!info) {
      return '';
    }
    var type = info.type || '';
    var name = info.name || '';
    if (state.lang === 'en') {
      if (key === 'WRAIN') {
        return (type ? type + ' ' : '') + 'Rainstorm Warning';
      }
      if (key === 'WTCSGNL') {
        return type || name || 'Tropical Cyclone Warning';
      }
      if (key === 'WFIRE') {
        return (type ? type + ' ' : '') + (name || 'Fire Danger Warning');
      }
      return name || type || key;
    }
    if (key === 'WRAIN') {
      return (type ? type : '') + '暴雨警告';
    }
    if (key === 'WTCSGNL') {
      return type || name || '熱帶氣旋警告';
    }
    if (key === 'WFIRE') {
      return (type ? type : '') + '火災危險警告';
    }
    return name || type || key;
  }

  function renderWeatherWarnings(res) {
    if (!dom.weatherWarnings || !dom.cardWeather) {
      return;
    }
    var active = [];
    var key, info, label;
    if (res && typeof res === 'object') {
      for (key in res) {
        if (Object.prototype.hasOwnProperty.call(res, key)) {
          info = res[key];
          if (info && info.actionCode !== 'CANCEL' && (info.name || info.type)) {
            label = formatWarningLabel(key, info);
            if (label) {
              active.push({
                key: key,
                label: label,
                urgent: Boolean(URGENT_WARN_CODES[key])
              });
            }
          }
        }
      }
    }

    var sigParts = [];
    var i;
    for (i = 0; i < active.length; i++) {
      sigParts.push(active[i].key + ':' + active[i].label);
    }
    var sig = sigParts.join('|');
    if (sig === state.lastWarnSig) {
      return;
    }
    state.lastWarnSig = sig;

    while (dom.weatherWarnings.firstChild) {
      dom.weatherWarnings.removeChild(dom.weatherWarnings.firstChild);
    }

    if (active.length === 0) {
      dom.weatherWarnings.className = 'weather-warnings is-hidden';
      dom.cardWeather.className = 'card card-weather';
      return;
    }

    var pill;
    for (i = 0; i < active.length; i++) {
      pill = document.createElement('span');
      pill.className = active[i].urgent ? 'weather-warn-pill is-urgent' : 'weather-warn-pill';
      pill.textContent = active[i].label;
      dom.weatherWarnings.appendChild(pill);
    }
    dom.weatherWarnings.className = 'weather-warnings';
    dom.cardWeather.className = 'card card-weather has-warnings';
  }

  function fetchWeather(onDone) {
    var pending = 3;
    var anyOk = false;
    var reqLang = state.lang;
    var rhrUrl = reqLang === 'en' ? CFG.HKO.RHRREAD_URL_EN : CFG.HKO.RHRREAD_URL;
    var fndUrl = reqLang === 'en' ? CFG.HKO.FND_URL_EN : CFG.HKO.FND_URL;
    var warnUrl = reqLang === 'en' ? CFG.HKO.WARNSUM_URL_EN : CFG.HKO.WARNSUM_URL;
    var targetPlace = reqLang === 'en' ? 'Tai Po' : '大埔';
    var fallbackPlace = reqLang === 'en' ? 'Hong Kong Observatory' : '香港天文台';
    var psrMap = reqLang === 'en' ? CFG.HKO.PSR_MAP_EN : CFG.HKO.PSR_MAP;

    function finishOne() {
      pending--;
      if (pending === 0 && onDone) {
        onDone(anyOk);
      }
    }

    httpGetJSON(
      rhrUrl,
      CFG.API_TIMEOUT_MS,
      function (res) {
        if (reqLang !== state.lang) {
          finishOne();
          return;
        }
        anyOk = true;
        if (res && res.temperature && res.temperature.data && res.temperature.data.length) {
          var tData = res.temperature.data;
          var chosen = null;
          var sum = 0;
          var i;
          for (i = 0; i < tData.length; i++) {
            sum += tData[i].value;
            if (tData[i].place === targetPlace) {
              chosen = tData[i].value;
            }
          }
          if (chosen === null) {
            for (i = 0; i < tData.length; i++) {
              if (tData[i].place === fallbackPlace) {
                chosen = tData[i].value;
                break;
              }
            }
          }
          if (chosen === null) {
            chosen = Math.round(sum / tData.length);
          }
          setText(dom.weatherTemp, chosen + '°C');
        }

        if (res && res.humidity && res.humidity.data && res.humidity.data[0]) {
          setText(dom.weatherHumidity, t('humidity') + res.humidity.data[0].value + '%');
        }

        if (res && res.icon && res.icon.length > 0) {
          var code = res.icon[0];
          if (code !== state.lastWeatherIconCode) {
            state.lastWeatherIconCode = code;
            dom.weatherIcon.innerHTML = getWeatherSvg(code);
          }
        }
        finishOne();
      },
      function () {
        if (state.lastWeatherIconCode === null) {
          dom.weatherIcon.innerHTML = getWeatherSvg(60);
        }
        finishOne();
      }
    );

    httpGetJSON(
      fndUrl,
      CFG.API_TIMEOUT_MS,
      function (res) {
        if (reqLang !== state.lang) {
          finishOne();
          return;
        }
        anyOk = true;
        if (res && res.weatherForecast && res.weatherForecast.length > 0) {
          var f0 = res.weatherForecast[0];
          var now = getHktNow();
          var label = f0.forecastDate === now.yyyymmdd ? t('today') : t('tomorrow');
          var minT = f0.forecastMintemp ? f0.forecastMintemp.value : '--';
          var maxT = f0.forecastMaxtemp ? f0.forecastMaxtemp.value : '--';
          setText(dom.weatherRange, label + ' ' + minT + '°C – ' + maxT + '°C');

          var psr = f0.PSR || '';
          var psrDisplay = psrMap[psr] || (psr || '--');
          setText(dom.weatherRain, t('rainProb') + psrDisplay);
        }
        finishOne();
      },
      function () {
        finishOne();
      }
    );

    if (warnUrl) {
      httpGetJSON(
        warnUrl,
        CFG.API_TIMEOUT_MS,
        function (res) {
          if (reqLang !== state.lang) {
            finishOne();
            return;
          }
          anyOk = true;
          renderWeatherWarnings(res);
          finishOne();
        },
        function () {
          finishOne();
        }
      );
    } else {
      finishOne();
    }
  }

  /* -------------------- MTR East Rail Line (Tai Wo) -------------------- */
  function formatMtrMins(ttnt) {
    var val = parseInt(ttnt, 10);
    if (isNaN(val) || val <= 0) {
      return t('mtrArriving');
    }
    return val + ' ' + t('minUnit');
  }

  function renderMtrData(res) {
    if (!res) {
      return;
    }
    var destMap = state.lang === 'en' ? CFG.MTR.DEST_MAP_EN : CFG.MTR.DEST_MAP;

    if (res.status === 0) {
      dom.mtrStatusBadge.className = 'badge badge-warn mtr-status-badge';
      setText(dom.mtrStatusBadge, t('mtrDisrupted'));
    } else if (res.isdelay === 'Y') {
      dom.mtrStatusBadge.className = 'badge badge-warn mtr-status-badge';
      setText(dom.mtrStatusBadge, t('mtrDelayed'));
    } else {
      dom.mtrStatusBadge.className = 'badge badge-dark mtr-status-badge';
      setText(dom.mtrStatusBadge, t('mtrNormal'));
    }

    var stationData = res.data && res.data['EAL-TWO'] ? res.data['EAL-TWO'] : null;
    var downArr = stationData && stationData.DOWN ? stationData.DOWN : [];
    var upArr = stationData && stationData.UP ? stationData.UP : [];

    if (downArr.length === 0 && upArr.length === 0) {
      setText(dom.mtrDown, t('mtrToAdm') + t('mtrNonService'));
      setText(dom.mtrUp, t('mtrToNorth') + t('mtrNonService'));
      return;
    }

    if (downArr.length > 0) {
      var dList = [];
      var i;
      for (i = 0; i < downArr.length && i < 2; i++) {
        dList.push(formatMtrMins(downArr[i].ttnt));
      }
      setText(dom.mtrDown, t('mtrToAdm') + dList.join(' | '));
    } else {
      setText(dom.mtrDown, t('mtrToAdm') + t('mtrNoTrain'));
    }

    if (upArr.length > 0) {
      var uFirst = upArr[0];
      var uDest = destMap[uFirst.dest] || uFirst.dest;
      var uText = t('mtrToPrefix') + uDest + t('mtrColon') + formatMtrMins(uFirst.ttnt);
      if (upArr.length > 1) {
        var uSecond = upArr[1];
        var uDest2 = destMap[uSecond.dest] || uSecond.dest;
        if (uDest2 === uDest) {
          uText += ' | ' + formatMtrMins(uSecond.ttnt);
        } else {
          uText += ' · ' + uDest2 + ' ' + formatMtrMins(uSecond.ttnt);
        }
      }
      setText(dom.mtrUp, uText);
    } else {
      setText(dom.mtrUp, t('mtrToNorth') + t('mtrNoTrain'));
    }
  }

  function fetchMtr(onDone) {
    httpGetJSON(
      CFG.MTR.TWO_URL,
      CFG.API_TIMEOUT_MS,
      function (res) {
        if (!res) {
          if (onDone) {
            onDone(false);
          }
          return;
        }
        state.mtrCache = res;
        renderMtrData(res);
        if (onDone) {
          onDone(true);
        }
      },
      function () {
        if (onDone) {
          onDone(false);
        }
      }
    );
  }

  /* -------------------- Refresh Orchestrator -------------------- */
  function refreshTransit(includeWeather) {
    if (state.isRefreshing) {
      return;
    }
    state.isRefreshing = true;
    var tasks = includeWeather ? 4 : 3;
    var succeeded = 0;

    function checkDone(ok) {
      if (ok) {
        succeeded++;
      }
      tasks--;
      if (tasks <= 0) {
        state.isRefreshing = false;
        if (succeeded > 0) {
          if (state.isOffline) {
            applyOfflineState(false);
          }
          markUpdatedNow();
        }
      }
    }

    fetchGmbRoute('20P', CFG.GMB.ROUTE_20P, dom.gmb20pNext, dom.gmb20pTime, dom.gmb20pRemark, dom.gmb20pSub, checkDone);
    fetchGmbRoute('20M', CFG.GMB.ROUTE_20M, dom.gmb20mNext, dom.gmb20mTime, dom.gmb20mRemark, dom.gmb20mSub, checkDone);
    fetchMtr(checkDone);
    if (includeWeather) {
      fetchWeather(checkDone);
    }
  }

  function handleManualRefresh() {
    if (state.isRefreshing) {
      return;
    }
    setText(dom.lastUpdated, t('manualRefreshing'));
    refreshTransit(true);
  }

  /* -------------------- Initialization -------------------- */
  function cacheDom() {
    dom.board = byId('board');
    dom.siteTitle = byId('site-title');
    dom.siteSubtitle = byId('site-subtitle');
    dom.langToggle = byId('lang-toggle');
    dom.themeToggle = byId('theme-toggle');
    dom.themeLabelFull = byId('theme-label-full');
    dom.themeLabelShort = byId('theme-label-short');
    dom.nr533Title = byId('nr533-title');
    dom.nr533TitleEn = byId('nr533-title-en');
    dom.nr533Badge = byId('nr533-badge');
    dom.nr533Source = byId('nr533-source');
    dom.nr533ScheduleType = byId('nr533-schedule-type');
    dom.nr533Prefix = byId('nr533-prefix');
    dom.nr533Countdown = byId('nr533-countdown');
    dom.nr533Unit = byId('nr533-unit');
    dom.nr533Detail = byId('nr533-detail');
    dom.nr533NextList = byId('nr533-next-list');

    dom.gmb20pTitle = byId('gmb-20p-title');
    dom.gmb20pTitleEn = byId('gmb-20p-title-en');
    dom.gmb20pBadge = byId('gmb-20p-badge');
    dom.gmb20pLabel = byId('gmb-20p-label');
    dom.gmb20pNext = byId('gmb-20p-next');
    dom.gmb20pTime = byId('gmb-20p-time');
    dom.gmb20pRemark = byId('gmb-20p-remark');
    dom.gmb20pSub = byId('gmb-20p-subsequent');

    dom.gmb20mTitle = byId('gmb-20m-title');
    dom.gmb20mTitleEn = byId('gmb-20m-title-en');
    dom.gmb20mBadge = byId('gmb-20m-badge');
    dom.gmb20mLabel = byId('gmb-20m-label');
    dom.gmb20mNext = byId('gmb-20m-next');
    dom.gmb20mTime = byId('gmb-20m-time');
    dom.gmb20mRemark = byId('gmb-20m-remark');
    dom.gmb20mSub = byId('gmb-20m-subsequent');

    dom.clockDate = byId('clock-date');
    dom.clockTime = byId('clock-time');
    dom.clockService = byId('clock-service');

    dom.cardWeather = byId('card-weather');
    dom.weatherTitle = byId('weather-title');
    dom.weatherWarnings = byId('weather-warnings');
    dom.weatherTemp = byId('weather-temp');
    dom.weatherIcon = byId('weather-icon');
    dom.weatherRange = byId('weather-range');
    dom.weatherRain = byId('weather-rain');
    dom.weatherHumidity = byId('weather-humidity');

    dom.mtrTitle = byId('mtr-title');
    dom.mtrStatusBadge = byId('mtr-status-badge');
    dom.mtrDown = byId('mtr-down');
    dom.mtrUp = byId('mtr-up');

    dom.statusBar = byId('status-bar');
    dom.lastUpdated = byId('last-updated');
  }

  function bindEvents() {
    if (dom.langToggle) {
      dom.langToggle.addEventListener('click', toggleLang, false);
    }
    if (dom.themeToggle) {
      dom.themeToggle.addEventListener('click', toggleTheme, false);
    }
    if (dom.statusBar) {
      dom.statusBar.addEventListener('click', handleManualRefresh, false);
      dom.statusBar.addEventListener('keydown', function (ev) {
        var code = ev.keyCode || ev.which;
        if (code === 13 || code === 32) {
          handleManualRefresh();
        }
      }, false);
    }
    if (window.addEventListener) {
      window.addEventListener('offline', handleOffline, false);
      window.addEventListener('online', handleOnline, false);
      window.addEventListener('resize', syncViewportHeight, false);
      window.addEventListener('orientationchange', function () {
        window.setTimeout(syncViewportHeight, 150);
      }, false);
    }
  }

  function init() {
    cacheDom();
    state.weekdaySchedule = parseScheduleList(CFG.NR533.WEEKDAY);
    state.holidaySchedule = parseScheduleList(CFG.NR533.WEEKEND_HOLIDAY);

    /* Render default weather icon immediately before API resolves */
    dom.weatherIcon.innerHTML = getWeatherSvg(60);

    initTheme();
    initLang();
    syncViewportHeight();
    bindEvents();
    updateClockAndShuttle();
    refreshStatusBarText();

    if (state.isOffline) {
      applyOfflineState(true);
    } else {
      refreshTransit(true);
    }

    /* Managed timers */
    state.timers.clock = window.setInterval(updateClockAndShuttle, 1000);
    state.timers.transit = window.setInterval(function () {
      if (state.isOffline) {
        applyOfflineState(true);
        return;
      }
      refreshTransit(false);
    }, CFG.REFRESH_TRANSIT_MS);
    state.timers.weather = window.setInterval(function () {
      if (state.isOffline) {
        return;
      }
      fetchWeather(function (ok) {
        if (ok) {
          markUpdatedNow();
        }
      });
    }, CFG.REFRESH_WEATHER_MS);
    if (CFG.PIXEL_SHIFT_MS && CFG.PIXEL_SHIFT_MS > 0) {
      state.timers.pixelShift = window.setInterval(applyPixelShift, CFG.PIXEL_SHIFT_MS);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, false);
  } else {
    init();
  }
})();
