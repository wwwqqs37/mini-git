# mini-git

从零实现的 Git 核心子集：对象存储、暂存区、树、提交、分支、日志、状态。零依赖，只用 Node 内置模块。

**对象格式与真实 git 逐字节兼容**——这不是自证，测试里让真实 git 当裁判：

- 每个文件的 blob id 与 `git hash-object` 一致
- 整棵树（含多层子目录）的 id 与 `git write-tree` 一致
- 提交对象的 id 与 `git commit-tree` 一致（固定作者与时间）
- 真实 git 能读出本仓库写下的对象：`git log`、`git ls-tree -r`、`git cat-file -p` 都正常，`git fsck` 干净

## 快速开始

```bash
mini-git init                          # 建仓库（默认分支 main）
mini-git add README.md src/main.js     # 进暂存区
mini-git commit -m "first commit"      # 用暂存区建树并提交
mini-git log                           # 从 HEAD 往回打印
mini-git status                        # 暂存 / 未暂存 / 未跟踪
mini-git cat-file <id>                 # 打印对象
mini-git ls-tree <id>                  # 列出一棵树（含子目录）
mini-git branch feature --checkout     # 新建并切换分支
```

通用选项：`-C <目录>`、`--author <名> <邮箱>`、`--timestamp <秒>`、`--tz <+0800>`。
用 `node bin/minigit.js <命令>` 免安装运行。

## 对象格式

对象 id = `sha1("<type> <字节数>\0<内容>")`，长度按**字节**算（不是字符）。
对象以 zlib 压缩后写到 `.git/objects/ab/cdef…`，写入用「临时文件 + 改名」，中途被杀不会留下半个对象。

### 树条目

```
<mode> <name>\0<20 字节二进制 id>      逐条拼接
```

排序规则是 git 的关键细节：**目录条目按 `name + "/"` 参与比较**。
所以 `a.txt` 排在目录 `a` 之前——因为 `.`(0x2E) < `/`(0x2F)。文件之间按字节序，大写字母排在小写之前。

### 提交

```
tree <id>
parent <id>        （0 或多行）
author <name> <email> <timestamp> <tz>
committer <name> <email> <timestamp> <tz>

<消息>
```

消息末尾缺换行会自动补上，已有换行不会重复补。

## 一致性保证

- 对象不可变：同一内容永远得到同一 id，写入是幂等的。
- 读对象时校验声明长度与实际长度，不符直接抛错——被截断或损坏的对象不会静默通过。
- 没有改动（树与父提交相同）时拒绝提交，`allowEmpty` 才放行。
- `log` 按父提交链往回走并带 `seen` 集合，遇到环不会死循环。

## 目录结构

```
src/hash.js      对象 id 与头部格式
src/objects.js   松散对象存储（zlib + 原子写入）
src/tree.js      树条目编解码与 git 排序规则
src/commit.js    提交对象编解码
src/index.js     暂存区（JSON）
src/refs.js      HEAD / refs/heads
src/repo.js      init / add / rm / commit / log / status / branch / cat-file / ls-tree
bin/minigit.js   CLI
test/            6 组测试，其中 compat.test.js 让真实 git 当裁判
```

暂存区用 JSON 而不是 git 的二进制 index 格式：格式本身不是本项目要复现的部分（对象格式才是），JSON 更好读好测。

## 测试

```bash
npm test          # node --test
```

37 个用例，全部通过。`test/compat.test.js` 在找不到 git 的机器上会自动整组跳过。

## 已知限制

- 暂存区是 JSON，真实 git 不认这个 index 格式（对象格式它认）。
- 只支持普通文件，不支持符号链接、子模块；可执行位按 POSIX 权限位判断，Windows 上恒为普通文件。
- 只支持线性历史 + 单个父提交，不支持 merge、tag、rebase、stash。
- 没有 packfile，没有增量传输，没有 `.gitignore` 处理（`status` 只跳过 `.git` 与 `node_modules`）。
- 没有内容协商与远程协议：`clone` / `push` / `fetch` 都不存在。

## 许可证

MIT
