import { useRef, useState } from 'react';
import { FolderOpen, Sparkles, Upload, X } from 'lucide-react';
import { SAMPLE_MESSY_FILENAMES } from '../../data/librarySeed';
import {
  ParsedImportedFile,
  parseImportedMediaFilename,
} from '../../utils/libraryEngine';

interface PendingImport {
  filename: string;
  fileUrl?: string;
  parsed: ParsedImportedFile;
}

interface LibraryImporterModalProps {
  onImportItems: (
    items: Array<{ filename: string; fileUrl?: string; parsed: ParsedImportedFile }>
  ) => void;
  onClose: () => void;
}

export function LibraryImporterModal({
  onImportItems,
  onClose,
}: LibraryImporterModalProps) {
  const [pending, setPending] = useState<PendingImport[]>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleFilesSelected = (fileList: FileList | null) => {
    if (!fileList) return;
    const videoFiles = Array.from(fileList).filter((f) =>
      /\.(mp4|mkv|webm|mov|avi|m4v)$/i.test(f.name)
    );
    const mapped = videoFiles.map((file) => ({
      filename: file.name,
      fileUrl: URL.createObjectURL(file),
      parsed: parseImportedMediaFilename(file.name),
    }));
    setPending((prev) => [...prev, ...mapped]);
  };

  const loadSampleBatch = () => {
    const mapped = SAMPLE_MESSY_FILENAMES.map((filename) => ({
      filename,
      parsed: parseImportedMediaFilename(filename),
    }));
    setPending(mapped);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Add files to Vespera library"
      className="fixed inset-0 z-40 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div className="w-full max-w-2xl rounded-2xl bg-[#161322] border border-white/10 p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-xl font-semibold text-[#F3EFF8]">
              Add local films or series
            </h2>
            <p className="mt-1 text-sm text-[#B9B2CE]">
              Select video files from disk. Vespera recognises titles, seasons,
              and codecs locally without uploading anything.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close importer"
            onClick={onClose}
            className="w-9 h-9 rounded-lg border border-white/10 bg-white/5 text-[#B9B2CE] hover:text-white flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="mt-5 flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="px-4 py-2.5 rounded-lg bg-[#F3EFF8] text-[#0E0C16] text-sm font-semibold flex items-center gap-2 hover:bg-white transition-colors"
          >
            <Upload className="w-4 h-4" />
            Choose video files
          </button>
          <button
            type="button"
            onClick={loadSampleBatch}
            className="px-4 py-2.5 rounded-lg border border-white/15 bg-white/5 text-[#F3EFF8] text-sm font-medium flex items-center gap-2 hover:bg-white/10 transition-colors"
          >
            <Sparkles className="w-4 h-4 text-[#FFD592]" />
            Load sample messy filenames
          </button>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="video/*,.mkv,.mp4,.webm,.mov,.avi"
            className="hidden"
            onChange={(e) => handleFilesSelected(e.target.files)}
          />
        </div>

        {pending.length === 0 ? (
          <div className="mt-6 rounded-xl border border-dashed border-white/15 bg-[#0E0C16]/60 p-8 text-center">
            <FolderOpen className="w-8 h-8 text-[#B9B2CE] mx-auto" />
            <p className="mt-3 text-sm text-[#B9B2CE]">
              No files queued yet. Choose local `.mp4`, `.webm`, or `.mkv` files,
              or test with sample release filenames.
            </p>
          </div>
        ) : (
          <div className="mt-6 space-y-2.5 max-h-72 overflow-y-auto pr-1">
            {pending.map((item, idx) => (
              <div
                key={`${item.filename}-${idx}`}
                className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl border border-white/10 bg-[#0E0C16]/75 p-3 items-center"
              >
                <code className="text-xs font-mono text-[#B9B2CE] break-all">
                  {item.filename}
                </code>
                <div className="flex flex-col">
                  <span className="text-sm font-semibold text-[#F3EFF8]">
                    {item.parsed.title}
                  </span>
                  <span className="text-xs text-[#FFD592] tabular-nums">
                    {item.parsed.kind === 'series'
                      ? `Season ${item.parsed.season}, Episode ${item.parsed.episode}`
                      : item.parsed.year}{' '}
                    · {item.parsed.quality} · {item.parsed.codec}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="mt-6 flex items-center justify-end gap-3 border-t border-white/10 pt-4">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg text-sm font-medium text-[#B9B2CE] hover:text-white"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={pending.length === 0}
            onClick={() => {
              onImportItems(pending);
              onClose();
            }}
            className="px-5 py-2 rounded-lg bg-[#FF9A5C] text-[#0E0C16] text-sm font-semibold disabled:opacity-40 disabled:cursor-not-allowed hover:bg-[#FFD592] transition-colors"
          >
            Add {pending.length > 0 ? `${pending.length} ` : ''}to library
          </button>
        </div>
      </div>
    </div>
  );
}
