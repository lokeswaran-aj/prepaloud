"use client";

import { useRef, useState } from "react";
import { Upload } from "lucide-react";

const MAX_BYTES = 5 * 1024 * 1024;

export function ResumesPanel() {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;

    if (file.size > MAX_BYTES) {
      setNotice("File exceeds 5 MB. Choose a smaller PDF or DOCX.");
      setSelectedFile(null);
      return;
    }

    setSelectedFile(file.name);
    setNotice(`Selected "${file.name}". Saving resumes is not enabled yet.`);
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col items-start justify-between gap-4 rounded-xl border border-dashed border-rule bg-surface p-5 sm:flex-row sm:items-center">
        <input
          ref={inputRef}
          type="file"
          accept=".pdf,.doc,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
          onChange={handleFileChange}
          className="sr-only"
          aria-label="Upload resume file"
        />

        <div>
          <h2 className="text-sm font-semibold text-ink">Upload a resume</h2>
          <p className="mt-0.5 text-xs text-ink-muted">
            PDF or DOCX up to 5 MB. Text is extracted so the interviewer asks
            about your actual work.
          </p>
          {notice ? (
            <p role="status" className="mt-2 text-xs font-medium text-ink">
              {notice}
            </p>
          ) : null}
        </div>

        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="button--brand inline-flex h-9 shrink-0 cursor-pointer items-center gap-2 rounded-lg px-4 text-xs font-semibold"
        >
          <Upload className="size-3.5" aria-hidden="true" />
          <span>Choose file</span>
        </button>
      </div>

      <section aria-labelledby="uploaded-resumes-heading">
        <div className="border-b border-rule pb-3">
          <h2
            id="uploaded-resumes-heading"
            className="text-sm font-semibold text-ink"
          >
            Your library
          </h2>
        </div>

        <div className="py-8">
          <p className="text-sm font-medium text-ink">
            {selectedFile ? selectedFile : "No resumes uploaded yet"}
          </p>
          <p className="mt-1 max-w-md text-xs leading-relaxed text-ink-muted">
            Keep separate versions for different roles and pick one before each
            screening call.
          </p>
        </div>
      </section>
    </div>
  );
}
