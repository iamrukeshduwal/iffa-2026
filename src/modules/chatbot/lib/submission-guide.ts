import "server-only";

import {
  BLANK_PERSON,
  BLANK_PODCAST_CONTACT,
  WATCH_FORMAT_OPTIONS,
  buildFilmSchema,
  categoryOpenTo,
  contentTypeHidesActors,
  type AwardCategoryOption,
} from "@/utils/FilmSubmission.utils";
import type { Chunk } from "./retrieval";

/**
 * What the bot knows about the film submission form (/submit-film), so it can
 * help a filmmaker fill it in. Nothing here is a hand-kept copy that can go
 * out of date:
 *
 *   - What's required, and the rule for each field, comes from the form's own
 *     validation (buildFilmSchema in src/utils/FilmSubmission.utils.ts). We
 *     "submit" an empty form to it and list what it rejects, in the form's own
 *     words. Change a rule in the form and the bot follows.
 *   - Award categories open for entry, screen formats, genres and languages
 *     come from the same cms-hub calls the form makes, refreshed with the rest
 *     of the bot's knowledge (every 10 minutes). Staff open or close a category
 *     in the CMS and the bot follows.
 *
 * Only the step names and field labels below are written by hand (the form
 * doesn't export them). A field the form adds later still shows up, under its
 * code name; `node src/modules/chatbot/check-links.mjs` warns about it so a
 * label can be added here.
 */

// The form reads NEXT_PUBLIC_SUBMIT_FILM_URL first (SubmitFilmForm.tsx); so do we.
const API_BASE = (
  process.env.NEXT_PUBLIC_SUBMIT_FILM_URL ||
  process.env.NEXT_PUBLIC_API_BASE_URL ||
  ""
).replace(/\/+$/, "");

export const SUBMIT_PAGE = "/submit-film";

/** The form's four steps, in order (STEPS in SubmitFilmForm.tsx). */
const STEPS = [
  "Step 1: Film Information",
  "Step 2: Crew",
  "Step 3: Category nominations",
  "Step 4: Media Links",
];

/** Form field -> [step index, label as shown on the form]. */
export const FIELDS: Record<string, [number, string]> = {
  title: [0, "Film Title"],
  synopsis: [0, "Synopsis"],
  releaseDate: [0, "Release Date"],
  durationHours: [0, "Total Runtime (hours and minutes)"],
  durationMinutes: [0, "Total Runtime (minutes)"],
  contentTypeId: [0, "Screen Format"],
  countryId: [0, "Country of Origin"],
  releaseCountryIds: [0, "Country of Release (one or more)"],
  watchFormats: [0, "Viewing Platform (one or more)"],
  releaseLinkUrl: [0, "Release, Broadcast or Exhibition Link"],
  languageId: [0, "Primary Language"],
  productionHouse: [0, "Production House"],
  distributor: [0, "Distributor"],
  genreIds: [0, "Genres (one or more)"],
  actors: [1, "Actors (lead and supporting)"],
  directors: [1, "Director(s)"],
  producers: [1, "Producer(s)"],
  writers: [1, "Other credits (DOP, Editor, Writer, Music...)"],
  nominations: [2, "Award categories you enter, and who you nominate in each"],
  potraitImageUrl: [3, "Portrait Poster"],
  landscapeImageUrl: [3, "Landscape Banner"],
  imdbUrl: [3, "IMDb URL"],
  trailerUrl: [3, "Downloadable trailer link with English subtitles"],
  trailerHasPassword: [3, "Is the trailer link password-protected?"],
  trailerPassword: [3, "Trailer link password (only if the link is protected)"],
  promoClips: [3, "Promo clips"],
  notes: [3, "Additional Notes"],
  podcastInterest: [3, "Video podcast interview interest"],
  podcastParticipants: [3, "Video podcast: who would take part"],
  podcastSameContact: [3, "Video podcast: one contact for everyone"],
  podcastSharedContact: [3, "Video podcast contact"],
  contactName: [3, "Submitter Name"],
  contactEmail: [3, "Submitter Email"],
  agreeRights: [3, "Rights declaration (tick box)"],
};

/** Labels for the details asked for each person in the crew step. */
const PERSON_FIELDS: Record<string, string> = {
  fullName: "Name",
  role: "Role",
  imageUrl: "Photo",
  biography: "Biography",
  representativeName: "Representative name",
  representativeRelationship: "Representative's relationship (self, agent, manager, parent...)",
  email: "Representative email",
  instagram: "Instagram",
  contactPhone: "Contact phone",
  notes: "Notes",
};

/** Things the form tells filmmakers that aren't validation rules (see SubmitFilmForm.tsx and its components). */
const FORM_NOTES = [
  "Images (posters, banner, crew photos): WEBP only, up to 5MB each. Images are uploaded when the form is submitted.",
  "The trailer must be a downloadable link (e.g. Google Drive or a direct .mp4) with English subtitles. If the folder or file has a password, the form asks for it.",
  "You can move between the steps freely; everything is checked when you press Submit, and steps with a problem are marked in red.",
  "After submitting, a confirmation email is sent to the submitter email.",
];

type Option = { _id: string; name: string };

async function getList(path: string): Promise<unknown[]> {
  const res = await fetch(`${API_BASE}/${path}`, { cache: "no-store" });
  if (!res.ok) throw new Error(`${path} responded ${res.status}`);
  const json = (await res.json()) as unknown;
  const data = (json as { data?: unknown })?.data;
  return Array.isArray(data) ? data : Array.isArray(json) ? json : [];
}

const options = async (path: string): Promise<Option[]> =>
  (await getList(path)).map((x) => ({ _id: String((x as Option)._id), name: String((x as Option).name) }));

/** The categories open for entry, exactly as the form loads them (useSubmissionOptions). */
async function openCategories(): Promise<AwardCategoryOption[]> {
  return (await getList("award-categories?open=true"))
    .filter((x) => (x as { openForSubmission?: boolean }).openForSubmission === true)
    .map((raw) => {
      const x = raw as Partial<AwardCategoryOption> & { contentTypeIds?: unknown[] };
      return {
        _id: String(x._id),
        name: String(x.name),
        group: x.group || "Other",
        nomineeType: x.nomineeType || "whole-team",
        contentTypeIds: (x.contentTypeIds ?? []).map(String),
      };
    });
}

/** An empty form, the way a filmmaker first sees it (with one empty director card, to learn the per-person rules). */
function blankForm() {
  return {
    title: "", synopsis: "", releaseDate: "", durationHours: "", durationMinutes: "",
    contentTypeId: "", countryId: "", releaseCountryIds: [], watchFormats: [], releaseLinkUrl: "",
    languageId: "", productionHouse: "", distributor: "", genreIds: [],
    potraitImageUrl: null, landscapeImageUrl: null, imdbUrl: "", trailerUrl: "",
    trailerHasPassword: false, trailerPassword: "", promoClips: [],
    actors: [], directors: [{ ...BLANK_PERSON, uid: "d1" }], producers: [], writers: [],
    nominations: [], notes: "", podcastInterest: "", podcastParticipants: [], podcastSameContact: false,
    podcastSharedContact: { ...BLANK_PODCAST_CONTACT }, contactName: "", contactEmail: "", agreeRights: false,
  };
}

const human = (key: string) => key.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, (c) => c.toUpperCase());

/**
 * What the form requires, read from its validation: field -> the form's own
 * error message for it. Person rules come from the empty director card.
 */
function requiredRules(contentTypes: Option[], categories: AwardCategoryOption[]) {
  const result = buildFilmSchema(contentTypes, categories).safeParse(blankForm());
  const fields = new Map<string, string>();
  const person = new Map<string, string>();
  if (result.success) return { fields, person };
  for (const issue of result.error.issues) {
    const [field, index, sub] = issue.path.map(String);
    if (field === "directors" && index === "0" && sub) {
      if (!person.has(sub)) person.set(sub, issue.message);
    } else if (!fields.has(field)) {
      fields.set(field, issue.message);
    }
  }
  return { fields, person };
}

const NOMINEE_TEXT: Record<AwardCategoryOption["nomineeType"], string> = {
  actors: "you nominate actors from your cast list",
  directors: "you nominate directors from your crew list",
  craft: "you nominate people from your credits (Other credits, directors or producers)",
  producers: "you nominate producers from your crew list",
  "whole-team": "entered as a whole film, no individual nominee",
};

/**
 * The submission-form chunks for the bot's search. Never throws: if cms-hub
 * can't be reached, the parts that need it are left out and the form rules
 * (which don't) are still there.
 */
export async function submissionChunks(): Promise<Chunk[]> {
  const settled = await Promise.allSettled([
    options("content-types"),
    options("genres"),
    options("languages"),
    openCategories(),
  ]);
  const [contentTypes, genres, languages, categories] = settled.map((r) =>
    r.status === "fulfilled" ? r.value : null,
  ) as [Option[] | null, Option[] | null, Option[] | null, AwardCategoryOption[] | null];

  const chunks: Chunk[] = [];
  const { fields, person } = requiredRules(contentTypes ?? [], categories ?? []);

  // Which formats don't need actors (the form hides the cast panel for them).
  const noActors = (contentTypes ?? []).filter((c) => contentTypeHidesActors(c.name)).map((c) => c.name);

  // One chunk per step: what's required (with the form's rule) and what's optional.
  STEPS.forEach((step, i) => {
    const keys = Object.keys(FIELDS).filter((k) => FIELDS[k][0] === i);
    const required = keys
      .filter((k) => fields.has(k) && k !== "durationMinutes")
      .map((k) => {
        let line = `- ${FIELDS[k][1]}: ${fields.get(k)}`;
        if (k === "actors" && noActors.length) line += ` (not needed for these screen formats: ${noActors.join(", ")})`;
        return line;
      });
    const optional = keys
      .filter((k) => !fields.has(k) && !["durationMinutes", "trailerPassword", "podcastParticipants", "podcastSameContact", "podcastSharedContact", "trailerHasPassword"].includes(k))
      .map((k) => FIELDS[k][1]);
    let text = `FILM SUBMISSION FORM (${SUBMIT_PAGE}), ${step}.\nRequired:\n${required.join("\n") || "- nothing"}`;
    if (optional.length) text += `\nOptional: ${optional.join(", ")}.`;
    if (i === 1 && person.size) {
      text +=
        `\nFor every person you add (cast and crew cards), the form asks for:\n` +
        [...person].map(([k, msg]) => `- ${PERSON_FIELDS[k] ?? human(k)}: ${msg}`).join("\n") +
        `\nOptional for each person: ${Object.keys(PERSON_FIELDS).filter((k) => !person.has(k)).map((k) => PERSON_FIELDS[k]).join(", ")}.` +
        `\nOther credits are optional, but a credit you start filling in must be completed like the others.`;
    }
    if (i === 3) text += `\nPassword-protected trailer link: the password is then required. Video podcast: optional; if you say yes, pick who would take part and give a contact name and email.`;
    chunks.push({
      id: `submit-form:${i + 1}`,
      title: `film submission form submit fill in required fields what do I need ${step} ${keys.map((k) => FIELDS[k][1]).join(" ")}`,
      text,
    });
  });

  // Anything the form validates that we have no label for yet (a field added later).
  const unlabelled = [...fields.keys()].filter((k) => !FIELDS[k]);
  if (unlabelled.length) {
    chunks.push({
      id: "submit-form:other",
      title: "film submission form other required fields",
      text: `FILM SUBMISSION FORM (${SUBMIT_PAGE}), also required:\n${unlabelled.map((k) => `- ${human(k)}: ${fields.get(k)}`).join("\n")}`,
    });
  }

  chunks.push({
    id: "submit-form:overview",
    title: "how to submit a film submission form steps overview requirements what do I need to submit fill",
    text:
      `FILM SUBMISSION FORM (${SUBMIT_PAGE}): four steps, in this order: ${STEPS.join("; ")}. ` +
      `Step 1 is the film's details, step 2 the people who made it, step 3 the awards you enter, step 4 images, trailer, contact and the rights declaration. ` +
      `Fields marked * are required.\n` +
      FORM_NOTES.map((n) => `- ${n}`).join("\n") +
      `\nNot sure yet? The shorter Submit Film Enquiry form (/submit-film-enquiry) is the place to ask the team first.`,
  });

  if (categories) {
    const groups = new Map<string, string[]>();
    for (const c of categories) {
      const line = `- ${c.name}: ${NOMINEE_TEXT[c.nomineeType] ?? NOMINEE_TEXT["whole-team"]}`;
      groups.set(c.group, [...(groups.get(c.group) ?? []), line]);
    }
    chunks.push({
      id: "submit-form:categories",
      title: "award categories open for submission enter nominate which awards can I enter category nominations",
      text: categories.length
        ? `AWARD CATEGORIES OPEN FOR SUBMISSION NOW (chosen in step 3 of ${SUBMIT_PAGE}; enter at least one, each category once; ` +
          `which ones a film can enter depends on its screen format, listed separately):\n` +
          [...groups].map(([group, lines]) => `${group}:\n${lines.join("\n")}`).join("\n")
        : `No award categories are open for submission right now (${SUBMIT_PAGE}).`,
    });

    // Per screen format, worked out with the form's own rule (categoryOpenTo),
    // so "which awards can my short film enter?" has a direct, correct answer.
    for (const format of contentTypes ?? []) {
      const open = categories
        .filter((c) => categoryOpenTo(c, format._id, contentTypeHidesActors(format.name)))
        .map((c) => c.name);
      chunks.push({
        id: `submit-form:categories:${format.name}`,
        title: `award categories a ${format.name} can enter which awards ${format.name} submission`,
        text: open.length
          ? `A ${format.name} can enter these award categories (step 3 of ${SUBMIT_PAGE}): ${open.join(", ")}. Other categories aren't open to this screen format.`
          : `No award categories are open to a ${format.name} right now (${SUBMIT_PAGE}).`,
      });
    }
  }

  const lists = [
    contentTypes?.length ? `Screen formats: ${contentTypes.map((c) => c.name).join(", ")}.` : "",
    `Viewing platforms: ${WATCH_FORMAT_OPTIONS.map((o) => o.label).join(", ")}.`,
    genres?.length ? `Genres (${genres.length}): ${genres.map((g) => g.name).join(", ")}.` : "",
  ].filter(Boolean);
  chunks.push({
    id: "submit-form:options",
    title: "submission form screen format content type viewing platform genre options short film feature documentary",
    text: `FILM SUBMISSION FORM (${SUBMIT_PAGE}) choices in step 1:\n${lists.join("\n")}`,
  });
  if (languages?.length) {
    chunks.push({
      id: "submit-form:languages",
      title: "submission form primary language languages available",
      text: `FILM SUBMISSION FORM (${SUBMIT_PAGE}), Primary Language choices (${languages.length}): ${languages.map((l) => l.name).join(", ")}. If a language isn't listed, ask the team through /contact.`,
    });
  }
  return chunks;
}
