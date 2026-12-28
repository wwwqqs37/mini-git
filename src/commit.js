"use strict";

// 提交对象：tree / parent / author / committer 头，空行，然后是消息。

const { writeObject, readObject } = require("./objects");

function formatIdent(ident) {
  return `${ident.name} <${ident.email}> ${ident.timestamp} ${ident.tz}`;
}

function encodeCommit({ tree, parents = [], author, committer, message }) {
  if (!tree) throw new Error("提交必须指向一棵树");
  const lines = [`tree ${tree}`];
  for (const parent of parents) lines.push(`parent ${parent}`);
  lines.push(`author ${formatIdent(author)}`);
  lines.push(`committer ${formatIdent(committer || author)}`);
  const body = String(message);
  const normalized = body.endsWith("\n") ? body : `${body}\n`;
  return Buffer.from(`${lines.join("\n")}\n\n${normalized}`, "utf8");
}

function decodeCommit(content) {
  const text = content.toString("utf8");
  const separator = text.indexOf("\n\n");
  const headerText = separator === -1 ? text : text.slice(0, separator);
  const message = separator === -1 ? "" : text.slice(separator + 2);
  const commit = { tree: null, parents: [], author: null, committer: null, message };

  for (const line of headerText.split("\n")) {
    if (line.startsWith("tree ")) commit.tree = line.slice(5).trim();
    else if (line.startsWith("parent ")) commit.parents.push(line.slice(7).trim());
    else if (line.startsWith("author ")) commit.author = line.slice(7);
    else if (line.startsWith("committer ")) commit.committer = line.slice(10);
  }
  if (!commit.tree) throw new Error("提交对象缺少 tree 头");
  return commit;
}

function writeCommit(gitDir, fields) {
  return writeObject(gitDir, "commit", encodeCommit(fields));
}

function readCommit(gitDir, id) {
  const { type, content } = readObject(gitDir, id);
  if (type !== "commit") throw new Error(`${id} 不是提交对象（是 ${type}）`);
  return { id, ...decodeCommit(content) };
}

module.exports = { encodeCommit, decodeCommit, writeCommit, readCommit, formatIdent };
