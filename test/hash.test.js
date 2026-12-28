"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { objectId, objectBytes, header } = require("../src/hash");

test("空 blob 与空 tree 的 id 与真实 git 一致", () => {
  assert.equal(objectId("blob", Buffer.alloc(0)), "e69de29bb2d1d6434b8b29ae775ad8c2e48c5391");
  assert.equal(objectId("tree", Buffer.alloc(0)), "4b825dc642cb6eb9a060e54bf8d69288fbee4904");
});

test("头部格式是 \"<type> <字节数>\\0\"", () => {
  const content = Buffer.from("abc", "utf8");
  assert.equal(header("blob", content).toString("utf8"), "blob 3\0");
  assert.equal(header("blob", Buffer.alloc(0)).toString("utf8"), "blob 0\0");
  // 长度按字节算，不是按字符
  assert.equal(header("blob", Buffer.from("中文", "utf8")).toString("utf8"), "blob 6\0");
});

test("完整对象字节 = 头部 + 内容", () => {
  const content = Buffer.from("hello", "utf8");
  assert.deepEqual(objectBytes("blob", content), Buffer.from("blob 5\0hello", "utf8"));
});

test("id 只取决于类型和内容", () => {
  const a = Buffer.from("same", "utf8");
  const b = Buffer.from("same", "utf8");
  const c = Buffer.from("diff", "utf8");
  assert.equal(objectId("blob", a), objectId("blob", b));
  assert.notEqual(objectId("blob", a), objectId("blob", c));
  // 类型不同、长度相同也会得到不同 id
  assert.notEqual(objectId("blob", a), objectId("tree", a));
});
