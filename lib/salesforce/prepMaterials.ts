import { invoke } from "@/lib/mcp/jdoOperations";

export interface PrepMaterial {
  title: string;
  excerpt: string;
  url: string;
  publicUrl?: string;
}

function plainText(value: unknown) {
  if (typeof value !== "string") return "";
  return value.replace(/<[^>]*>/g, " ").replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&")
    .replace(/\s+/g, " ").trim();
}

function publicLink(value: unknown) {
  if (typeof value !== "string") return "";
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : "";
  } catch { return ""; }
}

interface PublishedItem {
  contentKey?: string;
  title?: string;
  unauthenticatedUrl?: string;
  contentBody?: Record<string, unknown>;
}

export const validChannelId = (value: string) => /^0ap[a-zA-Z0-9]{12}(?:[a-zA-Z0-9]{3})?$/.test(value);

function approvedChannel() {
  const channelId = process.env.HORIZON_APPROVED_CMS_CHANNEL_ID?.trim();
  const keys = [...new Set((process.env.HORIZON_APPROVED_CMS_CONTENT_KEYS ?? "").split(",").map(s => s.trim()).filter(Boolean))];
  if (!channelId || !keys.length) return null;
  if (!validChannelId(channelId) || keys.length > 50) {
    throw Error("Invalid CMS material configuration.");
  }
  return { channelId, keys };
}

function articleText(item: PublishedItem) {
  const body = item.contentBody ?? {};
  return ["body", "BlogDetail", "sfdc_cms:body", "summary", "sfdc_cms:summary", "description", "excerpt"]
    .map(field => plainText(body[field])).find(Boolean) ?? "";
}

export async function prepChannels(token: string, page: number, signal: AbortSignal) {
  if (approvedChannel()) return { curated: true, channels: [], more: false };
  const result = await invoke("platform.content-readonly", "get_cms_channels", { page, pageSize: 50 },
    token, signal) as { channels?: Array<{id: string; name: string}>; nextPageUrl?: string };
  if (!Array.isArray(result?.channels)) throw Error("Unexpected CMS channels.");
  return { curated: false, channels: result.channels.filter(ch => validChannelId(ch.id) && ch.name)
    .map(({id, name}) => ({id, name})), more: Boolean(result.nextPageUrl) && result.channels.length === 50 };
}

export async function publishedPrepArticle(token: string, key: string, selectedChannel?: string) {
  const curated = approvedChannel();
  if (curated && !curated.keys.includes(key)) return null;
  const channelId = curated?.channelId ?? selectedChannel;
  if (!channelId || !validChannelId(channelId) || !/^[a-zA-Z0-9_-]{1,128}$/.test(key)) return null;
  const item = await invoke("platform.content-readonly", "get_published_cms_content_item_from_channel", {
    channelId, contentKeyOrId: key, showAbsoluteUrl: true,
  }, token) as PublishedItem;
  if (!item || item.contentKey !== key || !item.title || !articleText(item)) return null;
  return { title: plainText(item.title), text: articleText(item), publicUrl: publicLink(item.unauthenticatedUrl) };
}

export async function findPrepMaterials(token: string, topic: string, signal: AbortSignal, selectedChannel?: string, page = 0) {
  const curated = approvedChannel();
  const channelId = curated?.channelId ?? selectedChannel;
  if (!channelId || !validChannelId(channelId)) throw Error("Select a published channel.");
  const terms = topic.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  let keys = curated?.keys ?? [];
  let more = false;
  if (!curated) {
    if (!terms.length) return { materials: [], more };
    const limit = 10;
    const search = await invoke("platform.content-readonly", "search_content_cms_channels", {
      inputs: [{channelIds: channelId, searchKeyword: [...new Set(terms)].slice(0,10).join(" OR "),
        searchLimit: limit, pageOffset: page * limit, searchLanguage: "en_US", taxonomyExpression: "{}"}],
    }, token, signal) as { content?: Array<{isSuccess: boolean; outputValues?: {
      totalResults: number; searchResults: Array<{managedContentKey: string}>;
    }}> };
    const action = search?.content?.[0];
    const found = action?.outputValues;
    if (!action?.isSuccess || !Array.isArray(found?.searchResults)) throw Error("Unexpected CMS search response.");
    keys = [...new Set(found.searchResults.map(row => row.managedContentKey).filter(Boolean))];
    more = (page + 1) * limit < found.totalResults;
    if (!keys.length) return { materials: [], more };
  }
  const response = await invoke("platform.content-readonly", "get_published_cms_content_from_channel", {
    channelId, contentKeys: keys, includeContentBody: true, showAbsoluteUrl: true, pageSize: keys.length,
  }, token, signal) as { contents?: PublishedItem[] };
  if (!Array.isArray(response?.contents)) throw Error("Unexpected CMS response.");
  const matches = response.contents.flatMap(item => {
    if (!item.contentKey || !keys.includes(item.contentKey)) return [];
    const title = plainText(item.title);
    const publicUrl = publicLink(item.unauthenticatedUrl);
    const url = "/prep/materials/" + encodeURIComponent(item.contentKey) + (curated ? "" : "?channel=" + encodeURIComponent(channelId));
    const text = articleText(item);
    if (!title || !text) return [];
    const haystack = (title + " " + text).toLowerCase();
    const score = terms.filter(term => haystack.includes(term)).length;
    if (curated && !score) return [];
    const firstMatch = terms.map(term => text.toLowerCase().indexOf(term)).filter(index => index >= 0);
    const start = firstMatch.length ? Math.max(0, Math.min(...firstMatch) - 60) : 0;
    const excerpt = (start ? "…" : "") + text.slice(start, start + 280).trim() + (text.length > start + 280 ? "…" : "");
    return [{ score, material: { title, url, excerpt, publicUrl } }];
  });
  return { materials: matches.sort((a,b) => b.score-a.score).map(match => match.material),
    more };
}
