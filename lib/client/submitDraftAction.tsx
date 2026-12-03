"use client";

import { createRoot } from "react-dom/client";
import type { DraftAction } from "@/types/horizon";

interface UpdateReview {
  id: string;
  object: string;
  recordId: string;
  fields: Record<string, string | number | boolean | null>;
}

function reviewUpdate(review: UpdateReview): Promise<boolean> {
  const mount = document.createElement("div");
  document.body.append(mount);
  const root = createRoot(mount);
  return new Promise(resolve => {
    function finish(approved: boolean) {
      root.unmount();
      mount.remove();
      resolve(approved);
    }
    root.render(
      <dialog className="generation-result" aria-label="Review record update"
        ref={el => { if (el && !el.open) el.showModal(); }}
        onCancel={event => {event.preventDefault();finish(false);}}>
        <header><h2>Review record update</h2></header>
        <div className="generation-body">
          <p>{review.object} · {review.recordId}</p>
          <dl className="my-4 space-y-3">{Object.entries(review.fields).map(([field,value]) =>
            <div key={field}><dt className="font-semibold">{field}</dt>
              <dd className="whitespace-pre-wrap break-words">{value === null ? "Clear this field" :
                value === "" ? "Empty string" : String(value)}</dd></div>
          )}</dl>
          <div className="flex justify-end gap-3">
            <button autoFocus type="button" className="rounded border px-3 py-2" onClick={() => finish(false)}>Cancel</button>
            <button type="button" className="rounded border px-3 py-2 font-semibold" onClick={() => finish(true)}>Save these changes</button>
          </div>
        </div>
      </dialog>
    );
  });
}

export async function submitDraftAction(action: DraftAction, confirm = reviewUpdate): Promise<Response | null> {
  const post = (reviewId?: string) => fetch("/api/actions", {
    method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({action,reviewId}),
  });
  const response = await post();
  if (response.status !== 202) return response;
  const {review} = await response.json() as {review: UpdateReview};
  if (!review?.id || review.object !== action.target_object || review.recordId !== action.target_id ||
      !review.fields || !Object.keys(review.fields).length) throw Error("Unable to review the proposed changes.");
  return await confirm(review) ? post(review.id) : null;
}
