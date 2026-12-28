"use strict";

// 暂存区。本实现用 JSON 而不是 git 的二进制 index 格式：
// 格式本身不是本项目要复现的部分（对象格式才是），JSON 更好读好测。

const fs = require("node:fs");
const path = require("node:path");

function indexPath(gitDir) {
  return path.join(gitDir, "index.json");
}

function emptyIndex() {
  return { version: 1, entries: {} };
}

function readIndex(gitDir) {
  const file = indexPath(gitDir);
  if (!fs.existsSync(file)) return emptyIndex();
  const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
  if (!parsed || typeof parsed.entries !== "object") return emptyIndex();
  return { version: 1, entries: parsed.entries };
}

function writeIndex(gitDir, index) {
  fs.mkdirSync(gitDir, { recursive: true });
  const file = indexPath(gitDir);
  const temporary = `${file}.tmp${process.pid}`;
  fs.writeFileSync(temporary, `${JSON.stringify(index, null, 2)}\n`, "utf8");
  fs.renameSync(temporary, file);
}

/** 按路径分段建树；paths 是已排序的 "a/b/c" 形式。 */
function buildTreeEntries(gitDir, entries, writeTree) {
  const groups = new Map();
  const leaves = [];
  for (const [filePath, meta] of Object.entries(entries)) {
    const slash = filePath.indexOf("/");
    if (slash === -1) {
      leaves.push({ name: filePath, mode: meta.mode, id: meta.id, isTree: false });
      continue;
    }
    const head = filePath.slice(0, slash);
    if (!groups.has(head)) groups.set(head, {});
    groups.get(head)[filePath.slice(slash + 1)] = meta;
  }

  const result = [...leaves];
  for (const [name, subEntries] of groups) {
    const id = buildTreeEntries(gitDir, subEntries, writeTree);
    result.push({ name, mode: "40000", id, isTree: true });
  }
  return writeTree(gitDir, result);
}

module.exports = { indexPath, emptyIndex, readIndex, writeIndex, buildTreeEntries };
