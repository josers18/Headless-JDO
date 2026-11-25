export interface ModelChoice { id: string; label: string }

export class ModelCatalogError extends Error {
  constructor(readonly status: number) {
    super("Model discovery returned HTTP " + status);
  }
}

interface CatalogRow {
  name: string;
  label: string;
  namespace?: string;
  status: string;
  visibility: string;
  capability: string;
}

export async function loadModelCatalog(instance: string, bearer: string): Promise<ModelChoice[]> {
  const path = "/services/data/v68.0/ssot/machine-learning/configured-models";
  const models = new Map<string, ModelChoice>();
  let offset = 0;
  for (;;) {
    const url = new URL(path, instance);
    url.search = new URLSearchParams({ modelType: "Generative", capabilities: "ChatCompletion",
      limit: "100", offset: String(offset) }).toString();
    const res = await fetch(url, { headers: { Authorization: "Bearer " + bearer }, cache: "no-store", signal: AbortSignal.timeout(15000) });
    if (!res.ok) throw new ModelCatalogError(res.status);
    const page = await res.json();
    const rows: CatalogRow[] = page.configuredModels;
    if (!Array.isArray(rows)) throw new Error("Unexpected model catalog response.");
    for (const row of rows) {
      if (row.status !== "Enabled" || row.visibility !== "Shown" || row.capability !== "ChatCompletion") continue;
      const id = row.namespace ? row.namespace + "__" + row.name : row.name;
      models.set(id, { id, label: row.label || id });
    }
    offset += rows.length;
    if (!page.nextPageUrl && offset >= page.totalSize) break;
    if (!rows.length || !Number.isFinite(page.totalSize) || offset > page.totalSize) throw new Error("Incomplete model catalog.");
  }
  return Array.from(models.values()).sort((a, b) => a.label.localeCompare(b.label));
}
