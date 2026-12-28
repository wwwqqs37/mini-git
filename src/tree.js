"use strict";

// 树对象：<mode> <name>\0<20 字节二进制 id>，逐条拼接。
// 排序规则是 git 的关键细节：目录条目按 name + "/" 参与比较，
// 所以 "a.txt" 排在 "a/" 之后，因为 "." (0x2E) < "/" (0x2F)。

const { writeObject, readObject } = require("./objects");

const MODE_FILE = "100644";
const MODE_EXEC = "100755";
const MODE_TREE = "40000";

function encodeEntries(entries) {
  const parts = [];
  for (const entry of entries) {
    const name = Buffer.from(entry.name, "utf8");
    if (name.includes(0)) throw new Error(`文件名不能含 NUL：${entry.name}`);
    parts.push(Buffer.from(`${entry.mode} ${entry.name}\0`, "utf8"));
    parts.push(Buffer.from(entry.id, "hex"));
  }
  return Buffer.concat(parts);
}

function decodeEntries(content) {
  const entries = [];
  let offset = 0;
  while (offset < content.length) {
    const space = content.indexOf(0x20, offset);
    const nul = content.indexOf(0x00, space + 1);
    if (space === -1 || nul === -1) throw new Error("树对象格式损坏");
    const mode = content.toString("utf8", offset, space);
    const name = content.toString("utf8", space + 1, nul);
    const id = content.subarray(nul + 1, nul + 21).toString("hex");
    if (id.length !== 40) throw new Error("树对象里的 id 长度不对");
    entries.push({ mode, name, id, isTree: mode === MODE_TREE });
    offset = nul + 21;
  }
  return entries;
}

/** git 的排序键：目录名后面补一个 "/"。 */
function sortKey(entry) {
  return entry.isTree ? `${entry.name}/` : entry.name;
}

function sortEntries(entries) {
  return [...entries].sort((left, right) => {
    const a = Buffer.from(sortKey(left), "utf8");
    const b = Buffer.from(sortKey(right), "utf8");
    return Buffer.compare(a, b);
  });
}

function writeTree(gitDir, entries) {
  return writeObject(gitDir, "tree", encodeEntries(sortEntries(entries)));
}

function readTree(gitDir, id) {
  const { type, content } = readObject(gitDir, id);
  if (type !== "tree") throw new Error(`${id} 不是树对象（是 ${type}）`);
  return decodeEntries(content);
}

module.exports = {
  MODE_FILE,
  MODE_EXEC,
  MODE_TREE,
  encodeEntries,
  decodeEntries,
  sortEntries,
  writeTree,
  readTree,
};
