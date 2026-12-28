"use strict";

// 仓库：把对象存储、暂存区、树、提交、引用串成 init / add / commit / log / status。

const fs = require("node:fs");
const path = require("node:path");
const { writeObject, readObject, hasObject } = require("./objects");
const { writeTree, readTree, MODE_FILE, MODE_EXEC } = require("./tree");
const { writeCommit, readCommit } = require("./commit");
const { readIndex, writeIndex, buildTreeEntries } = require("./index");
const refs = require("./refs");

const DEFAULT_BRANCH = "main";

function normalizeRelative(filePath) {
  const normalized = filePath.split(path.sep).join("/").replace(/^\.\//, "");
  if (normalized === "" || normalized.startsWith("/") || normalized.split("/").includes("..")) {
    throw new Error(`非法路径：${filePath}`);
  }
  return normalized;
}

class Repo {
  constructor(workDir, gitDir) {
    this.workDir = workDir;
    this.gitDir = gitDir;
  }

  static init(workDir, { branch = DEFAULT_BRANCH } = {}) {
    const gitDir = path.join(workDir, ".git");
    if (fs.existsSync(gitDir)) throw new Error(`已经是一个仓库：${gitDir}`);
    fs.mkdirSync(path.join(gitDir, "objects"), { recursive: true });
    fs.mkdirSync(path.join(gitDir, "refs", "heads"), { recursive: true });
    fs.writeFileSync(path.join(gitDir, "config"), "[core]\n\trepositoryformatversion = 0\n", "utf8");
    refs.writeHead(gitDir, `ref: refs/heads/${branch}`);
    return new Repo(workDir, gitDir);
  }

  /** 从 workDir 向上找 .git，找不到抛错。 */
  static open(workDir = process.cwd()) {
    let current = path.resolve(workDir);
    for (;;) {
      const gitDir = path.join(current, ".git");
      if (fs.existsSync(path.join(gitDir, "HEAD"))) return new Repo(current, gitDir);
      const parent = path.dirname(current);
      if (parent === current) throw new Error(`不是仓库（从 ${workDir} 向上没找到 .git）`);
      current = parent;
    }
  }

  static isRepo(workDir) {
    return fs.existsSync(path.join(workDir, ".git", "HEAD"));
  }

  add(target) {
    const absolute = path.resolve(this.workDir, target);
    if (!fs.existsSync(absolute)) throw new Error(`路径不存在：${target}`);
    const stat = fs.statSync(absolute);
    if (!stat.isFile()) throw new Error(`目前只支持添加文件：${target}`);

    const relative = normalizeRelative(path.relative(this.workDir, absolute));
    const content = fs.readFileSync(absolute);
    const id = writeObject(this.gitDir, "blob", content);
    const executable = process.platform !== "win32" && (stat.mode & 0o111) !== 0;

    const index = readIndex(this.gitDir);
    index.entries[relative] = { id, mode: executable ? MODE_EXEC : MODE_FILE, size: content.length };
    writeIndex(this.gitDir, index);
    return { path: relative, id };
  }

  remove(target) {
    const relative = normalizeRelative(path.relative(this.workDir, path.resolve(this.workDir, target)));
    const index = readIndex(this.gitDir);
    if (!index.entries[relative]) throw new Error(`暂存区里没有：${relative}`);
    delete index.entries[relative];
    writeIndex(this.gitDir, index);
    return relative;
  }

  writeTree() {
    const index = readIndex(this.gitDir);
    const id = buildTreeEntries(this.gitDir, index.entries, writeTree);
    return id;
  }

  commit(message, { author, timestamp, tz = "+0000", allowEmpty = false } = {}) {
    const tree = this.writeTree();
    const parent = refs.headCommit(this.gitDir);
    if (parent && !allowEmpty) {
      const parentCommit = readCommit(this.gitDir, parent);
      if (parentCommit.tree === tree) {
        throw new Error("没有可提交的改动（树与父提交相同）；确实要提交请传 allowEmpty");
      }
    }

    const ident = author || Repo.defaultIdent();
    const seconds = timestamp === undefined ? Math.floor(Date.now() / 1000) : timestamp;
    const id = writeCommit(this.gitDir, {
      tree,
      parents: parent ? [parent] : [],
      author: { ...ident, timestamp: seconds, tz },
      message,
    });

    const branch = refs.currentBranch(this.gitDir);
    if (branch) refs.writeRef(this.gitDir, branch, id);
    else refs.writeHead(this.gitDir, id);
    return id;
  }

  static defaultIdent() {
    const name = process.env.GIT_AUTHOR_NAME || process.env.USER || "mini-git";
    const email = process.env.GIT_AUTHOR_EMAIL || `${name}@mini-git.local`;
    return { name, email };
  }

  log(limit = Infinity) {
    const commits = [];
    let current = refs.headCommit(this.gitDir);
    const seen = new Set();
    while (current && commits.length < limit && !seen.has(current)) {
      seen.add(current);
      const commit = readCommit(this.gitDir, current);
      commits.push(commit);
      current = commit.parents[0] || null;
    }
    return commits;
  }

  catFile(id) {
    const { type, content } = readObject(this.gitDir, id);
    if (type === "tree") return { type, content, entries: readTree(this.gitDir, id) };
    if (type === "commit") return { type, content, commit: readCommit(this.gitDir, id) };
    return { type, content };
  }

  lsTree(id, prefix = "") {
    const rows = [];
    for (const entry of readTree(this.gitDir, id)) {
      const full = prefix ? `${prefix}/${entry.name}` : entry.name;
      rows.push({ path: full, mode: entry.mode, id: entry.id, isTree: entry.isTree });
      if (entry.isTree) rows.push(...this.lsTree(entry.id, full));
    }
    return rows;
  }

  /** HEAD 那棵树里的所有文件：{ 路径: { id, mode } }。 */
  headFiles() {
    const head = refs.headCommit(this.gitDir);
    if (!head) return {};
    const tree = readCommit(this.gitDir, head).tree;
    const files = {};
    for (const row of this.lsTree(tree)) {
      if (!row.isTree) files[row.path] = { id: row.id, mode: row.mode };
    }
    return files;
  }

  status() {
    const index = readIndex(this.gitDir).entries;
    const head = this.headFiles();
    const staged = [];
    for (const [filePath, meta] of Object.entries(index)) {
      const committed = head[filePath];
      if (!committed) staged.push({ path: filePath, change: "new" });
      else if (committed.id !== meta.id) staged.push({ path: filePath, change: "modified" });
    }
    for (const filePath of Object.keys(head)) {
      if (!index[filePath]) staged.push({ path: filePath, change: "deleted" });
    }

    const unstaged = [];
    const untracked = [];
    for (const relative of this.walkWorktree()) {
      const stagedEntry = index[relative];
      if (!stagedEntry) {
        untracked.push(relative);
        continue;
      }
      const absolute = path.join(this.workDir, relative);
      const currentId = writeObject(this.gitDir, "blob", fs.readFileSync(absolute));
      if (currentId !== stagedEntry.id) unstaged.push({ path: relative, change: "modified" });
    }
    for (const filePath of Object.keys(index)) {
      if (!fs.existsSync(path.join(this.workDir, filePath))) {
        unstaged.push({ path: filePath, change: "deleted" });
      }
    }

    return { branch: refs.currentBranch(this.gitDir), staged, unstaged, untracked };
  }

  walkWorktree(relative = "") {
    const results = [];
    const dir = path.join(this.workDir, relative);
    if (!fs.existsSync(dir)) return results;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === ".git" || entry.name === "node_modules") continue;
      const next = relative ? `${relative}/${entry.name}` : entry.name;
      if (entry.isDirectory()) results.push(...this.walkWorktree(next));
      else if (entry.isFile()) results.push(next);
    }
    return results.sort();
  }

  branch(name, { checkout = false } = {}) {
    const head = refs.headCommit(this.gitDir);
    if (checkout && head) refs.writeRef(this.gitDir, name, head);
    else if (!fs.existsSync(refs.refPath(this.gitDir, name))) {
      if (!head) throw new Error("还没有提交，无法建分支");
      refs.writeRef(this.gitDir, name, head);
    }
    if (checkout) refs.writeHead(this.gitDir, `ref: refs/heads/${name}`);
    return name;
  }

  branches() {
    return refs.listBranches(this.gitDir);
  }

  currentBranch() {
    return refs.currentBranch(this.gitDir);
  }

  hasObject(id) {
    return hasObject(this.gitDir, id);
  }
}

module.exports = { Repo, DEFAULT_BRANCH, normalizeRelative };
