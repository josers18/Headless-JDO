import { notFound, redirect } from "next/navigation";
import { ensureFreshToken } from "@/lib/salesforce/token";
import { publishedPrepArticle } from "@/lib/salesforce/prepMaterials";

export const dynamic = "force-dynamic";

export default async function MaterialPage({ params, searchParams }: { params: Promise<{ key: string }>; searchParams: Promise<{channel?: string}> }) {
  const token = await ensureFreshToken();
  if (!token) redirect("/");
  const { key } = await params;
  const item = await publishedPrepArticle(token.access_token, key, (await searchParams).channel);
  if (!item) notFound();
  return <main className="mx-auto max-w-prose space-y-5 px-6 py-12">
    <h1 className="text-2xl">{item.title}</h1><p>{item.text}</p>
    {item.publicUrl && <a className="underline" href={item.publicUrl} rel="noreferrer">Open published resource</a>}
  </main>;
}
