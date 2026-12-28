"use strict";

// 引用：.git/HEAD 指向 refs/heads/<branch>，分支文件里存 40 位对象 id。
// 故意不压缩引用、不写 packed-refs——保持可读可测。

const fs = require("node:fs");
const path = require("node:path");

const ID_PATTERN = /^[0-9a-f]{40}$/;

function headPath(gitDir) {
  return path.join(gitDir, "HEAD");
}

function refPath(gitDir, name) {
  if (!/^[A-Za-z0-9._/-]+$/.test(name) || name.includes("..")) {
    throw new Error(`非法引用名：${name}`);
  }
  return path.join(gitDir, "refs", "heads", ...name.split("/"));
}

function readHead(gitDir) {
  const text = fs.readFileSync(headPath(gitDir), "utf8").trim();
  if (text.startsWith("ref: ")) return { symbolic: text.slice(5).trim(), id: null };
  if (!ID_PATTERN.test(text)) throw new Error(`HEAD 内容非法：${text}`);
  return { symbolic: null, id: text };
}

function writeHead(gitDir, target) {
  fs.writeFileSync(headPath(gitDir), target.startsWith("ref: ") ? `${target}\n` : `${target}\n`, "utf8");
}

function resolveRef(gitDir, name) {
  const file = refPath(gitDir, name);
  if (!fs.existsSync(file)) return null;
  const id = fs.readFileSync(file, "utf8").trim();
  if (!ID_PATTERN.test(id)) throw new Error(`引用 ${name} 内容非法：${id}`);
  return id;
}

function writeRef(gitDir, name, id) {
  if (!ID_PATTERN.test(id)) throw new Error(`非法对象 id：${id}`);
  const file = refPath(gitDir, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${id}\n`, "utf8");
}

function listBranches(gitDir) {
  const root = path.join(gitDir, "refs", "heads");
  if (!fs.existsSync(root)) return [];
  const names = [];
  const walk = (dir, prefix) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(path.join(dir, entry.name), relative);
      else names.push(relative);
    }
  };
  walk(root, "");
  return names.sort();
}

/** 当前分支名；HEAD 直接指向提交时返回 null。 */
function currentBranch(gitDir) {
  const head = readHead(gitDir);
  return head.symbolic ? head.symbolic.replace(/^refs\/heads\//, "") : null;
}

/** HEAD 指向的提交 id；还没有提交时返回 null。 */
function headCommit(gitDir) {
  const head = readHead(gitDir);
  if (head.id) return head.id;
  return resolveRef(gitDir, head.symbolic.replace(/^refs\/heads\//, ""));
}

module.exports = {
  ID_PATTERN,
  readHead,
  writeHead,
  resolveRef,
  writeRef,
  listBranches,
  currentBranch,
  headCommit,
  refPath,
};
