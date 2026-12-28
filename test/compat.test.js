"use strict";

// 与真实 git 交叉验证：对象格式正确与否不能靠自证，这里让真实 git 来当裁判。
// 找不到 git 时整组跳过。

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { Repo } = require("../src/repo");

const GIT = (() => {
  const probe = spawnSync("git", ["--version"], { encoding: "utf8" });
  return probe.status === 0 ? "git" : null;
})();

const SKIP = GIT ? false : "本机没有 git，跳过交叉验证";

// 空配置文件：隔离本机全局/系统配置（尤其是 core.autocrlf 与各种 filter）。
// 不能用 os.devNull——Windows 上是 \\.\nul，git 打不开。
let emptyConfig = null;
function getEmptyConfig() {
  if (emptyConfig) return emptyConfig;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mini-git-cfg-"));
  emptyConfig = path.join(dir, "gitconfig");
  fs.writeFileSync(emptyConfig, "", "utf8");
  process.on("exit", () => {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch (_error) {
      /* 清理失败不影响测试结论 */
    }
  });
  return emptyConfig;
}

function git(cwd, args, env = {}) {
  const config = getEmptyConfig();
  const result = spawnSync(GIT, args, {
    cwd,
    encoding: "utf8",
    env: { ...process.env, GIT_CONFIG_GLOBAL: config, GIT_CONFIG_SYSTEM: config, ...env },
  });
  if (result.status !== 0) {
    throw new Error(`git ${args.join(" ")} 失败：${result.stderr || result.stdout}`);
  }
  return result.stdout.trim();
}

const FILES = {
  "README.md": "# demo\n",
  "src/main.js": "console.log('hi');\n",
  "src/util/helper.js": "module.exports = 1;\n",
  "docs/guide/intro.txt": "nested text\n",
  "empty.txt": "",
};

function makeWorktree(dir) {
  for (const [relative, content] of Object.entries(FILES)) {
    const file = path.join(dir, relative);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content, "utf8");
  }
}

function setup(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "mini-git-compat-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const mine = path.join(root, "mine");
  const real = path.join(root, "real");
  fs.mkdirSync(mine);
  fs.mkdirSync(real);
  makeWorktree(mine);
  makeWorktree(real);
  return { root, mine, real };
}

test("blob 的对象 id 与 git hash-object 一致", { skip: SKIP }, (t) => {
  const { mine, real } = setup(t);
  const repo = Repo.init(mine);
  for (const relative of Object.keys(FILES)) {
    const staged = repo.add(relative);
    const expected = git(real, ["hash-object", relative]);
    assert.equal(staged.id, expected, `${relative} 的 blob id 不一致`);
  }
});

test("整棵树的 id 与 git write-tree 一致（含多层子目录）", { skip: SKIP }, (t) => {
  const { mine, real } = setup(t);
  const repo = Repo.init(mine);
  for (const relative of Object.keys(FILES)) repo.add(relative);
  const myTree = repo.writeTree();

  git(real, ["init", "-q"]);
  git(real, ["config", "core.autocrlf", "false"]);
  git(real, ["config", "user.name", "Tester"]);
  git(real, ["config", "user.email", "t@example.com"]);
  git(real, ["add", "-A"]);
  const realTree = git(real, ["write-tree"]);

  assert.equal(myTree, realTree);
});

test("提交对象的 id 与 git commit-tree 一致（固定作者与时间）", { skip: SKIP }, (t) => {
  const { mine, real } = setup(t);
  const repo = Repo.init(mine);
  for (const relative of Object.keys(FILES)) repo.add(relative);
  const tree = repo.writeTree();
  const id = repo.commit("initial commit", {
    author: { name: "Tester", email: "t@example.com" },
    timestamp: 1700000000,
    tz: "+0000",
  });

  git(real, ["init", "-q"]);
  git(real, ["config", "core.autocrlf", "false"]);
  git(real, ["config", "user.name", "Tester"]);
  git(real, ["config", "user.email", "t@example.com"]);
  git(real, ["add", "-A"]);
  const realTree = git(real, ["write-tree"]);
  const realCommit = git(real, ["commit-tree", realTree, "-m", "initial commit"], {
    GIT_AUTHOR_NAME: "Tester",
    GIT_AUTHOR_EMAIL: "t@example.com",
    GIT_AUTHOR_DATE: "1700000000 +0000",
    GIT_COMMITTER_NAME: "Tester",
    GIT_COMMITTER_EMAIL: "t@example.com",
    GIT_COMMITTER_DATE: "1700000000 +0000",
  });

  assert.equal(tree, realTree);
  assert.equal(id, realCommit);
});

test("真实 git 能读出本仓库写下的对象", { skip: SKIP }, (t) => {
  const { mine } = setup(t);
  const repo = Repo.init(mine);
  for (const relative of Object.keys(FILES)) repo.add(relative);
  const commitId = repo.commit("readable by git", {
    author: { name: "Tester", email: "t@example.com" },
    timestamp: 1700000000,
    tz: "+0000",
  });

  assert.equal(git(mine, ["cat-file", "-t", commitId]), "commit");
  assert.match(git(mine, ["cat-file", "-p", commitId]), /^tree [0-9a-f]{40}$/m);
  assert.equal(git(mine, ["rev-parse", "HEAD"]), commitId);

  const treeId = git(mine, ["rev-parse", `${commitId}^{tree}`]);
  const listing = git(mine, ["ls-tree", "-r", "--name-only", treeId]).split("\n").sort();
  assert.deepEqual(listing, Object.keys(FILES).sort());
  assert.equal(git(mine, ["fsck", "--no-progress", "--no-dangling"]).includes("error"), false);
});
