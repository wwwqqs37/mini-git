"use strict";

// 松散对象存储：内容用 zlib 压缩后写到 .git/objects/ab/cdef…，与真实 git 兼容，
// 所以用真实 git 可以直接读出本仓库写下的对象（反之亦然）。

const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");
const { objectId, loosePath } = require("./hash");

const TYPES = new Set(["blob", "tree", "commit", "tag"]);

function objectsDirOf(gitDir) {
  return path.join(gitDir, "objects");
}

/** 写入对象（已存在则跳过）。返回对象 id。 */
function writeObject(gitDir, type, content) {
  if (!TYPES.has(type)) throw new Error(`未知对象类型：${type}`);
  const buffer = Buffer.isBuffer(content) ? content : Buffer.from(String(content), "utf8");
  const id = objectId(type, buffer);
  const file = loosePath(objectsDirOf(gitDir), id);
  if (fs.existsSync(file)) return id;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // 先写临时文件再改名：中途被杀不会留下半个对象。
  const temporary = `${file}.tmp${process.pid}`;
  fs.writeFileSync(temporary, zlib.deflateSync(Buffer.concat([Buffer.from(`${type} ${buffer.length}\0`, "utf8"), buffer])));
  fs.renameSync(temporary, file);
  return id;
}

function hasObject(gitDir, id) {
  return /^[0-9a-f]{40}$/.test(id) && fs.existsSync(loosePath(objectsDirOf(gitDir), id));
}

/** 读对象，返回 { type, content }；不存在抛错。 */
function readObject(gitDir, id) {
  if (!/^[0-9a-f]{40}$/.test(id)) throw new Error(`非法的对象 id：${id}`);
  const file = loosePath(objectsDirOf(gitDir), id);
  if (!fs.existsSync(file)) throw new Error(`对象不存在：${id}`);
  const raw = zlib.inflateSync(fs.readFileSync(file));
  const separator = raw.indexOf(0);
  if (separator === -1) throw new Error(`对象头损坏：${id}`);
  const [type, lengthText] = raw.toString("utf8", 0, separator).split(" ");
  const content = raw.subarray(separator + 1);
  if (content.length !== Number(lengthText)) {
    throw new Error(`对象长度不符：${id} 声明 ${lengthText} 实际 ${content.length}`);
  }
  if (!TYPES.has(type)) throw new Error(`未知对象类型：${type}`);
  return { type, content };
}

module.exports = { writeObject, readObject, hasObject, objectsDirOf, TYPES };
