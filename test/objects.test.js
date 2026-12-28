"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const zlib = require("node:zlib");
const { writeObject, readObject, hasObject } = require("../src/objects");
const { objectId } = require("../src/hash");

function tempGitDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mini-git-objects-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return path.join(dir, ".git");
}

test("写入后能读回，类型与内容不变", (t) => {
  const gitDir = tempGitDir(t);
  const content = Buffer.from("第一行\n第二行\n", "utf8");
  const id = writeObject(gitDir, "blob", content);
  assert.equal(id, objectId("blob", content));
  assert.equal(hasObject(gitDir, id), true);

  const read = readObject(gitDir, id);
  assert.equal(read.type, "blob");
  assert.deepEqual(read.content, content);
});

test("对象文件落在 .git/objects/ab/cdef… 且是 zlib 压缩的完整对象", (t) => {
  const gitDir = tempGitDir(t);
  const id = writeObject(gitDir, "blob", Buffer.from("x", "utf8"));
  const file = path.join(gitDir, "objects", id.slice(0, 2), id.slice(2));
  assert.equal(fs.existsSync(file), true);
  const raw = zlib.inflateSync(fs.readFileSync(file));
  assert.equal(raw.toString("utf8"), "blob 1\0x");
});

test("重复写入同一内容是幂等的", (t) => {
  const gitDir = tempGitDir(t);
  const content = Buffer.from("same", "utf8");
  const first = writeObject(gitDir, "blob", content);
  const second = writeObject(gitDir, "blob", content);
  assert.equal(first, second);
  assert.equal(fs.readdirSync(path.join(gitDir, "objects", first.slice(0, 2))).length, 1, "不应该留下临时文件");
});

test("读取不存在的对象与非法 id 都抛错", (t) => {
  const gitDir = tempGitDir(t);
  assert.throws(() => readObject(gitDir, "0".repeat(40)), /对象不存在/);
  assert.throws(() => readObject(gitDir, "../../etc/passwd"), /非法的对象 id/);
  assert.equal(hasObject(gitDir, "zz"), false);
});

test("未知类型被拒绝", (t) => {
  const gitDir = tempGitDir(t);
  assert.throws(() => writeObject(gitDir, "widget", Buffer.from("x")), /未知对象类型/);
});

test("声明长度与实际长度不符时抛错", (t) => {
  const gitDir = tempGitDir(t);
  const id = writeObject(gitDir, "blob", Buffer.from("abc", "utf8"));
  const file = path.join(gitDir, "objects", id.slice(0, 2), id.slice(2));
  // 伪造一个声明 99 字节的同类型对象
  const forged = zlib.deflateSync(Buffer.from("blob 99\0abc", "utf8"));
  fs.writeFileSync(file, forged);
  assert.throws(() => readObject(gitDir, id), /对象长度不符/);
});
