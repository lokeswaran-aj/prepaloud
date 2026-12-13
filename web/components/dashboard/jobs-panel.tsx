"use client";

import { useState } from "react";

export function JobsPanel() {
  const [manualMode, setManualMode] = useState(false);
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [notice, setNotice] = useState<string | null>(null);

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!manualMode) {
      if (!url.trim()) {
        setNotice("Enter a job posting URL to import.");
        return;
      }
      setNotice("Importing job links is not enabled yet.");
      return;
    }

    if (!description.trim()) {
      setNotice("Paste the job description text before saving.");
      return;
    }
    setNotice("Saving job descriptions is not enabled yet.");
  }

  return (
    <div className="space-y-8">
      <div className="rounded-xl border border-rule bg-surface p-5">
        <form onSubmit={handleSubmit} className="space-y-3.5">
          {!manualMode ? (
            <>
              <div className="space-y-1.5">
                <label
                  htmlFor="jobs-url-input"
                  className="block text-sm font-semibold text-ink"
                >
                  Import from a job link
                </label>
                <p className="text-xs text-ink-muted">
                  Works with company career pages, Lever, Greenhouse, and Ashby.
                </p>
              </div>

              <div className="flex flex-col gap-2.5 sm:flex-row">
                <input
                  id="jobs-url-input"
                  type="url"
                  value={url}
                  onChange={(e) => {
                    setUrl(e.target.value);
                    setNotice(null);
                  }}
                  placeholder="https://jobs.lever.co/company/role-id"
                  className="h-10 w-full rounded-lg border border-rule bg-surface-subtle px-3.5 text-sm text-ink placeholder:text-ink-muted/70 outline-none focus:border-ink sm:flex-1"
                />
                <button
                  type="submit"
                  className="button--brand inline-flex h-10 w-full shrink-0 cursor-pointer items-center justify-center rounded-lg px-4 text-xs font-semibold sm:w-auto"
                >
                  Import link
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-rule pt-3 text-xs text-ink-muted">
                <span>Posting behind a login wall?</span>
                <button
                  type="button"
                  onClick={() => {
                    setManualMode(true);
                    setNotice(null);
                  }}
                  className="cursor-pointer font-medium text-ink underline decoration-rule underline-offset-4 transition-colors hover:decoration-ink"
                >
                  Paste job description instead
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-ink">
                    Paste job description
                  </h2>
                  <p className="mt-0.5 text-xs text-ink-muted">
                    Add the role title and description text directly.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setManualMode(false);
                    setNotice(null);
                  }}
                  className="cursor-pointer text-xs font-medium text-ink-muted underline decoration-rule underline-offset-4 transition-colors hover:text-ink hover:decoration-ink"
                >
                  Import from link instead
                </button>
              </div>

              <div className="space-y-2.5">
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Company and role title"
                  aria-label="Role title"
                  className="h-10 w-full rounded-lg border border-rule bg-surface-subtle px-3.5 text-sm text-ink placeholder:text-ink-muted/70 outline-none focus:border-ink"
                />
                <textarea
                  rows={5}
                  value={description}
                  onChange={(e) => {
                    setDescription(e.target.value);
                    setNotice(null);
                  }}
                  placeholder="Paste the full job description here"
                  aria-label="Job description"
                  className="w-full rounded-lg border border-rule bg-surface-subtle px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-muted/70 outline-none focus:border-ink"
                />
                <div className="flex justify-end">
                  <button
                    type="submit"
                    className="button--brand inline-flex h-10 w-full cursor-pointer items-center justify-center rounded-lg px-4 text-xs font-semibold sm:w-auto"
                  >
                    Save job
                  </button>
                </div>
              </div>
            </>
          )}

          {notice ? (
            <p role="status" className="text-xs font-medium text-ink-muted">
              {notice}
            </p>
          ) : null}
        </form>
      </div>

      <section aria-labelledby="saved-jobs-heading">
        <div className="border-b border-rule pb-3">
          <h2
            id="saved-jobs-heading"
            className="text-sm font-semibold text-ink"
          >
            Saved postings
          </h2>
        </div>

        <div className="py-8">
          <p className="text-sm font-medium text-ink">No saved jobs yet</p>
          <p className="mt-1 max-w-md text-xs leading-relaxed text-ink-muted">
            Import a link above or paste a job description to reuse it across
            screening calls.
          </p>
        </div>
      </section>
    </div>
  );
}
