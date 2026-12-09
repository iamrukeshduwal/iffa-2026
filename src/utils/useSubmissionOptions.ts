// The cms-hub option lists the film forms share (genres, screen formats,
// countries, languages, open award categories). Kept apart from
// FilmSubmission.utils.ts so that file has no React hooks and server code
// (the chatbot reads the form's rules from it) can import it too.
import { useEffect, useState } from "react";

import type { AwardCategoryOption } from "./FilmSubmission.utils";

// ─── Hook ─────────────────────────────────────────────────────────────────────
interface Option {
  _id: string;
  name: string;
}
interface SubmissionOptions {
  awardCategories: AwardCategoryOption[];
  genres: Option[];
  contentTypes: Option[];
  countries: Option[];
  languages: Option[];
  loading: boolean;
  error: Error | null;
}

export function useSubmissionOptions(baseUrl: string): SubmissionOptions {
  const [awardCategories, setAwardCategories] = useState<AwardCategoryOption[]>([]);
  const [genres, setGenres] = useState<Option[]>([]);
  const [contentTypes, setContentTypes] = useState<Option[]>([]);
  const [countries, setCountries] = useState<Option[]>([]);
  const [languages, setLanguages] = useState<Option[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    let cancelled = false;
    const fetchList = async (path: string): Promise<Option[]> => {
      const res = await fetch(`${baseUrl}/${path}`);
      if (!res.ok) throw new Error(`Failed to fetch ${path}`);
      const json = await res.json();
      const arr = Array.isArray(json?.data)
        ? json.data
        : Array.isArray(json)
          ? json
          : [];
      return arr.map((x: { _id: string; name: string }) => ({
        _id: x._id,
        name: x.name,
      }));
    };
    // `openForSubmission` is re-checked here as well as asked for in the
    // query: an API that predates the flag ignores `?open=true` and returns
    // every category, past years' included.
    const fetchAwardCategories = async (): Promise<AwardCategoryOption[]> => {
      const res = await fetch(`${baseUrl}/award-categories?open=true`);
      if (!res.ok) throw new Error("Failed to fetch award-categories");
      const json = await res.json();
      const arr = Array.isArray(json?.data) ? json.data : [];
      return arr
        .filter((x: { openForSubmission?: boolean }) => x.openForSubmission === true)
        .map((x: AwardCategoryOption & { contentTypeIds?: string[] }) => ({
          _id: x._id,
          name: x.name,
          group: x.group || "Other",
          nomineeType: x.nomineeType || "whole-team",
          contentTypeIds: (x.contentTypeIds ?? []).map(String),
        }));
    };
    (async () => {
      try {
        setLoading(true);
        const [g, ct, lang, ctry, awards] = await Promise.all([
          fetchList("genres"),
          fetchList("content-types"),
          fetchList("languages"),
          fetchList("countries"),
          fetchAwardCategories(),
        ]);
        if (cancelled) return;
        setAwardCategories(awards);
        setGenres(g);
        setContentTypes(ct);
        setLanguages(lang);
        setCountries(ctry);
      } catch (err) {
        if (!cancelled) setError(err as Error);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [baseUrl]);

  return { awardCategories, genres, contentTypes, countries, languages, loading, error };
}
