// bot/OracleLagArb.json（部署用的 ABI + bytecode）跟 src/、跟 core.ts 手寫的 ABI 有沒有對上。離線，不用 forge。
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { formatAbiItem } from "viem/utils";
import type { Abi, AbiFunction } from "viem";

process.env.BOT_LANG = "en";
const { arbAbi } = await import("../core.ts");

const read = (p: string) => readFileSync(new URL(p, import.meta.url));
const artifact = JSON.parse(read("../OracleLagArb.json").toString("utf8")) as { compiler: string; sourceHash: string; abi: Abi; bytecode: string };

test("artifact 記的 sourceHash 跟現在的 src/ 一樣（改了合約要重新匯出）", () => {
  // 跟 export-artifact.ts、start.ts 的算法一樣：兩個檔依序餵進同一個 sha256
  const h = createHash("sha256");
  for (const p of ["../../src/OracleLagArb.sol", "../../src/interfaces/External.sol"]) h.update(read(p));
  assert.equal(artifact.sourceHash, h.digest("hex"), "src/ 改過了：跑 forge build && node bot/export-artifact.ts");
});

test("artifact 的編譯器版本和 bytecode 格式", () => {
  const solc = readFileSync(new URL("../../foundry.toml", import.meta.url), "utf8").match(/solc_version\s*=\s*"([^"]+)"/)?.[1];
  assert.ok(solc, "foundry.toml 要有 solc_version");
  assert.ok(artifact.compiler.startsWith(`${solc}+`), `artifact 是 ${artifact.compiler} 編的，foundry.toml 寫 ${solc}`);
  assert.match(artifact.bytecode, /^0x([0-9a-f]{2})+$/);
  // EIP-3860：initcode 上限 49,152 bytes
  assert.ok((artifact.bytecode.length - 2) / 2 <= 49_152);
});

test("core.ts 手寫的合約 ABI，每個函式在編譯出來的 ABI 裡都有、簽名和回傳型別相同", () => {
  const compiled = new Map(artifact.abi.filter((i): i is AbiFunction => i.type === "function").map((f) => [formatAbiItem(f), f]));
  const mine = (arbAbi as Abi).filter((i): i is AbiFunction => i.type === "function");
  assert.ok(mine.length > 0);
  for (const f of mine) {
    const sig = formatAbiItem(f);
    const c = compiled.get(sig);
    assert.ok(c, `合約沒有 ${sig}`);
    assert.equal(c.stateMutability, f.stateMutability, `${sig} 的 stateMutability 不同`);
    assert.deepEqual(c.outputs.map((o) => o.type), f.outputs.map((o) => o.type), `${sig} 的回傳型別不同`);
  }
});

test("core.ts 手寫的自訂錯誤，合約裡都有", () => {
  const compiled = new Set(artifact.abi.filter((i) => i.type === "error").map((e) => formatAbiItem(e)));
  for (const e of (arbAbi as Abi).filter((i) => i.type === "error")) assert.ok(compiled.has(formatAbiItem(e)), `合約沒有 ${formatAbiItem(e)}`);
});
