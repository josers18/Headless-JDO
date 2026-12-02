import { dispatchRead, DispatchReadError } from "@/lib/mcp/jdoOperations";
export interface ModelChoice { id: string; label: string }

export { DispatchReadError as ModelCatalogError };

interface CatalogRow {
  name: string;
  label: string;
  namespace?: string;
  status: string;
  visibility: string;
  capability: string;
}

export async function loadModelCatalog(token: string, readPage = dispatchRead): Promise<ModelChoice[]> {
  const path = "/services/data/v68.0/ssot/machine-learning/configured-models";
  const models = new Map<string, ModelChoice>();
  let offset = 0;
  for (;;) {
    const page = await readPage(token,path,{modelType:"Generative",capabilities:"ChatCompletion",limit:"100",offset:String(offset)});
    const rows = page.configuredModels as CatalogRow[];
    const totalSize = Number(page.totalSize);
    if (!Array.isArray(rows)) throw new Error("Unexpected model catalog response.");
    for (const row of rows) {
      if (row.status !== "Enabled" || row.visibility !== "Shown" || row.capability !== "ChatCompletion") continue;
      const id = row.namespace ? row.namespace + "__" + row.name : row.name;
      models.set(id, { id, label: row.label || id });
    }
    offset += rows.length;
    if (!page.nextPageUrl && offset >= totalSize) break;
    if (!rows.length || !Number.isFinite(totalSize) || offset > totalSize) throw new Error("Incomplete model catalog.");
  }
  return Array.from(models.values()).sort((a, b) => a.label.localeCompare(b.label));
}
