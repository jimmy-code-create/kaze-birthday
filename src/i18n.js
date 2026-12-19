// Every piece of visible text lives here.
export const i18n = {
  en: {
    pageTitle: "Kaze's Birthday",
    langToggle: "中文",
    langToggleLabel: "Switch to Chinese",
    countdownTitle: "Something special unlocks in…",
    countdownLabel: "Time left until Kaze's birthday",
    days: "Days",
    hours: "Hours",
    minutes: "Minutes",
    seconds: "Seconds",
    skipCountdown: "Skip countdown",
    skipCountdownLabel: "Skip the countdown and start the celebration",
    blowHint: "Make a wish and blow into your phone!",
    blowButton: "Tap to blow",
    blowButtonLabel: "Tap to blow out a candle",
    blowPermission: "Allow microphone access to blow out the candles.",
    blowFallback: "Microphone is not available. Tap the button to blow.",
    candlesLeft: "Candles left: {n}",
    cupHint: "Tap the glowing cup to smash it! Drag to look around.",
    cupButton: "Smash the cup",
    cupButtonLabel: "Smash the glass cup on the table",
    celebrationTitle: "Happy Birthday Kaze! 生日快乐!",
    birthdayHeadline: "Happy Birthday Kaze!",
    sceneLoading: "Preparing the birthday scene…",
    sceneLoadingLabel: "Loading the birthday scene",
  },
  zh: {
    pageTitle: "Kaze 的生日",
    langToggle: "EN",
    langToggleLabel: "切换到英文",
    countdownTitle: "一份特别的惊喜即将开启…",
    countdownLabel: "距离 Kaze 的生日还有",
    days: "天",
    hours: "时",
    minutes: "分",
    seconds: "秒",
    skipCountdown: "跳过倒计时",
    skipCountdownLabel: "跳过倒计时，直接开始庆祝",
    blowHint: "许个愿，然后对着手机吹一口气！",
    blowButton: "点击吹蜡烛",
    blowButtonLabel: "点击吹灭一根蜡烛",
    blowPermission: "请允许使用麦克风，然后吹灭蜡烛。",
    blowFallback: "麦克风不可用，请点击下方按钮吹蜡烛。",
    candlesLeft: "还剩 {n} 根蜡烛",
    cupHint: "点击发光的杯子把它砸碎！拖动可以环顾四周。",
    cupButton: "砸碎杯子",
    cupButtonLabel: "砸碎桌上的玻璃杯",
    celebrationTitle: "Happy Birthday Kaze! 生日快乐!",
    birthdayHeadline: "生日快乐 Kaze!",
    sceneLoading: "正在布置生日场景…",
    sceneLoadingLabel: "正在加载生日场景",
  },
};

const STORAGE_KEY = "kaze-birthday-language";

function isLanguage(value) {
  return value === "en" || value === "zh";
}

// Chinese for any navigator.language that starts with "zh", English otherwise.
export function detectLanguage() {
  const browserLanguage = navigator.language || "";
  return browserLanguage.toLowerCase().startsWith("zh") ? "zh" : "en";
}

// A saved choice wins. Storage can throw in private mode, so guard it.
export function loadLanguage() {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (isLanguage(saved)) return saved;
  } catch {
    // Ignore storage errors and fall back to the browser language.
  }
  return detectLanguage();
}

export function saveLanguage(language) {
  try {
    window.localStorage.setItem(STORAGE_KEY, language);
  } catch {
    // The page still works when storage is blocked.
  }
}
