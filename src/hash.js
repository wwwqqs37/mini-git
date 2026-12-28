"use strict";

// Git 的对象 ID 就是 sha1("<type> <字节数>\0<内容>")。头部的格式必须逐字节正确，
// 否则算出来的哈希和真实 git 对不上——这正是本项目最核心的不变量。

const crypto = require("node:crypto");

function header(type, content) {
  return Buffer.from(`${type} ${content.length}\0`, "utf8");
}

function objectId(type, content) {
  const hash = crypto.createHash("sha1");
  hash.update(header(type, content));
  hash.update(content);
  return hash.digest("hex");
}

/** 完整对象（含头部）的字节，校验和调试时用。 */
function objectBytes(type, content) {
  return Buffer.concat([header(type, content), content]);
}

function loosePath(objectsDir, id) {
  return `${objectsDir}/${id.slice(0, 2)}/${id.slice(2)}`;
}

module.exports = { header, objectId, objectBytes, loosePath };
