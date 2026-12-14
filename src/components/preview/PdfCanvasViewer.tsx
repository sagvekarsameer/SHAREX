import React, { useEffect, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import { ChevronLeft, ChevronRight, Loader2, ZoomIn, ZoomOut } from 'lucide-react';

// Configure Vite-compatible PDF.js worker URL
pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url
).toString();

interface PdfCanvasViewerProps {
  blobUrl: string;
  fileName: string;
}

export default function PdfCanvasViewer({ blobUrl, fileName }: PdfCanvasViewerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pdfDocRef = useRef<pdfjsLib.PDFDocumentProxy | null>(null);

  const [numPages, setNumPages] = useState(0);
  const [pageNum, setPageNum] = useState(1);
  const [scale, setScale] = useState(1.15);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    setPageNum(1);

    const loadingTask = pdfjsLib.getDocument({ url: blobUrl });
    loadingTask.promise
      .then((doc) => {
        if (!active) {
          void loadingTask.destroy().catch(() => {});
          return;
        }
        pdfDocRef.current = doc;
        setNumPages(doc.numPages);
        setLoading(false);
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : 'Unable to render this PDF.');
          setLoading(false);
        }
      });

    return () => {
      active = false;
      pdfDocRef.current = null;
      void loadingTask.destroy().catch(() => {});
    };
  }, [blobUrl]);

  useEffect(() => {
    const doc = pdfDocRef.current;
    const canvas = canvasRef.current;
    if (!doc || !canvas || loading) return;

    let cancelled = false;
    let renderTask: pdfjsLib.RenderTask | null = null;

    void doc.getPage(pageNum).then((page) => {
      if (cancelled) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const viewport = page.getViewport({ scale });
      canvas.width = Math.floor(viewport.width * dpr);
      canvas.height = Math.floor(viewport.height * dpr);
      canvas.style.width = `${Math.floor(viewport.width)}px`;
      canvas.style.height = `${Math.floor(viewport.height)}px`;

      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      renderTask = page.render({ canvasContext: ctx, viewport, canvas });
      return renderTask.promise.catch(() => {});
    });

    return () => {
      cancelled = true;
      renderTask?.cancel();
    };
  }, [pageNum, scale, loading]);

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-16 text-[#FBFDD8] gap-3">
        <Loader2 className="w-6 h-6 text-[#CFD661] animate-spin" />
        <span className="text-sm">Rendering PDF preview...</span>
      </div>
    );
  }

  if (error) {
    return (
      <div className="text-center py-12 px-4">
        <p className="text-sm text-red-200 mb-2">Could not preview {fileName}</p>
        <p className="text-xs text-[#FBFDD8]/80">{error}</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center w-full h-full">
      {/* PDF Toolbar */}
      <div className="flex flex-wrap items-center justify-center gap-2 mb-4 px-3 py-2 rounded-xl bg-[#324E90] border border-[#53A2C7]/45">
        <button
          type="button"
          disabled={pageNum <= 1}
          onClick={() => setPageNum((p) => Math.max(1, p - 1))}
          aria-label="Previous PDF page"
          className="min-h-[36px] min-w-[36px] rounded-lg bg-[#1B2D5B] border border-[#53A2C7]/40 text-white disabled:opacity-40 flex items-center justify-center"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
        <span className="px-2 text-xs font-mono text-[#FBFDD8]/85 tabular-nums">
          Page <strong className="text-white">{pageNum}</strong> / {numPages}
        </span>
        <button
          type="button"
          disabled={pageNum >= numPages}
          onClick={() => setPageNum((p) => Math.min(numPages, p + 1))}
          aria-label="Next PDF page"
          className="min-h-[36px] min-w-[36px] rounded-lg bg-[#1B2D5B] border border-[#53A2C7]/40 text-white disabled:opacity-40 flex items-center justify-center"
        >
          <ChevronRight className="w-4 h-4" />
        </button>

        <span aria-hidden="true" className="w-px h-5 bg-[#53A2C7]/40 mx-1" />

        <button
          type="button"
          onClick={() => setScale((s) => Math.max(0.6, +(s - 0.2).toFixed(2)))}
          aria-label="Zoom out PDF"
          className="min-h-[36px] min-w-[36px] rounded-lg bg-[#1B2D5B] border border-[#53A2C7]/40 text-white flex items-center justify-center"
        >
          <ZoomOut className="w-4 h-4" />
        </button>
        <span className="px-1.5 text-xs font-mono text-white tabular-nums">
          {Math.round(scale * 100)}%
        </span>
        <button
          type="button"
          onClick={() => setScale((s) => Math.min(2.4, +(s + 0.2).toFixed(2)))}
          aria-label="Zoom in PDF"
          className="min-h-[36px] min-w-[36px] rounded-lg bg-[#1B2D5B] border border-[#53A2C7]/40 text-white flex items-center justify-center"
        >
          <ZoomIn className="w-4 h-4" />
        </button>
      </div>

      {/* Rendered PDF Page */}
      <div className="w-full flex-1 overflow-auto flex justify-center pb-4">
        <canvas
          ref={canvasRef}
          aria-label={`PDF page ${pageNum} of ${fileName}`}
          className="rounded-lg shadow-xl bg-white max-w-full"
        />
      </div>
    </div>
  );
}
