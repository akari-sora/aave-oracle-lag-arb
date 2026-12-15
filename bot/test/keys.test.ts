// keys.ts 的離線測試：不連網、不碰真的錢包。
// 用到的私鑰和助記詞都是公開的測試向量（私鑰 = 1、BIP39 全零熵），不要換成任何真的金鑰。
import assert from "node:assert/strict";
import { createCipheriv, pbkdf2Sync, randomBytes, scryptSync } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { concat, keccak256, toHex, type Hex } from "viem";

process.env.BOT_LANG = "en"; // 錯誤訊息固定用英文比對

const { accountFor, candidatePaths, cleanInput, decryptKeystore, parseSecret } = await import("../keys.ts");

const KEY_ONE = `0x${"0".repeat(63)}1` as Hex; // 私鑰 1，地址是公開已知的
const ADDR_ONE = "0x7E5F4552091A69125d5DfCb7b8C2659029395Bdf";
const ABANDON = `${"abandon ".repeat(11)}about`; // BIP39 全零熵的英文助記詞
const ADDR_ABANDON = "0x9858EfFD232B4033E47d90003D41EC34EcaEda94"; // m/44'/60'/0'/0/0
const noPassword = async () => {
  throw new Error("不該問密碼");
};

/// 在測試裡現做一個 Web3 Secret Storage v3 keystore（參數調小，跑得快）
function makeKeystore(key: Hex, password: string, kdf: "scrypt" | "pbkdf2") {
  const salt = randomBytes(32);
  const iv = randomBytes(16);
  const kdfparams = kdf === "scrypt" ? { dklen: 32, n: 1024, r: 8, p: 1, salt: salt.toString("hex") } : { dklen: 32, c: 1000, prf: "hmac-sha256", salt: salt.toString("hex") };
  const dk = kdf === "scrypt" ? scryptSync(password, salt, 32, { N: 1024, r: 8, p: 1 }) : pbkdf2Sync(password, salt, 1000, 32, "sha256");
  const cipher = createCipheriv("aes-128-ctr", dk.subarray(0, 16), iv);
  const ciphertext = Buffer.concat([cipher.update(Buffer.from(key.slice(2), "hex")), cipher.final()]);
  const mac = keccak256(concat([toHex(dk.subarray(16, 32)), toHex(ciphertext)])).slice(2);
  return { version: 3, crypto: { cipher: "aes-128-ctr", cipherparams: { iv: iv.toString("hex") }, ciphertext: ciphertext.toString("hex"), kdf, kdfparams, mac } };
}

test("cleanInput 去掉貼上控制碼、引號和空白", () => {
  assert.equal(cleanInput("\x1b[200~  hello world \x1b[201~"), "hello world");
  assert.equal(cleanInput(`"'abc'"\n`), "abc");
  assert.equal(cleanInput("a\tb\r\nc"), "a b  c");
  assert.equal(cleanInput("   "), "");
});

test("私鑰：有沒有 0x、大小寫、空白、引號都接受", async () => {
  const body = `${"0".repeat(60)}ABCD`;
  for (const raw of [body, `0x${body}`, `0X${body}`, `  "${body}"  `, `${body.slice(0, 32)} ${body.slice(32)}\n`]) {
    const s = await parseSecret(raw, noPassword);
    assert.equal(s.kind, "privateKey");
    assert.equal(s.kind === "privateKey" && s.key, `0x${body.toLowerCase()}`);
  }
});

test("私鑰長度不對會說有幾個字元", async () => {
  await assert.rejects(parseSecret("0".repeat(63), noPassword), /64 hex characters, this one has 63/);
  await assert.rejects(parseSecret(`0x${"0".repeat(66)}`, noPassword), /this one has 66/);
});

test("沒有輸入會擋下來", async () => {
  await assert.rejects(parseSecret("  \n", noPassword), /No input/);
});

test("助記詞：編號、逗號、換行、大小寫都能整理乾淨", async () => {
  const words = ABANDON.split(" ");
  const inputs = [
    ABANDON,
    ABANDON.toUpperCase(),
    words.join(", "),
    words.map((w, i) => `${i + 1}. ${w}`).join("\n"),
    words.map((w, i) => `${i + 1}) ${w}`).join(" "),
    `"${words.join("\n")}"`,
  ];
  for (const raw of inputs) {
    const s = await parseSecret(raw, noPassword);
    assert.deepEqual(s, { kind: "mnemonic", phrase: ABANDON, language: "English", source: "助記詞" });
  }
});

test("助記詞：中文可以不留空格，日文用全形空白接回去", async () => {
  const zh = await parseSecret(`${"的".repeat(11)}在`, noPassword);
  assert.equal(zh.kind === "mnemonic" && zh.phrase, `${"的 ".repeat(11)}在`);
  const ja = await parseSecret(`${"あいこくしん ".repeat(11)}あおぞら`, noPassword);
  // 單字表裡的濁音是拆開的寫法（NFKD），比對前先合起來
  assert.equal(ja.kind === "mnemonic" && ja.phrase.normalize("NFC"), `${"あいこくしん　".repeat(11)}あおぞら`.normalize("NFC"));
  assert.equal(ja.kind === "mnemonic" && ja.language, "Japanese");
});

test("助記詞：字數不對、檢查碼不對、拼錯都有說明", async () => {
  await assert.rejects(parseSecret("abandon abandon abandon", noPassword), /should be 12, 15, 18, 21 or 24 words, got 3/);
  await assert.rejects(parseSecret("abandon ".repeat(12), noPassword), /checksum is wrong/);
  await assert.rejects(parseSecret(ABANDON.replace("about", "abuot"), noPassword), /word 12 "abuot" → did you mean "about"\?/);
});

test("accountFor：私鑰和助記詞導出公開已知的地址", async () => {
  assert.equal(accountFor({ kind: "privateKey", key: KEY_ONE, source: "test" }).address, ADDR_ONE);
  const m = await parseSecret(ABANDON, noPassword);
  assert.equal(accountFor(m).address, ADDR_ABANDON);
  // 不同路徑要導出不同地址
  assert.notEqual(accountFor(m, "m/44'/60'/0'/0/1").address, ADDR_ABANDON);
  assert.equal(accountFor({ kind: "privateKey", key: KEY_ONE, source: "test" }, "m/44'/60'/0'/0/1").address, ADDR_ONE);
});

test("candidatePaths：MetaMask 5 個、Ledger Live 2 個，第一個是預設路徑", () => {
  const paths = candidatePaths();
  assert.equal(paths.length, 7);
  assert.equal(paths[0].path, "m/44'/60'/0'/0/0");
  assert.equal(new Set(paths.map((p) => p.path)).size, 7);
  assert.deepEqual(paths.slice(5).map((p) => p.path), ["m/44'/60'/1'/0/0", "m/44'/60'/2'/0/0"]);
});

test("decryptKeystore：scrypt 和 pbkdf2 都解得開，密碼錯會擋", () => {
  for (const kdf of ["scrypt", "pbkdf2"] as const) {
    const ks = makeKeystore(KEY_ONE, "correct horse", kdf);
    assert.equal(decryptKeystore(ks, "correct horse"), KEY_ONE);
    assert.throws(() => decryptKeystore(ks, "wrong"), /Wrong keystore password/);
    // geth 舊版用大寫的 Crypto，MAC 也可能帶 0x 或大寫
    assert.equal(decryptKeystore({ version: 3, Crypto: { ...ks.crypto, mac: `0x${ks.crypto.mac.toUpperCase()}` } }, "correct horse"), KEY_ONE);
  }
});

test("decryptKeystore：不是 v3 或不支援的 kdf 會說清楚", () => {
  assert.throws(() => decryptKeystore({}, "x"), /not v3 format/);
  assert.throws(() => decryptKeystore({ crypto: { cipher: "aes-256-gcm" } }, "x"), /not v3 format/);
  const ks = makeKeystore(KEY_ONE, "pw", "pbkdf2");
  assert.throws(() => decryptKeystore({ crypto: { ...ks.crypto, kdf: "argon2" } }, "pw"), /Unsupported kdf: argon2/);
});

test("parseSecret：給 keystore 檔路徑會問密碼再解開", async () => {
  const dir = mkdtempSync(join(tmpdir(), "keys-test-"));
  try {
    const file = join(dir, "keystore.json");
    writeFileSync(file, JSON.stringify(makeKeystore(KEY_ONE, "pw", "pbkdf2")), { mode: 0o600 });
    let asked = "";
    const s = await parseSecret(file, async (q) => {
      asked = q;
      return "pw";
    });
    assert.deepEqual(s, { kind: "privateKey", key: KEY_ONE, source: file });
    assert.match(asked, /keystore password/);
    await assert.rejects(parseSecret(file, async () => "nope"), /Wrong keystore password/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("parseSecret：找不到的 Foundry 帳戶會報錯", async () => {
  await assert.rejects(parseSecret("foundry:no-such-account-for-tests", noPassword), /Foundry account not found/);
});
