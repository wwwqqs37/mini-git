"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { Repo } = require("../src/repo");
const { readCommit } = require("../src/commit");

function tempRepo(t, options) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mini-git-repo-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const repo = Repo.init(dir, options);
  return { dir, repo };
}

function write(dir, relative, content) {
  const file = path.join(dir, relative);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content, "utf8");
  return file;
}

const AUTHOR = { name: "Tester", email: "t@example.com" };
const COMMIT = { author: AUTHOR, timestamp: 1700000000, tz: "+0000" };

test("init 建出 .git 骨架并把 HEAD 指向 main", (t) => {
  const { dir, repo } = tempRepo(t);
  assert.equal(Repo.isRepo(dir), true);
  assert.equal(repo.currentBranch(), "main");
  assert.equal(fs.existsSync(path.join(dir, ".git", "objects")), true);
  assert.equal(fs.existsSync(path.join(dir, ".git", "refs", "heads")), true);
  assert.throws(() => Repo.init(dir), /已经是一个仓库/);
});

test("add / commit / log 走通，并且重开仓库后仍在", (t) => {
  const { dir, repo } = tempRepo(t);
  write(dir, "README.md", "# demo\n");
  write(dir, "src/main.js", "console.log(1);\n");

  const first = repo.add("README.md");
  const second = repo.add(path.join("src", "main.js"));
  assert.equal(first.path, "README.md");
  assert.equal(second.path, "src/main.js");

  const id = repo.commit("first commit", COMMIT);
  const commits = repo.log();
  assert.equal(commits.length, 1);
  assert.equal(commits[0].id, id);
  assert.equal(commits[0].message, "first commit\n");
  assert.equal(commits[0].author, "Tester <t@example.com> 1700000000 +0000");

  const reopened = Repo.open(dir);
  assert.equal(reopened.log().length, 1);
  assert.equal(reopened.currentBranch(), "main");
  assert.deepEqual(
    reopened.lsTree(commits[0].tree).map((row) => row.path).sort(),
    ["README.md", "src", "src/main.js"],
  );
});

test("add 之后 commit 之前可以多次修改文件，只算最后一次", (t) => {
  const { dir, repo } = tempRepo(t);
  write(dir, "a.txt", "one\n");
  repo.add("a.txt");
  write(dir, "a.txt", "two\n");
  const staged = repo.add("a.txt");

  const id = repo.commit("only one entry", COMMIT);
  const commit = readCommit(repo.gitDir, id);
  const rows = repo.lsTree(commit.tree);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].id, staged.id);
  const blob = repo.catFile(rows[0].id);
  assert.equal(blob.content.toString("utf8"), "two\n");
});

test("没有改动时拒绝提交，allowEmpty 才放行", (t) => {
  const { dir, repo } = tempRepo(t);
  write(dir, "a.txt", "x\n");
  repo.add("a.txt");
  repo.commit("first", COMMIT);
  assert.throws(() => repo.commit("again", COMMIT), /没有可提交的改动/);
  const id = repo.commit("again", { ...COMMIT, allowEmpty: true });
  assert.equal(repo.log().length, 2);
  assert.equal(readCommit(repo.gitDir, id).parents.length, 1);
});

test("log 按父提交链往回走，并支持 limit", (t) => {
  const { dir, repo } = tempRepo(t);
  write(dir, "a.txt", "1\n");
  repo.add("a.txt");
  repo.commit("c1", { ...COMMIT, timestamp: 1700000001 });
  write(dir, "a.txt", "2\n");
  repo.add("a.txt");
  repo.commit("c2", { ...COMMIT, timestamp: 1700000002 });
  write(dir, "a.txt", "3\n");
  repo.add("a.txt");
  repo.commit("c3", { ...COMMIT, timestamp: 1700000003 });

  const all = repo.log();
  assert.deepEqual(all.map((commit) => commit.message.trim()), ["c3", "c2", "c1"]);
  assert.deepEqual(repo.log(2).map((commit) => commit.message.trim()), ["c3", "c2"]);
});

test("status 区分暂存、未暂存与未跟踪", (t) => {
  const { dir, repo } = tempRepo(t);
  write(dir, "tracked.txt", "v1\n");
  repo.add("tracked.txt");
  repo.commit("base", COMMIT);

  write(dir, "tracked.txt", "v2\n");
  write(dir, "new.txt", "hello\n");
  repo.add("new.txt");
  write(dir, "untracked.txt", "ignore me\n");

  const status = repo.status();
  assert.equal(status.branch, "main");
  assert.deepEqual(status.staged, [{ path: "new.txt", change: "new" }]);
  assert.deepEqual(status.unstaged, [{ path: "tracked.txt", change: "modified" }]);
  assert.deepEqual(status.untracked, ["untracked.txt"]);
});

test("删除暂存区条目后 status 报 deleted", (t) => {
  const { dir, repo } = tempRepo(t);
  write(dir, "a.txt", "x\n");
  repo.add("a.txt");
  repo.commit("base", COMMIT);
  repo.remove("a.txt");
  const status = repo.status();
  assert.deepEqual(status.staged, [{ path: "a.txt", change: "deleted" }]);
  // remove 只动暂存区、不动工作区，所以文件还在磁盘上，重新变成未跟踪
  assert.deepEqual(status.unstaged, []);
  assert.deepEqual(status.untracked, ["a.txt"]);
});

test("路径穿越与目录被拒绝", (t) => {
  const { dir, repo } = tempRepo(t);
  write(dir, "a.txt", "x\n");
  fs.mkdirSync(path.join(dir, "sub"), { recursive: true });
  assert.throws(() => repo.add("sub"), /只支持添加文件/);
  assert.throws(() => repo.add("../outside.txt"), /路径不存在/);
  assert.throws(() => repo.remove("../outside.txt"), /非法路径/);
});

test("branch 可以新建并切换，HEAD 跟着走", (t) => {
  const { dir, repo } = tempRepo(t);
  write(dir, "a.txt", "x\n");
  repo.add("a.txt");
  repo.commit("base", COMMIT);

  repo.branch("feature", { checkout: true });
  assert.equal(repo.currentBranch(), "feature");
  assert.deepEqual(repo.branches(), ["feature", "main"]);

  write(dir, "a.txt", "y\n");
  repo.add("a.txt");
  repo.commit("on feature", { ...COMMIT, timestamp: 1700000009 });
  assert.equal(repo.log().length, 2);
});

test("catFile 对 blob / tree / commit 给出对应结构", (t) => {
  const { dir, repo } = tempRepo(t);
  write(dir, "a.txt", "hello\n");
  const staged = repo.add("a.txt");
  const commitId = repo.commit("m", COMMIT);

  assert.equal(repo.catFile(staged.id).type, "blob");
  assert.equal(repo.catFile(staged.id).content.toString("utf8"), "hello\n");

  const commit = repo.catFile(commitId).commit;
  assert.equal(commit.message, "m\n");
  const tree = repo.catFile(commit.tree);
  assert.equal(tree.type, "tree");
  assert.deepEqual(tree.entries.map((entry) => entry.name), ["a.txt"]);
});

test("headFiles 列出 HEAD 树里的所有文件", (t) => {
  const { dir, repo } = tempRepo(t);
  write(dir, "a.txt", "1\n");
  write(dir, "sub/b.txt", "2\n");
  repo.add("a.txt");
  repo.add(path.join("sub", "b.txt"));
  repo.commit("m", COMMIT);
  assert.deepEqual(Object.keys(repo.headFiles()).sort(), ["a.txt", "sub/b.txt"]);
});

test("Repo.open 会向上找 .git，找不到抛错", (t) => {
  const { dir, repo } = tempRepo(t);
  write(dir, "deep/nested/file.txt", "x\n");
  const found = Repo.open(path.join(dir, "deep", "nested"));
  assert.equal(found.gitDir, repo.gitDir);

  const outside = fs.mkdtempSync(path.join(os.tmpdir(), "mini-git-outside-"));
  t.after(() => fs.rmSync(outside, { recursive: true, force: true }));
  assert.throws(() => Repo.open(outside), /不是仓库/);
});
