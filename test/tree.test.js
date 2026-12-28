"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { encodeEntries, decodeEntries, sortEntries, MODE_FILE, MODE_TREE } = require("../src/tree");

const ID_A = "a".repeat(40);
const ID_B = "b".repeat(40);
const ID_C = "c".repeat(40);

test("树条目编解码往返一致", () => {
  const entries = [
    { name: "README.md", mode: MODE_FILE, id: ID_A, isTree: false },
    { name: "src", mode: MODE_TREE, id: ID_B, isTree: true },
  ];
  const content = encodeEntries(entries);
  const decoded = decodeEntries(content);
  assert.deepEqual(decoded, [
    { mode: MODE_FILE, name: "README.md", id: ID_A, isTree: false },
    { mode: MODE_TREE, name: "src", id: ID_B, isTree: true },
  ]);
});

test("条目编码是 mode + 空格 + 名字 + NUL + 20 字节二进制 id", () => {
  const content = encodeEntries([{ name: "a", mode: MODE_FILE, id: ID_A, isTree: false }]);
  const head = content.subarray(0, content.length - 20).toString("utf8");
  assert.equal(head, "100644 a\0");
  assert.equal(content.subarray(content.length - 20).toString("hex"), ID_A);
});

test("排序：目录按 name + \"/\" 参与比较", () => {
  // a.txt 与 a/ ：比较 "a.txt" 与 "a/"，'.'(0x2E) < '/'(0x2F)，所以 a.txt 在前
  const sorted = sortEntries([
    { name: "a", mode: MODE_TREE, id: ID_A, isTree: true },
    { name: "a.txt", mode: MODE_FILE, id: ID_B, isTree: false },
  ]);
  assert.deepEqual(sorted.map((entry) => entry.name), ["a.txt", "a"]);
});

test("排序：普通文件名按字节序", () => {
  const sorted = sortEntries([
    { name: "b", mode: MODE_FILE, id: ID_A, isTree: false },
    { name: "B", mode: MODE_FILE, id: ID_B, isTree: false },
    { name: "a", mode: MODE_FILE, id: ID_C, isTree: false },
  ]);
  // 大写 B (0x42) < 小写 a (0x61) < 小写 b (0x62)
  assert.deepEqual(sorted.map((entry) => entry.name), ["B", "a", "b"]);
});

test("sortEntries 不修改入参", () => {
  const entries = [
    { name: "z", mode: MODE_FILE, id: ID_A, isTree: false },
    { name: "a", mode: MODE_FILE, id: ID_B, isTree: false },
  ];
  sortEntries(entries);
  assert.deepEqual(entries.map((entry) => entry.name), ["z", "a"]);
});

test("文件名含 NUL 被拒绝，损坏的树被拒绝", () => {
  assert.throws(() => encodeEntries([{ name: "a\0b", mode: MODE_FILE, id: ID_A, isTree: false }]), /NUL/);
  assert.throws(() => decodeEntries(Buffer.from("100644 onlyname", "utf8")), /格式损坏/);
});
