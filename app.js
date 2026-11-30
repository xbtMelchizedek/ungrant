// Browser front for ungrant. No wallet connect, no signing, no key storage.

const $ = (id) => document.getElementById(id);

const state = { report: null };

function setVerdict(kind, tone, headline, body) {
  const box = $("verdict");
  box.className = "verdict " + kind;
  $("verdictTone").textContent = tone;
  $("verdictHeadline").textContent = headline;
  $("verdictBody").textContent = body;
}

function short(v, n = 10) {
  const s = String(v || "");
  if (s.length <= n * 2) return s;
  return s.slice(0, n) + "…" + s.slice(-6);
}

function render(report) {
  state.report = report;
  const live = report.rows || [];
  const history = report.history || [];
  const caveats = report.caveats || [];
  $("liveCount").textContent = String(live.length);
  if (!live.length) {
    $("table").innerHTML = `<p class="empty">nothing live to revoke</p>`;
    setVerdict("ok", "Clear", "Nothing live to revoke.", report.balances
      ? `Reserved ${report.balances.reserved_flop ?? "0"} on ${report.chain}.`
      : `No live rows on ${report.chain}.`);
  } else {
    const flagged = live.filter((r) => r.flags?.length).length;
    setVerdict(
      flagged ? "warn" : "ok",
      flagged ? "Flags" : "Live",
      `${live.length} live permission${live.length === 1 ? "" : "s"}.`,
      `${report.drafts?.length ?? 0} unsigned draft${(report.drafts?.length ?? 0) === 1 ? "" : "s"} ready to copy. Sign nothing here.`,
    );
    $("table").innerHTML = `<table><thead><tr>
      <th>Kind</th><th>What</th><th>Granted to</th><th>Amount</th><th>Flags</th><th>Draft</th>
    </tr></thead><tbody>${live.map(rowHtml).join("")}</tbody></table>`;
  }
  $("historyCard").hidden = history.length === 0;
  $("historyCount").textContent = String(history.length);
  $("history").innerHTML = history.length
    ? `<table><thead><tr><th>Channel</th><th>Miner</th><th>State</th><th>Note</th></tr></thead><tbody>${history
        .map((h) => `<tr><td class="mono">${short(h.channel || h.id)}</td><td class="mono">${short(h.grantee || h.miner || "")}</td><td>${h.state || ""}</td><td>${escapeHtml(h.note || h.lastLedgerStatus || "")}</td></tr>`)
        .join("")}</tbody></table>`
    : "";
  $("caveatCard").hidden = caveats.length === 0;
  $("caveats").innerHTML = caveats.map((c) => `<li>${escapeHtml(c)}</li>`).join("");
  $("table").querySelectorAll("[data-copy]").forEach((btn) => {
    btn.addEventListener("click", () => copyDraft(btn.getAttribute("data-copy")));
  });
}

function rowHtml(r) {
  const flags = (r.flags || []).map((f) => `<span>${escapeHtml(f)}</span>`).join("") || "—";
  const draftBtn = r.draft ? `<button type="button" class="copy" data-copy="${escapeAttr(JSON.stringify(r.draft))}">copy draft</button>` : "—";
  return `<tr>
    <td>${escapeHtml(r.kind)}</td>
    <td class="mono">${escapeHtml(short(r.subject, 12))}</td>
    <td class="mono">${escapeHtml(short(r.grantee, 12))}</td>
    <td>${escapeHtml(r.amountLabel || r.amount || "")}</td>
    <td class="flags">${flags}</td>
    <td>${draftBtn}</td>
  </tr>`;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function escapeAttr(s) {
  return escapeHtml(s);
}

async function copyDraft(json) {
  try {
    await navigator.clipboard.writeText(json);
    setVerdict("ok", "Copied", "Unsigned draft copied.", "Paste it into your own wallet or flop CLI. This page did not sign it.");
  } catch {
    setVerdict("warn", "Copy failed", "Clipboard is blocked.", "Select the pasted CLI output instead.");
  }
}

async function loadExample() {
  const res = await fetch("examples/flop-demo.json");
  if (!res.ok) throw new Error("example file is not on this host yet");
  return res.json();
}

async function tryBase(address) {
  const url = `https://base.blockscout.com/api/v2/addresses/${address}/allowances`;
  const res = await fetch(url, { headers: { accept: "application/json" } });
  if (!res.ok) throw new Error(`Blockscout HTTP ${res.status}. Paste a CLI report instead.`);
  const body = await res.json();
  const items = body.items || body.allowances || [];
  const rows = [];
  for (const it of items) {
    const token = it.token?.address || it.token_address || it.address;
    const spender = it.spender?.hash || it.spender?.address || it.spender;
    if (!token || !spender) continue;
    rows.push({
      kind: "erc20",
      subject: it.token?.symbol || token,
      grantee: spender,
      amount: String(it.value ?? it.allowance ?? it.amount ?? ""),
      amountLabel: String(it.value ?? it.allowance ?? it.amount ?? ""),
      flags: [],
      live: true,
      draft: {
        kind: "erc20.approve",
        ready: true,
        note: "Browser list is explorer-sourced and not always re-checked with eth_call (CORS). Prefer the CLI for a live confirmation and a full unsigned payload.",
        args: { token, spender, amount: "0", chainId: 8453 },
      },
    });
  }
  return {
    ok: true,
    readOnly: true,
    signed: false,
    chain: "base",
    address,
    rows,
    drafts: rows.map((r) => r.draft),
    history: [],
    caveats: [
      "This browser path lists Blockscout allowances only. It does not re-read allowance() unless you run the CLI. Permit2 sub-approvals, ERC-7579 modules, and spend permissions need the CLI.",
    ],
  };
}

$("form").addEventListener("submit", async (e) => {
  e.preventDefault();
  setVerdict("idle", "Reading", "Working…", "Public endpoints only.");
  try {
    const paste = $("paste").value.trim();
    if (paste) {
      render(JSON.parse(paste));
      return;
    }
    const chain = $("chain").value;
    const address = $("address").value.trim();
    if (!address) throw new Error("Enter an address, paste a report, or load the demo.");
    if (chain === "base") {
      render(await tryBase(address));
      return;
    }
    throw new Error("This browser cannot call the FLOP or Ethereum RPCs reliably. Run: node src/run.js --json … and paste the report.");
  } catch (err) {
    setVerdict("bad", "Error", "Could not build a report.", String(err.message || err));
  }
});

$("example").addEventListener("click", async () => {
  try {
    const report = await loadExample();
    $("chain").value = "flop-testnet";
    $("address").value = report.address || "";
    render(report);
  } catch (err) {
    setVerdict("bad", "Error", "Demo failed to load.", String(err.message || err));
  }
});
