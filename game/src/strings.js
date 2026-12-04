// Bilingual strings (Tiếng Việt / English). `lang` is 'vi' or 'en'; t() picks the
// language, falling back to Vietnamese. Planet names and discoveries live in config.js.

export const STRINGS = {
  title: { vi: 'NGƯỜI VẼ BẢN ĐỒ SAO', en: 'STELLAR CARTOGRAPHER' },
  subtitle: { vi: 'Một chuyến khảo sát 150 giây qua vành đai sao', en: 'A 150-second survey across the star belt' },
  startPrompt: { vi: 'Nhấn Space hoặc bấm để bắt đầu', en: 'Press Space or click to start' },
  howTitle: { vi: 'Cách chơi', en: 'How to play' },
  how1: { vi: 'Bay: phím mũi tên / WASD, hoặc bấm vào bản đồ để đặt điểm đến', en: 'Fly: arrow keys / WASD, or click the map to set a destination' },
  how2: { vi: 'Quét: giữ Space (hoặc giữ chuột) gần hành tinh để quét xong', en: 'Scan: hold Space (or hold the mouse) near a planet to finish a scan' },
  how3: { vi: 'Nhiên liệu là quyết định: đẩy tốn nhiên liệu — tiếp nhiên liệu ở trạm', en: 'Fuel is the decision: thrust burns fuel — refuel at a station' },
  how4: { vi: 'Hành tinh xa trả nhiều điểm hơn. Tránh tiểu hành tinh và bão.', en: 'Far planets pay more. Dodge asteroids and storms.' },
  fuel: { vi: 'NHIÊN LIỆU', en: 'FUEL' },
  time: { vi: 'THỜI GIAN', en: 'TIME' },
  score: { vi: 'ĐIỂM DỮ LIỆU', en: 'DATA' },
  found: { vi: 'ĐÃ KHÁM PHÁ', en: 'FOUND' },
  logTitle: { vi: 'NHẬT KÝ KHÁM PHÁ', en: 'DISCOVERY LOG' },
  logEmpty: { vi: 'Chưa có khám phá nào — hãy bay tới hành tinh gần nhất.', en: 'No discoveries yet — fly to the nearest planet.' },
  scanning: { vi: 'ĐANG QUÉT…', en: 'SCANNING…' },
  refuel: { vi: 'ĐANG TIẾP NHIÊN LIỆU', en: 'REFUELLING' },
  storm: { vi: 'BÃO! Nhiên liệu đang rò rỉ', en: 'STORM! Fuel leaking' },
  hit: { vi: 'Va chạm tiểu hành tinh! Mất nhiên liệu.', en: 'Asteroid hit! Fuel lost.' },
  outOfFuel: { vi: 'HẾT NHIÊN LIỆU', en: 'OUT OF FUEL' },
  timeUp: { vi: 'HẾT THỜI GIAN', en: 'TIME UP' },
  overTitle: { vi: 'CHUYẾN KHÁM PHÁ KẾT THÚC', en: 'EXPEDITION COMPLETE' },
  overPlanets: { vi: 'Hành tinh đã quét', en: 'Planets scanned' },
  overFuel: { vi: 'Nhiên liệu còn lại', en: 'Fuel left' },
  overScore: { vi: 'Điểm dữ liệu', en: 'Data score' },
  best: { vi: 'Kỷ lục', en: 'Best' },
  againPrompt: { vi: 'Nhấn Space để bay lại', en: 'Press Space to fly again' },
  paused: { vi: 'TẠM DỪNG', en: 'PAUSED' },
  pausedLine: { vi: 'Bản đồ đang chờ bạn.', en: 'The chart waits for you.' },
  resumePrompt: { vi: 'Nhấn P để tiếp tục', en: 'Press P to resume' },
  exit: { vi: 'Thoát', en: 'Exit' },
  rotateHint: { vi: 'Xoay ngang điện thoại để chơi toàn màn hình nhé', en: 'Rotate your phone for fullscreen play' },
  alreadyLandscape: { vi: 'Bạn đang cầm ngang rồi — game đã toàn màn hình', en: 'Already landscape — the game fills the screen' },
  langButton: { vi: 'EN', en: 'VI' },
  byeTitle: { vi: 'CẢM ƠN BẠN ĐÃ CHƠI', en: 'THANKS FOR PLAYING' },
  byeLine: { vi: 'Bản đồ sao sẽ chờ bạn quay lại.', en: 'The star chart will wait for your return.' },
  backPrompt: { vi: 'Bấm để quay lại', en: 'Click to go back' },
  station: { vi: 'Trạm nhiên liệu', en: 'Fuel station' },
  dataGain: { vi: 'dữ liệu', en: 'data' },
  fuelGain: { vi: 'nhiên liệu', en: 'fuel' },
  discovered: { vi: 'KHÁM PHÁ!', en: 'DISCOVERY!' },
  navSet: { vi: 'Đã đặt điểm đến', en: 'Destination set' },
};

export function t(key, lang) {
  const entry = STRINGS[key];
  if (!entry) return key;
  return entry[lang] ?? entry.vi;
}
