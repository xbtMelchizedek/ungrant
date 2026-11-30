import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
const js = readFileSync(new URL("../app.js", import.meta.url), "utf8");

test("page has no wallet-connect or key upload", () => {
  const blob = html + js;
  assert.equal(/walletconnect|connect wallet|private key|seed phrase|eth_sendTransaction|signAndSend/i.test(blob), false);
});

test("page has reduced-motion and focus-visible rules", () => {
  assert.match(css, /prefers-reduced-motion/);
  assert.match(css, /:focus-visible/);
});

test("page explains it never signs", () => {
  assert.match(html, /never signs/i);
  assert.match(html, /not a wallet/i);
});
