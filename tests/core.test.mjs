import test from "node:test";
import assert from "node:assert/strict";
import {
  SHORT_EXAMPLE,
  adaptiveCardLimit,
  parseScript,
  chooseRecordingMime,
  extensionForMime,
  recordingTimeState,
  estimateSeconds,
  normalizeImportedText,
  textExportFilename,
} from "../web/core.mjs";

test("中文稿按自然语义拆成短卡", () => {
  const cards = parseScript(SHORT_EXAMPLE, 24);
  assert.ok(cards.length >= 4);
  assert.ok(cards.every((card) => card.text.length <= 24));
  assert.ok(cards.every((card) => !/^[，。！？；：、]/.test(card.text)));
});

test("每张卡片都会继承最近的情绪提示", () => {
  const cards = parseScript("[微笑｜看镜头]\n这是一段比较长的测试内容，需要拆成多张卡片，同时每一张都要显示相同提示。", 12);
  assert.ok(cards.length > 1);
  assert.deepEqual(cards[0].cues, ["微笑", "看镜头"]);
  assert.ok(cards.every((card) => card.cues.includes("微笑") && card.cues.includes("看镜头")));
});

test("受保护词组不会从中间断开", () => {
  const cards = parseScript("[自然]\n今天用MediaRecorder完成本地录像，再用ChatGPT整理表达思路。", 18);
  assert.equal(cards.some((card) => card.text.endsWith("Media")), false);
  assert.equal(cards.some((card) => card.text.endsWith("Chat")), false);
});

test("短卡长度会跟随框宽和字号", () => {
  assert.ok(adaptiveCardLimit({ promptWidth: 800, fontSize: 28 }) > adaptiveCardLimit({ promptWidth: 420, fontSize: 42 }));
});

test("录像格式优先MP4并安全回退WebM", () => {
  assert.match(chooseRecordingMime((type) => type.includes("mp4")), /^video\/mp4/);
  assert.equal(chooseRecordingMime((type) => type === "video/webm"), "video/webm");
  assert.equal(extensionForMime("video/mp4;codecs=avc1"), "mp4");
  assert.equal(extensionForMime("video/webm"), "webm");
});

test("目标时长提醒状态正确", () => {
  assert.equal(recordingTimeState(20, 0), "normal");
  assert.equal(recordingTimeState(260, 5), "normal");
  assert.equal(recordingTimeState(271, 5), "warning");
  assert.equal(recordingTimeState(300, 5), "over");
  assert.ok(estimateSeconds(SHORT_EXAMPLE) > 10);
});

test("TXT导入会统一换行，导出文件名会清洗", () => {
  assert.equal(normalizeImportedText("\uFEFF第一行\r\n第二行\r第三行"), "第一行\n第二行\n第三行");
  assert.equal(textExportFilename("课程:第一版?.mp4"), "课程_第一版_.mp4.txt");
  assert.equal(textExportFilename(""), "随声提词稿.txt");
});
