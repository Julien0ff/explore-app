import { useEffect, useRef, useState } from "react";
import { Copy, Crop, FloppyDisk, FolderOpen, X } from "@phosphor-icons/react";
import { capture as nativeCapture } from "../native";
import { useT } from "../store/settings";
import { useUi, type Capture } from "../store/ui";
import { Dialog } from "./Overlays";

type Rect = { x: number; y: number; w: number; h: number };

/** Aperçu d'une capture d'écran : recadrage à la souris, copie, enregistrement. */
export function CaptureDialog() {
  const dialog = useUi((s) => s.dialog);
  const capture = useUi((s) => s.capture);
  if (dialog !== "capture" || !capture) return null;
  return <CaptureBody key={capture.url} capture={capture} />;
}

function CaptureBody({ capture }: { capture: Capture }) {
  const t = useT();
  const { openDialog, setCapture, notify } = useUi();
  const [selection, setSelection] = useState<Rect | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const image = useRef<HTMLImageElement>(null);
  const start = useRef<{ x: number; y: number } | null>(null);

  const close = () => {
    openDialog(null);
    setCapture(null);
  };

  /** Position du pointeur en pixels de l'image (la capture est affichée réduite). */
  const point = (e: React.PointerEvent) => {
    const r = image.current!.getBoundingClientRect();
    const k = capture.width / r.width;
    return {
      x: Math.round(
        Math.min(capture.width, Math.max(0, (e.clientX - r.left) * k))
      ),
      y: Math.round(
        Math.min(capture.height, Math.max(0, (e.clientY - r.top) * k))
      ),
    };
  };

  const output = async (): Promise<Uint8Array> => {
    if (!selection || !image.current) return capture.png;
    const canvas = document.createElement("canvas");
    canvas.width = selection.w;
    canvas.height = selection.h;
    canvas
      .getContext("2d")!
      .drawImage(
        image.current,
        selection.x,
        selection.y,
        selection.w,
        selection.h,
        0,
        0,
        selection.w,
        selection.h
      );
    const blob = await new Promise<Blob | null>((done) =>
      canvas.toBlob(done, "image/png")
    );
    if (!blob) throw new Error(t("recadrage impossible", "crop failed"));
    return new Uint8Array(await blob.arrayBuffer());
  };

  const run = async (fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      notify(String(e));
    } finally {
      setBusy(false);
    }
  };
  const copy = () =>
    run(async () => {
      await nativeCapture.copy(await output());
      notify(t("Capture copiée", "Screenshot copied"));
      close();
    });
  const save = () =>
    run(async () => {
      setSaved(await nativeCapture.save(await output()));
      notify(
        t(
          "Capture enregistrée dans Images › Explore",
          "Screenshot saved to Pictures › Explore"
        )
      );
    });

  // Ctrl/Cmd+C copie, Ctrl/Cmd+S enregistre.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === "c" && !window.getSelection()?.toString()) {
        e.preventDefault();
        void copy();
      } else if (key === "s") {
        e.preventDefault();
        void save();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });

  const pct = (v: number, of: number) => `${(v / of) * 100}%`;
  const size = selection ?? { w: capture.width, h: capture.height };

  return (
    <Dialog
      onClose={close}
      label={t("Capture d'écran", "Screenshot")}
      width="w-[min(1040px,92vw)]"
    >
      <div className="flex items-center gap-3 border-b border-line px-4 py-3">
        <div className="min-w-0 flex-1">
          <div className="truncate text-fg">{capture.title}</div>
          <div className="text-[12.5px] text-muted tabular-nums">
            {capture.full
              ? t("Page entière", "Full page")
              : t("Zone visible", "Visible area")}{" "}
            · {size.w} × {size.h}
          </div>
        </div>
        <button
          className="btn-icon"
          onClick={close}
          title={t("Fermer", "Close")}
        >
          <X size={15} />
        </button>
      </div>

      <div className="max-h-[62vh] overflow-auto bg-base p-4">
        <div
          className="relative mx-auto w-fit cursor-crosshair touch-none overflow-hidden rounded-[6px] shadow-[0_0_0_1px_var(--line)] select-none"
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            start.current = point(e);
            setSelection(null);
          }}
          onPointerMove={(e) => {
            if (!start.current) return;
            const p = point(e);
            const s = start.current;
            setSelection({
              x: Math.min(s.x, p.x),
              y: Math.min(s.y, p.y),
              w: Math.abs(p.x - s.x),
              h: Math.abs(p.y - s.y),
            });
          }}
          onPointerUp={() => {
            start.current = null;
            setSelection((s) => (s && s.w > 8 && s.h > 8 ? s : null));
          }}
        >
          <img
            ref={image}
            src={capture.url}
            alt=""
            draggable={false}
            className={`block max-w-full ${capture.full ? "" : "max-h-[54vh]"}`}
          />
          {selection && (
            <div
              className="pointer-events-none absolute border border-white/90 shadow-[0_0_0_9999px_rgb(0_0_0/0.55)]"
              style={{
                left: pct(selection.x, capture.width),
                top: pct(selection.y, capture.height),
                width: pct(selection.w, capture.width),
                height: pct(selection.h, capture.height),
              }}
            >
              <span className="absolute -top-6 left-0 rounded bg-black/75 px-1.5 py-0.5 text-[11.5px] whitespace-nowrap text-white tabular-nums">
                {selection.w} × {selection.h}
              </span>
            </div>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2 border-t border-line px-4 py-3">
        <div className="flex min-w-0 flex-1 items-center gap-2 text-muted">
          <Crop size={14} className="shrink-0" />
          {selection ? (
            <button
              className="truncate hover:text-fg"
              onClick={() => setSelection(null)}
            >
              {t(
                "Zone sélectionnée · tout garder",
                "Area selected · keep everything"
              )}
            </button>
          ) : (
            <span className="truncate">
              {t(
                "Glissez sur l'image pour ne garder qu'une zone",
                "Drag across the image to keep only part of it"
              )}
            </span>
          )}
        </div>
        {saved && (
          <button
            className="btn"
            onClick={() => void nativeCapture.reveal(saved)}
          >
            <FolderOpen size={15} />
            {t("Afficher", "Show")}
          </button>
        )}
        <button
          className="btn"
          disabled={busy}
          onClick={() => void save()}
          title="Ctrl+S"
        >
          <FloppyDisk size={15} />
          {t("Enregistrer", "Save")}
        </button>
        <button
          className="btn-primary"
          disabled={busy}
          onClick={() => void copy()}
          title="Ctrl+C"
        >
          <Copy size={15} />
          {t("Copier", "Copy")}
        </button>
      </div>
    </Dialog>
  );
}
