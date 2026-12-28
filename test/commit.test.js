"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { encodeCommit, decodeCommit } = require("../src/commit");

const TREE = "1".repeat(40);
const PARENT = "2".repeat(40);
const IDENT = { name: "Tester", email: "t@example.com", timestamp: 1700000000, tz: "+0800" };

test("提交的文本格式符合 git", () => {
  const content = encodeCommit({ tree: TREE, parents: [], author: IDENT, message: "first" });
  assert.equal(
    content.toString("utf8"),
    `tree ${TREE}\nauthor Tester <t@example.com> 1700000000 +0800\ncommitter Tester <t@example.com> 1700000000 +0800\n\nfirst\n`,
  );
});

test("消息末尾自动补换行，已有换行不重复补", () => {
  const withNewline = encodeCommit({ tree: TREE, author: IDENT, message: "msg\n" });
  const withoutNewline = encodeCommit({ tree: TREE, author: IDENT, message: "msg" });
  assert.deepEqual(withNewline, withoutNewline);
  assert.equal(withNewline.toString("utf8").endsWith("msg\n"), true);
});

test("编解码往返一致，多个父提交都保留", () => {
  const content = encodeCommit({
    tree: TREE,
    parents: [PARENT, "3".repeat(40)],
    author: IDENT,
    committer: { ...IDENT, name: "Other" },
    message: "merge\n\nwith body\n",
  });
  const decoded = decodeCommit(content);
  assert.equal(decoded.tree, TREE);
  assert.deepEqual(decoded.parents, [PARENT, "3".repeat(40)]);
  assert.equal(decoded.author, "Tester <t@example.com> 1700000000 +0800");
  assert.equal(decoded.committer, "Other <t@example.com> 1700000000 +0800");
  assert.equal(decoded.message, "merge\n\nwith body\n");
});

test("committer 缺省时与 author 相同", () => {
  const decoded = decodeCommit(encodeCommit({ tree: TREE, author: IDENT, message: "m" }));
  assert.equal(decoded.committer, decoded.author);
});

test("缺少 tree 或缺少 author 时抛错", () => {
  assert.throws(() => encodeCommit({ author: IDENT, message: "m" }), /必须指向一棵树/);
  assert.throws(() => encodeCommit({ tree: TREE, message: "m" }), /Cannot read|undefined/);
  assert.throws(() => decodeCommit(Buffer.from("author x\n\nmsg\n", "utf8")), /缺少 tree/);
});
