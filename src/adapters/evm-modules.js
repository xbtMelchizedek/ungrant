// ERC-7579 modules from ModuleInstalled / ModuleUninstalled logs, confirmed with isModuleInstalled when provided.

import { draftUninstallModule } from "../drafts.js";
import { flagRow, toBig } from "../flags.js";

export function installedModules(logs) {
  const map = new Map();
  for (const log of logs) {
    const topic = String(log.topics?.[0] || "").toLowerCase();
    const data = String(log.data || "0x").replace(/^0x/i, "").padStart(128, "0");
    const typeId = toBig("0x" + data.slice(0, 64));
    const module = "0x" + data.slice(64, 128).slice(-40).toLowerCase();
    const key = `${typeId.toString()}:${module}`;
    if (topic.includes("d21d0b289f126c4b473ea641963e766833c2f13866e4ff480abd787c100ef123")) {
      map.set(key, { moduleTypeId: typeId.toString(), module, installed: true, lastBlock: log.blockNumber });
    } else if (topic.includes("341347516a9de374859dfda710fa4828b2d48cb57d4fbe4c1149612b8e02276e")) {
      map.set(key, { moduleTypeId: typeId.toString(), module, installed: false, lastBlock: log.blockNumber });
    }
  }
  return [...map.values()].filter((m) => m.installed);
}

export function rowsFromModules({ account, modules = [], confirmations = {}, chainId, nowMs }) {
  const rows = [];
  const caveats = [];
  for (const m of modules) {
    const key = `${m.moduleTypeId}:${m.module}`;
    if (Object.prototype.hasOwnProperty.call(confirmations, key) && confirmations[key] === false) {
      caveats.push(`module ${m.module} has an install event but isModuleInstalled returned false; no uninstall draft`);
      continue;
    }
    const row = {
      id: `erc7579:${account}:${m.module}`,
      kind: "erc7579-module",
      subject: `module type ${m.moduleTypeId}`,
      grantee: m.module,
      live: true,
      hasCode: true,
      spenderVerified: false,
      draft: draftUninstallModule({
        account,
        moduleTypeId: m.moduleTypeId,
        module: m.module,
        chainId,
      }),
    };
    row.flags = flagRow(row, nowMs);
    rows.push(row);
  }
  return { rows, caveats };
}
