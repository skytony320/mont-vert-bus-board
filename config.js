/* Mont Vert (嵐山) E-ink Bus Board - Configuration & Offline Data (Strict ES5) */
window.MV_CONFIG = {
  TIMEZONE_OFFSET_HOURS: 8,
  REFRESH_TRANSIT_MS: 30000,
  REFRESH_WEATHER_MS: 600000,
  API_TIMEOUT_MS: 10000,

  /* Auto night mode window in HKT minutes since midnight (22:30 - 06:30) */
  AUTO_NIGHT_START: 22 * 60 + 30,
  AUTO_NIGHT_END: 6 * 60 + 30,

  /* Daily memory safeguard reload time (HKT 04:00) */
  AUTO_RELOAD_HOUR: 4,
  AUTO_RELOAD_MINUTE: 0,

  /* Subtle anti burn-in pixel shift interval (15 min) */
  PIXEL_SHIFT_MS: 15 * 60 * 1000,

  /* NR533 Resident Shuttle Bus (Mont Vert -> Tai Wo Station), 100% offline timetable */
  NR533: {
    FIRST_DEPARTURE_LABEL: '06:30',
    WEEKDAY: [
      '06:30', '06:40#', '06:50', '07:00#', '07:10', '07:20#', '07:30', '07:40#',
      '07:50', '08:00#', '08:10', '08:20#', '08:30', '08:40#', '08:50', '09:00#',
      '16:30^', '17:00^', '17:30', '17:45', '18:00', '18:15^', '18:30^', '18:45^',
      '19:00', '19:15^', '19:30', '19:45^', '20:00', '20:15^', '20:30', '20:45',
      '21:00', '21:30'
    ],
    WEEKEND_HOLIDAY: [
      '06:30', '07:00', '07:30', '08:00', '08:30', '09:00', '09:30', '10:00',
      '10:30', '11:00', '11:30', '12:00', '12:30', '13:00', '13:30', '14:00',
      '14:30', '15:00', '15:30', '16:00', '16:30^', '17:00^', '17:30', '18:00',
      '18:30^', '19:00', '19:30', '20:00', '20:30^', '21:00'
    ]
  },

  /* Verified 2026 & 2027 HK Gazetted Public Holidays from 1823 open data */
  HK_HOLIDAYS: {
    '2026-01-01': '一月一日',
    '2026-02-17': '農曆年初一',
    '2026-02-18': '農曆年初二',
    '2026-02-19': '農曆年初三',
    '2026-04-03': '耶穌受難節',
    '2026-04-04': '耶穌受難節翌日',
    '2026-04-06': '清明節翌日',
    '2026-04-07': '復活節星期一翌日',
    '2026-05-01': '勞動節',
    '2026-05-25': '佛誕翌日',
    '2026-06-19': '端午節',
    '2026-07-01': '香港特別行政區成立紀念日',
    '2026-09-26': '中秋節翌日',
    '2026-10-01': '國慶日',
    '2026-10-19': '重陽節翌日',
    '2026-12-25': '聖誕節',
    '2026-12-26': '聖誕節後第一個周日',

    '2027-01-01': '一月一日',
    '2027-02-06': '農曆年初一',
    '2027-02-08': '農曆年初三',
    '2027-02-09': '農曆年初四',
    '2027-03-26': '耶穌受難節',
    '2027-03-27': '耶穌受難節翌日',
    '2027-03-29': '復活節星期一',
    '2027-04-05': '清明節',
    '2027-05-01': '勞動節',
    '2027-05-13': '佛誕',
    '2027-06-09': '端午節',
    '2027-07-01': '香港特別行政區成立紀念日',
    '2027-09-16': '中秋節翌日',
    '2027-10-01': '國慶日',
    '2027-10-08': '重陽節',
    '2027-12-25': '聖誕節',
    '2027-12-27': '聖誕節後第一個周日'
  },

  /* Verified Hong Kong Transport Department GMB ETA endpoints */
  GMB: {
    ROUTE_20P: [
      {
        routeId: 2001462,
        routeSeq: 1,
        stopSeq: 2,
        stopId: 20008251,
        stopNameTc: '鳳園路, 嵐山主要入口',
        period: '09:00-00:00',
        url: 'https://data.etagmb.gov.hk/eta/route-stop/2001462/1/2'
      },
      {
        routeId: 2001461,
        routeSeq: 1,
        stopSeq: 1,
        stopId: 20006957,
        stopNameTc: '鳳園',
        period: '06:00-09:00',
        url: 'https://data.etagmb.gov.hk/eta/route-stop/2001461/1/1'
      }
    ],
    ROUTE_20M: [
      {
        routeId: 2001463,
        routeSeq: 1,
        stopSeq: 1,
        stopId: 20006957,
        stopNameTc: '鳳園',
        period: '全日',
        url: 'https://data.etagmb.gov.hk/eta/route-stop/2001463/1/1'
      }
    ]
  },

  /* Hong Kong Observatory Open Data */
  HKO: {
    RHRREAD_URL: 'https://data.weather.gov.hk/weatherAPI/opendata/weather.php?dataType=rhrread&lang=tc',
    FND_URL: 'https://data.weather.gov.hk/weatherAPI/opendata/weather.php?dataType=fnd&lang=tc',
    WARNSUM_URL: 'https://data.weather.gov.hk/weatherAPI/opendata/weather.php?dataType=warnsum&lang=tc',
    PSR_MAP: {
      '低': '低 (<30%)',
      '中低': '中低 (30–44%)',
      '中': '中 (45–54%)',
      '中高': '中高 (55–69%)',
      '高': '高 (≥70%)'
    }
  },

  /* MTR East Rail Line - Tai Wo Station */
  MTR: {
    TWO_URL: 'https://rt.data.gov.hk/v1/transport/mtr/getSchedule.php?line=EAL&sta=TWO&lang=TC',
    DEST_MAP: {
      'ADM': '金鐘',
      'LOW': '羅湖',
      'LMC': '落馬洲',
      'SHS': '上水',
      'TAP': '大埔墟',
      'FAN': '粉嶺',
      'RAC': '馬場',
      'SHT': '沙田',
      'FOT': '火炭',
      'UNI': '大學',
      'MKK': '旺角東',
      'HUH': '紅磡'
    }
  }
};
