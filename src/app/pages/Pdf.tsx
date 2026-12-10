import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ArrowClockwise,
  ArrowSquareOut,
  ArrowUUpLeft,
  ArrowUUpRight,
  ArrowsOutLineHorizontal,
  CaretDown,
  CaretUp,
  Cursor,
  FilePdf,
  FloppyDisk,
  Highlighter,
  ImageSquare,
  MagnifyingGlass,
  Minus,
  PencilSimple,
  Plus,
  SidebarSimple,
  Signature,
  TextT,
  Trash,
  X,
} from '@phosphor-icons/react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { EventBus, PDFViewer } from 'pdfjs-dist/web/pdf_viewer.mjs';
import { isTauri, pdf } from '../native';
import { useLibrary } from '../store/library';
import { useT } from '../store/settings';
import { useTabs, type Tab } from '../store/tabs';
import { useUi } from '../store/ui';
import { hostOf, pdfSource } from '../lib/url';
import { SignaturePad } from './pdf/SignaturePad';
import { Thumbnails } from './pdf/Thumbnails';
import { loadEngine, type EditorUi, type Engine } from './pdf/engine';
import './pdf/pdf.css';

type Tool = 'none' | 'highlight' | 'ink' | 'text';
type Status = { kind: 'loading'; progress: number } | { kind: 'error'; message: string } | { kind: 'ready' };

/** Couleurs des annotations : celles d'Explore, lisibles sur papier blanc. */
const INKS = ['#1f5ad6', '#0d1426', '#d64545', '#1f9d6b', '#e08a00'];
const HIGHLIGHTS = ['#ffe873', '#9df0c5', '#9fd8ff', '#ffc2e0', '#ffb38a'];
const HIGHLIGHT_NAMES = ['yellow', 'green', 'blue', 'pink', 'orange'];
const ZOOMS = [0.5, 0.67, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4];

function fileName(src: string) {
  try {
    const u = new URL(src);
    const last = decodeURIComponent(u.pathname.split('/').filter(Boolean).pop() ?? '');
    return last || hostOf(src) || 'document.pdf';
  } catch {
    return 'document.pdf';
  }
}

/** Largeur de la page, avec de la marge autour, sans dépasser 135 %. */
function fit(v: PDFViewer) {
  v.currentScaleValue = 'page-width';
  v.currentScale = Math.min(1.35, v.currentScale * 0.9);
}

function formatSize(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} Ko`;
  return `${(bytes / 1024 / 1024).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} Mo`;
}

export default function PdfPage({ tab }: { tab: Tab }) {
  const t = useT();
  const src = pdfSource(tab.url) ?? '';
  const name = useMemo(() => fileName(src), [src]);
  const notify = useUi((s) => s.notify);
  const patchTab = useTabs((s) => s.patch);
  const openTab = useTabs((s) => s.open);
  const loadTab = useTabs((s) => s.load);

  const containerRef = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const engine = useRef<Engine | null>(null);
  const viewer = useRef<PDFViewer | null>(null);
  const bus = useRef<EventBus | null>(null);
  const loadingTask = useRef<{ destroy: () => Promise<void> } | null>(null);
  const editorUi = useRef<EditorUi | null>(null);
  // Zoom automatique (largeur de la page, avec de l'air) tant que l'utilisateur n'a pas zoomé lui-même.
  const autoFit = useRef(true);

  const [status, setStatus] = useState<Status>({ kind: 'loading', progress: 0 });
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [size, setSize] = useState(0);
  const [page, setPage] = useState(1);
  const [pageInput, setPageInput] = useState('1');
  const [scale, setScale] = useState(1);
  const [tool, setTool] = useState<Tool>('none');
  const [ink, setInk] = useState(INKS[0]);
  const [thickness, setThickness] = useState(3);
  const [highlight, setHighlight] = useState(0);
  const [textSize, setTextSize] = useState(14);
  const [modified, setModified] = useState(false);
  const [history, setHistory] = useState({ undo: false, redo: false, selected: false });
  const [sidebar, setSidebar] = useState(() => localStorage.getItem('explore.pdf.sidebar') !== '0');
  const [finding, setFinding] = useState(false);
  const [query, setQuery] = useState('');
  const [matches, setMatches] = useState({ current: 0, total: 0 });
  const [signing, setSigning] = useState(false);
  const [saving, setSaving] = useState(false);

  // Chargement : le fichier passe par Explore (proxy, bouclier), puis pdf.js le dessine.
  useEffect(() => {
    if (!src) return;
    let cancelled = false;
    const abort = new AbortController();
    setStatus({ kind: 'loading', progress: 0 });
    setDoc(null);
    setModified(false);
    (async () => {
      const [bytes, eng] = await Promise.all([pdf.fetch(src), loadEngine()]);
      if (cancelled) return;
      engine.current = eng;
      setSize(bytes.byteLength);
      const task = eng.lib.getDocument({
        data: bytes,
        standardFontDataUrl: './pdfjs/standard_fonts/',
        wasmUrl: './pdfjs/wasm/',
        iccUrl: './pdfjs/iccs/',
        enableXfa: false,
      });
      loadingTask.current = task;
      task.onProgress = ({ loaded, total }: { loaded: number; total: number }) => total && setStatus({ kind: 'loading', progress: loaded / total });
      const pdfDoc = await task.promise;
      if (cancelled) return void task.destroy();

      const eventBus = new eng.viewer.EventBus();
      const linkService = new eng.viewer.PDFLinkService({ eventBus });
      const findController = new eng.viewer.PDFFindController({ eventBus, linkService });
      const v = new eng.viewer.PDFViewer({
        container: containerRef.current!,
        viewer: viewerRef.current!,
        eventBus,
        linkService,
        findController,
        annotationEditorMode: eng.lib.AnnotationEditorType.NONE,
        annotationEditorHighlightColors: HIGHLIGHT_NAMES.map((n, i) => `${n}=${HIGHLIGHTS[i]}`).join(','),
        abortSignal: abort.signal,
      } as ConstructorParameters<typeof eng.viewer.PDFViewer>[0]);
      linkService.setViewer(v);
      viewer.current = v;
      bus.current = eventBus;

      eventBus.on('annotationeditoruimanager', ({ uiManager }: { uiManager: EditorUi }) => (editorUi.current = uiManager));
      eventBus.on('pagesinit', () => {
        autoFit.current = true;
        fit(v);
      });
      eventBus.on('pagechanging', ({ pageNumber }: { pageNumber: number }) => {
        setPage(pageNumber);
        setPageInput(String(pageNumber));
      });
      eventBus.on('scalechanging', ({ scale }: { scale: number }) => setScale(scale));
      eventBus.on('editingstateschanged', ({ details }: { details: Record<string, boolean> }) =>
        setHistory({ undo: !!details.hasSomethingToUndo, redo: !!details.hasSomethingToRedo, selected: !!details.hasSelectedEditor }),
      );
      eventBus.on('updatefindmatchescount', ({ matchesCount }: { matchesCount: { current: number; total: number } }) => setMatches(matchesCount));
      eventBus.on('updatefindcontrolstate', ({ matchesCount }: { matchesCount: { current: number; total: number } }) => matchesCount && setMatches(matchesCount));
      const storage = pdfDoc.annotationStorage as unknown as { onSetModified: () => void; onResetModified: () => void };
      storage.onSetModified = () => setModified(true);
      storage.onResetModified = () => setModified(false);

      v.setDocument(pdfDoc);
      linkService.setDocument(pdfDoc);
      setDoc(pdfDoc);
      setStatus({ kind: 'ready' });

      const info = (await pdfDoc.getMetadata().catch(() => null))?.info as { Title?: string } | undefined;
      const meta = info?.Title?.trim() ?? '';
      // Titres de métadonnées souvent hérités de l'outil (« doc.html », « Microsoft Word - … ») : le nom du fichier alors.
      const title = meta && !/\.(html?|docx?|odt|pptx?|xlsx?|indd|tex)$/i.test(meta) && !/^(microsoft \w+ - |untitled|sans titre)/i.test(meta) ? meta : name;
      patchTab(tab.id, { title, loading: false });
      if (!tab.isPrivate && !src.startsWith('file:')) useLibrary.getState().visit(src, title);
    })().catch((e: unknown) => {
      if (!cancelled) setStatus({ kind: 'error', message: e instanceof Error ? e.message : String(e) });
    });
    return () => {
      cancelled = true;
      abort.abort();
      viewer.current?.setDocument(null as never);
      viewer.current = null;
      bus.current = null;
      void loadingTask.current?.destroy();
      loadingTask.current = null;
      setDoc(null);
    };
    // L'onglet ne change pas d'identité pour un même fichier.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src]);

  // Outils : un mode d'édition de pdf.js, et ses réglages.
  const params = useCallback((type: number, value: unknown) => bus.current?.dispatch('switchannotationeditorparams', { source: null, type, value }), []);

  const applyTool = useCallback(
    async (next: Tool) => {
      const v = viewer.current;
      const eng = engine.current;
      if (!v || !eng) return;
      const { AnnotationEditorType: T, AnnotationEditorParamsType: P } = eng.lib;
      const mode = { none: T.NONE, highlight: T.HIGHLIGHT, ink: T.INK, text: T.FREETEXT }[next];
      setTool(next);
      v.annotationEditorMode = { mode };
      // Les réglages s'appliquent une fois le mode en place.
      await new Promise((r) => setTimeout(r, 0));
      if (next === 'ink') {
        params(P.INK_COLOR, ink);
        params(P.INK_THICKNESS, thickness);
      } else if (next === 'text') {
        params(P.FREETEXT_COLOR, ink);
        params(P.FREETEXT_SIZE, textSize);
      } else if (next === 'highlight') params(P.HIGHLIGHT_COLOR, HIGHLIGHTS[highlight]);
    },
    [ink, thickness, textSize, highlight, params],
  );

  const pickInk = (color: string) => {
    setInk(color);
    const P = engine.current?.lib.AnnotationEditorParamsType;
    if (!P) return;
    if (tool === 'ink') params(P.INK_COLOR, color);
    if (tool === 'text') params(P.FREETEXT_COLOR, color);
  };

  const pickHighlight = (i: number) => {
    setHighlight(i);
    const P = engine.current?.lib.AnnotationEditorParamsType;
    if (P) params(P.HIGHLIGHT_COLOR, HIGHLIGHTS[i]);
  };

  const pickThickness = (n: number) => {
    setThickness(n);
    const P = engine.current?.lib.AnnotationEditorParamsType;
    if (P) params(P.INK_THICKNESS, n);
  };

  const pickTextSize = (n: number) => {
    setTextSize(n);
    const P = engine.current?.lib.AnnotationEditorParamsType;
    if (P) params(P.FREETEXT_SIZE, n);
  };

  const editing = (name: 'undo' | 'redo' | 'delete') => bus.current?.dispatch('editingaction', { source: null, name });

  /** Image (signature dessinée ou fichier) posée au centre de la page affichée : on peut ensuite la déplacer. */
  const placeImage = useCallback(async (file: File) => {
    const v = viewer.current;
    const eng = engine.current;
    if (!v || !eng) return;
    const STAMP = eng.lib.AnnotationEditorType.STAMP;
    setTool('none');
    v.annotationEditorMode = { mode: STAMP };
    await new Promise<void>((resolve) => {
      const done = () => resolve();
      bus.current?.on('annotationeditormodechanged', done, { once: true });
      setTimeout(done, 400);
    });
    const layer = editorUi.current?.currentLayer;
    await layer?.pasteEditor({ mode: STAMP }, { bitmapFile: file });
  }, []);

  const pickImage = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/png,image/jpeg,image/webp,image/gif,image/bmp,image/svg+xml';
    input.onchange = () => input.files?.[0] && void placeImage(input.files[0]);
    input.click();
  };

  // Zoom, pages, rotation.
  const zoomTo = (value: number) => {
    const v = viewer.current;
    if (!v) return;
    autoFit.current = false;
    v.currentScale = Math.min(5, Math.max(0.25, value));
  };
  const zoomStep = (dir: 1 | -1) => {
    const next = dir > 0 ? ZOOMS.find((z) => z > scale + 0.01) : [...ZOOMS].reverse().find((z) => z < scale - 0.01);
    zoomTo(next ?? scale);
  };
  const fitWidth = () => {
    if (!viewer.current) return;
    autoFit.current = true;
    fit(viewer.current);
  };
  const rotate = () => {
    const v = viewer.current;
    if (v) v.pagesRotation = (v.pagesRotation + 90) % 360;
  };
  const goTo = (n: number) => {
    const v = viewer.current;
    if (!v || !doc) return;
    v.currentPageNumber = Math.min(doc.numPages, Math.max(1, n));
  };

  // Recherche dans le document.
  const find = (type: '' | 'again', previous = false) =>
    bus.current?.dispatch('find', { source: null, type, query, caseSensitive: false, entireWord: false, highlightAll: true, findPrevious: previous, matchDiacritics: false });
  useEffect(() => {
    if (!finding || !bus.current) return;
    const id = setTimeout(() => find(''), 120);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, finding]);
  const closeFind = () => {
    setFinding(false);
    setQuery('');
    setMatches({ current: 0, total: 0 });
    bus.current?.dispatch('findbarclose', { source: null });
  };

  // Enregistrement : le PDF d'origine, avec annotations et formulaires remplis.
  const save = useCallback(async () => {
    if (!doc || saving) return;
    setSaving(true);
    try {
      const bytes = await doc.saveDocument();
      if (pdf.canSave) {
        const path = await pdf.save(bytes, name);
        if (path) {
          setModified(false);
          notify(t('PDF enregistré', 'PDF saved'));
        }
      } else {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/pdf' }));
        a.download = name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
      }
    } catch (e) {
      notify(t(`Enregistrement impossible : ${String(e)}`, `Could not save: ${String(e)}`));
    } finally {
      setSaving(false);
    }
  }, [doc, saving, name, notify, t]);

  // Clavier : rechercher, enregistrer, zoomer, sortir d'un outil.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (useTabs.getState().activeId !== tab.id) return;
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (mod && key === 'f') {
        e.preventDefault();
        setFinding(true);
        requestAnimationFrame(() => searchRef.current?.select());
      } else if (mod && !e.shiftKey && key === 's' && editable) {
        e.preventDefault();
        void save();
      } else if (mod && (key === '=' || key === '+')) {
        e.preventDefault();
        zoomStep(1);
      } else if (mod && key === '-') {
        e.preventDefault();
        zoomStep(-1);
      } else if (mod && key === '0') {
        e.preventDefault();
        fitWidth();
      } else if (e.key === 'Escape' && tool !== 'none' && !(e.target as HTMLElement).isContentEditable) {
        void applyTool('none');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // Ctrl + molette : zoom centré sur la page, sans faire défiler.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey) || !viewer.current) return;
      e.preventDefault();
      autoFit.current = false;
      viewer.current.updateScale({ scaleFactor: Math.exp(-e.deltaY / 400), origin: [e.clientX, e.clientY] });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    // Fenêtre redimensionnée, vignettes masquées : la page se recale si le zoom est automatique.
    let frame = 0;
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => autoFit.current && viewer.current?.pdfDocument && fit(viewer.current));
    });
    ro.observe(el);
    return () => {
      el.removeEventListener('wheel', onWheel);
      ro.disconnect();
      cancelAnimationFrame(frame);
    };
  }, []);

  // Liens du document vers le web : un nouvel onglet d'Explore.
  const onClick = (e: React.MouseEvent) => {
    const a = (e.target as HTMLElement).closest('a');
    const href = a?.getAttribute('href');
    if (!href || href.startsWith('#')) return;
    if (/^(https?|mailto):/i.test(href)) {
      e.preventDefault();
      e.stopPropagation();
      openTab(href, { after: tab.id, isPrivate: tab.isPrivate });
    }
  };

  const toggleSidebar = () => {
    localStorage.setItem('explore.pdf.sidebar', sidebar ? '0' : '1');
    setSidebar(!sidebar);
  };

  const ready = status.kind === 'ready';
  // Mobile : lecture seule pour l'instant (pas encore d'enregistrement vers le stockage du téléphone).
  const editable = pdf.canSave || !isTauri;
  const pages = doc?.numPages ?? 0;
  const zoomLabel = `${Math.round(scale * 100)} %`;

  return (
    <div className="pdf-app absolute inset-0 flex flex-col">
      {/* En-tête : fichier, pages, zoom, recherche, enregistrement. */}
      <header className="pdf-head">
        <div className="flex min-w-0 items-center gap-1">
          <button className="btn-icon" disabled={!ready} aria-pressed={sidebar} title={t('Vignettes', 'Thumbnails')} onClick={toggleSidebar}>
            <SidebarSimple size={16} />
          </button>
          <div className="pdf-file">
            <FilePdf size={16} weight="duotone" className="shrink-0 text-accent" />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="truncate text-fg">{name}</span>
                {modified && <span className="pdf-dirty" title={t('Modifications non enregistrées', 'Unsaved changes')} />}
              </div>
              <div className="pdf-meta">
                {[
                  pages ? `${pages} ${t(pages > 1 ? 'pages' : 'page', pages > 1 ? 'pages' : 'page')}` : null,
                  size ? formatSize(size) : null,
                  src.startsWith('file:') ? t('sur cet appareil', 'on this device') : hostOf(src),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </div>
            </div>
          </div>
        </div>

        <div className="pdf-center">
          <div className="pdf-group">
            <button className="btn-icon" disabled={!ready || page <= 1} title={t('Page précédente', 'Previous page')} onClick={() => goTo(page - 1)}>
              <CaretUp size={14} />
            </button>
            <form
              className="pdf-pageno"
              onSubmit={(e) => {
                e.preventDefault();
                goTo(parseInt(pageInput, 10) || page);
                (document.activeElement as HTMLElement)?.blur();
              }}
            >
              <input value={pageInput} disabled={!ready} onChange={(e) => setPageInput(e.target.value.replace(/\D/g, ''))} onBlur={() => setPageInput(String(page))} aria-label={t('Page', 'Page')} />
              <span>/ {pages || '–'}</span>
            </form>
            <button className="btn-icon" disabled={!ready || page >= pages} title={t('Page suivante', 'Next page')} onClick={() => goTo(page + 1)}>
              <CaretDown size={14} />
            </button>
          </div>
          <div className="pdf-group">
            <button className="btn-icon" disabled={!ready} title={t('Dézoomer', 'Zoom out')} onClick={() => zoomStep(-1)}>
              <Minus size={14} />
            </button>
            <button className="pdf-zoom" disabled={!ready} title={t('Ajuster à la largeur', 'Fit width')} onClick={fitWidth}>
              {zoomLabel}
            </button>
            <button className="btn-icon" disabled={!ready} title={t('Zoomer', 'Zoom in')} onClick={() => zoomStep(1)}>
              <Plus size={14} />
            </button>
          </div>
        </div>

        <div className="flex items-center justify-end gap-1">
          <button className="btn-icon" disabled={!ready} title={t('Ajuster à la largeur', 'Fit width')} onClick={fitWidth}>
            <ArrowsOutLineHorizontal size={16} />
          </button>
          <button className="btn-icon" disabled={!ready} title={t('Pivoter', 'Rotate')} onClick={rotate}>
            <ArrowClockwise size={16} />
          </button>
          <button
            className="btn-icon"
            disabled={!ready}
            aria-pressed={finding}
            title={t('Rechercher dans le document', 'Find in document')}
            onClick={() => (finding ? closeFind() : (setFinding(true), requestAnimationFrame(() => searchRef.current?.focus())))}
          >
            <MagnifyingGlass size={16} />
          </button>
          {editable && (
            <button className={`pdf-save ${modified ? 'is-dirty' : ''}`} disabled={!ready || saving} onClick={() => void save()} title={t('Enregistrer une copie (Ctrl+S)', 'Save a copy (Ctrl+S)')}>
              <FloppyDisk size={15} weight={modified ? 'fill' : 'regular'} />
              <span>{saving ? t('Enregistrement…', 'Saving…') : t('Enregistrer', 'Save')}</span>
            </button>
          )}
        </div>

        {finding && (
          <div className="pdf-find">
            <MagnifyingGlass size={14} className="text-faint" />
            <input
              ref={searchRef}
              value={query}
              placeholder={t('Rechercher dans le PDF', 'Search the PDF')}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') find('again', e.shiftKey);
                if (e.key === 'Escape') closeFind();
              }}
            />
            <span className="pdf-count">{query ? (matches.total ? `${matches.current} / ${matches.total}` : t('aucun', 'none')) : ''}</span>
            <button className="btn-icon" disabled={!matches.total} onClick={() => find('again', true)} title={t('Précédent', 'Previous')}>
              <CaretUp size={13} />
            </button>
            <button className="btn-icon" disabled={!matches.total} onClick={() => find('again')} title={t('Suivant', 'Next')}>
              <CaretDown size={13} />
            </button>
            <button className="btn-icon" onClick={closeFind} title={t('Fermer', 'Close')}>
              <X size={13} />
            </button>
          </div>
        )}
      </header>

      <div className="relative flex min-h-0 flex-1">
        {sidebar && doc && <Thumbnails doc={doc} page={page} onPick={goTo} rotation={viewer.current?.pagesRotation ?? 0} />}

        <div className="relative min-w-0 flex-1">
          <div ref={containerRef} className={`pdf-scroll tool-${tool}`} onClickCapture={onClick}>
            <div ref={viewerRef} className="pdfViewer" />
          </div>

          {status.kind === 'loading' && (
            <div className="pdf-state">
              <div className="pdf-sheet" aria-hidden>
                <i />
                <i />
                <i />
                <i />
              </div>
              <div className="pdf-progress">
                <span style={{ width: `${Math.max(8, status.progress * 100)}%` }} />
              </div>
              <p className="text-muted">{t('Ouverture du PDF…', 'Opening PDF…')}</p>
            </div>
          )}

          {status.kind === 'error' && (
            <div className="pdf-state">
              <FilePdf size={40} weight="thin" className="text-faint" />
              <h2 className="text-base text-fg">{t('Ce PDF ne s’ouvre pas ici', 'This PDF won’t open here')}</h2>
              <p className="max-w-sm text-center text-muted">
                {t(
                  'Le site demande peut-être d’être connecté, ou le fichier est abîmé. Vous pouvez l’ouvrir avec la page du site.',
                  'The site may require you to be signed in, or the file is damaged. You can open it with the site’s own page.',
                )}
              </p>
              <code className="pdf-error">{status.message}</code>
              {/^https?:/.test(src) && (
                <button className="btn" onClick={() => loadTab(tab.id, `${src.split('#')[0]}#explore-raw`)}>
                  <ArrowSquareOut size={14} /> {t('Ouvrir la page du site', 'Open the site’s page')}
                </button>
              )}
            </div>
          )}

          {/* Outils d'édition : un dock flottant, ses réglages au-dessus. */}
          {ready && editable && (
            <div className="pdf-dock-wrap">
              {tool !== 'none' && (
                <div className="pdf-options" key={tool}>
                  {tool === 'highlight' ? (
                    <>
                      {HIGHLIGHTS.map((c, i) => (
                        <Swatch key={c} color={c} active={highlight === i} onClick={() => pickHighlight(i)} label={HIGHLIGHT_NAMES[i]} />
                      ))}
                      <span className="pdf-hint">{t('Sélectionnez du texte, ou tracez librement', 'Select text, or draw freely')}</span>
                    </>
                  ) : (
                    <>
                      {INKS.map((c) => (
                        <Swatch key={c} color={c} active={ink === c} onClick={() => pickInk(c)} label={c} />
                      ))}
                      <span className="pdf-sep" />
                      {tool === 'ink' ? (
                        <Stepper label={t('Épaisseur', 'Thickness')} values={[1, 2, 3, 5, 8, 12]} value={thickness} onChange={pickThickness} dot />
                      ) : (
                        <Stepper label={t('Taille', 'Size')} values={[10, 12, 14, 18, 24, 32]} value={textSize} onChange={pickTextSize} />
                      )}
                      <span className="pdf-hint">{tool === 'ink' ? t('Dessinez sur la page', 'Draw on the page') : t('Cliquez où écrire', 'Click where to write')}</span>
                    </>
                  )}
                </div>
              )}
              <div className="pdf-dock">
                <DockButton active={tool === 'none'} label={t('Sélection', 'Select')} onClick={() => void applyTool('none')}>
                  <Cursor size={17} />
                </DockButton>
                <span className="pdf-sep" />
                <DockButton active={tool === 'highlight'} label={t('Surligner', 'Highlight')} onClick={() => void applyTool(tool === 'highlight' ? 'none' : 'highlight')}>
                  <Highlighter size={17} />
                </DockButton>
                <DockButton active={tool === 'ink'} label={t('Dessiner', 'Draw')} onClick={() => void applyTool(tool === 'ink' ? 'none' : 'ink')}>
                  <PencilSimple size={17} />
                </DockButton>
                <DockButton active={tool === 'text'} label={t('Texte', 'Text')} onClick={() => void applyTool(tool === 'text' ? 'none' : 'text')}>
                  <TextT size={17} />
                </DockButton>
                <DockButton label={t('Signer', 'Sign')} onClick={() => setSigning(true)}>
                  <Signature size={17} />
                </DockButton>
                <DockButton label={t('Image', 'Image')} onClick={pickImage}>
                  <ImageSquare size={17} />
                </DockButton>
                <span className="pdf-sep" />
                <DockButton label={t('Annuler', 'Undo')} disabled={!history.undo} onClick={() => editing('undo')}>
                  <ArrowUUpLeft size={17} />
                </DockButton>
                <DockButton label={t('Rétablir', 'Redo')} disabled={!history.redo} onClick={() => editing('redo')}>
                  <ArrowUUpRight size={17} />
                </DockButton>
                {/* Toujours là (grisé sans sélection) : le dock ne bouge pas sous le pointeur. */}
                <DockButton label={t('Supprimer', 'Delete')} danger disabled={!history.selected} onClick={() => editing('delete')}>
                  <Trash size={17} />
                </DockButton>
              </div>
            </div>
          )}
        </div>
      </div>

      {signing && (
        <SignaturePad
          onClose={() => setSigning(false)}
          onUse={(file) => {
            setSigning(false);
            void placeImage(file);
          }}
        />
      )}
    </div>
  );
}

function DockButton({ children, label, active, disabled, danger, onClick }: { children: ReactNode; label: string; active?: boolean; disabled?: boolean; danger?: boolean; onClick: () => void }) {
  return (
    <button className={`pdf-tool ${active ? 'is-active' : ''} ${danger ? 'is-danger' : ''}`} disabled={disabled} aria-pressed={active} onClick={onClick} data-label={label} aria-label={label}>
      {children}
    </button>
  );
}

function Swatch({ color, active, label, onClick }: { color: string; active: boolean; label: string; onClick: () => void }) {
  return <button className={`pdf-swatch ${active ? 'is-active' : ''}`} style={{ '--c': color } as React.CSSProperties} aria-label={label} aria-pressed={active} onClick={onClick} />;
}

function Stepper({ label, values, value, onChange, dot }: { label: string; values: number[]; value: number; onChange: (n: number) => void; dot?: boolean }) {
  return (
    <div className="pdf-stepper" role="radiogroup" aria-label={label}>
      {values.map((n) => (
        <button key={n} role="radio" aria-checked={n === value} className={n === value ? 'is-active' : ''} onClick={() => onChange(n)} title={`${label} ${n}`}>
          {dot ? <i style={{ width: Math.min(14, n + 2), height: Math.min(14, n + 2) }} /> : <span>{n}</span>}
        </button>
      ))}
    </div>
  );
}
