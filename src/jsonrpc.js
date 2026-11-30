// Minimal JSON-RPC POST. Read-only methods only. Refuses send/sign methods.

const BANNED = new Set([
  "eth_sendTransaction",
  "eth_sendRawTransaction",
  "eth_sign",
  "eth_signTransaction",
  "personal_sign",
  "eth_signTypedData",
  "eth_signTypedData_v4",
  "author_submitExtrinsic",
  "author_submitAndWatchExtrinsic",
]);

export async function jsonRpc(url, method, params = [], { fetchImpl = fetch, timeoutMs = 20000, retries = 3 } = {}) {
  if (BANNED.has(method)) throw new Error(`refused json-rpc method ${method}`);
  let last;
  for (let i = 0; i <= retries; i++) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetchImpl(url, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        signal: ctrl.signal,
      });
      if (res.status === 429 || res.status === 503) {
        last = new Error(`rpc http ${res.status} for ${method}`);
        await new Promise((r) => setTimeout(r, 400 * (i + 1)));
        continue;
      }
      if (!res.ok) throw new Error(`rpc http ${res.status} for ${method}`);
      const body = await res.json();
      if (body.error) throw new Error(`rpc ${method}: ${body.error.message || JSON.stringify(body.error)}`);
      return body.result;
    } finally {
      clearTimeout(t);
    }
  }
  throw last || new Error(`rpc ${method} failed`);
}
