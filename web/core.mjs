export const APP_VERSION = "1.0.0";

export const SHORT_EXAMPLE = `[微笑｜看镜头]
大家好，今天分享一个让我表达更清楚的小方法。

[自然｜语速放慢]
开口之前，先用一句话说清楚结论。接着只讲三个重点，每个重点配一个例子。最后再重复一次结论，让听的人记住。

[看镜头｜微笑]
这样准备一分钟口播，会比从头到尾背稿自然很多。你也可以把这里换成自己的内容，马上开始练习。`;

export const SHARE_EXAMPLE = `[微笑｜看镜头]
大家好，欢迎使用随声提词器。它会把长稿拆成适合镜头旁阅读的短卡，让视线移动更小。

[自然｜语气平稳]
你可以直接粘贴逐字稿，也可以导入TXT文件。像这一行一样，把情绪和动作写在方括号里，提示会持续显示，直到遇到下一条提示。

[稍作停顿｜看镜头]
开启语音跟随后，开始说话会点亮声音状态。讲完一张并停顿片刻，提词器会自动切到下一张。你也可以用方向键手动切换。

[语气坚定｜自然]
需要录制时，先允许浏览器使用摄像头和麦克风，再点击开始录制。新版Edge和Chrome会优先直接生成MP4，录像只保存在你的电脑里。

[微笑｜收尾]
现在，把这份示例换成你的稿件，调整字体、窗口大小和目标时长，就可以开始录制了。`;

export const RECORDING_MIME_CANDIDATES = [
  "video/mp4;codecs=avc1,mp4a.40.2",
  "video/mp4;codecs=avc1,opus",
  "video/mp4",
  "video/webm;codecs=vp9,opus",
  "video/webm;codecs=vp8,opus",
  "video/webm",
];

export function clamp(value, minimum, maximum) {
  return Math.min(maximum, Math.max(minimum, value));
}

export function timeText(seconds) {
  const safe = Math.max(0, Math.round(Number(seconds) || 0));
  const minutes = String(Math.floor(safe / 60)).padStart(2, "0");
  const remainder = String(safe % 60).padStart(2, "0");
  return `${minutes}:${remainder}`;
}

export function stripCues(text) {
  return String(text)
    .replace(/^\s*[\[【][^\]】]+[\]】]\s*$/gm, "")
    .replace(/\s+/g, "");
}

export function readingChars(text) {
  return stripCues(text).length;
}

export function estimateSeconds(text, charsPerMinute = 245) {
  return Math.round((readingChars(text) / charsPerMinute) * 60 + 10);
}

export function adaptiveCardLimit({
  promptWidth = 560,
  fontSize = 36,
} = {}) {
  const usableWidth = Math.max(240, Number(promptWidth) - 76);
  const safeFontSize = clamp(Number(fontSize) || 36, 18, 64);
  const charsPerLine = Math.min(
    16,
    Math.max(8, Math.floor(usableWidth / (safeFontSize * 1.07))),
  );
  return Math.round(clamp(charsPerLine * 2, 20, 32));
}

function polishSpeechCut(text, cut, minimum, maximum) {
  let nextCut = clamp(cut, minimum, maximum);
  const protectedTerms = [
    "Google Workspace",
    "ChatGPT",
    "DeepSeek",
    "MediaRecorder",
    "Workflow",
    "Notion",
    "Codex",
    "Claude",
    "FFmpeg",
    "teach",
    "SOP",
    "AI",
    "B站",
    "飞书",
    "一个",
    "一位",
    "一套",
    "一种",
    "一份",
    "这个",
    "这份",
  ];
  for (const term of protectedTerms) {
    let at = text.indexOf(term);
    while (at >= 0) {
      if (at < nextCut && nextCut < at + term.length) {
        const candidates = [at, at + term.length].filter(
          (value) => value >= minimum && value <= maximum,
        );
        if (candidates.length) {
          candidates.sort(
            (left, right) =>
              Math.abs(left - nextCut) - Math.abs(right - nextCut),
          );
          [nextCut] = candidates;
        }
      }
      at = text.indexOf(term, at + term.length);
    }
  }
  while (
    nextCut > minimum &&
    /[把被给向对跟和与或在从为让用要会能想一二三四五六七八九十几]/.test(
      text[nextCut - 1],
    )
  ) {
    nextCut -= 1;
  }
  while (
    nextCut < maximum &&
    /[，。！？；：、的了着过吗呢吧啊呀嘛位个份张条次种套段些]/.test(
      text[nextCut],
    )
  ) {
    nextCut += 1;
  }
  return clamp(nextCut, minimum, maximum);
}

function naturalSpeechCut(text, maxChars) {
  const earliest = Math.max(8, Math.floor(maxChars * 0.58));
  const latest = Math.min(maxChars, text.length - 1);
  let cut = 0;
  for (let index = latest; index >= earliest; index -= 1) {
    if (/[、/／—\s]/.test(text[index - 1])) {
      cut = index;
      break;
    }
  }
  if (!cut) {
    const connectors = [
      "而且",
      "所以",
      "但是",
      "并且",
      "以及",
      "然后",
      "同时",
      "如果",
      "因为",
    ];
    for (let index = latest; index >= earliest; index -= 1) {
      if (connectors.some((word) => text.startsWith(word, index))) {
        cut = index;
        break;
      }
    }
  }
  if (!cut) cut = latest;
  return polishSpeechCut(text, cut, earliest, latest);
}

function speechUnits(paragraph, maxChars) {
  const rawUnits =
    paragraph.match(/[^。！？!?；;，,：:]+[。！？!?；;，,：:]?/g) || [
      paragraph,
    ];
  const units = [];
  for (const raw of rawUnits) {
    let rest = raw.trim();
    while (rest.length > maxChars) {
      const cut = naturalSpeechCut(rest, maxChars);
      units.push(rest.slice(0, cut).trim());
      rest = rest.slice(cut).trim();
    }
    if (rest) units.push(rest);
  }
  return units;
}

function rebalanceSpeechCards(sourceCards, maxChars) {
  const cards = sourceCards.map((text) => text.trim()).filter(Boolean);
  const minimum = Math.max(12, Math.round(maxChars * 0.52));
  for (let index = 0; index < cards.length - 1; index += 1) {
    if (
      cards[index].length >= minimum &&
      cards[index + 1].length >= minimum
    ) {
      continue;
    }
    const combined = cards[index] + cards[index + 1];
    if (combined.length <= maxChars) {
      cards.splice(index, 2, combined);
      index = Math.max(-1, index - 2);
      continue;
    }
    let cut = naturalSpeechCut(
      combined,
      Math.min(maxChars, Math.round(combined.length / 2)),
    );
    if (combined.length - cut > maxChars) cut = combined.length - maxChars;
    if (combined.length >= minimum * 2) {
      cut = clamp(cut, minimum, combined.length - minimum);
    }
    cards[index] = combined.slice(0, cut).trim();
    cards[index + 1] = combined.slice(cut).trim();
  }
  return cards;
}

function balancedSpeechCards(paragraph, maxChars) {
  const units = speechUnits(paragraph, maxChars);
  if (units.length <= 1) return units;

  let groupCount = 1;
  let running = 0;
  for (const unit of units) {
    if (running && running + unit.length > maxChars) {
      groupCount += 1;
      running = 0;
    }
    running += unit.length;
  }
  if (groupCount === 1) return [units.join("")];

  const total = units.reduce((sum, unit) => sum + unit.length, 0);
  const target = total / groupCount;
  const count = units.length;
  const costs = Array.from({ length: groupCount + 1 }, () =>
    Array(count + 1).fill(Infinity),
  );
  const previous = Array.from({ length: groupCount + 1 }, () =>
    Array(count + 1).fill(-1),
  );
  costs[0][0] = 0;

  for (let groups = 1; groups <= groupCount; groups += 1) {
    for (let end = 1; end <= count; end += 1) {
      let length = 0;
      for (let start = end - 1; start >= 0; start -= 1) {
        length += units[start].length;
        if (length > maxChars) break;
        if (!Number.isFinite(costs[groups - 1][start])) continue;
        const shortfall = Math.max(0, target * 0.58 - length);
        const cost =
          costs[groups - 1][start] +
          (length - target) ** 2 +
          shortfall ** 2 * 2.4;
        if (cost < costs[groups][end]) {
          costs[groups][end] = cost;
          previous[groups][end] = start;
        }
      }
    }
  }

  if (!Number.isFinite(costs[groupCount][count])) {
    const fallback = [];
    let current = "";
    for (const unit of units) {
      if (current && current.length + unit.length > maxChars) {
        fallback.push(current);
        current = "";
      }
      current += unit;
    }
    if (current) fallback.push(current);
    return rebalanceSpeechCards(fallback, maxChars);
  }

  const cards = [];
  let end = count;
  for (let groups = groupCount; groups > 0; groups -= 1) {
    const start = previous[groups][end];
    cards.unshift(units.slice(start, end).join(""));
    end = start;
  }
  return rebalanceSpeechCards(cards, maxChars);
}

export function parseScript(text, maxChars = 28) {
  const blocks = String(text)
    .replace(/\r/g, "")
    .split(/\n\s*\n+/)
    .map((value) => value.trim())
    .filter(Boolean);
  const cards = [];
  let activeCues = ["自然表达", "看镜头"];

  for (const block of blocks) {
    const lines = block
      .split("\n")
      .map((value) => value.trim())
      .filter(Boolean);
    const cues = [];
    const textLines = [];
    for (const line of lines) {
      const match = line.match(/^[\[【](.*?)[\]】]$/);
      if (match) {
        cues.push(
          ...match[1]
            .split(/[｜|]/)
            .map((value) => value.trim())
            .filter(Boolean),
        );
      } else {
        textLines.push(line);
      }
    }
    if (cues.length) activeCues = cues;
    const paragraph = textLines.join("");
    if (!paragraph) continue;
    for (const cardText of balancedSpeechCards(paragraph, maxChars)) {
      cards.push({ text: cardText, cues: [...activeCues] });
    }
  }

  return cards.length
    ? cards
    : [{ text: "请先在编辑器中放入稿件。", cues: ["准备", "看镜头"] }];
}

export function chooseRecordingMime(isTypeSupported) {
  const check =
    typeof isTypeSupported === "function" ? isTypeSupported : () => false;
  return (
    RECORDING_MIME_CANDIDATES.find((candidate) => check(candidate)) || ""
  );
}

export function extensionForMime(mimeType) {
  return String(mimeType).toLowerCase().includes("mp4") ? "mp4" : "webm";
}

export function recordingTimeState(elapsedSeconds, targetMinutes) {
  const targetSeconds = Math.max(0, Number(targetMinutes) || 0) * 60;
  if (!targetSeconds) return "normal";
  if (elapsedSeconds >= targetSeconds) return "over";
  if (elapsedSeconds >= Math.max(0, targetSeconds - 30)) return "warning";
  return "normal";
}

export function normalizeImportedText(text) {
  return String(text).replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
}

export function textExportFilename(value) {
  const safe = String(value || "")
    .normalize("NFKC")
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_")
    .trim()
    .replace(/[. ]+$/g, "")
    .slice(0, 80);
  return `${safe || "随声提词稿"}.txt`;
}
