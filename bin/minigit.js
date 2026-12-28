#!/usr/bin/env node
"use strict";

const { Repo } = require("../src/repo");

const HELP = `mini-git —— 从零实现的 Git 核心子集

用法：
  mini-git init [--branch <name>]         在当前目录建仓库
  mini-git add <文件>                      把文件放进暂存区
  mini-git rm <文件>                       从暂存区移除（不动工作区）
  mini-git commit -m <消息>                用暂存区建一棵树并提交
  mini-git log [--limit N]                 从 HEAD 往回打印提交
  mini-git status                          暂存 / 未暂存 / 未跟踪
  mini-git cat-file <id>                   打印对象内容
  mini-git ls-tree <id>                    列出一棵树（含子目录）
  mini-git branch [<name>] [--checkout]    列出或新建分支
  mini-git help

通用选项：
  -C <目录>        在指定目录上操作（默认当前目录）
  --author <名> <邮箱>
  --timestamp <秒> --tz <+0800>
`;

function parseArgs(argv) {
  const flags = { dir: process.cwd(), limit: Infinity, tz: "+0000" };
  const positional = [];
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "-C") flags.dir = argv[++index];
    else if (arg === "--branch") flags.branch = argv[++index];
    else if (arg === "-m" || arg === "--message") flags.message = argv[++index];
    else if (arg === "--limit") flags.limit = Number(argv[++index]);
    else if (arg === "--author") flags.author = { name: argv[++index], email: argv[++index] };
    else if (arg === "--timestamp") flags.timestamp = Number(argv[++index]);
    else if (arg === "--tz") flags.tz = argv[++index];
    else if (arg === "--checkout") flags.checkout = true;
    else if (arg === "--help" || arg === "-h") flags.help = true;
    else positional.push(arg);
  }
  return { command: positional[0], positional: positional.slice(1), flags };
}

function out(text) {
  process.stdout.write(`${text}\n`);
}

function main() {
  const { command, positional, flags } = parseArgs(process.argv.slice(2));
  if (flags.help || !command || command === "help") {
    process.stdout.write(HELP);
    return 0;
  }

  if (command === "init") {
    const repo = Repo.init(flags.dir, { branch: flags.branch || "main" });
    out(`已在 ${repo.gitDir} 初始化仓库（分支 ${repo.currentBranch()}）`);
    return 0;
  }

  const repo = Repo.open(flags.dir);

  switch (command) {
    case "add": {
      if (!positional.length) {
        process.stderr.write("用法：mini-git add <文件>\n");
        return 2;
      }
      for (const target of positional) {
        const staged = repo.add(target);
        out(`已暂存 ${staged.path} -> ${staged.id}`);
      }
      return 0;
    }
    case "rm": {
      if (!positional.length) {
        process.stderr.write("用法：mini-git rm <文件>\n");
        return 2;
      }
      for (const target of positional) out(`已从暂存区移除 ${repo.remove(target)}`);
      return 0;
    }
    case "commit": {
      if (!flags.message) {
        process.stderr.write("用法：mini-git commit -m <消息>\n");
        return 2;
      }
      const id = repo.commit(flags.message, {
        author: flags.author,
        timestamp: flags.timestamp,
        tz: flags.tz,
      });
      out(`[${repo.currentBranch() || "detached"}] ${id}`);
      return 0;
    }
    case "log": {
      const commits = repo.log(flags.limit);
      if (!commits.length) {
        out("还没有提交");
        return 0;
      }
      for (const commit of commits) {
        out(`commit ${commit.id}`);
        out(`Author: ${commit.author}`);
        out("");
        out(`    ${commit.message.trim().split("\n").join("\n    ")}`);
        out("");
      }
      return 0;
    }
    case "status": {
      const status = repo.status();
      out(`On branch ${status.branch || "(detached)"}`);
      for (const [title, rows] of [["Changes to be committed", status.staged], ["Changes not staged", status.unstaged]]) {
        if (!rows.length) continue;
        out(title + ":");
        for (const row of rows) out(`  ${row.change.padEnd(8)} ${row.path}`);
      }
      if (status.untracked.length) {
        out("Untracked files:");
        for (const file of status.untracked) out(`  ${file}`);
      }
      if (!status.staged.length && !status.unstaged.length && !status.untracked.length) out("nothing to commit, working tree clean");
      return 0;
    }
    case "cat-file": {
      if (!positional[0]) {
        process.stderr.write("用法：mini-git cat-file <id>\n");
        return 2;
      }
      const object = repo.catFile(positional[0]);
      out(`type: ${object.type}`);
      if (object.type === "tree") {
        for (const entry of object.entries) out(`${entry.mode} ${entry.isTree ? "tree" : "blob"} ${entry.id}\t${entry.name}`);
      } else if (object.type === "commit") {
        out(`tree ${object.commit.tree}`);
        for (const parent of object.commit.parents) out(`parent ${parent}`);
        out(`author ${object.commit.author}`);
        out(`committer ${object.commit.committer}`);
        out("");
        out(object.commit.message.trimEnd());
      } else {
        process.stdout.write(object.content);
      }
      return 0;
    }
    case "ls-tree": {
      if (!positional[0]) {
        process.stderr.write("用法：mini-git ls-tree <id>\n");
        return 2;
      }
      for (const row of repo.lsTree(positional[0])) {
        out(`${row.mode} ${row.isTree ? "tree" : "blob"} ${row.id}\t${row.path}`);
      }
      return 0;
    }
    case "branch": {
      if (!positional[0]) {
        const current = repo.currentBranch();
        for (const name of repo.branches()) out(`${name === current ? "* " : "  "}${name}`);
        return 0;
      }
      const name = repo.branch(positional[0], { checkout: Boolean(flags.checkout) });
      out(`${flags.checkout ? "已切换到" : "已创建"}分支 ${name}`);
      return 0;
    }
    default:
      process.stderr.write(`未知命令：${command}\n${HELP}`);
      return 2;
  }
}

try {
  process.exit(main());
} catch (error) {
  process.stderr.write(`${error && error.message ? error.message : error}\n`);
  process.exit(1);
}
