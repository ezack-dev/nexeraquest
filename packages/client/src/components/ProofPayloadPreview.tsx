import React, { useEffect, useState } from 'react';
import { ExternalLink, Maximize2, X } from 'lucide-react';

interface ProofPayloadPreviewProps {
  payload: string;
  compact?: boolean;
}

export const ProofPayloadPreview: React.FC<ProofPayloadPreviewProps> = ({ payload, compact = false }) => {
  const [zoomed, setZoomed] = useState(false);

  useEffect(() => {
    if (!zoomed) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setZoomed(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [zoomed]);

  const trimmed = payload.trim();
  const isImageData = /^data:image\/(png|jpeg|jpg|webp);base64,/i.test(trimmed);
  const isHttpUrl = trimmed.startsWith('https://') || trimmed.startsWith('http://');

  if (isImageData) {
    return (
      <>
        <div className="space-y-1.5">
          <button
            type="button"
            onClick={() => setZoomed(true)}
            className="group relative block rounded-xl overflow-hidden border border-white/[0.08] hover:border-[#38BDF8]/40 bg-[#07090F] transition-colors"
          >
            <img
              src={trimmed}
              alt="Submitted proof screenshot"
              className={`object-cover ${compact ? 'max-h-28 w-auto' : 'max-h-44 w-auto'}`}
            />
            <span className="absolute bottom-1.5 right-1.5 px-2 py-0.5 rounded-md bg-[#06070B]/85 backdrop-blur-sm border border-white/10 text-[10px] font-medium text-slate-200 inline-flex items-center gap-1">
              <Maximize2 className="w-2.5 h-2.5 text-[#38BDF8]" />
              <span>Expand</span>
            </span>
          </button>
        </div>

        {zoomed && (
          <div
            className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-[#06070B]/90 backdrop-blur-md"
            onClick={() => setZoomed(false)}
          >
            <button
              type="button"
              onClick={() => setZoomed(false)}
              aria-label="Close image preview"
              className="absolute top-4 right-4 p-2.5 rounded-xl bg-white/[0.08] hover:bg-white/[0.15] border border-white/10 text-white transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
            <img
              src={trimmed}
              alt="Full screenshot proof"
              onClick={(e) => e.stopPropagation()}
              className="max-w-full max-h-[88vh] rounded-2xl border border-white/[0.12] shadow-2xl object-contain"
            />
          </div>
        )}
      </>
    );
  }

  if (isHttpUrl) {
    return (
      <a
        href={trimmed}
        target="_blank"
        rel="noreferrer"
        className="inline-flex items-center gap-1.5 text-xs font-mono text-[#38BDF8] hover:text-[#60A5FA] hover:underline break-all transition-colors"
      >
        <span>{trimmed}</span>
        <ExternalLink className="w-3 h-3 shrink-0" />
      </a>
    );
  }

  return <p className="text-xs font-mono text-slate-300 break-words whitespace-pre-wrap">{trimmed}</p>;
};
