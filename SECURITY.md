# Security

Report vulnerabilities privately with GitHub's "Report a vulnerability" (private advisory) on this repository. Do not open a public issue for an unpatched vulnerability. We aim to acknowledge within 3 days.

## Threat model

- **ungrant never holds a key and never signs.** A PR that adds a signer, a key upload, a "submit this for you" button, or `eth_sendTransaction` / `author_submitExtrinsic` is a stop, not a feature.
- **Drafts are hostile if altered.** Treat a copied draft as something to inspect in your own wallet before signing. Prefixed notes in the draft say what the call does not undo.
- **RPC and explorer responses are untrusted data.** Genesis and chain id are pinned; a mismatch is a hard fail. Do not follow redirects to a different genesis.
- **This tool cannot recover stolen funds** and does not help if a seed is already compromised.
- **Phishing.** The page has no connect-wallet flow on purpose. A site that asks you to connect in order to "revoke agent approvals" should be treated as hostile.

## Supported versions

Only the latest `main` during v0.
