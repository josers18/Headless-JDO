import type { SemanticModelProfile } from "@/lib/analyze/types";
import { BusinessPreferencesPanel } from "./BusinessPreferencesPanel";

/**
 * Server-rendered model profile block. Sits at the top of
 * /analyze/[modelId]. Shows label, description, categories, and the
 * model's "business preferences" hint string when present.
 *
 * Per Q-T2-2-a = C: rendered server-side so first paint is complete
 * (no loading shimmer for the profile itself). The slower metrics
 * fetch runs client-side in ModelMetricsPills.
 */
export function ModelHeader({ profile }: { profile: SemanticModelProfile }) {
  return (
    <section>
      <span className="label">Semantic model</span><h2>{profile.label}</h2>
      {profile.description && <p>{profile.description}</p>}
      <details><summary>Model definition</summary><dl className="facts">
        <div><dt>API name</dt><dd>{profile.apiName}</dd></div>
        {profile.dataspace && <div><dt>Dataspace</dt><dd>{profile.dataspace}</dd></div>}
        {!!profile.categories.length && <div><dt>Categories</dt><dd>{profile.categories.join(", ")}</dd></div>}
        {profile.lastModifiedDate && <div><dt>Updated</dt><dd>{new Date(profile.lastModifiedDate).toLocaleDateString()}</dd></div>}
      </dl></details>
      {profile.businessPreferences && (
        <BusinessPreferencesPanel value={profile.businessPreferences} />
      )}
    </section>
  );
}
